import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePrice } from '../shared/price.mjs';
import { createDatabase, rowToOrder, rowToProduct } from './db.mjs';
import { publishingBlock } from './services/imageRights.mjs';

const [, , cmd, ...args] = process.argv;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.CATALOG_DB_PATH || path.join(__dirname, 'catalog.db');
const db = createDatabase(dbPath);

function help() {
  console.log(`Catalog Genius Local CLI (${dbPath})
Usage:
  node server/manage-catalog.mjs list
  node server/manage-catalog.mjs add "<title>" "<price>" [stockQty] [category] [description]
  node server/manage-catalog.mjs publish <productId>
  node server/manage-catalog.mjs unpublish <productId>
  node server/manage-catalog.mjs delete <productId>
  node server/manage-catalog.mjs orders
  node server/manage-catalog.mjs users`);
}

if (!cmd || cmd === 'help') {
  help();
  process.exit(0);
}

if (cmd === 'list') {
  const rows = db.prepare('SELECT * FROM products ORDER BY rowid DESC').all();
  const products = rows.map(rowToProduct);
  if (products.length === 0) {
    console.log('No products in database.');
  } else {
    console.table(
      products.map((p) => ({
        id: p.id,
        title: p.generatedTitle,
        price: p.askingPrice,
        stock: p.stockQty,
        published: p.isPublished,
        status: p.authenticity?.status || 'No obvious concerns',
      }))
    );
  }
} else if (cmd === 'add') {
  const [title, price, stockArg, category, description] = args;
  if (!title || !price) {
    console.error('Error: title and price are required.');
    process.exit(1);
  }
  const id = `prod-${Date.now()}`;
  const stockQty = Math.max(0, Number(stockArg || 1) || 1);
  const parsedPrice = parsePrice(price);
  if (!parsedPrice.ok || parsedPrice.paise === 0) {
    console.error(`Error: ${parsedPrice.error || 'Price must be above ₹0.'}`);
    process.exit(1);
  }
  const priceCents = parsedPrice.paise;
  const authenticity = {
    status: 'No obvious concerns',
    summary: 'Verified locally by store owner.',
    confidenceNote: 'Owner curated listing',
    signals: [],
    checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

  db.prepare(`
    INSERT INTO products (
      id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
      marketplace, tone, images_json, generated_title, generated_description,
      generated_category, generated_tags_json, attributes_json, suggested_price_range,
      authenticity_json, draft_status, is_published, is_edited, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    title,
    '',
    price,
    priceCents,
    stockQty,
    'shopify',
    'balanced',
    '[]',
    title,
    description || `${title} — curated store listing ready to ship.`,
    category || 'Featured Catalog',
    '[]',
    '[]',
    price,
    JSON.stringify(authenticity),
    'published',
    1,
    0,
    'Just now'
  );
  console.log(`Added & published product "${title}" (id: ${id}, stock: ${stockQty})`);
} else if (cmd === 'publish' || cmd === 'unpublish') {
  const [id] = args;
  const isPub = cmd === 'publish' ? 1 : 0;
  const row = isPub && db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  const problem = row ? publishingBlock(rowToProduct(row)) : null;
  if (problem) {
    console.error(`Error: ${problem}`);
    process.exit(1);
  }
  const res = db
    .prepare('UPDATE products SET is_published = ?, draft_status = ? WHERE id = ?')
    .run(isPub, isPub ? 'published' : 'draft', id);
  console.log(res.changes ? `Updated ${id} -> published=${Boolean(isPub)}` : `Not found: ${id}`);
} else if (cmd === 'delete') {
  const [id] = args;
  const res = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  console.log(res.changes ? `Deleted ${id}` : `Not found: ${id}`);
} else if (cmd === 'orders') {
  const rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  console.log(JSON.stringify(rows.map(rowToOrder), null, 2));
} else if (cmd === 'users') {
  const rows = db.prepare('SELECT id, username, display_name, role, created_at FROM users').all();
  console.table(rows);
} else {
  help();
  process.exit(1);
}
