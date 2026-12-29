import crypto from 'node:crypto';
import { z } from 'zod';
import { approveWorkflow, cancelWorkflow, runWorkflow, toPublicWorkflow } from '../agents/workflowOrchestrator.mjs';
import { HttpError } from '../httpError.mjs';
import { analyzeImageForensics } from '../imageForensics.mjs';
import { CREDITS_PER_IMAGE, CREDITS_PER_LISTING, MAX_BULK_ROWS } from '../../shared/bulkRows.mjs';
import { buildShopifyCsv, buildWooCommerceCsv } from '../../shared/storeCsv.mjs';
import { COPY_FIELDS, MAX_COPY_PROMPT, suggestProductDetails } from '../agents/copywritingAgent.mjs';
import { checkProductImages } from '../services/productImages.mjs';
import { bulkCredits, bulkInput, cancelBulk, itemView, publishItems, resumeBulk, retryInput, retryItems, reviewImages, runBulkJob, startBulk, viewBatch } from './bulkOperations.mjs';
import { runStoreJob, storeConnection, storeOrigin } from './storeOperations.mjs';
import { checkMarketplaceGuidelines, generateGroundedProductListing } from '../listingGenerator.mjs';
import * as shapes from '../mcp/toolSchemas.mjs';
import { ORDER_STATUS_SEQUENCE } from '../orderAutomation.mjs';
import { enhanceImage, previewJpeg } from '../services/imageProcessing.mjs';
import { readImageInput } from '../services/imageInput.mjs';
import { checkImportedPhotos, confirmRights, publishingBlock, readRightsConfirmation, unconfirmedRights } from '../services/imageRights.mjs';
import { validateProductImage } from '../services/imageValidation.mjs';
import { assessReference, inspectSource } from '../services/licensing.mjs';
import { classifySource, rankReferences } from '../services/references.mjs';
import { getSteelApiKey } from '../services/steelClient.mjs';
import { MAX_REFERENCE_URLS, readReferenceUrls } from '../services/steelReferences.mjs';
import { generateStudioView, storeStudioImage } from '../services/studioGeneration.mjs';
import { getGeminiImageModel, getImageModelCapabilities, VIEW_TYPE_LABELS } from '../studioGemini.mjs';
import { MAX_OUTPUTS_PER_REQUEST } from '../studioSecurity.mjs';
import { createStudioWorkflow, sanitizeProductInfoInput } from '../studioWorkflowRoutes.mjs';
import { scrapeProductFromUrl } from '../urlImporter.mjs';
import { productView, toProductView } from './productView.mjs';

/**
 * Everything the public API can do. MCP tools, REST routes, permissions and the OpenAPI file
 * are all made from this list, and every entry calls the same services as the web app.
 * Credits are a daily limit on provider use, not a price.
 */
export const CREDITS = { listing: CREDITS_PER_LISTING, image: CREDITS_PER_IMAGE, search: 1, check: 1 };

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const READ_WEB = { ...READ, openWorldHint: true };
const CREATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const CREATE_WEB = { ...CREATE, openWorldHint: true };
const CHANGE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

const fail = (status, code, message) => new HttpError(status, message, { code });
const nullable = z.string().nullable();
const id = (what) => z.string().min(1).max(200).describe(`ID of the ${what}.`);
const text = (max, about) => z.string().max(max).describe(about);
const webAddress = z.url({ protocol: /^https?$/, error: 'must be a full http(s) address' }).max(2000);

const rightsInput = z
  .strictObject({
    basis: z.enum(['OWN_PHOTO', 'BRAND_PERMISSION', 'LICENSED']),
    confirmed: z.literal(true).describe('Your confirmation that you may use the photo commercially.'),
    licenceName: z.string().max(160).optional(),
    licenceUrl: webAddress.optional(),
    creditLine: z.string().max(500).optional(),
    note: z.string().max(500).optional().describe('Needed for BRAND_PERMISSION: who gave permission.'),
  })
  .describe('Where your right to use the photo comes from. Without it the product stays a draft.');

const imageSource = {
  data: z.string().min(1).max(4_400_000).optional().describe('JPEG, PNG or WebP as base64 or a data URL, up to 3 MB.'),
  url: webAddress.optional().describe('Public address of the image, up to 7 MB.'),
  imageId: z.string().min(1).max(200).optional().describe('ID of an image stored in this workspace.'),
  productId: z.string().min(1).max(200).optional().describe('With imageId: the product that the photo belongs to.'),
};
const imageInput = z.strictObject(imageSource).describe('One image. Use exactly one of data, url or imageId.');
const referenceInput = z.strictObject({ ...imageSource, rights: rightsInput.optional() });
const photoInput = z.strictObject({
  data: imageSource.data, url: imageSource.url,
  altText: z.string().max(300).optional(),
  angle: z.string().max(60).optional().describe('What the photo shows, such as "Front".'),
  rights: rightsInput.optional(),
});

const price = z.string().min(1).max(40).describe('Price in rupees, such as "1999" or "₹1,999.50".');
const stock = z.number().int().min(0).max(10_000_000).nullable().describe('Units in stock. 0 means out of stock; null means not known.');
const variantsInput = z
  .array(
    z.strictObject({
      size: z.string().min(1).max(60).optional(),
      colour: z.string().min(1).max(60).optional(),
      sku: z.string().max(120).optional(),
      priceCents: z.number().int().min(0).optional().describe('Price in paise.'),
      stock: z.number().int().min(0).optional(),
    })
  )
  .max(100)
  .describe('One entry for each size and colour that you sell.');
const productFields = {
  name: text(200, 'Product name.').min(1),
  title: text(255, 'Listing title. Default: the name.').optional(),
  description: text(20_000, 'Listing description.').optional(),
  brand: text(120, 'Brand. Leave out if you do not know it.').optional(),
  sku: text(120, 'Stock keeping unit.').optional(),
  category: text(200, 'Category.').optional(),
  tags: z.array(z.string().min(1).max(60)).max(30).optional(),
  price: price.optional(),
  stock: stock.optional(),
  variants: variantsInput.optional(),
  images: z.array(photoInput).max(8).optional(),
  seoTitle: text(255, 'Title for search engines.').optional(),
  seoDescription: text(500, 'Description for search engines.').optional(),
};
const idempotencyKey = z.string().min(1).max(200).optional().describe('Any unique text. Repeating a request with the same key returns the first result instead of doing it twice.');
const referenceUrls = z.array(webAddress).max(MAX_REFERENCE_URLS);

const productInfo = z.strictObject({
  name: z.string().min(1).max(140),
  brand: z.string().max(100).optional(),
  category: z.string().max(120).optional(),
  description: z.string().max(1500).optional(),
  model: z.string().max(100).optional(),
  colour: z.string().max(80).optional(),
  variant: z.string().max(100).optional(),
  material: z.string().max(120).optional(),
  dimensions: z.string().max(120).optional(),
  specifications: z.string().max(800).optional(),
}).describe('Only what you know. Missing details are never made up.');

