import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, hashPassword } from './db.mjs';

const [, , usernameArg, passwordArg, ...nameParts] = process.argv;

if (!usernameArg || !passwordArg) {
  console.error('Usage: node server/create-admin.mjs <username> <password> [displayName]');
  process.exit(1);
}

const username = usernameArg.trim();
const password = passwordArg;
const displayName = nameParts.join(' ').trim() || username;

if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
  console.error('Error: Username must be 3-30 characters (letters, numbers, _, ., -).');
  process.exit(1);
}
if (password.length < 6) {
  console.error('Error: Password must be at least 6 characters.');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.CATALOG_DB_PATH || path.join(__dirname, 'catalog.db');
const db = createDatabase(dbPath);

const existing = db.prepare('SELECT id, username FROM users WHERE username = ?').get(username);
if (existing) {
  db.prepare("UPDATE users SET password_hash = ?, display_name = ?, role = 'admin' WHERE id = ?").run(
    hashPassword(password),
    displayName,
    existing.id
  );
  console.log(`Updated existing user "${existing.username}" as Admin in ${dbPath}`);
} else {
  db.prepare(
    'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(username, hashPassword(password), displayName, 'admin', new Date().toISOString());
  console.log(`Created Admin account "${username}" in ${dbPath}`);
}
