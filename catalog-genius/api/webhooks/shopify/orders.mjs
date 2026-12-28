import { handlePublicOverhaulRoute } from '../../../server/overhaulRoutes.mjs';
import { createStateGmailStore } from '../../../server/gmailManager.mjs';
import { HttpError } from '../../../server/httpError.mjs';
import { openState } from '../../../server/stateStore.mjs';

/**
 * Its own Vercel function because the main one receives an already parsed body.
 * A web-standard handler gets the exact bytes that Shopify signed.
 */
export async function POST(request) {
  let reply = null;
  try {
    const rawBody = await request.text();
    const { state, commit } = await openState();
    await handlePublicOverhaulRoute({
      method: 'POST',
      pathName: '/api/webhooks/shopify/orders',
      url: new URL(request.url),
      req: { headers: Object.fromEntries(request.headers) },
      res: null,
      readRawBody: async () => rawBody,
      gmailStore: createStateGmailStore(state, commit),
      sendJson: (_res, status, data) => {
        reply = Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
      },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return Response.json({ error: err.message }, { status: err.statusCode, headers: err.headers });
    }
    console.error('Shopify webhook error:', err);
    return Response.json({ error: 'Internal server error.' }, { status: 500 });
  }
  return reply;
}
