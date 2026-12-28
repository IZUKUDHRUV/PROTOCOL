import { normalizeStorefrontDesign } from '../../shared/storefrontDesign.mjs';

const SETTING_KEY = 'storefront_design';

export function createSqliteStorefrontDesignStore(db) {
  return {
    read() {
      const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(SETTING_KEY);
      try {
        return row ? JSON.parse(row.value_json) : null;
      } catch {
        return null;
      }
    },
    write(design) {
      db.prepare(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(SETTING_KEY, JSON.stringify(design), new Date().toISOString());
    },
  };
}

export function createStateStorefrontDesignStore(state, commit) {
  return {
    read: () => state.storefrontDesign || null,
    async write(design) {
      state.storefrontDesign = design;
      await commit();
    },
  };
}

/** GET for every signed-in user, PUT for admins. */
export async function handleStorefrontDesignRoute({
  method,
  pathName,
  req,
  res,
  user,
  readBody,
  sendJson,
  store,
}) {
  if (pathName !== '/api/storefront-design') return false;
  if (method === 'GET') {
    sendJson(res, 200, { design: normalizeStorefrontDesign(await store.read()) });
    return true;
  }
  if (method === 'PUT') {
    if (user.role !== 'admin') {
      sendJson(res, 403, { error: 'Admin privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const design = {
      ...normalizeStorefrontDesign(body?.design),
      publishedAt: new Date().toISOString(),
    };
    await store.write(design);
    sendJson(res, 200, { design });
    return true;
  }
  sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, PUT' });
  return true;
}