const jobView = z.object({
  id: z.string(),
  type: z.string(),
  status: z.enum(['queued', 'running', 'needs_review', 'paused', 'succeeded', 'failed', 'cancelled']),
  progress: z.object({ done: z.number(), total: z.number() }),
  steps: z.array(z.object({ id: z.string(), label: z.string(), status: z.string(), detail: nullable })),
  result: z
    .object({
      images: z.array(z.object({
        id: z.string(),
        url: z.string(),
        view: z.string(),
        altText: z.string(),
        kind: z.string(),
        recommended: z.boolean().describe('False for an earlier attempt that was replaced.'),
        check: z.object({ status: z.string(), issues: z.array(z.string()) }).nullable(),
        credits: z.array(z.string()),
      })),
      listing: z.object({ title: z.string(), description: z.string(), tags: z.array(z.string()), writtenBy: z.string() }).nullable(),
      warnings: z.array(z.string()),
      savedToProductId: nullable,
    })
    .nullable(),
  items: z.array(itemView).nullable().describe('The products of a bulk job.'),
  storeResults: z
    .array(z.object({ productId: z.string(), ok: z.boolean(), storeProductId: nullable, adminUrl: nullable, warnings: z.array(z.string()), error: nullable }))
    .nullable()
    .describe('What the store answered for each product.'),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const csvView = z.object({
  fileName: z.string(), exportedCount: z.number(), csv: z.string(),
  leftOut: z.array(z.object({ productId: z.string(), reason: z.string() })),
  warnings: z.array(z.string()).describe('Such as photos that could not be read, or a missing price.'),
});

const orderView = z.object({
  id: z.string(),
  status: z.string(),
  items: z.array(z.object({ productId: z.string(), title: z.string(), quantity: z.number(), unitPriceCents: z.number() })),
  totalCents: z.number(),
  currency: z.literal('INR'),
  shippingName: z.string(),
  shippingAddress: z.string(),
  trackingNumber: nullable,
  createdAt: z.string(),
});

const requireProduct = async (services, productId) => {
  const product = await services.getProduct(productId);
  if (!product) throw fail(404, 'PRODUCT_NOT_FOUND', 'There is no product with this ID in your workspace. Use list_products to see the IDs.');
  return product;
};

const requireGemini = () => {
  if (!String(process.env.GEMINI_API_KEY || '').trim()) {
    throw fail(503, 'GEMINI_NOT_CONFIGURED', 'AI is not configured on this server.');
  }
};
const requireImageModel = ({ geminiService }) => {
  if (!geminiService.getConfigSummary().configured) {
    throw fail(503, 'IMAGE_MODEL_NOT_CONFIGURED', 'The image model is not configured on this server.');
  }
  requireGemini(); // Checks and enhancement run on Gemini whichever model makes the images.
};

const requireResearch = () => {
  if (!getSteelApiKey()) throw fail(503, 'STEEL_NOT_CONFIGURED', 'Photo search is not configured on this server.');
};

const UPLOAD_SESSION = 'studio-api-uploads';

async function openSession(services, user, sessionId, info = {}) {
  const found = await services.studioStore.getSession(sessionId);
  if (found) return found;
  const at = new Date().toISOString();
  return services.studioStore.createSession({
    id: sessionId, productId: null, adminUserId: user.id, productInfo: info, modelUsed: getGeminiImageModel(), status: 'idle', createdAt: at, updatedAt: at,
  });
}

/** Stores one checked image as a reference of a session, with its rights. */
async function storeReference({ services, user, sessionId, image, rights, isPrimary = false }) {
  const saved = await services.mediaStorage.saveImage({ kind: 'reference', buffer: image.buffer, mimeType: image.mimeType, fileName: 'api-upload' });
  return services.studioStore.addReference({
    id: saved.mediaId,
    sessionId,
    productId: null,
    originalFilename: 'API upload',
    mimeType: saved.mimeType,
    byteSize: saved.byteSize,
    storagePath: saved.storagePath,
    publicUrl: saved.publicUrl,
    isPrimary,
    rights: rights ? readRightsConfirmation({ ...rights, sourceUrl: image.sourceUrl }, user) : unconfirmedRights({ sourceUrl: image.sourceUrl }),
    createdAt: new Date().toISOString(),
  });
}

async function toStoredPhotos(images, { services, caller, signal }) {
  const photos = [];
  for (const [i, input] of images.entries()) {
    const image = await readImageInput({ data: input.data, url: input.url }, { services, signal });
    let { url } = input;
    if (image.source === 'inline') {
      await openSession(services, caller.user, UPLOAD_SESSION);
      url = (await storeReference({ services, user: caller.user, sessionId: UPLOAD_SESSION, image, rights: input.rights })).publicUrl;
    }
    photos.push({
      id: `api-${crypto.randomUUID()}`,
      name: input.altText || `Photo ${i + 1}`,
      altText: input.altText || '',
      url,
      angleLabel: input.angle || 'Product view',
      isPrimary: false,
      source: 'upload',
      disclosureStatus: 'ORIGIN_UNVERIFIED',
      sellerDeclaration: 'unsure',
      ...(input.rights && { rightsConfirmation: input.rights }),
    });
  }
  return photos;
}

function toStoredVariants(variants) {
  return variants.map((v, i) => {
    const options = [['Size', v.size], ['Colour', v.colour]].filter(([, value]) => value);
    if (!options.length) throw fail(400, 'INVALID_INPUT', `Variant ${i + 1} needs a size or a colour.`);
    return {
      id: `var-${crypto.randomUUID().slice(0, 12)}`,
      ...Object.assign({}, ...options.map(([name, value], n) => ({ [`option${n + 1}Name`]: name, [`option${n + 1}Value`]: value }))),
      ...(v.sku !== undefined && { sku: v.sku }),
      ...(v.priceCents !== undefined && { priceCents: v.priceCents }),
      ...(v.stock !== undefined && { stockQty: v.stock }),
    };
  });
}

function toListingFields(input) {
  const map = {
    name: 'productNameInput', title: 'generatedTitle', description: 'generatedDescription', brand: 'vendor', sku: 'sku',
    category: 'generatedCategory', tags: 'generatedTags', price: 'askingPrice', stock: 'stockQty', seoTitle: 'seoTitle', seoDescription: 'seoDescription',
  };
  const fields = {};
  for (const [from, to] of Object.entries(map)) if (input[from] !== undefined) fields[to] = input[from];
  if (input.variants) fields.variants = toStoredVariants(input.variants);
  return fields;
}

const withPrimary = (images) => images.map((img, i) => ({ ...img, isPrimary: images.some((x) => x.isPrimary) ? img.isPrimary : i === 0 }));

const JOB_STATUS = {
  queued: 'queued', running: 'running', interrupted: 'running', awaiting_review: 'needs_review',
  completed: 'succeeded', failed: 'failed', cancelled: 'cancelled',
};

async function toJobView(job, { services, baseUrl, caller, brief = false }) {
  const base = {
    id: job.id, type: job.type, status: job.status, progress: { done: 0, total: 1 }, steps: [], result: null, items: null, storeResults: null,
    error: job.error, createdAt: job.createdAt, updatedAt: job.updatedAt,
  };
  const imageUrl = (imageId) => `${baseUrl}/api/v1/images/${encodeURIComponent(imageId)}/content`;
  if (job.type === 'bulk') {
    const view = await viewBatch({ job, user: caller.user, services, imageUrl });
    return { ...base, ...view, ...(brief && { items: null }) };
  }
  if (job.type === 'store_publish') {
    const { productIds, results } = job.target;
    return { ...base, progress: { done: results.length, total: productIds.length }, storeResults: results };
  }
  if (job.type === 'generate_images') {
    const record = await services.workflowStore.get(job.target.workflowId);
    if (!record) return base;
    const workflow = toPublicWorkflow(record);
    const creditsOf = (imageId) => workflow.copyrightReport?.images.find((i) => i.imageId === imageId)?.creditLines || [];
    const superseded = (o) => Boolean(o.supersededBy) || workflow.outputs.some((c) => c.kind === 'enhanced' && c.parentImageId === o.imageId);
    // The job says whether a worker still has to go on; the workflow says how far it got.
    const ended = ['succeeded', 'failed', 'cancelled'].includes(job.status);
    return {
      ...base,
      status: ended ? job.status : JOB_STATUS[workflow.status] === 'running' || job.status === 'running' ? 'running' : job.status,
      progress: {
        done: workflow.stages.filter((s) => ['done', 'skipped', 'failed'].includes(s.status)).length,
        total: workflow.stages.length,
      },
      steps: workflow.stages.map(({ id: stage, label, status, detail }) => ({ id: stage, label, status, detail })),
      result: {
        images: workflow.outputs.map((o) => ({
          id: o.imageId, url: imageUrl(o.imageId), view: o.viewType, altText: o.altText, kind: o.kind, recommended: !superseded(o),
          check: o.validation ? { status: o.validation.status, issues: o.validation.issues } : null,
          credits: creditsOf(o.imageId),
        })),
        listing: workflow.listing
          ? {
              title: workflow.listing.generatedTitle,
              description: workflow.listing.generatedDescription,
              tags: workflow.listing.generatedTags || [],
              writtenBy: workflow.listing.model,
            }
          : null,
        warnings: workflow.warnings,
        savedToProductId: workflow.approval?.productId || null,
      },
      error: job.error || (workflow.error && job.status === 'failed' ? { code: 'WORKFLOW_FAILED', message: workflow.error } : null),
    };
  }
  if (job.type === 'enhance_image') {
    const made = await services.studioStore.getImage(job.target.outputId);
    const done = job.status === 'succeeded';
    return {
      ...base,
      progress: { done: done ? 1 : 0, total: 1 },
      steps: [{ id: 'enhance', label: 'Enhancing the image', status: done ? 'done' : job.status, detail: job.target.detail || null }],
      result: done
        ? {
            images: made
              ? [{ id: made.id, url: imageUrl(made.id), view: made.viewType, altText: '', kind: 'enhanced', recommended: true, check: null, credits: [] }]
              : [],
            listing: null,
            warnings: job.target.warnings || [],
            savedToProductId: null,
          }
        : null,
    };
  }
  return base;
}

/** Runs one saved job. Called by the worker, never by a customer's request. */
export async function executeJob(job, { user, services, jobs }) {
  if (job.type === 'bulk') return runBulkJob({ job, user, services, jobs });
  if (job.type === 'store_publish') return runStoreJob({ job, services, jobs });
  if (job.type === 'generate_images') {
    const before = await services.workflowStore.get(job.target.workflowId);
    if (!before) throw fail(404, 'JOB_DATA_MISSING', 'The data of this job no longer exists.');
    // An earlier worker may have finished the work and stopped before it could say so.
    const workflow = before.status === 'completed' ? before : await runWorkflow({ workflowId: before.id, services, user });
    const status = workflow.status === 'interrupted' ? 'interrupted' : JOB_STATUS[workflow.status];
    return { status, error: status === 'failed' ? { code: 'WORKFLOW_FAILED', message: workflow.error || 'The images could not be made.' } : null };
  }
  if (job.type === 'enhance_image') {
    const { target } = job;
    if (await services.studioStore.getImage(target.outputId)) return { status: 'succeeded' };
    const reference = await services.studioStore.getReference(target.referenceId);
    const stored = reference && (await services.mediaStorage.readImage(await services.studioStore.findMediaRecordById(reference.id)));
    if (!stored) throw fail(404, 'JOB_DATA_MISSING', 'The image of this job no longer exists.');
    const source = { buffer: stored.buffer, mimeType: reference.mimeType, id: reference.id, isPrimary: true };
    const info = sanitizeProductInfoInput(target.product);
    const session = await openSession(services, user, reference.sessionId, info);
    let made;
    if (target.instruction) {
      const { images } = await generateStudioView({
        store: { addImage: async (image) => image },
        mediaStorage: services.mediaStorage,
        geminiService: services.geminiService,
        session,
        productInfo: info,
        prompt: `Improve this photo: ${target.instruction}\nKeep the product’s design, proportions, features, colours and branding exactly as they are.`,
        viewType: 'custom',
        aspectRatio: '1:1',
        referenceBuffers: [source],
        referencePaths: [reference.storagePath],
        rights: reference.rights,
        requestId: job.id,
        review: false,
      });
      if (!images.length) throw fail(502, 'NO_IMAGE_RETURNED', 'The image model returned no image.');
      made = images[0];
    } else {
      const advice = await services.analyzeImage({
        dataUrl: `data:image/jpeg;base64,${(await previewJpeg(source.buffer)).buffer.toString('base64')}`,
        fileName: 'photo.jpg',
        goal: 'Prepare this product photo for an online store without changing the product.',
        productContext: `${info.name}. ${info.category}`,
      });
      const enhanced = await enhanceImage(source.buffer, advice.recommendedAdjustments);
      made = await storeStudioImage({
        store: { addImage: async (image) => image },
        mediaStorage: services.mediaStorage,
        buffer: enhanced?.buffer || source.buffer,
        mimeType: enhanced?.mimeType || source.mimeType,
        record: {
          sessionId: session.id, productId: null, referencePaths: [reference.storagePath], rights: reference.rights,
          prompt: 'Enhanced without redrawing', modelUsed: 'sharp', viewType: 'custom',
        },
      });
    }
    // The ID was chosen when the job was made, so a repeated run cannot leave a second result.
    await services.studioStore.addImage({ ...made, id: target.outputId });
    return { status: 'succeeded' };
  }
  throw fail(400, 'UNKNOWN_JOB', 'This job type is not known.');
}

const define = (operation) => ({
  credits: null,
  idempotent: false,
  aliases: [],
  ...operation,
  schema: z.strictObject(operation.idempotent ? { ...operation.input, idempotencyKey } : operation.input),
});

export const OPERATIONS = [
  // ---- Products ----
  {
    name: 'list_products', group: 'Products', title: 'List products', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/products'],
    description: 'Lists the products in your workspace, newest first, with search, filters and pages. Drafts are included.',
    input: {
      search: z.string().max(200).optional().describe('Words to find in the name, title, brand, SKU or tags.'),
      status: z.enum(['draft', 'published']).optional(),
      category: z.string().max(200).optional().describe('Part of the category name.'),
      brand: z.string().max(120).optional(),
      inStock: z.boolean().optional().describe('true: only products with stock. false: only products with 0 in stock.'),
      limit: z.number().int().min(1).max(100).default(20),
      cursor: z.string().max(200).optional().describe('nextCursor of the previous page.'),
    },
    output: z.object({ products: z.array(productView), total: z.number(), nextCursor: nullable }),
    async run(input, { services, baseUrl }) {
      const has = (value, part) => String(value || '').toLowerCase().includes(part.toLowerCase());
      const words = (input.search || '').toLowerCase().split(/\s+/).filter(Boolean);
      const found = (await services.listProducts()).filter((p) => {
        const all = [p.productNameInput, p.generatedTitle, p.vendor, p.sku, ...(p.generatedTags || [])].join(' ').toLowerCase();
        return (
          words.every((w) => all.includes(w)) &&
          (!input.status || Boolean(p.isPublished) === (input.status === 'published')) &&
          (!input.category || has(p.generatedCategory, input.category)) &&
          (!input.brand || has(p.vendor, input.brand)) &&
          (input.inStock === undefined || (input.inStock ? p.stockQty > 0 : p.stockQty === 0))
        );
      });
      let start = 0;
      if (input.cursor) {
        const last = Buffer.from(input.cursor, 'base64url').toString('utf8');
        start = found.findIndex((p) => p.id === last) + 1;
        if (start === 0) throw fail(400, 'INVALID_CURSOR', 'This cursor is no longer valid. Start again without one.');
      }
      const page = found.slice(start, start + input.limit);
      return {
        products: page.map((p) => toProductView(p, baseUrl)),
        total: found.length,
        nextCursor: start + input.limit < found.length ? Buffer.from(page.at(-1).id).toString('base64url') : null,
      };
    },
  },
  {
    name: 'get_product', group: 'Products', title: 'Get a product', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/products/{productId}'],
    description: 'Returns one product with its photos, variants, stock and anything that blocks publishing.',
    input: { productId: id('product') },
    output: productView,
    run: async ({ productId }, { services, baseUrl }) => toProductView(await requireProduct(services, productId), baseUrl),
  },
  {
    name: 'create_product', group: 'Products', title: 'Create a product', scopes: ['catalog:write'], annotations: CREATE, idempotent: true,
    http: ['POST', '/products', 201],
    description: 'Saves a new product as a draft. It is never published by this call. Leave out what you do not know.',
    input: productFields,
    output: productView,
    async run(input, context) {
      const images = withPrimary(await toStoredPhotos(input.images || [], context));
      const product = await context.services.createProduct({
        ...toListingFields({ ...input, title: input.title || input.name, stock: input.stock ?? null }),
        generatedCategory: input.category ?? '',
        id: `product-${crypto.randomUUID()}`,
        suggestedPriceRange: 'Not estimated',
        images,
        isPublished: false,
      });
      return toProductView(product, context.baseUrl);
    },
  },
  {
    name: 'update_product', group: 'Products', title: 'Update a product', scopes: ['catalog:write'], annotations: CHANGE,
    http: ['PATCH', '/products/{productId}'],
    description: 'Changes only the fields you send. "images" adds photos; "variants" replaces the whole list. A published product changes for shoppers at once.',
    input: {
      productId: id('product'),
      ...Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, k === 'name' ? v.optional() : v])),
      removeImageIds: z.array(z.string().max(200)).max(20).optional().describe('IDs of photos to take off the product.'),
    },
    output: productView,
    async run({ productId, images, removeImageIds, ...input }, context) {
      const { services } = context;
      const product = await requireProduct(services, productId);
      const patch = { ...toListingFields(input), isEdited: true };
      if (images || removeImageIds) {
        const gone = new Set(removeImageIds);
        const kept = (product.images || []).filter((img) => !gone.has(img.id));
        patch.images = withPrimary([...kept, ...(await toStoredPhotos(images || [], context))]);
      }
      if (Object.keys(patch).length === 1) throw fail(400, 'NOTHING_TO_CHANGE', 'Send at least one field to change.');
      return toProductView(await services.updateProduct(productId, patch), context.baseUrl);
    },
  },
  {
    name: 'delete_product', group: 'Products', title: 'Delete a product', scopes: ['catalog:write'], annotations: CHANGE,
    http: ['DELETE', '/products/{productId}'],
    description: 'Deletes a product for good. This cannot be undone. Set confirm to true only when the user asked for it.',
    input: { productId: id('product'), confirm: z.literal(true).describe('Must be true.') },
    output: z.object({ id: z.string(), deleted: z.literal(true) }),
    async run({ productId }, { services }) {
      await requireProduct(services, productId);
      await services.deleteProduct(productId);
      return { id: productId, deleted: true };
    },
  },
  {
    name: 'publish_product', group: 'Products', title: 'Publish a product', scopes: ['catalog:write'], annotations: { ...CHANGE, destructiveHint: false },
    http: ['POST', '/products/{productId}/publish'],
    description: 'Shows the product to shoppers. It needs a price above ₹0 and confirmed photo rights. Set confirm to true only when a person approved publishing.',
    input: { productId: id('product'), confirm: z.literal(true).describe('Must be true. It records that a person approved publishing.') },
    output: productView,
    async run({ productId }, { services, baseUrl }) {
      await requireProduct(services, productId);
      return toProductView(await services.updateProduct(productId, { isPublished: true, draftStatus: 'published' }), baseUrl);
    },
  },
  {
    name: 'unpublish_product', group: 'Products', title: 'Unpublish a product', scopes: ['catalog:write'], annotations: { ...CHANGE, destructiveHint: false },
    http: ['POST', '/products/{productId}/unpublish'],
    description: 'Hides the product from shoppers and makes it a draft again.',
    input: { productId: id('product') },
    output: productView,
    async run({ productId }, { services, baseUrl }) {
      await requireProduct(services, productId);
      return toProductView(await services.updateProduct(productId, { isPublished: false, draftStatus: 'draft' }), baseUrl);
    },
  },
  {
    name: 'check_marketplace_guidelines', group: 'Products', title: 'Check marketplace guidelines', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/products/{productId}/guidelines'],
    description: 'Checks one product against the title, price, photo and SEO rules that Shopify and WooCommerce listings need.',
    input: { productId: id('product') },
    output: z.object({
      ready: z.boolean().describe('True when every required rule passes and nothing blocks publishing.'),
      score: z.number(),
      rules: z.array(z.object({ id: z.string(), required: z.boolean(), passed: z.boolean(), label: z.string(), detail: z.string() })),
      publishingProblem: nullable,
    }),
    async run({ productId }, { services }) {
      const product = await requireProduct(services, productId);
      const { enforcedPassed, score, rules } = checkMarketplaceGuidelines(product);
      const publishingProblem = publishingBlock(product);
      return {
        ready: enforcedPassed && !publishingProblem,
        score,
        rules: rules.map((r) => ({ id: r.id, required: r.level === 'enforced', passed: r.passed, label: r.label, detail: r.detail })),
        publishingProblem,
      };
    },
  },
  {
    name: 'import_product_from_url', group: 'Products', title: 'Import a product from a web page', scopes: ['catalog:write'], annotations: CREATE_WEB, idempotent: true,
    http: ['POST', '/products/import'],
    description: 'Reads the product details of one public web page. With saveDraft it also saves them as a draft. Photos stay unconfirmed until someone confirms the rights.',
    input: { url: webAddress, saveDraft: z.boolean().default(false) },
    output: z.object({
      sourceUrl: z.string(),
      extractionMethod: z.string(),
      found: z.object({
        name: z.string(), brand: nullable, sku: nullable, category: nullable, description: nullable, price: nullable, stock: z.number().nullable(), imageUrls: z.array(z.string()),
      }),
      photosLeftOut: z.array(z.object({ imageUrl: z.string(), reason: z.string() })),
      product: productView.nullable(),
    }),
    async run({ url, saveDraft }, { services, baseUrl }) {
      let imported;
      try {
        imported = await checkImportedPhotos(await scrapeProductFromUrl(url, services.network), services.network);
      } catch (err) {
        if (Number.isInteger(err?.statusCode)) throw err;
        throw fail(422, 'IMPORT_FAILED', err instanceof Error ? err.message : 'The page could not be read.');
      }
      const p = imported.product;
      const clean = (value) => String(value || '').trim() || null;
      const stockFound = Number.isInteger(p.stockQty) ? p.stockQty : null;
      const left = (imported.photosLeftOut || []).map((l) => ({ imageUrl: l.imageUrl, reason: l.reason }));
      let product = null;
      if (saveDraft) {
        product = toProductView(
          await services.createProduct({
            id: `product-${crypto.randomUUID()}`,
            productNameInput: p.name, generatedTitle: p.name, generatedDescription: p.description || '', sellerNotes: p.description || '',
            generatedCategory: p.category || '', vendor: p.vendor || '', sku: p.sku || '', askingPrice: p.askingPrice || '', stockQty: stockFound,
            images: withPrimary((p.images || []).map((img, i) => ({ name: `Photo ${i + 1}`, angleLabel: 'Product view', ...img }))), sourceUrl: imported.sourceUrl || url, suggestedPriceRange: 'Not estimated', isPublished: false,
          }, { leaveOutRestricted: true }),
          baseUrl
        );
      }
      return {
        sourceUrl: imported.sourceUrl || url,
        extractionMethod: imported.extractionMethod,
        found: {
          name: p.name, brand: clean(p.vendor), sku: clean(p.sku), category: clean(p.category), description: clean(p.description),
          price: clean(p.askingPrice), stock: stockFound, imageUrls: (p.images || []).map((img) => img.url),
        },
        photosLeftOut: left,
        product,
      };
    },
  },

  // ---- Bulk and automation ----
  {
    name: 'run_catalog_workflow', group: 'Bulk and automation', title: 'Run the catalog workflow', scopes: ['catalog:write'], annotations: CREATE_WEB, idempotent: true,
    http: ['POST', '/bulk/jobs', 202],
    description: `Starts one job for up to ${MAX_BULK_ROWS} products (20 with images) and returns at once: read or import the details, write the listing, make images, save a draft, check authenticity and marketplace rules. Follow it with get_job; every item shows its steps. One failed product does not stop the others. It never publishes: use publish_bulk_products after a person approved. Modes other than import also need ai:run.`,
    input: bulkInput({ variants: variantsInput, rights: rightsInput }),
    output: jobView,
    extraScopes: ({ mode }) => (mode === 'import' ? [] : ['ai:run']),
    credits: bulkCredits,
    assertReady: ({ geminiService, input }) => {
      if (['images', 'photos'].includes(input.mode)) requireImageModel({ geminiService });
      else if (input.mode === 'listings') requireGemini();
    },
    async run(input, context) {
      const { services, caller, jobs, credits } = context;
      const target = await startBulk({ input, toVariants: toStoredVariants, user: caller.user, services });
      return toJobView(await jobs.create({ workspaceId: caller.workspace.id, userId: caller.user.id, keyId: caller.key?.id || null, type: 'bulk', target, credits }), context);
    },
  },
  {
    name: 'retry_failed_items', group: 'Bulk and automation', title: 'Try failed products again', scopes: ['catalog:write'], annotations: CREATE_WEB, idempotent: true,
    http: ['POST', '/bulk/jobs/{jobId}/retry', 202],
    description: 'Runs only the failed products of a bulk job again, with corrected fields if you send them. Finished products are never repeated.',
    input: { jobId: id('bulk job'), ...retryInput({ variants: variantsInput }) },
    output: jobView,
    async run({ jobId, items }, context) {
      const job = await context.jobs.get(context.caller.workspace.id, jobId);
      return toJobView(await retryItems({ job, items, toVariants: toStoredVariants, context }), context);
    },
  },
  {
    name: 'resume_bulk_job', group: 'Bulk and automation', title: 'Continue a paused job', scopes: ['catalog:write'], annotations: CREATE_WEB,
    http: ['POST', '/bulk/jobs/{jobId}/resume', 202],
    description: 'Continues a bulk job with the status paused, once the reason in "error" is solved. With withoutAi the rest is built from your details only.',
    input: { jobId: id('bulk job'), withoutAi: z.boolean().default(false) },
    output: jobView,
    async run({ jobId, withoutAi }, context) {
      const job = await context.jobs.get(context.caller.workspace.id, jobId);
      return toJobView(await resumeBulk({ job, withoutAi, context }), context);
    },
  },
  {
    name: 'review_bulk_images', group: 'Bulk and automation', title: 'Approve or discard bulk images', scopes: ['catalog:write'], annotations: { ...CHANGE, idempotentHint: false },
    http: ['POST', '/bulk/jobs/{jobId}/review'],
    description: 'Saves the images a person chose for each product and drops those of the items in discard. It never publishes.',
    input: {
      jobId: id('bulk job'),
      approve: z.array(z.strictObject({ index: z.number().int().min(0), imageIds: z.array(z.string().min(1).max(200)).min(1).max(12) })).max(MAX_BULK_ROWS).optional(),
      discard: z.array(z.number().int().min(0)).max(MAX_BULK_ROWS).optional().describe('Items whose images are not wanted.'),
      confirm: z.literal(true).describe('Must be true. It records that a person chose.'),
    },
    output: z.object({ job: jobView, problems: z.array(z.string()) }),
    async run({ jobId, approve, discard }, context) {
      const workspaceId = context.caller.workspace.id;
      const problems = await reviewImages({ job: await context.jobs.get(workspaceId, jobId), approve, discard, context });
      return { job: await toJobView(await context.jobs.get(workspaceId, jobId), context), problems };
    },
  },
  {
    name: 'publish_bulk_products', group: 'Bulk and automation', title: 'Publish the products of a job', scopes: ['catalog:write'], annotations: { ...CHANGE, destructiveHint: false },
    http: ['POST', '/bulk/jobs/{jobId}/publish'],
    description: 'Shows the finished products of a bulk job to shoppers. Each needs a price above ₹0 and confirmed photo rights. Set confirm to true only when a person approved publishing.',
    input: {
      jobId: id('bulk job'),
      items: z.array(z.number().int().min(0)).min(1).max(MAX_BULK_ROWS).optional().describe('Leave out to publish every finished product.'),
      confirm: z.literal(true).describe('Must be true. It records that a person approved publishing.'),
    },
    output: z.object({ results: z.array(z.object({ index: z.number(), productId: nullable, published: z.boolean(), error: nullable })) }),
    run: async ({ jobId, items }, context) => ({
      results: await publishItems({ job: await context.jobs.get(context.caller.workspace.id, jobId), items, context }),
    }),
  },

  // ---- AI and images ----
  {
    name: 'suggest_product_details', group: 'AI and images', title: 'Turn a description into product details', scopes: ['ai:run'], annotations: READ_WEB,
    http: ['POST', '/products/suggest'],
    description: 'Turns a rough description into suggestions for the product fields. Saves nothing. Brand, price, sizes, material and other facts are only taken from your words; toConfirm lists what you did not say.',
    input: {
      prompt: z.string().min(1).max(MAX_COPY_PROMPT).describe('The product in your own words.'),
      fields: z.array(z.enum(Object.keys(COPY_FIELDS))).min(1).optional().describe('Leave out for every field.'),
      confirmed: z.partialRecord(z.enum(Object.keys(COPY_FIELDS)), z.string().max(1500)).optional().describe('Values that are already right. Suggestions agree with them.'),
    },
    output: z.object({
      suggestions: z.array(z.object({ field: z.string(), value: z.string(), basis: z.enum(['stated', 'written']).describe('stated: from your words. written: by the AI.') })),
      leftOut: z.array(z.object({ field: z.string(), reason: z.string() })),
      toConfirm: z.array(z.string()),
      model: z.string(),
    }),
    credits: () => CREDITS.listing,
    assertReady: requireGemini,
    run: (input) => suggestProductDetails({ ...input, fields: input.fields || null }),
  },
  {
    name: 'generate_listing', group: 'AI and images', title: 'Write listing text', scopes: ['ai:run'], annotations: READ_WEB,
    http: ['POST', '/listings/generate'],
    description: 'Writes a title, description, tags and SEO text from the details you give, in English, Hindi or Kannada. Saves nothing. Details that need checking are listed in toConfirm.',
    input: { product: productInfo, language: z.enum(['en', 'hi', 'kn']).default('en') },
    output: z.object({
      language: z.string(), title: z.string(), description: z.string(), highlights: z.array(z.string()), category: nullable, tags: z.array(z.string()),
      seoTitle: nullable, seoDescription: nullable, toConfirm: z.array(z.string()), model: z.string(),
    }),
    credits: () => CREDITS.listing,
    assertReady: requireGemini,
    async run({ product, language }, { services }) {
      const info = sanitizeProductInfoInput(product);
      const listing = await (services.generateListing || generateGroundedProductListing)({
        productNameInput: info.name,
        sellerNotes: [info.description, info.colour && `Colour: ${info.colour}.`, info.variant && `Variant: ${info.variant}.`, info.material && `Material: ${info.material}.`, info.dimensions && `Dimensions: ${info.dimensions}.`, info.specifications].filter(Boolean).join(' '),
        category: info.category, vendor: info.brand, sku: info.model, targetLanguage: language,
      });
      if (listing.model === 'grounded-offline-builder') throw fail(502, 'AI_FAILED', 'The AI model did not return a usable text. Try again.');
      const translated = language === 'en' ? null : listing.translations?.[language];
      if (language !== 'en' && !translated?.title) throw fail(502, 'AI_FAILED', 'The AI model did not return text in this language. Try again.');
      return {
        language,
        title: translated?.title || listing.generatedTitle,
        description: translated?.description || listing.generatedDescription,
        highlights: translated?.highlights || listing.highlights || [],
        category: listing.generatedCategory || null,
        tags: listing.generatedTags || [],
        seoTitle: translated?.seoTitle || listing.seoTitle || null,
        seoDescription: translated?.seoDescription || listing.seoDescription || null,
        toConfirm: listing.listingConfidenceNotes || [],
        model: listing.model,
      };
    },
  },
  {
    name: 'generate_product_images', group: 'AI and images', title: 'Generate product images', scopes: ['catalog:write', 'ai:run'], annotations: CREATE_WEB, idempotent: true,
    http: ['POST', '/images/generate', 202],
    description: 'Starts the AI Studio workflow and returns a job at once: it can search reference photos, checks their licences, makes the images, enhances and checks them. Follow it with get_job. Nothing is added to a product until approve_generated_images.',
    input: {
      product: productInfo.optional().describe('The product to show. Give this or productId.'),
      productId: z.string().min(1).max(200).optional().describe('Use the details of this product.'),
      instructions: z.string().max(1200).optional().describe('How the images should look, in your own words.'),
      views: z.array(z.enum(Object.keys(VIEW_TYPE_LABELS))).min(1).max(MAX_OUTPUTS_PER_REQUEST).default(['white-background']),
      aspectRatio: z.enum(getImageModelCapabilities().supportedAspectRatios).default('1:1'),
      language: z.enum(['en', 'hi', 'kn']).default('en').describe('Language of the draft listing.'),
      findReferences: z.boolean().default(false).describe('Search the web for reference photos. Only photos with a suitable licence are used.'),
      referenceUrls: referenceUrls.optional().describe('Product pages to look for reference photos on. Opened even when findReferences is false.'),
      enhance: z.boolean().default(true),
      referenceImages: z.array(referenceInput).max(4).optional().describe('Your own photos of the product. They make the result much closer to the real item.'),
    },
    output: jobView,
    credits: ({ views, findReferences, referenceUrls }) => views.length * CREDITS.image + CREDITS.listing + (findReferences || referenceUrls?.length ? CREDITS.search * 3 : 0),
    assertReady: requireImageModel,
    async run({ product, productId, referenceImages = [], referenceUrls: pages = [], instructions = '', ...settings }, context) {
      const { services, caller, jobs, credits, signal } = context;
      if (Boolean(product) === Boolean(productId)) throw fail(400, 'INVALID_INPUT', 'Give either product or productId.');
      let info = product;
      if (productId) {
        const saved = await requireProduct(services, productId);
        info = {
          name: String(saved.productNameInput || saved.generatedTitle), brand: saved.vendor || '', category: saved.generatedCategory || '',
          description: saved.sellerNotes || saved.generatedDescription || '', model: saved.sku || '',
        };
      }
      // Every photo is read and checked before anything is saved.
      const images = [];
      for (const { rights, ...source } of referenceImages) images.push({ rights, image: await readImageInput(source, { services, signal }) });
      const workflow = await createStudioWorkflow({
        input: { productInfo: info, productId, instructions, referenceUrls: pages, settings: { ...settings, uncertainPolicy: 'skip' } }, services, user: caller.user,
      });
      for (const [i, { image, rights }] of images.entries()) {
        await storeReference({ services, user: caller.user, sessionId: workflow.sessionId, image, rights, isPrimary: i === 0 });
      }
      const job = await jobs.create({
        workspaceId: caller.workspace.id, userId: caller.user.id, keyId: caller.key?.id || null, type: 'generate_images', target: { workflowId: workflow.id }, credits,
      });
      return toJobView(job, { ...context, services: { ...services, workflowStore: { get: async () => workflow } } });
    },
  },
  {
    name: 'approve_generated_images', group: 'AI and images', title: 'Save generated images to a product', scopes: ['catalog:write'], annotations: { ...CREATE, idempotentHint: true },
    http: ['POST', '/jobs/{jobId}/approve'],
    description: 'Saves chosen images of a finished image job to a product, or to a new draft when productId is left out. It never publishes. Call it only after a person chose the images.',
    input: {
      jobId: id('image job'),
      imageIds: z.array(z.string().min(1).max(200)).min(1).max(12),
      productId: z.string().min(1).max(200).optional(),
      applyListing: z.boolean().default(false).describe('Also save the draft title, description and tags.'),
      confirm: z.literal(true).describe('Must be true. It records that a person approved these images.'),
    },
    output: productView,
    async run({ jobId, imageIds, productId, applyListing }, { services, caller, jobs, baseUrl }) {
      const job = await jobs.get(caller.workspace.id, jobId);
      if (job.type !== 'generate_images') throw fail(400, 'WRONG_JOB_TYPE', 'Only an image generation job can be approved.');
      if (['queued', 'running'].includes(job.status)) throw fail(409, 'JOB_RUNNING', 'Wait until the job has finished.');
      const workflow = await services.workflowStore.get(job.target.workflowId);
      const result = await approveWorkflow({ workflow, services, user: caller.user, imageIds, productId: productId || null, applyListing });
      return toProductView(result.product, baseUrl);
    },
  },
  {
    name: 'enhance_product_image', group: 'AI and images', title: 'Enhance an image', scopes: ['ai:run'], annotations: CREATE_WEB, idempotent: true,
    http: ['POST', '/images/enhance', 202],
    description: 'Starts a job that improves one photo. Without an instruction only light, contrast, size and padding change and the product is never redrawn. With an instruction the image model edits the photo.',
    input: {
      image: imageInput,
      instruction: z.string().min(1).max(600).optional().describe('What to improve, such as "softer shadow".'),
      product: productInfo.optional(),
      rights: rightsInput.optional(),
    },
    output: jobView,
    credits: ({ instruction }) => (instruction ? CREDITS.image : CREDITS.check),
    assertReady: ({ geminiService, input }) => (input.instruction ? requireImageModel({ geminiService }) : requireGemini()),
    async run({ image: source, instruction, product, rights }, context) {
      const { services, caller, jobs, credits, signal } = context;
      const image = await readImageInput(source, { services, signal });
      await openSession(services, caller.user, UPLOAD_SESSION);
      let reference = await storeReference({ services, user: caller.user, sessionId: UPLOAD_SESSION, image, rights });
      if (!rights && source.imageId) {
        // A stored image keeps the rights it already has.
        const known = source.productId
          ? (await services.getProduct(source.productId))?.images?.find((img) => img.id === source.imageId)?.rights
          : (await services.studioStore.getImage(source.imageId))?.rights || (await services.studioStore.getReference(source.imageId))?.rights;
        if (known) {
          await services.studioStore.deleteReference(reference.id);
          reference = await services.studioStore.addReference({ ...reference, rights: confirmRights(null, known) });
        }
      }
      const job = await jobs.create({
        workspaceId: caller.workspace.id, userId: caller.user.id, keyId: caller.key?.id || null, type: 'enhance_image', credits,
        target: { referenceId: reference.id, outputId: `gen-${crypto.randomUUID()}`, instruction: instruction || null, product: product || { name: 'Product' } },
      });
      return toJobView(job, context);
    },
  },
  {
    name: 'get_image', group: 'AI and images', title: 'Get a stored image', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/images/{imageId}'],
    description: 'Returns the details of one image in your workspace and where to download it. With includePreview, an MCP client also receives a small copy to look at.',
    input: { imageId: id('image'), includePreview: z.boolean().default(false) },
    output: z.object({
      id: z.string(), url: z.string(), mimeType: z.string(), byteSize: z.number(), width: z.number(), height: z.number(), sha256: z.string(),
      kind: z.enum(['upload', 'generated']), view: nullable, approval: nullable, rights: nullable, createdAt: nullable,
    }),
    async run({ imageId, includePreview }, { services, baseUrl, attachments, signal }) {
      const image = await readImageInput({ imageId }, { services, signal });
      const made = await services.studioStore.getImage(imageId);
      const record = made || (await services.studioStore.getReference(imageId));
      if (includePreview) attachments.push(await previewJpeg(image.buffer));
      return {
        id: imageId, url: `${baseUrl}/api/v1/images/${encodeURIComponent(imageId)}/content`,
        mimeType: image.mimeType, byteSize: image.byteSize, width: image.width, height: image.height, sha256: image.sha256,
        kind: made ? 'generated' : 'upload', view: made?.viewType || null, approval: made?.approvalStatus || null,
        rights: record?.rights?.basis || null, createdAt: record?.createdAt || null,
      };
    },
  },
  {
    name: 'validate_product_image', group: 'AI and images', title: 'Check product fidelity', scopes: ['ai:run'], annotations: READ_WEB,
    http: ['POST', '/images/validate'],
    description: 'Compares an image with the product details and up to 3 reference photos: same product, shape, colour, logo, text, visible defects and quality. A model makes the judgement, so a person should still look.',
    input: {
      image: imageInput,
      product: productInfo,
      referenceImages: z.array(imageInput).max(3).optional().describe('Real photos of the product. Without them "same product" cannot be confirmed.'),
    },
    output: z.object({ received: z.object({ byteSize: z.number(), mimeType: z.string(), sha256: z.string() }), validation: shapes.validation }),
    credits: () => CREDITS.check,
    assertReady: requireGemini,
    async run({ image: source, product, referenceImages = [] }, { services, signal }) {
      const image = await readImageInput(source, { services, signal });
      const references = [];
      for (const ref of referenceImages) references.push(await readImageInput(ref, { services, signal }));
      const validation = await validateProductImage({
        image, loadReferences: async () => references, geminiService: services.geminiService, productInfo: sanitizeProductInfoInput(product),
      });
      const reviewed = validation.checks.find((c) => c.id === 'defects');
      if (reviewed.status === 'not_checked' && !validation.issues.some((i) => /blank/i.test(i))) {
        throw fail(502, 'AI_FAILED', 'The visual check could not run. Try again.');
      }
      return { received: { byteSize: image.byteSize, mimeType: image.mimeType, sha256: image.sha256 }, validation };
    },
  },
  {
    name: 'check_image_authenticity', group: 'AI and images', title: 'Check where an image comes from', scopes: ['catalog:read'], annotations: READ_WEB,
    http: ['POST', '/images/authenticity'],
    description: 'Looks for signs of AI generation or editing in the real pixels and for Content Credentials (C2PA). The answer is an estimate, not proof. "received" shows the bytes that were read.',
    input: {
      image: imageInput,
      sellerDeclaration: z.enum(['ai_generated', 'ai_modified', 'original', 'unsure']).optional(),
    },
    output: z.object({
      received: z.object({ byteSize: z.number(), mimeType: z.string(), width: z.number(), height: z.number(), sha256: z.string() }),
      disclosureStatus: z.string(),
      classification: z.string(),
      confidencePercent: z.number(),
      explanation: z.string(),
      warning: nullable,
      contentCredentials: nullable,
      evidence: z.array(z.string()),
      methods: z.array(z.string()),
    }),
    async run({ image: source, sellerDeclaration }, { services, signal }) {
      const image = await readImageInput(source, { services, signal });
      const report = await analyzeImageForensics({
        buffer: image.buffer, mimeType: image.mimeType,
        // The optional model check spends provider quota, so it needs the ai:run permission through validate_product_image.
        customVisionAssessor: async () => null,
      });
      if (report.byteSize !== image.byteSize) throw new Error(`Forensics read ${report.byteSize} of ${image.byteSize} bytes`);
      const declared = { ai_generated: 'AI_GENERATED', ai_modified: 'AI_MODIFIED' }[sellerDeclaration];
      const original = sellerDeclaration === 'original' && report.disclosureStatus === 'ORIGIN_UNVERIFIED' && 'SELLER_DECLARED_ORIGINAL';
      return {
        received: { byteSize: image.byteSize, mimeType: image.mimeType, width: image.width, height: image.height, sha256: image.sha256 },
        disclosureStatus: declared || original || report.disclosureStatus,
        classification: report.classification,
        confidencePercent: report.confidencePercent,
        explanation: report.humanExplanation,
        warning: report.insufficientEvidenceWarning || null,
        contentCredentials: report.technicalEvidence?.c2paStatus || null,
        evidence: report.visualEvidence?.artefacts || [],
        methods: report.technicalEvidence?.modelsUsed || [],
      };
    },
  },
  {
    name: 'search_product_references', group: 'AI and images', title: 'Search reference photos', scopes: ['ai:run'], annotations: READ_WEB,
    http: ['POST', '/references/search'],
    description: 'Opens product pages (yours first, then the brand’s site, shops and open photo libraries) and returns ranked reference photos with the product facts of each page. A result is not permission to use the photo: check it with assess_image_licence. It can take up to two minutes.',
    input: {
      product: productInfo,
      referenceUrls: referenceUrls.optional().describe('Product pages to open first.'),
      searchWeb: z.boolean().default(true).describe('false opens only referenceUrls.'),
      freeToUseOnly: z.boolean().default(false).describe('Return only photos from open photo libraries. Their licence still has to be checked.'),
    },
    output: z.object({
      query: z.string(),
      references: z.array(z.object({
        id: z.string(), title: z.string(), imageUrl: z.string(), sourceUrl: z.string(), sourceDomain: z.string(), sourceType: z.string(),
        width: z.number().nullable(), height: z.number().nullable(), score: z.number(), scoreReasons: z.array(z.string()),
        pageTitle: nullable, imageAlt: nullable, extractedName: nullable, extractedBrand: nullable, extractedModel: nullable, extractedColour: nullable,
        extractionStatus: z.string(), retrievedAt: z.string(),
      })),
      sources: z.array(z.object({ domain: z.string(), outcome: z.string(), detail: z.string() })).describe('Every site that was tried, with the reason when it gave nothing.'),
      rejectedImages: z.array(z.object({ domain: z.string(), reason: z.string() })),
      pagesOpened: z.number(),
      notice: z.string(),
    }),
    credits: () => CREDITS.search,
    assertReady: requireResearch,
    async run({ product, referenceUrls: pages = [], searchWeb, freeToUseOnly }, { services, signal }) {
      if (!searchWeb && !pages.length) throw fail(400, 'INVALID_INPUT', 'Give referenceUrls, or let the search use the web.');
      const info = sanitizeProductInfoInput(product);
      const { references: found, queries, research } = await services.referenceResearch.discover({
        info, referenceUrls: readReferenceUrls(pages), searchWeb, network: services.network, signal,
      });
      const wanted = freeToUseOnly ? found.filter((r) => r.sourceType === 'open_licence') : found;
      const { references, rejected } = await rankReferences(wanted, info, { ...services.network, signal });
      const FACTS = ['pageTitle', 'imageAlt', 'extractedName', 'extractedBrand', 'extractedModel', 'extractedColour'];
      return {
        query: queries[0] || '',
        references: references.map((r) => ({
          id: r.id, title: r.title, imageUrl: r.imageUrl, sourceUrl: r.sourceUrl, sourceDomain: r.sourceDomain, sourceType: r.sourceType,
          width: r.width, height: r.height, score: r.score, scoreReasons: r.scoreReasons,
          ...Object.fromEntries(FACTS.map((k) => [k, r[k] ?? null])),
          extractionStatus: r.extractionStatus, retrievedAt: r.retrievedAt,
        })),
        sources: research.sources.map(({ domain, outcome, detail }) => ({ domain, outcome, detail })),
        rejectedImages: rejected.map(({ domain, reason }) => ({ domain, reason })),
        pagesOpened: research.scrapes,
        notice: 'These photos belong to others. Check the licence before you use one.',
      };
    },
  },
  {
    name: 'scrape_product_page', group: 'AI and images', title: 'Read a product page', scopes: ['ai:run'], annotations: READ_WEB,
    http: ['POST', '/references/page'],
    description: 'Opens one public product page in a cloud browser and returns the product facts and photo addresses it states. Pages that robots.txt closes, or that ask for a login or a CAPTCHA, are refused.',
    input: { url: webAddress.describe('The product page.') },
    output: z.object({
      url: z.string(), title: nullable, isProduct: z.boolean(),
      product: z.object({ name: nullable, brand: nullable, model: nullable, colour: nullable, description: nullable }),
      images: z.array(z.object({ imageUrl: z.string(), width: z.number().nullable(), height: z.number().nullable(), alt: nullable })),
      notice: z.string(),
    }),
    credits: () => CREDITS.search,
    assertReady: requireResearch,
    async run({ url }, { services, signal }) {
      const page = await services.referenceResearch.readPage(url, { network: services.network, signal }).catch((err) => {
        if (Number.isInteger(err?.statusCode) || signal?.aborted) throw err;
        throw fail(400, 'PAGE_NOT_READABLE', err.message); // The address itself was refused.
      });
      const { title, isProduct, product, images } = page;
      return { url: page.url, title, isProduct, product, images, notice: 'The photos belong to others. Check the licence before you use one.' };
    },
  },
  {
    name: 'assess_image_licence', group: 'AI and images', title: 'Check the licence of a photo', scopes: ['catalog:read'], annotations: READ_WEB,
    http: ['POST', '/images/licence'],
    description: 'Reads the page a photo comes from and says whether commercial use, changes and sharing are allowed, whether credit is needed, and on what evidence. This is not legal advice.',
    input: { sourceUrl: webAddress.describe('The page that shows the photo.'), imageUrl: webAddress.describe('The photo itself.'), brand: z.string().max(100).optional() },
    output: shapes.assessment,
    async run({ sourceUrl, imageUrl, brand = '' }, { services, signal }) {
      const { domain, type } = classifySource(sourceUrl, brand);
      const ref = {
        id: 'photo', title: '', sourceUrl, imageUrl, sourceDomain: domain,
        sourceType: classifySource(imageUrl).type === 'paid_stock' ? 'paid_stock' : type,
      };
      return assessReference(ref, await inspectSource(ref, { ...services.network, signal }), { brand });
    },
  },

  // ---- Jobs ----
  {
    name: 'list_jobs', group: 'Jobs', title: 'List jobs', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/jobs'],
    description: 'Lists the latest jobs of your workspace, newest first. Use get_job for the products of a bulk job.',
    input: { limit: z.number().int().min(1).max(50).default(20) },
    output: z.object({ jobs: z.array(jobView) }),
    async run({ limit }, context) {
      const jobs = (await context.jobs.list(context.caller.workspace.id)).slice(0, limit);
      return { jobs: await Promise.all(jobs.map((job) => toJobView(job, { ...context, brief: true }))) };
    },
  },
  {
    name: 'get_job', group: 'Jobs', title: 'Get the status of a job', scopes: ['catalog:read'], annotations: READ,
    http: ['GET', '/jobs/{jobId}'],
    aliases: [['GET', '/bulk/jobs/{jobId}']],
    description: 'Returns the real state of a job, each step and the results so far. While it is queued or running, ask again every 5 to 10 seconds.',
    input: { jobId: id('job') },
    output: jobView,
    run: async ({ jobId }, context) => toJobView(await context.jobs.get(context.caller.workspace.id, jobId), context),
  },
  {
    name: 'cancel_job', group: 'Jobs', title: 'Cancel a job', scopes: ['catalog:write'], annotations: { ...CHANGE, destructiveHint: false },
    http: ['POST', '/jobs/{jobId}/cancel'],
    aliases: [['POST', '/bulk/jobs/{jobId}/cancel']],
    description: 'Stops a job that has not finished. Results that were already made stay available.',
    input: { jobId: id('job') },
    output: jobView,
    async run({ jobId }, context) {
      const { services, jobs, caller } = context;
      let job = await jobs.requestCancel(caller.workspace.id, jobId);
      if (job.type === 'bulk') {
        const creditsUsed = await cancelBulk({ job, user: caller.user, services });
        if (job.status === 'cancelled') job = await jobs.settle(caller.workspace.id, jobId, { creditsUsed });
      }
      if (job.type === 'generate_images') {
        await cancelWorkflow({ workflowId: job.target.workflowId, services }).catch((err) => {
          if (err?.statusCode !== 409) throw err;
        });
      }
      return toJobView(job, context);
    },
  },

  // ---- Orders ----
  {
    name: 'list_orders', group: 'Orders', title: 'List orders', scopes: ['orders:read'], annotations: READ,
    http: ['GET', '/orders'],
    description: 'Lists orders, newest first. Contains customer names and addresses, so share it carefully.',
    input: { status: z.enum(ORDER_STATUS_SEQUENCE).optional(), limit: z.number().int().min(1).max(100).default(20) },
    output: z.object({ orders: z.array(orderView), total: z.number() }),
    async run({ status, limit }, { services }) {
      const orders = (await services.listOrders()).filter((o) => !status || o.status === status);
      return { orders: orders.slice(0, limit).map(toOrderView), total: orders.length };
    },
  },
  {
    name: 'update_order_status', group: 'Orders', title: 'Change the status of an order', scopes: ['orders:write'], annotations: { ...CHANGE, openWorldHint: true },
    http: ['PATCH', '/orders/{orderId}'],
    description: 'Moves an order to another status. In the live store this can email the customer; test workspaces never send email.',
    input: { orderId: id('order'), status: z.enum(ORDER_STATUS_SEQUENCE), note: z.string().max(240).optional() },
    output: orderView,
    run: async ({ orderId, status, note }, { services }) => toOrderView(await services.setOrderStatus(orderId, { nextStatus: status, note })),
  },

  // ---- Export ----
  {
    name: 'export_shopify_csv', group: 'Export', title: 'Export for Shopify', scopes: ['export:read'], annotations: READ_WEB,
    http: ['GET', '/exports/shopify.csv'],
    description: 'Makes a product file for Shopify’s import. Products with unconfirmed photo rights are left out and listed.',
    input: { productIds: z.array(z.string().max(200)).max(500).optional().describe('Leave out to export every product.') },
    output: csvView,
    run: ({ productIds }, context) => exportCsv(buildShopifyCsv, 'catalog-genius-shopify.csv', productIds, context),
  },
  {
    name: 'export_woocommerce_csv', group: 'Export', title: 'Export for WooCommerce', scopes: ['export:read'], annotations: READ_WEB,
    http: ['GET', '/exports/woocommerce.csv'],
    description: 'Makes a product file for WooCommerce’s import, with a line for every size and colour. Products with unconfirmed photo rights are left out and listed.',
    input: { productIds: z.array(z.string().max(200)).max(500).optional().describe('Leave out to export every product.') },
    output: csvView,
    run: ({ productIds }, context) => exportCsv(buildWooCommerceCsv, 'catalog-genius-woocommerce.csv', productIds, context),
  },
  {
    name: 'publish_to_store', group: 'Export', title: 'Send products to a store', scopes: ['stores:publish'], annotations: { ...CHANGE, openWorldHint: true }, idempotent: true,
    http: ['POST', '/stores/{store}/products', 202],
    description: 'Starts a job that creates or updates products in the Shopify or WooCommerce store connected to this server. They arrive as drafts unless activate is true. Needs a live key. Set confirm to true only when a person approved it.',
    input: {
      store: z.enum(['shopify', 'woocommerce']),
      productIds: z.array(z.string().min(1).max(200)).min(1).max(50),
      activate: z.boolean().default(false).describe('true: shoppers of that store can see them. Only for products that are published here.'),
      confirm: z.literal(true).describe('Must be true. It records that a person approved this.'),
    },
    output: jobView,
    async run({ store, productIds: given, activate }, context) {
      const { caller, services, jobs, baseUrl } = context;
      if (caller.workspace.kind !== 'live') throw fail(403, 'LIVE_KEY_REQUIRED', 'A test workspace cannot send products to a real store.');
      storeConnection(store);
      const productIds = [...new Set(given)];
      const { ready, leftOut } = await exportable(services, productIds);
      if (leftOut.length) throw fail(409, 'RIGHTS_NOT_CONFIRMED', `${leftOut[0].productId}: ${leftOut[0].reason}`);
      const draft = activate && ready.find((p) => !p.isPublished);
      if (draft) throw fail(409, 'PRODUCT_NOT_PUBLISHED', `${draft.id} is a draft. Publish it here first, or leave out activate.`);
      const job = await jobs.create({
        workspaceId: caller.workspace.id, userId: caller.user.id, keyId: caller.key?.id || null, type: 'store_publish', credits: 0,
        target: { store, productIds, activate, origin: storeOrigin(baseUrl), results: [] },
      });
      return toJobView(job, context);
    },
  },
].map((operation) => define(operation));

