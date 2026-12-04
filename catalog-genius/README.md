# Catalog Genius

AI-Powered Product Generation, Authenticity Screening, Role-Based Storefront & SQLite Database.

## Areas & Roles

- **Public Storefront Login (`Sign In` & `Create New Account`)**:
  - Public visitors can only register as Shoppers (`role: 'user'`) and sign in with username and password using salted `scrypt` hashes.
  - Public admin registration is disabled.
- **User / Shopper Area (`role: 'user'`)**:
  - Read-only access to published products (hidden drafts are never exposed).
  - View product details, add items to cart, complete purchases, and track **My Orders**.
- **Owner / Admin Access (`role: 'admin'`)**:
  - Create or update a local Admin account directly from your workspace CLI:
    ```bash
    npm run create-admin <username> <password> "Your Name"
    ```
  - Sign in to access the **Admin Panel**, **Listing Studio**, **Catalog**, **Orders**, **User View**, and **Trust Guide**.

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
- Optionally set private `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables in Vercel Project Settings if you want an Admin login on your deployed URL; otherwise public visitors can only create Shopper accounts.
- Connect **Upstash Redis / Vercel KV** in Vercel Storage (`KV_REST_API_URL` & `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) for persistent cloud storage.
