import crypto from 'node:crypto';
import {
  extractProductExtras,
  logActivitySql,
  parsePriceToCents,
  rowToActivity,
  rowToAuthenticityReport,
  rowToBatchJob,
  rowToProduct,
} from './db.mjs';

const DEFAULT_SETTINGS = {
  merchantName: 'Catalog Genius Store',
  defaultCurrency: 'INR',
  defaultMarketplace: 'shopify',
  defaultImageRatio: '1:1',
  defaultExportFormat: 'shopify-csv',
  defaultLanguage: 'en',
};

export function createSqliteSaasStore(db) {
  return {
    async logActivity(entry) {
      logActivitySql(db, entry);
    },

    async listActivity(limit = 60) {
      const rows = db
        .prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT ?')
        .all(Math.min(200, Math.max(1, limit)));
      return rows.map(rowToActivity);
    },

    async listIntegrations() {
      const rows = db.prepare('SELECT * FROM integrations').all();
      return rows.map((r) => ({
        provider: r.provider,
        storeUrl: r.store_url,
        credentials: JSON.parse(r.credentials_json || '{}'),
        connected: Boolean(r.connected),
        storeName: r.store_name || null,
        lastTestedAt: r.last_tested_at || null,
        lastExportAt: r.last_export_at || null,
        lastError: r.last_error || null,
        updatedAt: r.updated_at,
      }));
    },

    async getIntegration(provider) {
      const r = db.prepare('SELECT * FROM integrations WHERE provider = ?').get(provider);
      if (!r) return null;
      return {
        provider: r.provider,
        storeUrl: r.store_url,
        credentials: JSON.parse(r.credentials_json || '{}'),
        connected: Boolean(r.connected),
        storeName: r.store_name || null,
        lastTestedAt: r.last_tested_at || null,
        lastExportAt: r.last_export_at || null,
        lastError: r.last_error || null,
        updatedAt: r.updated_at,
      };
    },

    async upsertIntegration(rec) {
      db.prepare(`
        INSERT INTO integrations (provider, store_url, credentials_json, connected, store_name, last_tested_at, last_export_at, last_error, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(provider) DO UPDATE SET
          store_url = excluded.store_url,
          credentials_json = excluded.credentials_json,
          connected = excluded.connected,
          store_name = excluded.store_name,
          last_tested_at = excluded.last_tested_at,
          last_export_at = COALESCE(excluded.last_export_at, integrations.last_export_at),
          last_error = excluded.last_error,
          updated_at = excluded.updated_at
      `).run(
        rec.provider,
        rec.storeUrl || '',
        JSON.stringify(rec.credentials || {}),
        rec.connected ? 1 : 0,
        rec.storeName || null,
        rec.lastTestedAt || null,
        rec.lastExportAt || null,
        rec.lastError || null,
        rec.updatedAt || new Date().toISOString()
      );
      return this.getIntegration(rec.provider);
    },

    async deleteIntegration(provider) {
      db.prepare('DELETE FROM integrations WHERE provider = ?').run(provider);
    },

    async listProducts() {
      return db.prepare('SELECT * FROM products ORDER BY rowid DESC').all().map(rowToProduct);
    },

    async getProduct(id) {
      const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
      return row ? rowToProduct(row) : null;
    },

    async insertProduct(p) {
      const id = String(p.id || `product-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`);
      const priceCents =
        typeof p.priceCents === 'number' && p.priceCents >= 0
          ? Math.round(p.priceCents)
          : parsePriceToCents(p.askingPrice);
      const extras = extractProductExtras(p);
      db.prepare(`
        INSERT INTO products (
          id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
          marketplace, tone, images_json, generated_title, generated_description,
          generated_category, generated_tags_json, attributes_json, suggested_price_range,
          authenticity_json, extra_json, draft_status, is_published, is_edited, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        String(p.productNameInput || 'New Product'),
        String(p.sellerNotes || ''),
        String(p.askingPrice || '₹0.00'),
        priceCents,
        typeof p.stockQty === 'number' && p.stockQty >= 0 ? Math.floor(p.stockQty) : 1,
        String(p.marketplace || 'shopify'),
        String(p.tone || 'balanced'),
        JSON.stringify(Array.isArray(p.images) ? p.images : []),
        String(p.generatedTitle || 'New Product Listing'),
        String(p.generatedDescription || ''),
        String(p.generatedCategory || 'Featured Catalog'),
        JSON.stringify(Array.isArray(p.generatedTags) ? p.generatedTags : []),
        JSON.stringify(Array.isArray(p.attributes) ? p.attributes : []),
        String(p.suggestedPriceRange || '₹3,800 – ₹7,999'),
        JSON.stringify(p.authenticity || {}),
        JSON.stringify(extras),
        String(p.draftStatus || 'draft'),
        p.isPublished ? 1 : 0,
        p.isEdited ? 1 : 0,
        String(p.updatedAt || 'Just now')
      );
      return this.getProduct(id);
    },

    async deleteProductsByIds(ids) {
      let deleted = 0;
      const stmt = db.prepare('DELETE FROM products WHERE id = ?');
      for (const id of ids) {
        const res = stmt.run(String(id));
        deleted += res.changes || 0;
      }
      return deleted;
    },

    async listBatches() {
      return db
        .prepare('SELECT * FROM batch_jobs ORDER BY created_at DESC LIMIT 30')
        .all()
        .map(rowToBatchJob);
    },

    async getBatch(id) {
      const row = db.prepare('SELECT * FROM batch_jobs WHERE id = ?').get(id);
      return row ? rowToBatchJob(row) : null;
    },

    async saveBatch(job) {
      db.prepare(`
        INSERT INTO batch_jobs (
          id, admin_user_id, file_name, status, total_count, processed_count,
          success_count, failed_count, items_json, results_json, errors_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          processed_count = excluded.processed_count,
          success_count = excluded.success_count,
          failed_count = excluded.failed_count,
          results_json = excluded.results_json,
          errors_json = excluded.errors_json,
          updated_at = excluded.updated_at
      `).run(
        job.id,
        job.adminUserId,
        job.fileName,
        job.status,
        job.totalCount,
        job.processedCount,
        job.successCount,
        job.failedCount,
        JSON.stringify(job.items || []),
        JSON.stringify(job.results || []),
        JSON.stringify(job.errors || []),
        job.createdAt,
        job.updatedAt
      );
      return job;
    },

    async listAuthenticityReports() {
      return db
        .prepare('SELECT * FROM authenticity_reports ORDER BY created_at DESC LIMIT 100')
        .all()
        .map(rowToAuthenticityReport);
    },

    async saveAuthenticityReport(rep) {
      db.prepare(`
        INSERT INTO authenticity_reports (
          id, product_id, image_id, image_name, image_url, perceptual_hash,
          origin_assessment_json, stock_assessment_json, provenance_json, exif_json,
          overall_status, confidence_score, model_used, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        rep.id,
        rep.productId || null,
        rep.imageId || null,
        rep.imageName,
        rep.imageUrl || '',
        rep.perceptualHash,
        JSON.stringify(rep.originAssessment),
        JSON.stringify(rep.stockAssessment),
        JSON.stringify(rep.provenance),
        JSON.stringify(rep.exif),
        rep.overallStatus,
        rep.confidenceScore,
        rep.modelUsed || null,
        rep.createdAt
      );
      return rep;
    },

    async getSettings() {
      const row = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
      if (!row) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(row.settings_json || '{}') };
    },

    async saveSettings(next) {
      const merged = { ...DEFAULT_SETTINGS, ...(next || {}) };
      db.prepare(`
        INSERT INTO store_settings (id, settings_json, updated_at)
        VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at
      `).run(JSON.stringify(merged), new Date().toISOString());
      return merged;
    },
  };
}

export function createStateSaasStore(state, saveState) {
  const ensure = () => {
    if (!Array.isArray(state.activities)) state.activities = [];
    if (!Array.isArray(state.integrations)) state.integrations = [];
    if (!Array.isArray(state.batches)) state.batches = [];
    if (!Array.isArray(state.authenticityReports)) state.authenticityReports = [];
    if (!state.settings || typeof state.settings !== 'object') {
      state.settings = { ...DEFAULT_SETTINGS };
    }
  };
  ensure();

  return {
    async logActivity(entry) {
      ensure();
      state.activities.unshift({
        id: `act-${crypto.randomBytes(6).toString('hex')}`,
        actorUserId: entry.actorUserId || null,
        actorUsername: entry.actorUsername || 'system',
        actionType: entry.actionType || 'event',
        entityType: entry.entityType || 'system',
        entityId: entry.entityId || null,
        summary: entry.summary || '',
        metadata: entry.metadata || {},
        createdAt: new Date().toISOString(),
      });
      if (state.activities.length > 200) state.activities.length = 200;
      await saveState(state);
    },

    async listActivity(limit = 60) {
      ensure();
      return state.activities.slice(0, Math.min(200, Math.max(1, limit)));
    },

    async listIntegrations() {
      ensure();
      return [...state.integrations];
    },

    async getIntegration(provider) {
      ensure();
      return state.integrations.find((i) => i.provider === provider) || null;
    },

    async upsertIntegration(rec) {
      ensure();
      const idx = state.integrations.findIndex((i) => i.provider === rec.provider);
      const next = { ...rec, updatedAt: rec.updatedAt || new Date().toISOString() };
      if (idx === -1) state.integrations.push(next);
      else state.integrations[idx] = { ...state.integrations[idx], ...next };
      await saveState(state);
      return next;
    },

    async deleteIntegration(provider) {
      ensure();
      state.integrations = state.integrations.filter((i) => i.provider !== provider);
      await saveState(state);
    },

    async listProducts() {
      return [...state.products].reverse();
    },

    async getProduct(id) {
      return state.products.find((p) => p.id === id) || null;
    },

    async insertProduct(p) {
      const id = String(p.id || `product-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`);
      const next = {
        ...p,
        id,
        priceCents:
          typeof p.priceCents === 'number' && p.priceCents >= 0
            ? Math.round(p.priceCents)
            : parsePriceToCents(p.askingPrice),
        stockQty: typeof p.stockQty === 'number' && p.stockQty >= 0 ? Math.floor(p.stockQty) : 1,
      };
      state.products.push(next);
      await saveState(state);
      return next;
    },

    async deleteProductsByIds(ids) {
      const set = new Set(ids.map(String));
      const before = state.products.length;
      state.products = state.products.filter((p) => !set.has(p.id));
      const deleted = before - state.products.length;
      if (deleted > 0) await saveState(state);
      return deleted;
    },

    async listBatches() {
      ensure();
      return [...state.batches].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 30);
    },

    async getBatch(id) {
      ensure();
      return state.batches.find((b) => b.id === id) || null;
    },

    async saveBatch(job) {
      ensure();
      const idx = state.batches.findIndex((b) => b.id === job.id);
      if (idx === -1) state.batches.unshift(job);
      else state.batches[idx] = job;
      if (state.batches.length > 30) state.batches.length = 30;
      await saveState(state);
      return job;
    },

    async listAuthenticityReports() {
      ensure();
      return state.authenticityReports.slice(0, 100);
    },

    async saveAuthenticityReport(rep) {
      ensure();
      state.authenticityReports.unshift(rep);
      if (state.authenticityReports.length > 100) state.authenticityReports.length = 100;
      await saveState(state);
      return rep;
    },

    async getSettings() {
      ensure();
      return { ...DEFAULT_SETTINGS, ...state.settings };
    },

    async saveSettings(next) {
      ensure();
      state.settings = { ...DEFAULT_SETTINGS, ...(next || {}) };
      await saveState(state);
      return state.settings;
    },
  };
}
