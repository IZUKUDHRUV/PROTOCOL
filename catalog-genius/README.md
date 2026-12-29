# Catalog Genius

AI-powered e-commerce catalog creation, image authenticity analysis, storefront preview, and Shopify/WooCommerce export.

## Core Workflows

1. **Dashboard** — Real metrics, Monthly Revenue, Product Views & Value, Weekly View Pulse, and Category Stock graphs.
2. **AI Studio — Product Creation** — Unified 5-step workspace: Product Input (incl. Batch CSV 50+ rows) → AI Multi-View Generation & Enhancement (`@google/genai` / Qwen) + Marketplace Guideline Checker → Visual Product Fidelity Review → Grounded Listing, SEO & Multilingual Translations (`EN`, `HI`, `KN`) → Final Canonical Approval.
3. **Product Catalog** — Canonical single-source-of-truth product catalog with search, sorting, low-stock/needs-review filters, inline editing, and bulk actions.
4. **Image disclosures** — Uploaded photos are checked (`server/imageForensics.mjs`) and carry a per-image origin label with an audit history. There is no separate admin page for this; the check is also available as an MCP tool.
5. **Storefront Preview** — Responsive customer storefront using the canonical product record, genuine multi-angle 360° turntable viewer, per-image disclosure badges, review sentiment summary, and fixed bottom-right customer support chatbot.
6. **Shopify Export & WooCommerce** — Validated 32-column official Shopify Product CSV (with public HTTPS `Image Src` URLs, variants, SEO fields), direct Shopify Admin API push, WooCommerce CSV export, and complete ZIP bundle.
7. **Integrations & Settings** — HMAC-verified Shopify Order Webhooks (`/api/webhooks/shopify/orders`), Google Gmail OAuth 2.0 / SMTP seller email alerts with event deduplication & retries, Light / Dark / System theme mode, and workspace RBAC.

The AI Studio workflow, its two agents and their MCP tools are described in [docs/ai-studio-agents.md](docs/ai-studio-agents.md).

## Environment Variables (`server/.env` or Vercel Env Vars)

Configure strictly server-side (never prefix secrets with `VITE_`; see `.env.example`):

- `GEMINI_API_KEY` — Google AI Studio / Gemini API key used directly by `@google/genai` on the backend.
- `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_REVIEW_MODEL` — Configurable Gemini model IDs.
- `STUDIO_MAX_CORRECTIONS` *(optional)* — How often AI Studio may remake one image after a clear mismatch (default 2, 0 = off).
- `STEEL_API_KEY` *(optional)* — [Steel.dev](https://steel.dev) opens product pages to find reference photos in AI Studio and Bulk Studio. Without a key the step is skipped.
- `STEEL_MAX_CONCURRENCY`, `STEEL_MAX_PER_MINUTE`, `REFERENCE_WEB_SEARCH`, `BULK_CONCURRENCY` *(optional)* — Limits, explained in `.env.example`.
- `DASHSCOPE_API_KEY`, `QWEN_IMAGE_MODEL` *(optional)* — Alibaba Cloud Model Studio (`qwen-image-3.0`) image provider.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_REDIRECT_URI` *(optional)* — Enables live Gmail OAuth 2.0 seller order notifications.
- `GMAIL_USER`, `GMAIL_APP_PASSWORD` *(optional)* — SMTP fallback for Gmail alerts.
- `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_ADMIN_TOKEN`, `SHOPIFY_WEBHOOK_SECRET` *(optional)* — Direct Shopify Admin API push and HMAC webhook signature verification.
- `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `BLOB_READ_WRITE_TOKEN` — Persistent cloud storage on Vercel.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD` — Admin bootstrap credentials.
- `AUTH_SECRET` — **Required in production.** Long random value that signs sessions and export links; the API returns 503 without it.
- Redis (`KV_REST_API_URL` + `KV_REST_API_TOKEN`, or `REDIS_URL`) is needed for the lock that keeps simultaneous Vercel requests from overwriting each other. With Blob alone, only requests on the same instance are protected. When Redis is first added, the existing Blob data is copied into it.
- `SHOPIFY_WEBHOOK_SECRET` — required in production for Shopify webhooks; unsigned webhooks are rejected.

## Run Locally

```bash
cd catalog-genius
npm install
npm run create-admin <username> <strong-password> "Catalog Admin"
npm run dev
```

- Web UI: `http://127.0.0.1:5174`
- API + SQLite Server: `http://127.0.0.1:5175`

## Test & Build

```bash
npm test
npm run build
```
