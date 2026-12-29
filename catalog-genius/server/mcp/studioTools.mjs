import { z } from 'zod';
import { HttpError } from '../httpError.mjs';
import { getActiveImageModel, VIEW_TYPE_LABELS } from '../studioGemini.mjs';
import { differenceHash, enhanceImage, previewJpeg } from '../services/imageProcessing.mjs';
import { assertRightsForPublishing, mergeRights, rightsFromReference, rightsFromUpload, rightsOfOutput } from '../services/imageRights.mjs';
import { applyApprovedCopy, buildVariants } from '../services/approvedCopy.mjs';
import { isReferenceEligible } from '../services/licensing.mjs';
import { buildReferenceQueries, downloadReference, rankReferences } from '../services/references.mjs';
import { listUsedSources } from '../services/workflowStore.mjs';
import {
  generateStudioView,
  loadReferenceBuffers,
  saveImageToProduct,
  storeStudioImage,
} from '../services/studioGeneration.mjs';
import { buildCorrectionPrompt } from '../services/fidelityCheck.mjs';
import { validateProductImage } from '../services/imageValidation.mjs';
import * as shapes from './toolSchemas.mjs';

const { workflowInput } = shapes;
const imageInput = { ...workflowInput, imageId: z.string().min(1).max(120) };
const dataUrl = (image) => `data:${image.mimeType};base64,${image.buffer.toString('base64')}`;

/** Uploaded photos first, then the selected external ones that the copyright check allows. */
async function getReferenceImages(run, signal) {
  const { workflow, services, cache } = run;
  if (!cache.uploaded) {
    const loaded = await loadReferenceBuffers({
      store: services.studioStore,
      mediaStorage: services.mediaStorage,
      sessionId: workflow.sessionId,
    });
    cache.uploaded = loaded.buffers;
  }
  const external = [];
  for (const ref of workflow.references) {
    // Checked here as well as in the orchestrator: no caller can send a restricted photo to the model.
    if (!ref.selected || !isReferenceEligible(ref)) continue;
    if (!cache.external.has(ref.id)) {
      try {
        cache.external.set(ref.id, await downloadReference(ref, { ...services.network, signal }));
      } catch (err) {
        signal?.throwIfAborted();
        cache.external.set(ref.id, null);
        run.warn(`A reference photo from ${ref.sourceDomain} could not be downloaded, so it was not used.`);
      }
    }
    const image = cache.external.get(ref.id);
    if (image) external.push({ ...image, id: ref.id, storagePath: `external:${ref.sourceUrl}`, isPrimary: false });
  }
  const images = [...cache.uploaded, ...external];
  return images.map((image, i) => ({ ...image, isPrimary: i === 0 }));
}

