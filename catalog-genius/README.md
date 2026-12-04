# Catalog Genius

AI-Powered Product Generation, Authenticity Screening, Role-Based Storefront & SQLite Database.

## Areas & Roles

- **Clean SQLite Database & First-Admin Setup**:
  - Starts with an empty SQLite database (`server/catalog.db`) containing no pre-seeded demo users or products.
  - On first launch, create the primary **Admin** account via **Admin Setup** (automatically locked once an Admin exists).
  - Additional shoppers register via **Create New Account** (`role: 'user'`) and sign in with username and password using salted `scrypt` hashes and database-backed sessions.
- **User / Shopper Area (`role: 'user'`)**:
  - Read-only access to published products (hidden drafts are never exposed).
  - View product details, add items to cart, complete purchases (which persist orders and decrement stock in SQLite), and track **My Orders**.
- **Admin Control Center (`role: 'admin'`)**:
  - Full access to the **Listing Studio** (photo upload, product notes, marketplace & tone presets, AI listing generation, authenticity screening, inline editing, stock quantities, and **Save as Draft** / **Save & Publish**), **Catalog**, **Orders**, **User View** preview, and **Trust Guide**.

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

## Deploying to Vercel

- Set the Vercel **Root Directory** to `catalog-genius`.
- [vercel.json](./vercel.json) routes `/api/(.*)` to the serverless handler at [api/index.mjs](./api/index.mjs).
- For permanent cloud persistence across serverless cold starts, connect **Upstash Redis / Vercel KV** in Vercel Storage (sets `KV_REST_API_URL` & `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`). Without those env vars, Vercel falls back to `/tmp` storage.
