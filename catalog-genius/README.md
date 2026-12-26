# Catalog Genius

Product catalog storefront, listing builder, and role-based inventory management.

## Roles & Access

- **Public Users (`role: 'user'`)**: Register via **Create Account** or sign in to browse published products, inspect specs, add items to bag, place orders, and view **My Orders**.
- **Owner / Admin (`role: 'admin'`)**: Sign in with your Admin credentials to access the **Admin Panel** (products, pricing, stock, authenticity overrides, user roles, listing builder, and order fulfillment). Public registration cannot create admin accounts.

### Admin Setup

- **Local (`server/catalog.db`)**:
  ```bash
  npm run create-admin <username> <password> "Your Name"
  ```
- **Vercel Deployment**: Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` privately in Vercel Project Settings → Environment Variables, and connect **Upstash Redis / Vercel KV** (`KV_REST_API_URL` & `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) or **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`) for persistent cloud storage.

### AI Product Studio Environment Variables

Configure these strictly on the backend (never expose via `VITE_*` frontend variables; see `.env.example`):

- `GEMINI_API_KEY` — Google AI Studio / Gemini API key used directly by `@google/genai` on the backend (stored in `server/.env` locally or Vercel Environment Variables; never Vercel AI Gateway).
- `GEMINI_TEXT_MODEL` — Configurable Gemini text/multimodal model ID used for image classification and review fallback (defaults to `gemini-3.5-flash-lite`).
- `GEMINI_IMAGE_MODEL` — Configurable Gemini image model ID (defaults to `gemini-2.5-flash-image`; supports `gemini-3.1-flash-image`, `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`).
- `GEMINI_REVIEW_MODEL` — Multimodal fidelity-review model ID (defaults to `GEMINI_TEXT_MODEL` or `gemini-3.5-flash-lite`).
- `STUDIO_RATE_LIMIT_MAX` / `STUDIO_RATE_LIMIT_WINDOW_MS` — Optional per-admin sliding-window rate limits for generation/review routes.
- `BLOB_READ_WRITE_TOKEN` (optional) — Stores studio reference and generated images in Vercel Blob when deployed on Vercel; otherwise uses dedicated Upstash Redis / Vercel KV keys on Vercel or `server/uploads/studio/` locally.

### AI Transparency & Image Disclosures

Every individual product image tracks a persistent disclosure record (`image_disclosures` and immutable `image_disclosure_history` audit trail in SQLite / Upstash KV) across five statuses:
- `AI_GENERATED` (`AI-generated image`)
- `AI_MODIFIED` (`AI-modified image`)
- `SELLER_DECLARED_ORIGINAL` (`Seller-declared original` — not independently verified)
- `AI_SUSPECTED` (`Possible AI-generated image`)
- `ORIGIN_UNVERIFIED` (`Image origin unverified` — default for missing evidence or legacy images)

Manage disclosures and audit history from the **AI Transparency** tab in the Admin Dashboard.

## Run Locally

```bash
cd catalog-genius
npm install
npm run dev
```

- Web UI: `http://127.0.0.1:5174`
- API + SQLite Server: `http://127.0.0.1:5175`

## Test & Build

```bash
npm test
npm run build
```