const toOrderView = (o) => ({
  id: o.id,
  status: o.status,
  items: o.items.map(({ productId, title, quantity, unitPriceCents }) => ({ productId, title, quantity, unitPriceCents })),
  totalCents: o.totalCents,
  currency: 'INR',
  shippingName: o.shippingName,
  shippingAddress: o.shippingAddress,
  trackingNumber: o.trackingNumber || null,
  createdAt: o.createdAt,
});

/** The photos are read first, so a file never holds an address that does not work. */
async function exportCsv(build, fileName, productIds, { services, baseUrl }) {
  const { ready, leftOut } = await exportable(services, productIds);
  const origin = storeOrigin(baseUrl);
  const imageChecks = {};
  for (const product of ready) {
    const checks = await checkProductImages(product, { origin, studioStore: services.studioStore, mediaStorage: services.mediaStorage, network: services.network });
    for (const check of checks) imageChecks[`${product.id}::${check.imageId}`] = check;
  }
  const { csv, productCount, warnings, validation } = build(ready, { origin, imageChecks });
  return { fileName, exportedCount: productCount, csv, leftOut, warnings: [...validation.errors, ...warnings] };
}

async function exportable(services, productIds) {
  const all = await services.listProducts();
  const wanted = productIds && new Set(productIds);
  const unknown = (productIds || []).filter((pid) => !all.some((p) => p.id === pid));
  if (unknown.length) throw fail(404, 'PRODUCT_NOT_FOUND', `These products do not exist: ${unknown.slice(0, 5).join(', ')}.`);
  const selected = all.filter((p) => !wanted || wanted.has(p.id));
  const leftOut = selected.map((p) => ({ productId: p.id, reason: publishingBlock(p) })).filter((l) => l.reason);
  return { ready: selected.filter((p) => !leftOut.some((l) => l.productId === p.id)), leftOut };
}
