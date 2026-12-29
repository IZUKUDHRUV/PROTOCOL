import { HttpError } from '../httpError.mjs';
import { readImageInput } from '../services/imageInput.mjs';
import { createAccounts, SCOPES } from './accounts.mjs';
import { createGateway, toApiError } from './gateway.mjs';
import { buildOpenApi, pathParams, querySchema } from './openapi.mjs';
import { CREDITS, OPERATIONS } from './operations.mjs';
import { handleMcpRequest, MAX_BODY_BYTES, mcpInfo } from './publicMcp.mjs';
import { createUsage } from './usage.mjs';

/** Routes with fixed parts come before routes with an ID in the same place. */
const ROUTES = OPERATIONS.flatMap((operation) => [operation.http, ...operation.aliases].map((http) => [operation, http])).map(([operation, http]) => {
  const [method, path] = http;
  return { operation, method, names: pathParams(path), pattern: new RegExp(`^${path.replaceAll('.', '\\.').replace(/\{\w+\}/g, '([^/]+)')}$`) };
}).sort((a, b) => a.names.length - b.names.length);

const refuse = (status, code, message) => new HttpError(status, message, { code });

function getBaseUrl(req) {
  const first = (value) => String(value || '').split(',')[0].trim();
  const proto = first(req.headers['x-forwarded-proto']) || (req.socket?.encrypted ? 'https' : 'http');
  return `${proto}://${first(req.headers['x-forwarded-host']) || req.headers.host || '127.0.0.1'}`;
}

/** Keys are read from the Authorization header only, never from a URL or a cookie. */
const getBearer = (req) => /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''))?.[1] || null;

async function readBytes(req) {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) throw refuse(413, 'BODY_TOO_LARGE', 'The request is too large. The limit is 4.4 MB.');
  let parsed;
  try {
    parsed = req.readableDidRead || req.readableEnded ? req.body : undefined; // Vercel may have read the body already.
  } catch {
    throw refuse(400, 'INVALID_JSON', 'The body is not valid JSON.');
  }
  if (Buffer.isBuffer(parsed)) return parsed;
  if (parsed !== undefined) return Buffer.from(typeof parsed === 'string' ? parsed : JSON.stringify(parsed));
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw refuse(413, 'BODY_TOO_LARGE', 'The request is too large. The limit is 4.4 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const bytes = await readBytes(req);
  if (!bytes.length) return {};
  let body;
  try {
    body = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw refuse(400, 'INVALID_JSON', 'The body is not valid JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw refuse(400, 'INVALID_JSON', 'Send a JSON object.');
  return body;
}

/** Turns query text into the types the operation expects. Text that does not fit is left for validation to refuse. */
function readQuery(operation, params) {
  const types = Object.fromEntries(querySchema(operation).map((q) => [q.name, q.schema.type]));
  const args = {};
  for (const [name, value] of params) {
    if (types[name] === 'integer' || types[name] === 'number') args[name] = /^-?\d+$/.test(value) ? Number(value) : value;
    else if (types[name] === 'boolean') args[name] = { true: true, false: false }[value] ?? value;
    else if (types[name] === 'array') args[name] = value.split(',').filter(Boolean);
    else args[name] = value;
  }
  return args;
}

async function sendResponse(res, response) {
  res.writeHead(response.status, { 'Cache-Control': 'no-store', ...Object.fromEntries(response.headers) });
  if (response.body) for await (const chunk of response.body) res.write(chunk);
  res.end();
}

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers });

/**
 * The public side of the app: MCP at /api/mcp, REST at /api/v1, and the key management that the
 * Developers page uses. Both backends make one of these and differ only in where data is kept.
 */
