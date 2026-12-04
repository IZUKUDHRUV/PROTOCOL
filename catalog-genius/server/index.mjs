import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequestHandler } from './app.mjs';
import { createDatabase } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.CATALOG_DB_PATH || path.join(__dirname, 'catalog.db');
const port = Number(process.env.PORT || 5175);

const db = createDatabase(dbPath);
const server = http.createServer(createRequestHandler(db));

server.listen(port, '127.0.0.1', () => {
  console.log(`Catalog Genius API listening on http://127.0.0.1:${port} (SQLite: ${dbPath})`);
});
