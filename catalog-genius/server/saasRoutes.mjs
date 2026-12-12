import crypto from 'node:crypto';
import { generateStructuredListingWithAI } from './aiListingService.mjs';
import { parseCsvRows, runBatchCatalogJob } from './batchService.mjs';
import { syncProductDisclosures } from './disclosureRoutes.mjs';
import { runVisualForensicsAnalysis } from './forensicsEngine.mjs';
import {
  exportProductsToWooCommerce,
  importShopifyProducts,
  sanitizeIntegrationForClient,
  testShopifyConnection,
  testWooCommerceConnection,
} from './integrationsService.mjs';
import { exportProductsToShopify } from './shopifyExport.mjs';
import { checkStudioRateLimit, sanitizeUntrustedText } from './studioSecurity.mjs';

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

export async function handleSaasRoute({
  method,
  pathName,
  req,
  res,
  user,
  readBody,
  saasStore,
  studioStore,
  mediaStorage,
  disclosureStore,
  customDetector,
}) {
  if (!pathName.startsWith('/api/admin/')) {
    return false;
  }

  // Only match Catalog Genius 2.0 /api/admin/* endpoints owned by SaaS router
  const isOwned =
    pathName === '/api/admin/activity' ||
    pathName === '/api/admin/settings' ||
    pathName === '/api/admin/generate-listing' ||
    pathName === '/api/admin/products/bulk-delete' ||
    /^\/api\/admin\/products\/[^/]+\/duplicate$/.test(pathName) ||
    pathName.startsWith('/api/admin/forensics') ||
    pathName.startsWith('/api/admin/integrations') ||
    pathName.startsWith('/api/admin/batches');

  if (!isOwned) return false;

  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return true;
  }
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin privileges required.' });
    return true;
  }

  // ---- ACTIVITY LOGS ----
  if (method === 'GET' && pathName === '/api/admin/activity') {
    const activities = await saasStore.listActivity(80);
    sendJson(res, 200, { activities });
    return true;
  }

  // ---- STORE SETTINGS ----
  if (method === 'GET' && pathName === '/api/admin/settings') {
    const settings = await saasStore.getSettings();
    sendJson(res, 200, {
      settings,
      credentials: {
        geminiConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
        dashscopeConfigured: Boolean(String(process.env.DASHSCOPE_API_KEY || '').trim()),
        stockSearchConfigured: Boolean(String(process.env.STOCK_MATCH_API_URL || '').trim()),
      },
    });
    return true;
  }

  if (method === 'PUT' && pathName === '/api/admin/settings') {
    const body = await readBody(req);
    const settings = await saasStore.saveSettings(body);
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'settings_updated',
      entityType: 'settings',
      summary: 'Updated merchant workspace preferences and default export/image settings.',
    });
    sendJson(res, 200, { settings });
    return true;
  }

  // ---- AI LISTING GENERATION & MULTILINGUAL ----
  if (method === 'POST' && pathName === '/api/admin/generate-listing') {
    const rate = checkStudioRateLimit(user.id, 'generate_listing');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return true;
    }
    const body = await readBody(req);
    try {
      const listing = await generateStructuredListingWithAI(body);
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'listing_generated',
        entityType: 'product',
        summary: `Generated ${listing.marketplace} listing (${listing.language}) for "${sanitizeUntrustedText(body.productName, 60)}"`,
      });
      sendJson(res, 200, { listing });
    } catch (err) {
      const status = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 500;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Generation failed.' });
    }
    return true;
  }

  // ---- BULK DELETE & DUPLICATE ----
  if (method === 'POST' && pathName === '/api/admin/products/bulk-delete') {
    const body = await readBody(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
    if (ids.length === 0) {
      sendJson(res, 400, { error: 'Provide at least one product ID to delete.' });
      return true;
    }
    const deletedCount = await saasStore.deleteProductsByIds(ids);
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'products_bulk_deleted',
      entityType: 'product',
      summary: `Bulk deleted ${deletedCount} catalog product(s).`,
    });
    sendJson(res, 200, { deletedCount });
    return true;
  }

  const dupMatch = /^\/api\/admin\/products\/([^/]+)\/duplicate$/.exec(pathName);
  if (dupMatch && method === 'POST') {
    const sourceId = decodeURIComponent(dupMatch[1]);
    const source = await saasStore.getProduct(sourceId);
    if (!source) {
      sendJson(res, 404, { error: 'Source product not found.' });
      return true;
    }
    const clone = {
      ...source,
      id: `product-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      productNameInput: `${source.productNameInput} (Copy)`,
      generatedTitle: `${source.generatedTitle} (Copy)`,
      sku: source.sku ? `${source.sku}-COPY` : undefined,
      isPublished: false,
      draftStatus: 'draft',
      updatedAt: 'Just now',
    };
    const saved = await saasStore.insertProduct(clone);
    const [hydrated] = await syncProductDisclosures({
      store: disclosureStore,
      products: [saved],
      actorUser: user,
      customDetector,
      mediaStorage,
    });
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'product_duplicated',
      entityType: 'product',
      entityId: hydrated.id,
      summary: `Duplicated "${source.generatedTitle}" into draft.`,
    });
    sendJson(res, 201, { product: hydrated });
    return true;
  }

  // ---- VISUAL AUTHENTICITY & FORENSICS ENGINE ----
  if (method === 'GET' && pathName === '/api/admin/forensics/reports') {
    const reports = await saasStore.listAuthenticityReports();
    sendJson(res, 200, { reports });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/forensics/analyze') {
    const rate = checkStudioRateLimit(user.id, 'forensics_analyze');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return true;
    }
    const body = await readBody(req, 20 * 1024 * 1024);
    let buffer = null;
    let mimeType = body.mimeType || '';
    const imageUrl = String(body.imageUrl || '').trim();

    if (imageUrl.startsWith('/api/studio/media/') && studioStore && mediaStorage) {
      const mediaId = decodeURIComponent(imageUrl.slice('/api/studio/media/'.length));
      const rec = await studioStore.findMediaRecordById(mediaId);
      if (rec) {
        const fileData = await mediaStorage.readImage({
          mediaId: rec.mediaId,
          storagePath: rec.storagePath,
          mimeType: rec.mimeType,
        });
        if (fileData?.buffer) {
          buffer = fileData.buffer;
          mimeType = rec.mimeType;
        }
      }
    }

    const existingReports = await saasStore.listAuthenticityReports();
    try {
      const report = await runVisualForensicsAnalysis({
        dataUrl: body.dataUrl,
        buffer,
        mimeType,
        imageUrl,
        fileName: body.fileName || 'uploaded-image.png',
        existingReports,
      });
      const fullReport = {
        ...report,
        productId: body.productId ? String(body.productId) : null,
        imageId: body.imageId ? String(body.imageId) : null,
      };
      await saasStore.saveAuthenticityReport(fullReport);
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'forensics_analyzed',
        entityType: 'image',
        entityId: fullReport.id,
        summary: `Ran authenticity forensics on "${fullReport.imageName}" -> ${fullReport.overallStatus}`,
      });
      sendJson(res, 200, { report: fullReport });
    } catch (err) {
      const status = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 400;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Forensics scan failed.' });
    }
    return true;
  }

  // ---- SHOPIFY & WOOCOMMERCE INTEGRATIONS ----
  if (method === 'GET' && pathName === '/api/admin/integrations') {
    const list = await saasStore.listIntegrations();
    const shopify = sanitizeIntegrationForClient(list.find((i) => i.provider === 'shopify'));
    const woocommerce = sanitizeIntegrationForClient(list.find((i) => i.provider === 'woocommerce'));
    sendJson(res, 200, { shopify, woocommerce });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/integrations/shopify/connect') {
    const body = await readBody(req);
    try {
      const shop = await testShopifyConnection({
        storeDomain: body.storeDomain,
        accessToken: body.accessToken,
      });
      const saved = await saasStore.upsertIntegration({
        provider: 'shopify',
        storeUrl: shop.storeUrl,
        credentials: { accessToken: String(body.accessToken).trim() },
        connected: true,
        storeName: shop.storeName,
        lastTestedAt: new Date().toISOString(),
        lastError: null,
      });
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'integration_connected',
        entityType: 'shopify',
        summary: `Connected Shopify store "${shop.storeName}" (${shop.storeUrl}).`,
      });
      sendJson(res, 200, { integration: sanitizeIntegrationForClient(saved) });
    } catch (err) {
      const status = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 400;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Shopify connection failed.' });
    }
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/integrations/shopify/import') {
    const rec = await saasStore.getIntegration('shopify');
    if (!rec?.connected || !rec.credentials?.accessToken) {
      sendJson(res, 400, { error: 'Connect a Shopify store first before importing products.' });
      return true;
    }
    try {
      const imported = await importShopifyProducts({
        storeDomain: rec.storeUrl,
        accessToken: rec.credentials.accessToken,
      });
      const savedProducts = [];
      for (const item of imported) {
        const created = await saasStore.insertProduct({
          id: `shp-${item.externalId}-${crypto.randomBytes(2).toString('hex')}`,
          productNameInput: item.title,
          sellerNotes: item.description,
          askingPrice: `₹${item.price}`,
          brand: item.brand,
          sku: item.sku,
          stockQty: item.stockQty,
          marketplace: 'shopify',
          tone: 'balanced',
          images: item.images,
          generatedTitle: item.title,
          generatedDescription: item.description,
          generatedCategory: item.category,
          generatedTags: item.tags,
          attributes: [
            ...(item.brand ? [{ id: 'imp-b', key: 'Brand', value: item.brand, source: 'user' }] : []),
            { id: 'imp-sku', key: 'SKU', value: item.sku, source: 'user' },
          ],
          authenticity: {
            status: 'Needs review',
            summary: 'Imported from Shopify; verify photo origins before marking verified.',
            confidenceNote: 'Shopify product import',
            signals: [],
            checkedAt: new Date().toISOString(),
          },
          draftStatus: item.isPublished ? 'published' : 'draft',
          isPublished: item.isPublished,
        });
        savedProducts.push(created);
      }
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'shopify_imported',
        entityType: 'shopify',
        summary: `Imported ${savedProducts.length} product(s) from Shopify (${rec.storeUrl}).`,
      });
      sendJson(res, 200, { importedCount: savedProducts.length, products: savedProducts });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : 'Shopify import failed.' });
    }
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/integrations/shopify/export') {
    const body = await readBody(req);
    const rec = await saasStore.getIntegration('shopify');
    const storeDomain = body.storeDomain || rec?.storeUrl || process.env.SHOPIFY_STORE_DOMAIN;
    const accessToken = body.accessToken || rec?.credentials?.accessToken || process.env.SHOPIFY_ADMIN_TOKEN;
    const ids = Array.isArray(body.productIds) ? body.productIds.map(String) : [];
    const allProducts = await saasStore.listProducts();
    const targetProducts =
      ids.length > 0 ? allProducts.filter((p) => ids.includes(p.id)) : allProducts;

    try {
      const result = await exportProductsToShopify({
        storeDomain,
        accessToken,
        products: targetProducts,
        publishStatus: body.publishStatus === 'active' ? 'active' : 'draft',
      });
      if (rec?.connected) {
        await saasStore.upsertIntegration({ ...rec, lastExportAt: new Date().toISOString() });
      }
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'shopify_exported',
        entityType: 'shopify',
        summary: `Exported ${result.exported.length} product(s) to Shopify (${result.errors.length} error(s)).`,
      });
      sendJson(res, 200, result);
    } catch (err) {
      const status = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 400;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'Shopify export failed.' });
    }
    return true;
  }

  if (method === 'DELETE' && pathName === '/api/admin/integrations/shopify') {
    await saasStore.deleteIntegration('shopify');
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'integration_disconnected',
      entityType: 'shopify',
      summary: 'Disconnected Shopify integration.',
    });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/integrations/woocommerce/connect') {
    const body = await readBody(req);
    try {
      const woo = await testWooCommerceConnection({
        storeUrl: body.storeUrl,
        consumerKey: body.consumerKey,
        consumerSecret: body.consumerSecret,
      });
      const saved = await saasStore.upsertIntegration({
        provider: 'woocommerce',
        storeUrl: woo.storeUrl,
        credentials: {
          consumerKey: String(body.consumerKey).trim(),
          consumerSecret: String(body.consumerSecret).trim(),
        },
        connected: true,
        storeName: woo.storeName,
        lastTestedAt: new Date().toISOString(),
        lastError: null,
      });
      await saasStore.logActivity({
        actorUserId: user.id,
        actorUsername: user.username,
        actionType: 'integration_connected',
        entityType: 'woocommerce',
        summary: `Connected WooCommerce store (${woo.storeUrl}).`,
      });
      sendJson(res, 200, { integration: sanitizeIntegrationForClient(saved) });
    } catch (err) {
      const status = err && typeof err === 'object' && 'statusCode' in err ? Number(err.statusCode) : 400;
      sendJson(res, status, { error: err instanceof Error ? err.message : 'WooCommerce connection failed.' });
    }
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/integrations/woocommerce/export') {
    const body = await readBody(req);
    const rec = await saasStore.getIntegration('woocommerce');
    if (!rec?.connected || !rec.credentials?.consumerKey || !rec.credentials?.consumerSecret) {
      sendJson(res, 400, { error: 'Connect a WooCommerce store first before exporting via REST API.' });
      return true;
    }
    const ids = Array.isArray(body.productIds) ? body.productIds.map(String) : [];
    const allProducts = await saasStore.listProducts();
    const targetProducts =
      ids.length > 0 ? allProducts.filter((p) => ids.includes(p.id)) : allProducts;
    if (targetProducts.length === 0) {
      sendJson(res, 400, { error: 'Select at least one product to export.' });
      return true;
    }
    const result = await exportProductsToWooCommerce({
      storeUrl: rec.storeUrl,
      consumerKey: rec.credentials.consumerKey,
      consumerSecret: rec.credentials.consumerSecret,
      products: targetProducts,
      publishStatus: body.publishStatus === 'publish' ? 'publish' : 'draft',
    });
    await saasStore.upsertIntegration({ ...rec, lastExportAt: new Date().toISOString() });
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'woocommerce_exported',
      entityType: 'woocommerce',
      summary: `Exported ${result.exported.length} product(s) to WooCommerce (${result.errors.length} error(s)).`,
    });
    sendJson(res, 200, result);
    return true;
  }

  if (method === 'DELETE' && pathName === '/api/admin/integrations/woocommerce') {
    await saasStore.deleteIntegration('woocommerce');
    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'integration_disconnected',
      entityType: 'woocommerce',
      summary: 'Disconnected WooCommerce integration.',
    });
    sendJson(res, 200, { ok: true });
    return true;
  }

  // ---- BATCH CATALOGUE JOBS ----
  if (method === 'GET' && pathName === '/api/admin/batches') {
    const batches = await saasStore.listBatches();
    sendJson(res, 200, { batches });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/batches') {
    const body = await readBody(req, 10 * 1024 * 1024);
    const csvText = String(body.csvText || '');
    const fileName = sanitizeUntrustedText(body.fileName || 'catalog-batch.csv', 120) || 'catalog-batch.csv';
    const rows = parseCsvRows(csvText);
    if (rows.length === 0) {
      sendJson(res, 400, { error: 'CSV must include a header row and at least 1 valid product row.' });
      return true;
    }

    const now = new Date().toISOString();
    const job = {
      id: `batch-${crypto.randomBytes(5).toString('hex')}`,
      adminUserId: user.id,
      fileName,
      status: 'processing',
      totalCount: rows.length,
      processedCount: 0,
      successCount: 0,
      failedCount: 0,
      items: rows,
      results: [],
      errors: [],
      createdAt: now,
      updatedAt: now,
    };
    await saasStore.saveBatch(job);

    const { results, errors } = await runBatchCatalogJob({
      rows,
      marketplace: String(body.marketplace || 'shopify'),
      language: String(body.language || 'en'),
    });

    const savedProducts = [];
    for (const prod of results) {
      const inserted = await saasStore.insertProduct(prod);
      savedProducts.push(inserted);
    }

    const completedJob = await saasStore.saveBatch({
      ...job,
      status: errors.length > 0 && savedProducts.length === 0 ? 'failed' : 'completed',
      processedCount: rows.length,
      successCount: savedProducts.length,
      failedCount: errors.length,
      results: savedProducts.map((p) => ({ id: p.id, title: p.generatedTitle, sku: p.sku })),
      errors,
      updatedAt: new Date().toISOString(),
    });

    await saasStore.logActivity({
      actorUserId: user.id,
      actorUsername: user.username,
      actionType: 'batch_completed',
      entityType: 'batch',
      entityId: completedJob.id,
      summary: `Batch "${fileName}": generated ${savedProducts.length}/${rows.length} listings (${errors.length} failed).`,
    });

    sendJson(res, 201, { batch: completedJob, products: savedProducts });
    return true;
  }

  return false;
}