/** Passes a cancelled or timed-out tool call on to the image provider. */
async function withProviderCancel(run, requestId, signal, work) {
  const cancel = () => run.services.geminiService.cancelRequest(requestId);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    return await work();
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

const NEVER_CALLED = new Set(['GEMINI_NOT_CONFIGURED', 'DASHSCOPE_NOT_CONFIGURED']);

/** Keeps what really happened with the image model. A request that was never sent is not a call. */
async function recordCall(run, fields, work) {
  const call = { at: new Date().toISOString(), ...fields, ok: null, model: getActiveImageModel(), images: 0, code: null, message: null };
  const started = Date.now();
  const calls = (run.workflow.providerCalls ||= []);
  calls.push(call);
  try {
    const result = await work();
    Object.assign(call, { ok: true, model: result.model, images: result.images.length });
    return result;
  } catch (err) {
    Object.assign(call, { ok: false, code: err?.code || 'ERROR', message: String(err?.message || '').slice(0, 300) });
    if (NEVER_CALLED.has(err?.code)) calls.splice(calls.indexOf(call), 1);
    throw err;
  } finally {
    call.ms = Date.now() - started;
  }
}

function findOutput(run, imageId) {
  const output = run.workflow.outputs.find((item) => item.imageId === imageId);
  if (!output) throw new HttpError(404, 'That image does not belong to this workflow.', { code: 'IMAGE_NOT_FOUND' });
  return output;
}

async function readOutput(run, imageId) {
  if (run.cache.outputs.has(imageId)) return run.cache.outputs.get(imageId);
  const record = await run.services.studioStore.getImage(imageId);
  const stored =
    record &&
    (await run.services.mediaStorage.readImage({
      mediaId: record.id,
      storagePath: record.generatedPath,
      mimeType: record.mimeType,
    }));
  if (!stored) throw new HttpError(404, 'The stored image could not be read.', { code: 'IMAGE_NOT_FOUND' });
  const image = { record, buffer: stored.buffer, mimeType: record.mimeType };
  run.cache.outputs.set(imageId, image);
  return image;
}

function addOutput(run, image, fields) {
  const { productInfo } = run.workflow;
  const label = VIEW_TYPE_LABELS[image.viewType] || 'Product view';
  const output = {
    imageId: image.id,
    url: image.publicUrl,
    mimeType: image.mimeType,
    viewType: image.viewType,
    model: image.modelUsed,
    version: run.workflow.version,
    parentImageId: image.parentImageId,
    title: `${productInfo.name}: ${label}`,
    altText: `${[productInfo.brand, productInfo.name, productInfo.colour].filter(Boolean).join(' ')}, ${label.toLowerCase()}`,
    changes: [],
    validation: null,
    createdAt: image.createdAt,
    ...fields,
  };
  run.workflow.outputs.push(output);
  return output;
}

export function buildPrompt(workflow) {
  const { productInfo, instructions, referenceAnalysis, settings } = workflow;
  const product = referenceAnalysis?.product;
  const observed = product
    ? [
        product.shape && `shape: ${product.shape}`,
        product.colours.length && `colours: ${product.colours.join(', ')}`,
        product.materials.length && `surface: ${product.materials.join(', ')}`,
        product.branding && `branding: ${product.branding}`,
        product.distinctiveFeatures.length && `details: ${product.distinctiveFeatures.join('; ')}`,
      ].filter(Boolean)
    : [];
  return [
    `Photograph ${[productInfo.brand, productInfo.name, productInfo.model].filter(Boolean).join(' ')} for an online store.`,
    instructions && `What the seller asked for: ${instructions}`,
    (productInfo.colour || productInfo.variant) &&
      `Show this colour or variant: ${[productInfo.colour, productInfo.variant].filter(Boolean).join(', ')}.`,
    observed.length && `Seen in the reference photos, and to be kept exactly: ${observed.join('. ')}.`,
    `Fill a ${settings.aspectRatio} frame with the whole product visible, sharp and well lit.`,
    'Do not add text, watermarks, extra products, accessories or logos that the references or details do not show.',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 2400);
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const creates = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

export const STUDIO_TOOLS = [
  {
    name: 'analyze_product_context',
    description: 'Lists which product details the seller gave, which are missing, and the reference searches to run. Adds no facts.',
    input: workflowInput,
    output: z.object({
      provided: z.array(z.string()),
      missing: z.array(z.string()),
      queries: z.array(z.object({ purpose: z.string(), query: z.string() })),
      uploadedReferenceCount: z.number(),
    }),
    annotations: readOnly,
    async handler(_args, run) {
      const { workflow, services } = run;
      const fields = ['name', 'brand', 'category', 'model', 'description', 'colour', 'variant'];
      const uploaded = await services.studioStore.listReferences(workflow.sessionId);
      workflow.context = {
        provided: fields.filter((f) => workflow.productInfo[f]),
        missing: fields.filter((f) => !workflow.productInfo[f]),
        queries: buildReferenceQueries(workflow.productInfo),
        uploadedReferenceCount: uploaded.length,
      };
      return workflow.context;
    },
  },
  {
    name: 'search_product_references',
    description:
      'Reads product pages with Steel and collects candidate reference photos: the seller’s links, known source pages, the brand’s site, shops and open photo libraries. A result is not permission to reuse the photo.',
    input: workflowInput,
    output: z.object({ queriesRun: z.array(z.string()), references: z.array(shapes.referenceSummary), research: shapes.researchSummary }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler(_args, run, signal) {
      const { workflow, services } = run;
      const product = workflow.productId && (await services.studioStore.getProduct(workflow.productId));
      const savedUrls = [...new Set((product?.images || []).map((img) => img.rights?.sourceUrl || img.sourceUrl).filter((u) => /^https?:/i.test(u || '')))];
      const { references, queries, research } = await services.referenceResearch.discover({
        info: workflow.productInfo,
        referenceUrls: workflow.referenceUrls || [],
        savedUrls,
        searchWeb: workflow.settings.findReferences,
        productId: workflow.productId,
        network: services.network,
        signal,
      });
      workflow.usedSources = listUsedSources(workflow);
      workflow.references = references;
      workflow.searchDataPurged = false;
      // Totals of the whole workflow: a new version may search again.
      const before = workflow.research;
      workflow.research = {
        ...research,
        scrapes: research.scrapes + (before?.scrapes || 0),
        sessions: research.sessions + (before?.sessions || 0),
        sessionsReleased: research.sessionsReleased + (before?.sessionsReleased || 0),
        rejectedImages: [],
      };
      return { queriesRun: queries, references: references.map(summarizeReference), research: workflow.research };
    },
  },
  {
    name: 'rank_reference_images',
    description: 'Checks that each photo opens and is large enough, removes duplicates, scores the rest on product match, source, size and likeness, and keeps the best few.',
    input: workflowInput,
    output: z.object({ duplicatesRemoved: z.number(), references: z.array(shapes.referenceSummary) }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler(_args, run, signal) {
      const { workflow, services } = run;
      const { buffers } = await loadReferenceBuffers({
        store: services.studioStore,
        mediaStorage: services.mediaStorage,
        sessionId: workflow.sessionId,
      });
      const uploadedHashes = (
        await Promise.all(buffers.map((b) => differenceHash(b.buffer).catch(() => null)))
      ).filter(Boolean);
      const ranked = await rankReferences(workflow.references, workflow.productInfo, {
        ...services.network,
        signal,
        uploadedHashes,
      });
      workflow.references = ranked.references;
      if (workflow.research) workflow.research.rejectedImages = ranked.rejected.map(({ domain, reason }) => ({ domain, reason }));
      return { duplicatesRemoved: ranked.duplicatesRemoved, references: ranked.references.map(summarizeReference) };
    },
  },
  {
    name: 'analyze_reference_image',
    description: 'Describes the product and, separately, the photography in the usable reference photos.',
    input: workflowInput,
    output: z.object({ analysis: shapes.referenceAnalysis.nullable(), referenceIds: z.array(z.string()) }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler(_args, run, signal) {
      const images = await getReferenceImages(run, signal);
      if (images.length === 0) return { analysis: null, referenceIds: [] };
      const requestId = `${run.workflow.id}:analysis`;
      const analysis = await withProviderCancel(run, requestId, signal, () =>
        run.services.geminiService.analyzeReferences({
          referenceBuffers: images,
          productInfo: run.workflow.productInfo,
          requestId,
        })
      );
      run.workflow.referenceAnalysis = analysis;
      return { analysis, referenceIds: images.map((i) => i.id) };
    },
  },
  {
    name: 'construct_generation_prompt',
    description: 'Builds the image prompt from the seller’s words, the product details and the reference analysis.',
    input: workflowInput,
    output: z.object({ prompt: z.string(), editedByUser: z.boolean() }),
    annotations: readOnly,
    async handler(_args, run) {
      const { workflow } = run;
      if (!workflow.prompt?.editedByUser) {
        workflow.prompt = { text: buildPrompt(workflow), editedByUser: false };
      }
      return { prompt: workflow.prompt.text, editedByUser: workflow.prompt.editedByUser };
    },
  },
  {
    name: 'generate_product_images',
    description:
      'Generates one planned view with the configured image model and stores it, waiting for approval. With `correction`, makes it again with the faults that validation found put right.',
    input: {
      ...workflowInput,
      planIndex: z.number().int().min(0).max(11).describe('Position of the view in the workflow plan.'),
      correction: shapes.correctionRequest.optional().describe('Faults from validate_generated_images to put right.'),
    },
    output: z.object({ imageIds: z.array(z.string()), model: z.string() }),
    annotations: creates,
    async handler({ planIndex, correction }, run, signal) {
      const { workflow, services } = run;
      const item = workflow.plan[planIndex];
      if (!item) throw new HttpError(400, 'That view is not in the workflow plan.', { code: 'INVALID_PLAN_INDEX' });
      const references = await getReferenceImages(run, signal);
      const faulty = correction ? findOutput(run, correction.imageId) : null;
      if (faulty && (faulty.version !== workflow.version || faulty.planIndex !== planIndex)) {
        throw new HttpError(400, 'That image was not made for this view.', { code: 'IMAGE_NOT_FOUND' });
      }
      // Edit the faulty image, or start again from the plan when it shows the wrong thing.
      const parentImageId = (faulty && !correction.startFresh ? faulty.imageId : item.parentImageId) || null;
      const parent = parentImageId ? await readOutput(run, findOutput(run, parentImageId).imageId) : null;
      const prompt = item.instruction || workflow.prompt.text;
      const requestId = `${workflow.id}:${workflow.version}:${planIndex}`;
      const ids = new Set(references.map((r) => r.id));
      const external = workflow.references.filter((r) => ids.has(r.id));
      const externalReferenceIds = external.map((r) => r.id);
      const parentSources = parentImageId ? findOutput(run, parentImageId) : null;
      // A new version keeps the rights and credits of every photo behind it.
      const rights = mergeRights([
        ...references.filter((r) => !externalReferenceIds.includes(r.id)).map(rightsFromUpload),
        ...external.map(rightsFromReference),
        parentSources && rightsOfOutput(workflow, parentSources),
      ]);
      const result = await recordCall(run, { planIndex, viewType: item.viewType, references: references.length }, () =>
        withProviderCancel(run, requestId, signal, () => generateStudioView({
          store: services.studioStore,
          mediaStorage: services.mediaStorage,
          geminiService: services.geminiService,
          session: { id: workflow.sessionId, productId: workflow.productId },
          productInfo: workflow.productInfo,
          prompt: faulty ? buildCorrectionPrompt({ prompt, ...correction }) : prompt,
          viewType: item.viewType,
          aspectRatio: workflow.settings.aspectRatio,
          referenceBuffers: references,
          referencePaths: references.map((r) => r.storagePath),
          rights,
          previousGenerated: parent,
          parentImageId,
          outputIndex: planIndex,
          totalOutputs: workflow.plan.length,
          requestId,
          review: false, // Validation runs on the final image, after enhancement.
        }))
      );
      workflow.references.forEach((ref) => {
        if (ids.has(ref.id)) ref.usedInGeneration = true;
      });
      for (const image of result.images) {
        addOutput(run, image, {
          kind: item.parentImageId ? 'edited' : 'generated',
          planIndex,
          rights,
          ...(faulty && {
            correctionOf: faulty.correctionOf || faulty.imageId,
            corrections: correction.corrections,
          }),
          // An edit inherits the sources of the image it started from.
          externalReferenceIds: [...new Set([...externalReferenceIds, ...(parentSources?.externalReferenceIds || [])])],
          uploadedReferenceIds: [
            ...new Set([
              ...references.filter((r) => !externalReferenceIds.includes(r.id)).map((r) => r.id),
              ...(parentSources?.uploadedReferenceIds || []),
            ]),
          ],
        });
      }
      return { imageIds: result.images.map((i) => i.id), model: result.model };
    },
  },
  {
    name: 'enhance_product_images',
    description: 'Adjusts light, contrast, size and padding within narrow limits. It never redraws the product, and the original stays saved.',
    input: imageInput,
    output: z.object({ imageId: z.string().nullable(), changes: z.array(z.string()), notes: z.array(z.string()) }),
    annotations: creates,
    async handler({ imageId }, run, signal) {
      const { workflow, services } = run;
      const source = findOutput(run, imageId);
      const image = await readOutput(run, imageId);
      const advice = await services.analyzeImage({
        dataUrl: dataUrl(await previewJpeg(image.buffer)),
        fileName: `${source.viewType}.jpg`,
        goal: 'Prepare this product photo for an online store without changing the product.',
        productContext: `${workflow.productInfo.name}. ${workflow.productInfo.category}`,
      });
      signal?.throwIfAborted();
      if (advice.suggestedAltText) source.altText = advice.suggestedAltText;
      const enhanced = await enhanceImage(image.buffer, {
        ...advice.recommendedAdjustments,
        padToSquareWhite: advice.recommendedAdjustments.padToSquareWhite && workflow.settings.aspectRatio === '1:1',
      });
      if (!enhanced) return { imageId: null, changes: [], notes: advice.warnings };
      const rights = rightsOfOutput(workflow, source);
      const saved = await storeStudioImage({
        store: services.studioStore,
        mediaStorage: services.mediaStorage,
        buffer: enhanced.buffer,
        mimeType: enhanced.mimeType,
        record: {
          sessionId: workflow.sessionId,
          productId: workflow.productId,
          referencePaths: image.record.referencePaths,
          rights,
          prompt: image.record.prompt,
          modelUsed: image.record.modelUsed,
          viewType: image.record.viewType,
          parentImageId: imageId,
        },
      });
      // Storage may have compacted the file; then checks must read what was really stored.
      if (saved.mimeType === enhanced.mimeType) {
        run.cache.outputs.set(saved.id, { record: saved, buffer: enhanced.buffer, mimeType: enhanced.mimeType });
      }
      addOutput(run, saved, {
        kind: 'enhanced',
        planIndex: source.planIndex,
        altText: source.altText,
        changes: enhanced.changes,
        rights,
        externalReferenceIds: source.externalReferenceIds,
        uploadedReferenceIds: source.uploadedReferenceIds,
      });
      return { imageId: saved.id, changes: enhanced.changes, notes: advice.warnings };
    },
  },
  {
    name: 'validate_generated_images',
    description: 'Checks product identity, attributes, visual defects, reference photos and image quality, and returns corrections for generate_product_images.',
    input: imageInput,
    output: z.object({ imageId: z.string(), validation: shapes.validation }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler({ imageId }, run, signal) {
      const { workflow, services } = run;
      const output = findOutput(run, imageId);
      const image = await readOutput(run, imageId);
      const validation = await validateProductImage({
        image,
        loadReferences: () => getReferenceImages(run, signal),
        geminiService: services.geminiService,
        productInfo: workflow.productInfo,
        viewType: output.viewType,
        aspectRatio: workflow.settings.aspectRatio,
        padded: output.changes.includes('Padded to a square on white'),
        // A change the seller asked for is not a mismatch.
        requestedLook:
          workflow.plan[output.planIndex]?.instruction ||
          (workflow.prompt?.editedByUser ? workflow.prompt.text : workflow.instructions),
      });
      signal?.throwIfAborted();
      output.validation = validation;
      return { imageId, validation: output.validation };
    },
  },
  {
    name: 'generate_listing_copy',
    description: 'Writes the draft title, description, tags and SEO text from the seller’s details only.',
    input: workflowInput,
    output: z.object({ title: z.string(), model: z.string(), toConfirm: z.array(z.string()) }),
    annotations: { ...readOnly, openWorldHint: true },
    async handler(_args, run, signal) {
      const { workflow, services } = run;
      const info = workflow.productInfo;
      const copy = workflow.approvedCopy;
      const drafted = await services.generateListing({
        productNameInput: info.name,
        sellerNotes: [
          info.description,
          info.colour && `Colour: ${copy?.colours.join(', ') || info.colour}.`,
          copy?.sizes.length && `Sizes: ${copy.sizes.join(', ')}.`,
          info.variant && `Variant: ${info.variant}.`,
          info.material && `Material: ${info.material}.`,
          info.dimensions && `Dimensions: ${info.dimensions}.`,
          info.specifications,
        ]
          .filter(Boolean)
          .join(' '),
        category: info.category,
        vendor: info.brand,
        sku: info.model,
        askingPrice: copy?.price || '',
        targetLanguage: workflow.settings.language,
        instructions: workflow.instructions,
      });
      signal?.throwIfAborted();
      const listing = applyApprovedCopy(drafted, copy, info);
      workflow.listing = listing;
      return { title: listing.generatedTitle, model: listing.model, toConfirm: listing.listingConfidenceNotes || [] };
    },
  },
  {
    name: 'get_generation_status',
    description: 'Returns the images made so far and which planned views are still missing.',
    input: workflowInput,
    output: z.object({
      version: z.number(),
      planned: z.number(),
      missingPlanIndexes: z.array(z.number()),
      images: z.array(
        z.object({ imageId: z.string(), kind: z.string(), viewType: z.string(), version: z.number(), validated: z.boolean() })
      ),
    }),
    annotations: readOnly,
    async handler(_args, { workflow }) {
      return {
        version: workflow.version,
        planned: workflow.plan.length,
        missingPlanIndexes: missingPlanIndexes(workflow),
        images: workflow.outputs.map((o) => ({
          imageId: o.imageId,
          kind: o.kind,
          viewType: o.viewType,
          version: o.version,
          validated: Boolean(o.validation),
        })),
      };
    },
  },
  {
    name: 'update_product_record',
    description: 'Saves approved images, and the listing text if asked, to a product. Needs the user’s approval and never publishes.',
    input: {
      ...workflowInput,
      productId: z.string().max(200).nullable().describe('Existing product, or null to create a draft.'),
      imageIds: z.array(z.string().max(120)).min(1).max(12),
      applyListing: z.boolean(),
    },
    output: z.object({ productId: z.string(), created: z.boolean(), imageIds: z.array(z.string()), published: z.boolean() }),
    annotations: { ...creates, openWorldHint: false },
    async handler({ productId, imageIds, applyListing }, run) {
      const { workflow, services, user } = run;
      const approval = workflow.approval;
      if (!approval || imageIds.some((id) => !approval.imageIds.includes(id))) {
        throw new HttpError(403, 'The user has not approved these images.', { code: 'APPROVAL_REQUIRED' });
      }
      const outputs = imageIds.map((id) => findOutput(run, id));
      const { productInfo: info, listing } = workflow;
      const copy = listing
        ? Object.fromEntries(
            [
              'generatedTitle', 'shortDescription', 'generatedDescription', 'highlights', 'generatedCategory', 'productType',
              'vendor', 'generatedTags', 'seoTitle', 'seoDescription', 'attributes', 'listingConfidenceNotes', 'translations',
            ].map((key) => [key, listing[key]])
          )
        : applyApprovedCopy(
            { generatedTitle: info.name, generatedDescription: info.description, generatedCategory: info.category || undefined, vendor: info.brand },
            workflow.approvedCopy,
            info
          );
      const variants = workflow.approvedCopy ? buildVariants(workflow.approvedCopy) : [];

      const reported = (output) => workflow.copyrightReport?.images.find((i) => i.imageId === output.imageId)?.rights;
      const rightsOf = (output) => reported(output) || rightsOfOutput(workflow, output);

      let product;
      let created = false;
      if (productId) {
        product = await services.studioStore.getProduct(productId);
        if (!product) throw new HttpError(404, 'That product no longer exists.', { code: 'PRODUCT_NOT_FOUND' });
        // Checked for all images first, so a refusal leaves a live product exactly as it was.
        assertRightsForPublishing({
          ...product,
          images: [...(product.images || []), ...outputs.map((o) => ({ id: o.imageId, name: o.title, rights: rightsOf(o) }))],
        });
        if (applyListing) product = await services.updateProduct(productId, copy);
      } else {
        const draftId = `studio-${workflow.id}`;
        // The ID comes from the workflow, so approving twice never makes a second product.
        product = await services.studioStore.getProduct(draftId);
        if (product && applyListing) product = await services.updateProduct(draftId, copy);
        created = !product;
        product ||= await services.createProduct({
          ...copy,
          id: draftId,
          productNameInput: info.name,
          sellerNotes: info.description,
          sku: info.model,
          askingPrice: workflow.approvedCopy?.price || '',
          ...(variants.length && { variants }),
          stockQty: null, // nobody gave a count
          isPublished: false,
          draftStatus: 'draft',
          approvalStatus: 'needs_review',
          suggestedPriceRange: 'Not estimated',
        });
      }
      for (const output of outputs) {
        const image = await services.studioStore.getImage(output.imageId);
        if (!image) throw new HttpError(404, 'An approved image was deleted.', { code: 'IMAGE_NOT_FOUND' });
        const sources = listUsedSources(workflow).filter((r) => output.externalReferenceIds.includes(r.id));
        const saved = await saveImageToProduct({
          store: services.studioStore,
          mediaStorage: services.mediaStorage,
          disclosureStore: services.disclosureStore,
          customDetector: services.customDetector,
          image: { ...image, fidelityReview: output.validation?.consistencyChecked ? output.validation : null },
          productId: product.id,
          user,
          galleryFields: {
            altText: output.altText,
            rights: rightsOf(output),
            provenance: {
              workflowId: workflow.id,
              kind: output.kind,
              parentImageId: output.parentImageId,
              sources: sources.map((r) => ({
                sourceUrl: r.sourceUrl,
                status: r.assessment?.status || null,
                licence: r.assessment?.licence || null,
                creditLine: r.assessment?.creditLine || null,
              })),
            },
          },
        });
        product = saved.product;
      }
      run.savedProduct = product;
      return { productId: product.id, created, imageIds, published: Boolean(product.isPublished) };
    },
  },
];

export function missingPlanIndexes(workflow) {
  const done = new Set(
    workflow.outputs.filter((o) => o.version === workflow.version && o.kind !== 'enhanced').map((o) => o.planIndex)
  );
  return workflow.plan.map((_, i) => i).filter((i) => !done.has(i));
}

export function summarizeReference(ref) {
  return {
    id: ref.id,
    provider: ref.provider,
    title: ref.title,
    sourceUrl: ref.sourceUrl,
    sourceDomain: ref.sourceDomain,
    sourceType: ref.sourceType,
    width: ref.width,
    height: ref.height,
    ...Object.fromEntries(
      ['origin', 'pageTitle', 'imageAlt', 'extractedName', 'extractedBrand', 'extractedModel', 'extractedColour', 'extractionStatus'].map((k) => [k, ref[k] ?? null])
    ),
    score: ref.score,
    scoreReasons: ref.scoreReasons,
    status: ref.assessment?.status || null,
    eligible: isReferenceEligible(ref),
    decision: ref.decision,
    usedInGeneration: ref.usedInGeneration,
  };
}
