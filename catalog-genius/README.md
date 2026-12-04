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
- **Vercel Deployment**: Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` privately in Vercel Project Settings → Environment Variables, and connect **Upstash Redis / Vercel KV** (`KV_REST_API_URL` & `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`) for persistent cloud storage.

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
