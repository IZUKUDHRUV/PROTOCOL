import { rowToProduct } from './db.mjs';

function mapSessionRow(row) {
  return {
    id: row.id,
    productId: row.product_id || null,
    adminUserId: row.admin_user_id,
    productInfo: JSON.parse(row.product_info_json),
    modelUsed: row.model_used,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapReferenceRow(row) {
  return {
    id: row.id,
    sessionId: row.session_id,
    productId: row.product_id || null,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    storagePath: row.storage_path,
    publicUrl: row.public_url,
    isPrimary: Boolean(row.is_primary),
    rights: row.rights_json ? JSON.parse(row.rights_json) : null,
    createdAt: row.created_at,
  };
}

function mapImageRow(row) {
  return {
    id: row.id,
    sessionId: row.session_id,
    productId: row.product_id || null,
    referencePaths: JSON.parse(row.reference_paths_json || '[]'),
    generatedPath: row.generated_path,
    publicUrl: row.public_url,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    prompt: row.prompt,
    modelUsed: row.model_used,
    viewType: row.view_type,
    fidelityReview: row.fidelity_review_json ? JSON.parse(row.fidelity_review_json) : null,
    approvalStatus: row.approval_status,
    generationStatus: row.generation_status,
    parentImageId: row.parent_image_id || null,
    savedToProduct: Boolean(row.saved_to_product),
    rights: row.rights_json ? JSON.parse(row.rights_json) : null,
    createdAt: row.created_at,
  };
}

function mapMessageRow(row) {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    text: row.text,
    viewType: row.view_type || null,
    targetImageId: row.target_image_id || null,
    generatedImageIds: JSON.parse(row.generated_image_ids_json || '[]'),
    createdAt: row.created_at,
  };
}

function stripMediaUrlsFromImages(images, urlSet, galleryIds = new Set()) {
  if (!Array.isArray(images) || images.length === 0) return { changed: false, next: images || [] };
  const remaining = images.filter(
    (img) => img && !urlSet.has(img.url) && !galleryIds.has(img.id)
  );
  if (remaining.length === images.length) return { changed: false, next: images };
  if (remaining.length > 0 && !remaining.some((img) => img.isPrimary)) {
    remaining[0] = { ...remaining[0], isPrimary: true };
  }
  return { changed: true, next: remaining };
}

export function createSqliteStudioStore(db) {
  return {
    async getProduct(productId) {
      if (!productId) return null;
      const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      return row ? rowToProduct(row) : null;
    },

    async updateProductImages(productId, images, updatedAt = 'Just now') {
      db.prepare('UPDATE products SET images_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(images),
        updatedAt,
        productId
      );
      const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      return row ? rowToProduct(row) : null;
    },

    async isMediaUrlPublished(publicUrl) {
      const rows = db
        .prepare('SELECT images_json FROM products WHERE is_published = 1')
        .all();
      for (const r of rows) {
        const imgs = JSON.parse(r.images_json || '[]');
        if (imgs.some((img) => img && img.url === publicUrl)) {
          return true;
        }
      }
      return false;
    },

    async isMediaUrlOnProduct(publicUrl) {
      return db.prepare('SELECT images_json FROM products').all()
        .some((r) => JSON.parse(r.images_json || '[]').some((img) => img?.url === publicUrl));
    },

    async listSessions({ productId } = {}) {
      const rows = productId
        ? db
            .prepare(
              'SELECT * FROM studio_sessions WHERE product_id = ? ORDER BY updated_at DESC'
            )
            .all(productId)
        : db.prepare('SELECT * FROM studio_sessions ORDER BY updated_at DESC').all();
      return rows.map(mapSessionRow);
    },

    async getSession(sessionId) {
      const row = db.prepare('SELECT * FROM studio_sessions WHERE id = ?').get(sessionId);
      return row ? mapSessionRow(row) : null;
    },

    async createSession(session) {
      db.prepare(
        `INSERT INTO studio_sessions (
          id, product_id, admin_user_id, product_info_json, model_used, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        session.id,
        session.productId || null,
        session.adminUserId,
        JSON.stringify(session.productInfo || {}),
        session.modelUsed,
        session.status || 'idle',
        session.createdAt,
        session.updatedAt
      );
      return this.getSession(session.id);
    },

    async updateSession(sessionId, patch) {
      const existing = await this.getSession(sessionId);
      if (!existing) return null;
      const next = {
        ...existing,
        ...patch,
        productInfo: patch.productInfo !== undefined ? patch.productInfo : existing.productInfo,
        updatedAt: patch.updatedAt || new Date().toISOString(),
      };
      db.prepare(
        `UPDATE studio_sessions SET
          product_id = ?,
          product_info_json = ?,
          model_used = ?,
          status = ?,
          updated_at = ?
        WHERE id = ?`
      ).run(
        next.productId || null,
        JSON.stringify(next.productInfo || {}),
        next.modelUsed,
        next.status,
        next.updatedAt,
        sessionId
      );
      return this.getSession(sessionId);
    },

    async listReferences(sessionId) {
      const rows = db
        .prepare('SELECT * FROM studio_references WHERE session_id = ? ORDER BY created_at ASC')
        .all(sessionId);
      return rows.map(mapReferenceRow);
    },

    async getReference(refId) {
      const row = db.prepare('SELECT * FROM studio_references WHERE id = ?').get(refId);
      return row ? mapReferenceRow(row) : null;
    },

    async addReference(ref) {
      if (ref.isPrimary) {
        db.prepare('UPDATE studio_references SET is_primary = 0 WHERE session_id = ?').run(
          ref.sessionId
        );
      }
      db.prepare(
        `INSERT INTO studio_references (
          id, session_id, product_id, original_filename, mime_type, byte_size,
          storage_path, public_url, is_primary, created_at, rights_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        ref.id,
        ref.sessionId,
        ref.productId || null,
        ref.originalFilename,
        ref.mimeType,
        ref.byteSize,
        ref.storagePath,
        ref.publicUrl,
        ref.isPrimary ? 1 : 0,
        ref.createdAt,
        ref.rights ? JSON.stringify(ref.rights) : null
      );
      return this.getReference(ref.id);
    },

    async setPrimaryReference(sessionId, refId) {
      const existing = await this.getReference(refId);
      if (!existing || existing.sessionId !== sessionId) return null;
      db.prepare('UPDATE studio_references SET is_primary = 0 WHERE session_id = ?').run(sessionId);
      db.prepare('UPDATE studio_references SET is_primary = 1 WHERE id = ?').run(refId);
      return this.listReferences(sessionId);
    },

    async deleteReference(refId) {
      const existing = await this.getReference(refId);
      if (!existing) return null;
      db.prepare('DELETE FROM studio_references WHERE id = ?').run(refId);
      if (existing.isPrimary) {
        const remaining = await this.listReferences(existing.sessionId);
        if (remaining.length > 0) {
          await this.setPrimaryReference(existing.sessionId, remaining[0].id);
        }
      }
      return existing;
    },

    async listImages(sessionId) {
      const rows = db
        .prepare('SELECT * FROM studio_images WHERE session_id = ? ORDER BY created_at DESC')
        .all(sessionId);
      return rows.map(mapImageRow);
    },

    async getImage(imageId) {
      const row = db.prepare('SELECT * FROM studio_images WHERE id = ?').get(imageId);
      return row ? mapImageRow(row) : null;
    },

    async addImage(img) {
      db.prepare(
        `INSERT INTO studio_images (
          id, session_id, product_id, reference_paths_json, generated_path, public_url,
          mime_type, byte_size, prompt, model_used, view_type, fidelity_review_json,
          approval_status, generation_status, parent_image_id, saved_to_product, created_at, rights_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        img.id,
        img.sessionId,
        img.productId || null,
        JSON.stringify(img.referencePaths || []),
        img.generatedPath,
        img.publicUrl,
        img.mimeType,
        img.byteSize,
        img.prompt,
        img.modelUsed,
        img.viewType,
        img.fidelityReview ? JSON.stringify(img.fidelityReview) : null,
        img.approvalStatus || 'pending',
        img.generationStatus || 'completed',
        img.parentImageId || null,
        img.savedToProduct ? 1 : 0,
        img.createdAt,
        img.rights ? JSON.stringify(img.rights) : null
      );
      return this.getImage(img.id);
    },

    async updateImage(imageId, patch) {
      const existing = await this.getImage(imageId);
      if (!existing) return null;
      const next = {
        ...existing,
        ...patch,
      };
      db.prepare(
        `UPDATE studio_images SET
          product_id = ?,
          fidelity_review_json = ?,
          approval_status = ?,
          generation_status = ?,
          saved_to_product = ?
        WHERE id = ?`
      ).run(
        next.productId || null,
        next.fidelityReview ? JSON.stringify(next.fidelityReview) : null,
        next.approvalStatus,
        next.generationStatus,
        next.savedToProduct ? 1 : 0,
        imageId
      );
      return this.getImage(imageId);
    },

    async deleteImage(imageId) {
      const existing = await this.getImage(imageId);
      if (!existing) return null;
      db.prepare('DELETE FROM studio_images WHERE id = ?').run(imageId);
      const urlSet = new Set([existing.publicUrl]);
      const galleryIds = new Set([`studio-gallery-${existing.id}`]);
      const updatedProducts = [];
      const rows = db.prepare('SELECT * FROM products').all();
      for (const r of rows) {
        const current = JSON.parse(r.images_json || '[]');
        const { changed, next } = stripMediaUrlsFromImages(current, urlSet, galleryIds);
        if (changed) {
          updatedProducts.push(await this.updateProductImages(r.id, next, 'Just now'));
        }
      }
      return { image: existing, updatedProducts };
    },

    async deleteSession(sessionId) {
      const session = await this.getSession(sessionId);
      if (!session) return null;
      const references = await this.listReferences(sessionId);
      const images = await this.listImages(sessionId);
      db.prepare('DELETE FROM studio_messages WHERE session_id = ?').run(sessionId);
      db.prepare('DELETE FROM studio_references WHERE session_id = ?').run(sessionId);
      db.prepare('DELETE FROM studio_images WHERE session_id = ?').run(sessionId);
      db.prepare('DELETE FROM studio_sessions WHERE id = ?').run(sessionId);

      const urlSet = new Set([
        ...references.map((r) => r.publicUrl),
        ...images.map((i) => i.publicUrl),
      ]);
      const galleryIds = new Set(images.map((i) => `studio-gallery-${i.id}`));
      const updatedProducts = [];
      if (urlSet.size > 0 || galleryIds.size > 0) {
        const rows = db.prepare('SELECT * FROM products').all();
        for (const r of rows) {
          const current = JSON.parse(r.images_json || '[]');
          const { changed, next } = stripMediaUrlsFromImages(current, urlSet, galleryIds);
          if (changed) {
            updatedProducts.push(await this.updateProductImages(r.id, next, 'Just now'));
          }
        }
      }
      return { session, references, images, updatedProducts };
    },

    async listMessages(sessionId) {
      const rows = db
        .prepare('SELECT * FROM studio_messages WHERE session_id = ? ORDER BY created_at ASC')
        .all(sessionId);
      return rows.map(mapMessageRow);
    },

    async addMessage(msg) {
      db.prepare(
        `INSERT INTO studio_messages (
          id, session_id, role, text, view_type, target_image_id, generated_image_ids_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        msg.id,
        msg.sessionId,
        msg.role,
        msg.text,
        msg.viewType || null,
        msg.targetImageId || null,
        JSON.stringify(msg.generatedImageIds || []),
        msg.createdAt
      );
      const row = db.prepare('SELECT * FROM studio_messages WHERE id = ?').get(msg.id);
      return mapMessageRow(row);
    },

    async saveProductMedia(media) {
      db.prepare(
        'INSERT INTO product_media (id, mime_type, byte_size, storage_path, public_url, source_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(media.id, media.mimeType, media.byteSize, media.storagePath, media.publicUrl, media.sourceUrl, media.createdAt);
    },

    async findMediaRecordById(mediaId) {
      const ref = await this.getReference(mediaId);
      if (ref) {
        return {
          kind: 'reference',
          mediaId: ref.id,
          storagePath: ref.storagePath,
          publicUrl: ref.publicUrl,
          mimeType: ref.mimeType,
        };
      }
      const img = await this.getImage(mediaId);
      if (img) {
        return {
          kind: 'generated',
          mediaId: img.id,
          storagePath: img.generatedPath,
          publicUrl: img.publicUrl,
          mimeType: img.mimeType,
        };
      }
      const kept = db.prepare('SELECT * FROM product_media WHERE id = ?').get(mediaId);
      if (kept) {
        return { kind: 'product', mediaId, storagePath: kept.storage_path, publicUrl: kept.public_url, mimeType: kept.mime_type };
      }
      return null;
    },
  };
}

export function createStateStudioStore(state, persistFn) {
  if (!state.studio) {
    state.studio = { sessions: [], references: [], images: [], messages: [] };
  }
  const studio = state.studio;

  return {
    async getProduct(productId) {
      return state.products.find((p) => p.id === productId) || null;
    },

    async updateProductImages(productId, images, updatedAt = 'Just now') {
      const p = state.products.find((item) => item.id === productId);
      if (!p) return null;
      p.images = images;
      p.updatedAt = updatedAt;
      await persistFn();
      return p;
    },

    async isMediaUrlPublished(publicUrl) {
      return state.products.some(
        (p) =>
          Boolean(p.isPublished) &&
          Array.isArray(p.images) &&
          p.images.some((img) => img && img.url === publicUrl)
      );
    },

    async isMediaUrlOnProduct(publicUrl) {
      return state.products.some((p) => (p.images || []).some((img) => img?.url === publicUrl));
    },

    async listSessions({ productId } = {}) {
      const list = productId
        ? studio.sessions.filter((s) => s.productId === productId)
        : studio.sessions;
      return [...list].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    },

    async getSession(sessionId) {
      return studio.sessions.find((s) => s.id === sessionId) || null;
    },

    async createSession(session) {
      const item = {
        id: session.id,
        productId: session.productId || null,
        adminUserId: session.adminUserId,
        productInfo: session.productInfo || {},
        modelUsed: session.modelUsed,
        status: session.status || 'idle',
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      };
      studio.sessions.push(item);
      await persistFn();
      return item;
    },

    async updateSession(sessionId, patch) {
      const item = studio.sessions.find((s) => s.id === sessionId);
      if (!item) return null;
      Object.assign(item, patch, {
        updatedAt: patch.updatedAt || new Date().toISOString(),
      });
      await persistFn();
      return item;
    },

    async listReferences(sessionId) {
      return studio.references.filter((r) => r.sessionId === sessionId);
    },

    async getReference(refId) {
      return studio.references.find((r) => r.id === refId) || null;
    },

    async addReference(ref) {
      if (ref.isPrimary) {
        for (const r of studio.references) {
          if (r.sessionId === ref.sessionId) r.isPrimary = false;
        }
      }
      const item = { ...ref, isPrimary: Boolean(ref.isPrimary) };
      studio.references.push(item);
      await persistFn();
      return item;
    },

    async setPrimaryReference(sessionId, refId) {
      const target = studio.references.find((r) => r.id === refId && r.sessionId === sessionId);
      if (!target) return null;
      for (const r of studio.references) {
        if (r.sessionId === sessionId) r.isPrimary = r.id === refId;
      }
      await persistFn();
      return this.listReferences(sessionId);
    },

    async deleteReference(refId) {
      const idx = studio.references.findIndex((r) => r.id === refId);
      if (idx === -1) return null;
      const [removed] = studio.references.splice(idx, 1);
      if (removed.isPrimary) {
        const next = studio.references.find((r) => r.sessionId === removed.sessionId);
        if (next) next.isPrimary = true;
      }
      await persistFn();
      return removed;
    },

    async listImages(sessionId) {
      return studio.images
        .filter((i) => i.sessionId === sessionId)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    },

    async getImage(imageId) {
      return studio.images.find((i) => i.id === imageId) || null;
    },

    async addImage(img) {
      const item = {
        ...img,
        approvalStatus: img.approvalStatus || 'pending',
        generationStatus: img.generationStatus || 'completed',
        savedToProduct: Boolean(img.savedToProduct),
      };
      studio.images.push(item);
      await persistFn();
      return item;
    },

    async updateImage(imageId, patch) {
      const item = studio.images.find((i) => i.id === imageId);
      if (!item) return null;
      Object.assign(item, patch);
      await persistFn();
      return item;
    },

    async deleteImage(imageId) {
      const idx = studio.images.findIndex((i) => i.id === imageId);
      if (idx === -1) return null;
      const [removed] = studio.images.splice(idx, 1);
      const urlSet = new Set([removed.publicUrl]);
      const galleryIds = new Set([`studio-gallery-${removed.id}`]);
      const updatedProducts = [];
      for (const p of state.products) {
        const { changed, next } = stripMediaUrlsFromImages(p.images, urlSet, galleryIds);
        if (changed) {
          p.images = next;
          p.updatedAt = 'Just now';
          updatedProducts.push(p);
        }
      }
      await persistFn();
      return { image: removed, updatedProducts };
    },

    async deleteSession(sessionId) {
      const idx = studio.sessions.findIndex((s) => s.id === sessionId);
      if (idx === -1) return null;
      const [session] = studio.sessions.splice(idx, 1);
      const references = studio.references.filter((r) => r.sessionId === sessionId);
      const images = studio.images.filter((i) => i.sessionId === sessionId);
      studio.references = studio.references.filter((r) => r.sessionId !== sessionId);
      studio.images = studio.images.filter((i) => i.sessionId !== sessionId);
      studio.messages = studio.messages.filter((m) => m.sessionId !== sessionId);

      const urlSet = new Set([
        ...references.map((r) => r.publicUrl),
        ...images.map((i) => i.publicUrl),
      ]);
      const galleryIds = new Set(images.map((i) => `studio-gallery-${i.id}`));
      const updatedProducts = [];
      if (urlSet.size > 0 || galleryIds.size > 0) {
        for (const p of state.products) {
          const { changed, next } = stripMediaUrlsFromImages(p.images, urlSet, galleryIds);
          if (changed) {
            p.images = next;
            p.updatedAt = 'Just now';
            updatedProducts.push(p);
          }
        }
      }
      await persistFn();
      return { session, references, images, updatedProducts };
    },

    async listMessages(sessionId) {
      return studio.messages.filter((m) => m.sessionId === sessionId);
    },

    async addMessage(msg) {
      studio.messages.push(msg);
      await persistFn();
      return msg;
    },

    async saveProductMedia(media) {
      studio.productMedia = [...(studio.productMedia || []), media];
      await persistFn();
    },

    async findMediaRecordById(mediaId) {
      const ref = studio.references.find((r) => r.id === mediaId);
      if (ref) {
        return {
          kind: 'reference',
          mediaId: ref.id,
          storagePath: ref.storagePath,
          publicUrl: ref.publicUrl,
          mimeType: ref.mimeType,
        };
      }
      const img = studio.images.find((i) => i.id === mediaId);
      if (img) {
        return {
          kind: 'generated',
          mediaId: img.id,
          storagePath: img.generatedPath,
          publicUrl: img.publicUrl,
          mimeType: img.mimeType,
        };
      }
      const kept = (studio.productMedia || []).find((m) => m.id === mediaId);
      if (kept) {
        return { kind: 'product', mediaId, storagePath: kept.storagePath, publicUrl: kept.publicUrl, mimeType: kept.mimeType };
      }
      return null;
    },
  };
}
