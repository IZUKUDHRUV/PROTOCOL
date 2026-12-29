import { rowToProduct } from './db.mjs';

function mapDisclosureRow(row) {
  return {
    id: row.id,
    productId: row.product_id,
    imageId: row.image_id,
    imageVersion: row.image_version,
    imageHash: row.image_hash,
    disclosureStatus: row.disclosure_status,
    customerLabel: row.customer_label,
    description: row.description,
    evidenceSource: row.evidence_source,
    reviewStatus: row.review_status,
    sellerDeclaration: row.seller_declaration || null,
    sellerId: row.seller_id ?? null,
    sellerDeclaredAt: row.seller_declared_at || null,
    generationRecordId: row.generation_record_id || null,
    generationModel: row.generation_model || null,
    generationTimestamp: row.generation_timestamp || null,
    detectorResult: row.detector_result,
    detectorModel: row.detector_model || null,
    detectorScore: row.detector_score ?? null,
    calibrationStatus: row.calibration_status,
    detectorExplanation: row.detector_explanation || null,
    provenanceStatus: row.provenance_status,
    provenance: JSON.parse(row.provenance_json || '{}'),
    automatedDecision: JSON.parse(row.automated_decision_json || '{}'),
    adminDecision: row.admin_decision_json ? JSON.parse(row.admin_decision_json) : null,
    adminReviewReason: row.admin_review_reason || null,
    assignedAt: row.assigned_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapHistoryRow(row) {
  return {
    id: row.id,
    disclosureId: row.disclosure_id,
    productId: row.product_id,
    imageId: row.image_id,
    imageVersion: row.image_version,
    imageHash: row.image_hash,
    eventType: row.event_type,
    previousStatus: row.previous_status || null,
    newStatus: row.new_status,
    actorUserId: row.actor_user_id ?? null,
    actorRole: row.actor_role || null,
    reason: row.reason || null,
    snapshot: JSON.parse(row.snapshot_json || '{}'),
    createdAt: row.created_at,
  };
}

export function createSqliteDisclosureStore(db) {
  return {
    async listProducts({ publishedOnly = false } = {}) {
      const rows = publishedOnly
        ? db.prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY rowid DESC').all()
        : db.prepare('SELECT * FROM products ORDER BY rowid DESC').all();
      return rows.map(rowToProduct);
    },

    async getProduct(productId) {
      const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      return row ? rowToProduct(row) : null;
    },

    async updateProductImages(productId, images, updatedAt = 'Just now') {
      db.prepare('UPDATE products SET images_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(images),
        updatedAt,
        productId
      );
      return this.getProduct(productId);
    },

    async getStudioImageRecord(imageId) {
      if (!imageId) return null;
      const row = db.prepare('SELECT * FROM studio_images WHERE id = ?').get(imageId);
      if (!row) return null;
      return {
        id: row.id,
        sessionId: row.session_id,
        modelUsed: row.model_used,
        viewType: row.view_type,
        prompt: row.prompt,
        parentImageId: row.parent_image_id || null,
        referencePaths: JSON.parse(row.reference_paths_json || '[]'),
        rights: row.rights_json ? JSON.parse(row.rights_json) : null,
        createdAt: row.created_at,
      };
    },

    async listDisclosures({ productId } = {}) {
      const rows = productId
        ? db
            .prepare('SELECT * FROM image_disclosures WHERE product_id = ? ORDER BY updated_at DESC')
            .all(productId)
        : db.prepare('SELECT * FROM image_disclosures ORDER BY updated_at DESC').all();
      return rows.map(mapDisclosureRow);
    },

    async getDisclosure(productId, imageId) {
      const row = db
        .prepare('SELECT * FROM image_disclosures WHERE product_id = ? AND image_id = ?')
        .get(productId, imageId);
      return row ? mapDisclosureRow(row) : null;
    },

    async upsertDisclosure(record) {
      const existing = await this.getDisclosure(record.productId, record.imageId);
      if (existing) {
        db.prepare(
          `UPDATE image_disclosures SET
            image_version = ?,
            image_hash = ?,
            disclosure_status = ?,
            customer_label = ?,
            description = ?,
            evidence_source = ?,
            review_status = ?,
            seller_declaration = ?,
            seller_id = ?,
            seller_declared_at = ?,
            generation_record_id = ?,
            generation_model = ?,
            generation_timestamp = ?,
            detector_result = ?,
            detector_model = ?,
            detector_score = ?,
            calibration_status = ?,
            detector_explanation = ?,
            provenance_status = ?,
            provenance_json = ?,
            automated_decision_json = ?,
            admin_decision_json = ?,
            admin_review_reason = ?,
            assigned_at = ?,
            updated_at = ?
          WHERE id = ?`
        ).run(
          record.imageVersion,
          record.imageHash,
          record.disclosureStatus,
          record.customerLabel,
          record.description,
          record.evidenceSource,
          record.reviewStatus,
          record.sellerDeclaration || null,
          record.sellerId ?? null,
          record.sellerDeclaredAt || null,
          record.generationRecordId || null,
          record.generationModel || null,
          record.generationTimestamp || null,
          record.detectorResult,
          record.detectorModel || null,
          record.detectorScore ?? null,
          record.calibrationStatus,
          record.detectorExplanation || null,
          record.provenanceStatus,
          JSON.stringify(record.provenance || {}),
          JSON.stringify(record.automatedDecision || {}),
          record.adminDecision ? JSON.stringify(record.adminDecision) : null,
          record.adminReviewReason || null,
          record.assignedAt,
          record.updatedAt,
          existing.id
        );
        return this.getDisclosure(record.productId, record.imageId);
      }

      db.prepare(
        `INSERT INTO image_disclosures (
          id, product_id, image_id, image_version, image_hash, disclosure_status,
          customer_label, description, evidence_source, review_status,
          seller_declaration, seller_id, seller_declared_at,
          generation_record_id, generation_model, generation_timestamp,
          detector_result, detector_model, detector_score, calibration_status, detector_explanation,
          provenance_status, provenance_json, automated_decision_json, admin_decision_json,
          admin_review_reason, assigned_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        record.id,
        record.productId,
        record.imageId,
        record.imageVersion,
        record.imageHash,
        record.disclosureStatus,
        record.customerLabel,
        record.description,
        record.evidenceSource,
        record.reviewStatus,
        record.sellerDeclaration || null,
        record.sellerId ?? null,
        record.sellerDeclaredAt || null,
        record.generationRecordId || null,
        record.generationModel || null,
        record.generationTimestamp || null,
        record.detectorResult,
        record.detectorModel || null,
        record.detectorScore ?? null,
        record.calibrationStatus,
        record.detectorExplanation || null,
        record.provenanceStatus,
        JSON.stringify(record.provenance || {}),
        JSON.stringify(record.automatedDecision || {}),
        record.adminDecision ? JSON.stringify(record.adminDecision) : null,
        record.adminReviewReason || null,
        record.assignedAt,
        record.createdAt,
        record.updatedAt
      );
      return this.getDisclosure(record.productId, record.imageId);
    },

    async addDisclosureHistory(entry) {
      db.prepare(
        `INSERT INTO image_disclosure_history (
          id, disclosure_id, product_id, image_id, image_version, image_hash,
          event_type, previous_status, new_status, actor_user_id, actor_role,
          reason, snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entry.id,
        entry.disclosureId,
        entry.productId,
        entry.imageId,
        entry.imageVersion,
        entry.imageHash,
        entry.eventType,
        entry.previousStatus || null,
        entry.newStatus,
        entry.actorUserId ?? null,
        entry.actorRole || null,
        entry.reason || null,
        JSON.stringify(entry.snapshot || {}),
        entry.createdAt
      );
      return entry;
    },

    async listDisclosureHistory(productId, imageId) {
      const rows = db
        .prepare(
          'SELECT * FROM image_disclosure_history WHERE product_id = ? AND image_id = ? ORDER BY created_at DESC'
        )
        .all(productId, imageId);
      return rows.map(mapHistoryRow);
    },

    async deleteDisclosuresByImageIds(imageIds = []) {
      const ids = imageIds.filter(Boolean);
      if (ids.length === 0) return 0;
      const placeholders = ids.map(() => '?').join(', ');
      db.prepare(`DELETE FROM image_disclosure_history WHERE image_id IN (${placeholders})`).run(...ids);
      const info = db.prepare(`DELETE FROM image_disclosures WHERE image_id IN (${placeholders})`).run(...ids);
      return Number(info?.changes || 0);
    },
  };
}

export function createStateDisclosureStore(state, persistFn) {
  if (!Array.isArray(state.disclosures)) state.disclosures = [];
  if (!Array.isArray(state.disclosureHistory)) state.disclosureHistory = [];

  return {
    async listProducts({ publishedOnly = false } = {}) {
      const list = [...state.products].reverse();
      return publishedOnly ? list.filter((p) => Boolean(p.isPublished)) : list;
    },

    async getProduct(productId) {
      return state.products.find((p) => p.id === productId) || null;
    },

    async updateProductImages(productId, images, updatedAt = 'Just now') {
      const prod = state.products.find((p) => p.id === productId);
      if (!prod) return null;
      prod.images = images;
      prod.updatedAt = updatedAt;
      await persistFn();
      return prod;
    },

    async getStudioImageRecord(imageId) {
      if (!imageId || !state.studio?.images) return null;
      return state.studio.images.find((i) => i.id === imageId) || null;
    },

    async listDisclosures({ productId } = {}) {
      const items = productId
        ? state.disclosures.filter((d) => d.productId === productId)
        : state.disclosures;
      return [...items].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    },

    async getDisclosure(productId, imageId) {
      return (
        state.disclosures.find((d) => d.productId === productId && d.imageId === imageId) || null
      );
    },

    async upsertDisclosure(record) {
      const idx = state.disclosures.findIndex(
        (d) => d.productId === record.productId && d.imageId === record.imageId
      );
      if (idx >= 0) {
        state.disclosures[idx] = { ...record, id: state.disclosures[idx].id };
      } else {
        state.disclosures.push(record);
      }
      await persistFn();
      return this.getDisclosure(record.productId, record.imageId);
    },

    async addDisclosureHistory(entry) {
      state.disclosureHistory.push(entry);
      await persistFn();
      return entry;
    },

    async listDisclosureHistory(productId, imageId) {
      return state.disclosureHistory
        .filter((h) => h.productId === productId && h.imageId === imageId)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },

    async deleteDisclosuresByImageIds(imageIds = []) {
      const set = new Set(imageIds.filter(Boolean));
      if (set.size === 0) return 0;
      const before = state.disclosures.length;
      state.disclosures = state.disclosures.filter((d) => !set.has(d.imageId));
      state.disclosureHistory = state.disclosureHistory.filter((h) => !set.has(h.imageId));
      await persistFn();
      return before - state.disclosures.length;
    },
  };
}
