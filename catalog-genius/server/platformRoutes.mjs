import crypto from 'node:crypto';
import {
  appendActivityHistory,
  appendIntegrationLog,
  assessPhysicalProductAuthenticity,
  ensurePlatformState,
  evaluateImageQuality,
  matchCatalogProducts,
} from './platformEngine.mjs';
import { integrationView, testIntegration } from './services/integrations.mjs';
import { referenceResearch } from './services/steelReferences.mjs';
import { retryBulkRow, runBulkCreateJob } from './services/bulkCreate.mjs';
import { discoverProductReferences, planOrchestrationSteps } from './orchestrator.mjs';

/** The list says only that a version can be restored. The version itself can be large. */
const listActivity = (platform) => platform.activityHistory.map(({ snapshot, ...entry }) => ({ ...entry, ...(snapshot && { snapshot: true }) }));

export async function handlePlatformAdminRoute({
  method,
  pathName,
  req,
  res,
  user,
  readBody,
  sendJson,
  state,
  saveState,
  listAllProducts,
  createOrUpdateProduct,
  updateProduct,
  restoreProductSnapshot,
}) {
  const isPlatformPath =
    pathName === '/api/admin/products/smart-match' ||
    pathName.startsWith('/api/admin/mcp/integrations') ||
    pathName === '/api/admin/mcp/logs' ||
    pathName.startsWith('/api/admin/brand-assets') ||
    pathName.startsWith('/api/admin/bulk-jobs') ||
    pathName === '/api/admin/billing' ||
    pathName === '/api/admin/plans' ||
    pathName === '/api/admin/credits/allocate' ||
    pathName === '/api/admin/references/discover' ||
    pathName === '/api/admin/orchestrate' ||
    pathName === '/api/admin/quality-check' ||
    pathName === '/api/admin/product-authenticity/assess' ||
    pathName.startsWith('/api/admin/activity');

  if (!isPlatformPath) return false;

  if (!user || user.role !== 'admin') {
    sendJson(res, user ? 403 : 401, { error: 'Admin authentication required.' });
    return true;
  }

  const platform = ensurePlatformState(state);
  const bulkServices = { platform, listProducts: listAllProducts, createProduct: createOrUpdateProduct, updateProduct, user };

  // 1. Smart Product Identification
  if (method === 'POST' && pathName === '/api/admin/products/smart-match') {
    const body = await readBody(req);
    const products = await listAllProducts();
    const result = matchCatalogProducts(products, body || {});
    appendIntegrationLog(platform, {
      integrationId: 'smart_matcher',
      action: 'smart_match',
      status: result.matches.length > 0 ? 'matched' : 'no_match',
      detail: `Found ${result.matches.length} candidate(s)`,
    });
    await saveState(state);
    sendJson(res, 200, result);
    return true;
  }

  // 2. MCP Integration Dashboard
  if (method === 'GET' && pathName === '/api/admin/mcp/integrations') {
    sendJson(res, 200, {
      integrations: platform.mcpIntegrations.map(integrationView),
      logs: platform.integrationLogs.slice(0, 40),
    });
    return true;
  }

  const mcpToggleMatch = /^\/api\/admin\/mcp\/integrations\/([^/]+)$/.exec(pathName);
  if (method === 'PATCH' && mcpToggleMatch) {
    const id = decodeURIComponent(mcpToggleMatch[1]);
    const body = await readBody(req);
    const item = platform.mcpIntegrations.find((x) => x.id === id);
    if (!item) {
      sendJson(res, 404, { error: 'Integration not found.' });
      return true;
    }
    item.enabled = Boolean(body?.enabled);
    item.lastSyncAt = new Date().toISOString();
    appendIntegrationLog(platform, {
      integrationId: id,
      action: item.enabled ? 'enabled' : 'disabled',
      status: 'ok',
      detail: `${item.name} ${item.enabled ? 'enabled' : 'disabled'} by ${user.username}`,
    });
    await saveState(state);
    sendJson(res, 200, { integration: integrationView(item), logs: platform.integrationLogs.slice(0, 40) });
    return true;
  }

  const testMatch = /^\/api\/admin\/mcp\/integrations\/([^/]+)\/test$/.exec(pathName);
  if (method === 'POST' && testMatch) {
    const item = platform.mcpIntegrations.find((x) => x.id === decodeURIComponent(testMatch[1]));
    if (!item) {
      sendJson(res, 404, { error: 'Integration not found.' });
      return true;
    }
    item.lastTest = await testIntegration(item.id);
    appendIntegrationLog(platform, { integrationId: item.id, action: 'test', status: item.lastTest.ok ? 'ok' : 'error', detail: item.lastTest.message });
    await saveState(state);
    sendJson(res, 200, { integration: integrationView(item), logs: platform.integrationLogs.slice(0, 40) });
    return true;
  }

  // 3. Brand Asset Library
  if (method === 'GET' && pathName === '/api/admin/brand-assets') {
    sendJson(res, 200, { assets: platform.brandAssets });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/brand-assets') {
    const body = await readBody(req, 6 * 1024 * 1024);
    const name = String(body?.name || '').trim();
    const type = String(body?.type || 'logo').trim();
    const value = String(body?.value || '').trim();
    if (!name || !value) {
      sendJson(res, 400, { error: 'Asset name and value/image are required.' });
      return true;
    }
    const asset = {
      id: `brand-${crypto.randomBytes(4).toString('hex')}`,
      type,
      name: name.slice(0, 100),
      value,
      notes: String(body?.notes || '').slice(0, 300),
      createdAt: new Date().toISOString(),
    };
    platform.brandAssets.unshift(asset);
    appendActivityHistory(platform, {
      action: 'brand_asset_added',
      summary: `Added brand asset "${asset.name}" (${asset.type})`,
    });
    await saveState(state);
    sendJson(res, 201, { asset, assets: platform.brandAssets });
    return true;
  }

  const assetDelMatch = /^\/api\/admin\/brand-assets\/([^/]+)$/.exec(pathName);
  if (method === 'DELETE' && assetDelMatch) {
    const id = decodeURIComponent(assetDelMatch[1]);
    platform.brandAssets = platform.brandAssets.filter((a) => a.id !== id);
    await saveState(state);
    sendJson(res, 200, { assets: platform.brandAssets });
    return true;
  }

  // 4. Bulk Create Studio
  if (method === 'GET' && pathName === '/api/admin/bulk-jobs') {
    sendJson(res, 200, {
      jobs: platform.bulkJobs,
      remainingCredits: platform.billing.remainingCredits,
    });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/bulk-jobs') {
    const body = await readBody(req, 10 * 1024 * 1024);
    const items = Array.isArray(body?.items) ? body.items : [];
    if (items.length === 0) {
      sendJson(res, 400, { error: 'Provide at least one product row or image to process.' });
      return true;
    }
    try {
      const job = await runBulkCreateJob({
        ...bulkServices,
        items,
        styleTemplate: String(body?.styleTemplate || 'white-background'),
      });
      appendActivityHistory(platform, {
        action: 'bulk_create_job',
        summary: `Bulk Create processed ${job.succeededCount}/${job.totalCount} products (${job.creditsConsumed} credits)`,
      });
      await saveState(state);
      sendJson(res, 201, {
        job,
        jobs: platform.bulkJobs,
        remainingCredits: platform.billing.remainingCredits,
      });
    } catch (err) {
      sendJson(res, err?.statusCode || 400, {
        error: err instanceof Error ? err.message : 'Bulk Create job failed.',
        code: err?.code,
      });
    }
    return true;
  }

  const retryMatch = /^\/api\/admin\/bulk-jobs\/([\w-]+)\/rows\/(\d+)\/retry$/.exec(pathName);
  if (method === 'POST' && retryMatch) {
    const body = await readBody(req, 10 * 1024 * 1024);
    const { job, item } = await retryBulkRow({
      ...bulkServices,
      jobId: retryMatch[1],
      index: Number(retryMatch[2]),
      changes: body?.row,
    });
    await saveState(state);
    sendJson(res, 200, { job, item, remainingCredits: platform.billing.remainingCredits });
    return true;
  }

  // 5. Pricing, Plans & Credits
  if (method === 'GET' && pathName === '/api/admin/billing') {
    sendJson(res, 200, {
      plans: platform.plans,
      billing: platform.billing,
    });
    return true;
  }

  if (method === 'PUT' && pathName === '/api/admin/plans') {
    const body = await readBody(req);
    const nextPlans = Array.isArray(body?.plans) ? body.plans : null;
    if (!nextPlans || nextPlans.length === 0) {
      sendJson(res, 400, { error: 'plans array is required.' });
      return true;
    }
    platform.plans = nextPlans.map((p) => ({
      ...p,
      monthlyPriceInr: Math.max(0, Number(p.monthlyPriceInr) || 0),
      yearlyPriceInr: Math.max(0, Number(p.yearlyPriceInr) || 0),
      monthlyCredits: Math.max(0, Number(p.monthlyCredits) || 0),
    }));
    if (body?.activePlanId) {
      platform.billing.activePlanId = String(body.activePlanId);
    }
    if (body?.billingCycle === 'monthly' || body?.billingCycle === 'yearly') {
      platform.billing.billingCycle = body.billingCycle;
    }
    appendActivityHistory(platform, {
      action: 'plans_updated',
      summary: `Updated configurable subscription plans (active: ${platform.billing.activePlanId})`,
    });
    await saveState(state);
    sendJson(res, 200, { plans: platform.plans, billing: platform.billing });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/credits/allocate') {
    const body = await readBody(req);
    const credits = Math.min(50000, Math.max(1, Math.floor(Number(body?.credits) || 0)));
    if (!credits) {
      sendJson(res, 400, { error: 'Positive credit amount required.' });
      return true;
    }
    platform.billing.remainingCredits += credits;
    platform.billing.creditHistory.unshift({
      id: `cred-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      delta: credits,
      reason: String(body?.reason || 'Admin credit top-up (demo allocation)'),
    });
    await saveState(state);
    sendJson(res, 200, { billing: platform.billing });
    return true;
  }

  // 6. Activity History & Restore
  if (method === 'GET' && pathName === '/api/admin/activity') {
    sendJson(res, 200, { activity: listActivity(platform) });
    return true;
  }

  const restoreMatch = /^\/api\/admin\/activity\/([^/]+)\/restore$/.exec(pathName);
  if (method === 'POST' && restoreMatch) {
    const id = decodeURIComponent(restoreMatch[1]);
    const entry = platform.activityHistory.find((a) => a.id === id);
    if (!entry || !entry.snapshot) {
      sendJson(res, 404, { error: 'Restorable snapshot not found for this activity entry.' });
      return true;
    }
    const restored = await restoreProductSnapshot(entry.snapshot);
    appendActivityHistory(platform, {
      productId: restored?.id || entry.productId,
      action: 'restored_version',
      summary: `Restored earlier version from ${entry.timestamp}`,
    });
    await saveState(state);
    sendJson(res, 200, { restored, activity: listActivity(platform) });
    return true;
  }

  // 7. Automatic Product Reference Discovery
  if (method === 'POST' && pathName === '/api/admin/references/discover') {
    const body = await readBody(req);
    const productName = String(body?.productName || '').trim();
    if (!productName && !body?.sourceUrl) {
      sendJson(res, 400, { error: 'Product name or reference source URL is required.' });
      return true;
    }
    const result = await discoverProductReferences({
      productName,
      brand: String(body?.brand || ''),
      model: String(body?.model || ''),
      category: String(body?.category || ''),
      specs: String(body?.specs || ''),
      sourceUrl: String(body?.sourceUrl || ''),
      research: referenceResearch,
    });
    appendIntegrationLog(platform, {
      integrationId: 'reference_discovery',
      action: result.provider,
      status: result.awaitingCredentials ? 'awaiting_credentials' : result.error ? 'error' : 'ok',
      detail: `Discovered ${result.references.length} reference(s) for "${productName || body?.sourceUrl}"`,
    });
    await saveState(state);
    sendJson(res, 200, result);
    return true;
  }

  // 8. AI Orchestrator Plan & Single-Prompt Batch Execution
  if (method === 'POST' && pathName === '/api/admin/orchestrate') {
    const body = await readBody(req, 10 * 1024 * 1024);
    const instruction = String(body?.instruction || '').trim();
    const items = Array.isArray(body?.items) ? body.items : [];
    const steps = planOrchestrationSteps(instruction);
    if (items.length === 0) {
      sendJson(res, 200, { instruction, steps, executed: false });
      return true;
    }
    try {
      const job = await runBulkCreateJob({
        ...bulkServices,
        items,
        styleTemplate: String(body?.styleTemplate || 'white-background'),
      });
      appendActivityHistory(platform, {
        action: 'ai_orchestrator_batch',
        summary: `Orchestrated "${instruction.slice(0, 60)}" across ${job.totalCount} items`,
      });
      await saveState(state);
      sendJson(res, 201, {
        instruction,
        steps,
        executed: true,
        job,
        remainingCredits: platform.billing.remainingCredits,
      });
    } catch (err) {
      sendJson(res, err?.statusCode || 400, {
        error: err instanceof Error ? err.message : 'Orchestration failed.',
        code: err?.code,
      });
    }
    return true;
  }

  // 9. Image Quality & Physical Product Authenticity Separation
  if (method === 'POST' && pathName === '/api/admin/quality-check') {
    const body = await readBody(req);
    sendJson(res, 200, evaluateImageQuality(body || {}));
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/product-authenticity/assess') {
    const body = await readBody(req);
    sendJson(res, 200, assessPhysicalProductAuthenticity(body || {}));
    return true;
  }

  return false;
}
