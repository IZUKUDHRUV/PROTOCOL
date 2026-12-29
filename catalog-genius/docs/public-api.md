# Public API and MCP

Users read `/developers`. This page is for people who change the code.

- `server/api/operations.mjs` is the one list of what callers can do. MCP tools, `/api/v1` routes, permissions and `/api/v1/openapi.json` are made from it. Each entry calls the services that the web app uses.
- `server/api/gateway.mjs` handles every call: permission, input check, idempotency, AI credits, the service call, the output check and the request log.
- `server/api/publicMcp.mjs` serves `/api/mcp` with the official SDK: Streamable HTTP, no sessions, revision 2026-07-28 and older `initialize` clients. `/api/mcp/info` needs no key.
- `server/api/accounts.mjs` keeps workspaces and keys. Only the SHA-256 hash of a key is stored. `cg_test_` keys reach one test workspace; `cg_live_` keys reach the real store, can be made only by an admin and stop working when that person is no longer an admin.
- Each test workspace, its jobs and its log are separate documents (`createDocuments` in `server/stateStore.mjs`): Redis on Vercel, the `api_documents` table with SQLite.
- `server/api/jobs.mjs` saves a job before its ID is returned. On Vercel, Vercel Queues starts `api/queues/jobs.mjs`; locally the server runs jobs itself. A lost job starts again at the next status request. `/api/health/jobs` sends a real message through the queue and says when the worker ran one.
- `server/api/bulkOperations.mjs` runs bulk jobs on `services/bulkBatches.mjs`, the batches of Bulk AI Studio. The worker takes one product after another, saves each, and starts a new run after about a minute. A batch that is paused or waits for image approval stops until someone acts. `run_catalog_workflow` takes the credits first, and `jobs.settle` gives back what was not used.
- `server/api/storeOperations.mjs` sends products to Shopify or WooCommerce with the credentials in the server's environment (`SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_TOKEN`, `WOOCOMMERCE_STORE_URL`, `WOOCOMMERCE_CONSUMER_KEY`, `WOOCOMMERCE_CONSUMER_SECRET`). It needs a live key with `stores:publish`.
- Test workspaces never send email and cannot publish to a store.

No environment variables are needed beyond those of the app. Images need `GEMINI_API_KEY` and photo search needs `SERPAPI_API_KEY`; without them the API answers 503 with a `..._NOT_CONFIGURED` code.
