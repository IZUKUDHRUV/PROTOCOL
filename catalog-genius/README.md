# Catalog Genius

AI-Powered Product Storefront with Shopper Authentication & Local CLI Catalog Management.

## Web App (User / Shopper Only)

- **Sign In & Create Account**: Public visitors can register as Shoppers (`role: 'user'`) and sign in with username and password using salted `scrypt` hashes.
- **Storefront & Purchasing**: Shoppers can browse published products, inspect details and screening notes, add items to cart, complete purchases, and track **My Orders**.
- **No Admin UI on the Web**: All Admin UI panels have been removed from the web frontend.

## Local Owner / DB Management

Manage users, products, and orders directly from your local workspace terminal:

```bash
cd catalog-genius

# Add & publish a product
npm run catalog -- add "Sony WH-1000XM5 Headphones" "$259.00" 4 "Audio > Headphones"

# List products, orders, or users
npm run catalog -- list
npm run catalog -- orders
npm run catalog -- users

# Publish / unpublish / delete a product
npm run catalog -- publish <productId>
npm run catalog -- unpublish <productId>
npm run catalog -- delete <productId>
```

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
- Connect **Upstash Redis / Vercel KV** in Vercel Storage (`KV_REST_API_URL` & `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) for persistent cloud storage.
