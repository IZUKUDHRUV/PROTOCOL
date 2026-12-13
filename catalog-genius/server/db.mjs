import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { INITIAL_SAMPLE_PRODUCTS, migrateProductToInr } from './sampleCatalog.mjs';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function parsePriceToCents(priceStr) {
  const num = Number(String(priceStr || '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
}

export function createDatabase(dbPath, { seedProducts = true } = {}) {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'user')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      product_name_input TEXT NOT NULL,
      seller_notes TEXT NOT NULL,
      asking_price TEXT NOT NULL,
      price_cents INTEGER NOT NULL DEFAULT 0,
      stock_qty INTEGER NOT NULL DEFAULT 1,
      marketplace TEXT NOT NULL,
      tone TEXT NOT NULL,
      images_json TEXT NOT NULL,
      generated_title TEXT NOT NULL,
      generated_description TEXT NOT NULL,
      generated_category TEXT NOT NULL,
      generated_tags_json TEXT NOT NULL,
      attributes_json TEXT NOT NULL,
      suggested_price_range TEXT NOT NULL,
      authenticity_json TEXT NOT NULL,
      extra_json TEXT NOT NULL DEFAULT '{}',
      draft_status TEXT NOT NULL DEFAULT 'draft',
      is_published INTEGER NOT NULL DEFAULT 0,
      is_edited INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_cents INTEGER NOT NULL,
      shipping_name TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Confirmed',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_sessions (
      id TEXT PRIMARY KEY,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      admin_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_info_json TEXT NOT NULL,
      model_used TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'idle',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_references (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
      product_id TEXT,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      public_url TEXT NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_images (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
      product_id TEXT,
      reference_paths_json TEXT NOT NULL,
      generated_path TEXT NOT NULL,
      public_url TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      prompt TEXT NOT NULL,
      model_used TEXT NOT NULL,
      view_type TEXT NOT NULL,
      fidelity_review_json TEXT,
      approval_status TEXT NOT NULL DEFAULT 'pending',
      generation_status TEXT NOT NULL DEFAULT 'completed',
      parent_image_id TEXT,
      saved_to_product INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES studio_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      text TEXT NOT NULL,
      view_type TEXT,
      target_image_id TEXT,
      generated_image_ids_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS image_disclosures (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      image_version INTEGER NOT NULL DEFAULT 1,
      image_hash TEXT NOT NULL,
      disclosure_status TEXT NOT NULL,
      customer_label TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_source TEXT NOT NULL,
      review_status TEXT NOT NULL,
      seller_declaration TEXT,
      seller_id INTEGER,
      seller_declared_at TEXT,
      generation_record_id TEXT,
      generation_model TEXT,
      generation_timestamp TEXT,
      detector_result TEXT NOT NULL,
      detector_model TEXT,
      detector_score REAL,
      calibration_status TEXT NOT NULL,
      detector_explanation TEXT,
      provenance_status TEXT NOT NULL,
      provenance_json TEXT NOT NULL,
      automated_decision_json TEXT NOT NULL,
      admin_decision_json TEXT,
      admin_review_reason TEXT,
      assigned_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, image_id)
    );

    CREATE TABLE IF NOT EXISTS image_disclosure_history (
      id TEXT PRIMARY KEY,
      disclosure_id TEXT NOT NULL REFERENCES image_disclosures(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      image_version INTEGER NOT NULL,
      image_hash TEXT NOT NULL,
      event_type TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      actor_user_id INTEGER,
      actor_role TEXT,
      reason TEXT,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      verified_purchase INTEGER NOT NULL DEFAULT 0,
      admin_reply TEXT,
      admin_replied_at TEXT,
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published', 'hidden')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      actor_user_id INTEGER,
      actor_username TEXT,
      action_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integrations (
      provider TEXT PRIMARY KEY CHECK(provider IN ('shopify', 'woocommerce')),
      store_url TEXT NOT NULL,
      credentials_json TEXT NOT NULL,
      connected INTEGER NOT NULL DEFAULT 0,
      store_name TEXT,
      last_tested_at TEXT,
      last_export_at TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS batch_jobs (
      id TEXT PRIMARY KEY,
      admin_user_id INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      total_count INTEGER NOT NULL DEFAULT 0,
      processed_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      results_json TEXT NOT NULL DEFAULT '[]',
      errors_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS authenticity_reports (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      image_id TEXT,
      image_name TEXT NOT NULL,
      image_url TEXT NOT NULL,
      perceptual_hash TEXT NOT NULL,
      origin_assessment_json TEXT NOT NULL,
      stock_assessment_json TEXT NOT NULL,
      provenance_json TEXT NOT NULL,
      exif_json TEXT NOT NULL,
      overall_status TEXT NOT NULL,
      confidence_score REAL,
      model_used TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      settings_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  if (seedProducts) {
    const productCount = db.prepare('SELECT COUNT(*) as count FROM products').get().count;
    if (productCount === 0) {
      const insertProduct = db.prepare(`
        INSERT INTO products (
          id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
          marketplace, tone, images_json, generated_title, generated_description,
          generated_category, generated_tags_json, attributes_json, suggested_price_range,
          authenticity_json, draft_status, is_published, is_edited, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const p of INITIAL_SAMPLE_PRODUCTS) {
        insertProduct.run(
          p.id,
          p.productNameInput,
          p.sellerNotes,
          p.askingPrice,
          p.priceCents ?? parsePriceToCents(p.askingPrice),
          p.stockQty ?? 1,
          p.marketplace,
          p.tone,
          JSON.stringify(p.images),
          p.generatedTitle,
          p.generatedDescription,
          p.generatedCategory,
          JSON.stringify(p.generatedTags),
          JSON.stringify(p.attributes),
          p.suggestedPriceRange,
          JSON.stringify(p.authenticity),
          p.draftStatus,
          p.isPublished ? 1 : 0,
          p.isEdited ? 1 : 0,
          p.updatedAt
        );
      }
    }
  }

  // Ensure legacy on-disk catalog.db has extra_json column for extended SaaS product metadata
  const prodCols = db.prepare('PRAGMA table_info(products)').all();
  if (!prodCols.some((c) => c.name === 'extra_json')) {
    db.exec("ALTER TABLE products ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}';");
  }

  // Idempotently convert any previously persisted USD ('$') catalog rows to INR ('₹')
  const usdRows = db.prepare("SELECT * FROM products WHERE asking_price LIKE '$%'").all();
  if (usdRows.length > 0) {
    const updateStmt = db.prepare(
      'UPDATE products SET asking_price = ?, price_cents = ?, suggested_price_range = ?, seller_notes = ?, authenticity_json = ? WHERE id = ?'
    );
    for (const row of usdRows) {
      const { changed, product } = migrateProductToInr(rowToProduct(row));
      if (changed) {
        updateStmt.run(
          product.askingPrice,
          product.priceCents,
          product.suggestedPriceRange,
          product.sellerNotes,
          JSON.stringify(product.authenticity || {}),
          product.id
        );
      }
    }
  }

  return db;
}

const EXTRA_PRODUCT_KEYS = [
  'sku',
  'brand',
  'productType',
  'color',
  'material',
  'size',
  'dimensions',
  'weightGrams',
  'variants',
  'shortDescription',
  'keySellingPoints',
  'highlights',
  'searchKeywords',
  'seoTitle',
  'seoDescription',
  'inferredFields',
  'translations',
  'complianceReport',
];

export function extractProductExtras(p = {}, existingExtras = {}) {
  const next = { ...(existingExtras && typeof existingExtras === 'object' ? existingExtras : {}) };
  for (const key of EXTRA_PRODUCT_KEYS) {
    if (p[key] !== undefined) {
      next[key] = p[key];
    }
  }
  return next;
}

export function rowToProduct(row) {
  let extras = {};
  try {
    extras = row.extra_json ? JSON.parse(row.extra_json) : {};
  } catch {
    extras = {};
  }
  return {
    ...extras,
    id: row.id,
    productNameInput: row.product_name_input,
    sellerNotes: row.seller_notes,
    askingPrice: row.asking_price,
    priceCents: row.price_cents,
    stockQty: row.stock_qty,
    marketplace: row.marketplace,
    tone: row.tone,
    images: JSON.parse(row.images_json),
    generatedTitle: row.generated_title,
    generatedDescription: row.generated_description,
    generatedCategory: row.generated_category,
    generatedTags: JSON.parse(row.generated_tags_json),
    attributes: JSON.parse(row.attributes_json),
    suggestedPriceRange: row.suggested_price_range,
    authenticity: JSON.parse(row.authenticity_json),
    draftStatus: row.draft_status,
    isPublished: Boolean(row.is_published),
    isEdited: Boolean(row.is_edited),
    updatedAt: row.updated_at,
  };
}

export function rowToOrder(row) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    items: JSON.parse(row.items_json),
    totalCents: row.total_cents,
    shippingName: row.shipping_name,
    shippingAddress: row.shipping_address,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function rowToReview(row) {
  return {
    id: row.id,
    productId: row.product_id,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    rating: row.rating,
    comment: row.comment,
    verifiedPurchase: Boolean(row.verified_purchase),
    adminReply: row.admin_reply || null,
    adminRepliedAt: row.admin_replied_at || null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function logActivitySql(
  db,
  { actorUserId = null, actorUsername = 'system', actionType, entityType, entityId = null, summary, metadata = {} }
) {
  try {
    const id = `act-${crypto.randomBytes(6).toString('hex')}`;
    db.prepare(`
      INSERT INTO activity_logs (id, actor_user_id, actor_username, action_type, entity_type, entity_id, summary, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      actorUserId,
      String(actorUsername || 'system'),
      String(actionType || 'event'),
      String(entityType || 'system'),
      entityId ? String(entityId) : null,
      String(summary || ''),
      JSON.stringify(metadata || {}),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking audit logging
  }
}

export function rowToActivity(row) {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorUsername: row.actor_username,
    actionType: row.action_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    summary: row.summary,
    metadata: JSON.parse(row.metadata_json || '{}'),
    createdAt: row.created_at,
  };
}

export function rowToBatchJob(row) {
  return {
    id: row.id,
    adminUserId: row.admin_user_id,
    fileName: row.file_name,
    status: row.status,
    totalCount: row.total_count,
    processedCount: row.processed_count,
    successCount: row.success_count,
    failedCount: row.failed_count,
    items: JSON.parse(row.items_json || '[]'),
    results: JSON.parse(row.results_json || '[]'),
    errors: JSON.parse(row.errors_json || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function rowToAuthenticityReport(row) {
  return {
    id: row.id,
    productId: row.product_id || null,
    imageId: row.image_id || null,
    imageName: row.image_name,
    imageUrl: row.image_url,
    perceptualHash: row.perceptual_hash,
    originAssessment: JSON.parse(row.origin_assessment_json),
    stockAssessment: JSON.parse(row.stock_assessment_json),
    provenance: JSON.parse(row.provenance_json),
    exif: JSON.parse(row.exif_json),
    overallStatus: row.overall_status,
    confidenceScore: row.confidence_score,
    modelUsed: row.model_used || null,
    createdAt: row.created_at,
  };
}