export function createPublicApi({ documents, counters, mediaStorage, geminiService, network, openLive, getUser, getPlatform, getSessionUser, dispatch }) {
  const accounts = createAccounts({ documents });
  const usage = createUsage({ documents, counters });
  const start = dispatch || ((message, { delaySeconds = 0 } = {}) => {
    // One server that stays up runs its own jobs.
    setTimeout(() => gateway.runJob(message).catch((err) => console.error('api.job', message.jobId, err)), delaySeconds * 1000).unref();
  });
  const gateway = createGateway({ documents, accounts, usage, mediaStorage, geminiService, network, openLive, getUser, getPlatform, dispatch: start });

  async function handleRest(req, path, params, baseUrl) {
    if (path === '/openapi.json') return json(buildOpenApi(baseUrl), 200, { 'Cache-Control': 'public, max-age=300' });
    const token = getBearer(req);
    const caller = await gateway.authenticate(token, { sessionUser: token?.startsWith('cg_') ? null : await getSessionUser(token), via: 'rest' });
    const limits = await gateway.countRequest(caller);
    try {
      const image = /^\/(?:images\/([^/]+)\/content|products\/([^/]+)\/images\/([^/]+))$/.exec(path);
      if (image && req.method === 'GET') {
        if (!caller.scopes.includes('catalog:read')) throw refuse(403, 'INSUFFICIENT_SCOPE', 'This key does not have the permission catalog:read.');
        const services = await gateway.openServices(caller.workspace, caller.user);
        const [imageId, productId] = image[1] ? [image[1]] : [image[3], image[2]];
        const found = await readImageInput(
          { imageId: decodeURIComponent(imageId), ...(productId && { productId: decodeURIComponent(productId) }) }, { services }
        );
        return new Response(found.buffer, {
          headers: { ...limits, 'Content-Type': found.mimeType, 'Content-Length': String(found.byteSize), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300' },
        });
      }
      const matches = ROUTES.map((r) => ({ ...r, match: r.pattern.exec(path) })).filter((r) => r.match);
      if (!matches.length) throw refuse(404, 'ROUTE_NOT_FOUND', `There is no such address. See ${baseUrl}/api/v1/openapi.json.`);
      const route = matches.find((r) => r.method === req.method);
      if (!route) {
        throw new HttpError(405, `Use ${matches.map((r) => r.method).join(' or ')} here.`, { code: 'METHOD_NOT_ALLOWED', headers: { Allow: matches.map((r) => r.method).join(', ') } });
      }
      const { operation } = route;
      const hasBody = ['POST', 'PATCH'].includes(req.method);
      if (hasBody && [...params].length) throw refuse(400, 'INVALID_INPUT', 'Send the input in the JSON body, not in the address.');
      const args = {
        ...(hasBody ? await readJson(req) : readQuery(operation, params)),
        ...Object.fromEntries(route.names.map((name, i) => [name, decodeURIComponent(route.match[i + 1])])),
        ...(req.method === 'DELETE' && { confirm: true }), // The method itself says what is wanted.
      };
      const { output, replayed } = await gateway.invoke({ operation, args, caller, baseUrl, idempotencyKey: req.headers['idempotency-key'] || null });
      const headers = { ...limits, ...(replayed && { 'Idempotency-Replayed': 'true' }) };
      if (path.endsWith('.csv') && !/application\/json/i.test(String(req.headers.accept || ''))) {
        return new Response(output.csv, { // The warnings are in the JSON answer.
          headers: {
            ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${output.fileName}"`,
            'X-Exported-Count': String(output.exportedCount), 'X-Left-Out-Count': String(output.leftOut.length),
          },
        });
      }
      return json(output, operation.http[2] || 200, headers);
    } catch (err) {
      err.headers = { ...limits, ...err.headers };
      throw err;
    }
  }

  /** Keys and workspaces, for people signed in to the website. An API key cannot reach these. */
  async function handleDeveloper(req, path, user) {
    if (!user) throw refuse(401, 'UNAUTHORIZED', 'Sign in first.');
    const site = req.headers['sec-fetch-site'];
    if (req.method !== 'GET' && site && !['same-origin', 'none'].includes(site)) throw refuse(403, 'FORBIDDEN', 'Open this from the Catalog Genius website.');
    const [, group, id, action] = /^\/(\w+)(?:\/([\w-]+))?(?:\/(\w+))?$/.exec(path) || [];
    const is = (method, g, a) => req.method === method && group === g && action === a;
    if (is('GET', 'overview')) {
      return json({
        ...(await accounts.overview(user)),
        scopes: Object.entries(SCOPES).map(([name, description]) => ({ name, description })),
        creditCosts: CREDITS,
        isAdmin: user.role === 'admin',
      });
    }
    if (is('POST', 'workspaces') && !id) {
      const workspace = await accounts.createWorkspace(user, await readJson(req));
      await gateway.prepareWorkspace(workspace.id);
      return json({ workspace }, 201);
    }
    if (is('PATCH', 'workspaces')) return json({ workspace: await accounts.updateWorkspace(user, id, await readJson(req)) });
    if (is('POST', 'workspaces', 'keys')) return json(await accounts.createKey(user, id, await readJson(req)), 201);
    if (is('POST', 'workspaces', 'reset')) {
      await gateway.resetWorkspace(await accounts.assertAccess(user, id));
      await accounts.recordReset(user, id);
      return json({ ok: true });
    }
    if (is('GET', 'workspaces', 'usage')) {
      await accounts.assertAccess(user, id);
      return json(await usage.read(id));
    }
    if (is('POST', 'keys', 'rotate')) return json(await accounts.rotateKey(user, id, await readJson(req)), 201);
    if (is('POST', 'keys', 'revoke')) return json({ key: await accounts.revokeKey(user, id) });
    throw refuse(404, 'ROUTE_NOT_FOUND', 'Not found.');
  }

  /** Answers the request when it belongs here. Returns false when it does not. */
  async function handle(req, res, { pathName, searchParams, getWebsiteUser }) {
    const area = /^\/api\/(mcp\/info|mcp|v1|developer)(\/.*)?$/.exec(pathName);
    if (!area) return false;
    const baseUrl = getBaseUrl(req);
    const params = new URLSearchParams(searchParams);
    params.delete('route'); // Added by the Vercel rewrite.
    const requestId = gateway.newRequestId();
    let response;
    try {
      if (area[1] === 'mcp/info') response = json(mcpInfo(baseUrl));
      else if (area[1] === 'mcp') {
        if (area[2]) throw refuse(404, 'ROUTE_NOT_FOUND', 'The MCP address is /api/mcp.');
        const token = getBearer(req);
        const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string'));
        headers.delete('content-length');
        const body = ['GET', 'HEAD', 'DELETE'].includes(req.method) ? undefined : await readBytes(req);
        response = await handleMcpRequest({
          request: new Request(`${baseUrl}/api/mcp`, { method: req.method, headers, body }),
          gateway: { ...gateway, authenticate: async (t, o) => gateway.authenticate(t, { ...o, sessionUser: t?.startsWith('cg_') ? null : await getSessionUser(t) }) },
          baseUrl,
          token,
        });
      } else if (area[1] === 'v1') response = await handleRest(req, area[2] || '/', params, baseUrl);
      else response = await handleDeveloper(req, area[2] || '/', await getWebsiteUser());
    } catch (err) {
      const { status, code, message, details, headers } = toApiError(err);
      response = json({ error: { code, message, ...(details && { details }), requestId } }, status, {
        ...headers, ...(status === 401 && area[1] === 'v1' && { 'WWW-Authenticate': 'Bearer realm="Catalog Genius"' }),
      });
    }
    response.headers.set('X-Request-Id', requestId);
    await sendResponse(res, response);
    return true;
  }

  return { handle, runJob: gateway.runJob };
}
