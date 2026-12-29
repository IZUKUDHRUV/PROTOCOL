import http from 'node:http';
import vercelHandler from '../../api/index.mjs';
import { createRequestHandler } from '../app.mjs';
import { createDatabase, hashPassword } from '../db.mjs';
import { createSqliteBatchStore, createStateBatchStore } from '../services/batchStore.mjs';
import { createDocuments, transaction } from '../stateStore.mjs';

/** Starts either backend for a test, with the admins owner_admin and other_admin (password123). */
const listen = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
};

export const BACKENDS = {
  'local SQLite backend': async () => {
    const db = createDatabase(':memory:', { seedProducts: false });
    for (const name of ['owner_admin', 'other_admin']) {
      db.prepare('INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)').run(
        name, hashPassword('password123'), name, 'admin', new Date().toISOString()
      );
    }
    return {
      server: await listen(createRequestHandler(db)),
      toUrl: (p) => p,
      login: ['owner_admin', 'other_admin'],
      editBatch: (id, change) => createSqliteBatchStore(db).update(id, change),
      readDocument: async (name) => db.prepare('SELECT value_json FROM api_documents WHERE name = ?').get(name).value_json,
      addOldProduct: ({ id, images, generatedTitle }) =>
        db.prepare(
          `INSERT INTO products (id, product_name_input, seller_notes, asking_price, price_cents, stock_qty, marketplace, tone,
             images_json, generated_title, generated_description, generated_category, generated_tags_json, attributes_json,
             suggested_price_range, authenticity_json, draft_status, is_published, is_edited, updated_at)
           VALUES (?, ?, '', '₹999', 99900, 5, 'shopify', 'balanced', ?, ?, '', '', '[]', '[]', '', '{}', 'published', 1, 0, ?)`
        ).run(id, generatedTitle, JSON.stringify(images), generatedTitle, new Date().toISOString()),
    };
  },
  'Vercel backend': async () => ({
    server: await listen(vercelHandler),
    toUrl: (p) => `/api/index?route=${p.replace('/api/', '').replace('?', '&')}`,
    login: ['owner_admin', 'other_admin'],
    editBatch: (id, change) => createStateBatchStore().update(id, change),
    readDocument: async (name) => JSON.stringify((await createDocuments().open(name, () => ({})).openState()).state),
    addOldProduct: ({ id, images, generatedTitle }) =>
      transaction((latest) => {
        latest.products.push({
          id, images, generatedTitle, productNameInput: generatedTitle, sellerNotes: '', askingPrice: '₹999', priceCents: 99900,
          stockQty: 5, marketplace: 'shopify', tone: 'balanced', generatedDescription: '', generatedCategory: '', generatedTags: [],
          attributes: [], suggestedPriceRange: '', authenticity: {}, draftStatus: 'published', isPublished: true, isEdited: false,
          updatedAt: new Date().toISOString(),
        });
      }),
    useAdmin: (name) => {
      process.env.ADMIN_USERNAME = name; // Each configured admin is created on the next request.
    },
  }),
};
