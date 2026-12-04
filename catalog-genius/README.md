# Catalog Genius

AI-Powered Product Generation, Authenticity Screening, Role-Based Storefront & SQLite Database.

## Areas & Roles

- **Authentication (`Sign In` & `Create New Account`)**:
  - Username/password sign-in and new shopper account registration backed by SQLite (`server/catalog.db`), using salted `scrypt` password hashes and session tokens.
  - Seeded database accounts for testing:
    - **Admin**: `admin` / `admin123` (`role: 'admin'`)
    - **Shopper**: `shopper` / `shopper123` (`role: 'user'`)
- **User / Shopper Area (`role: 'user'`)**:
  - Read-only access to published products (unpublished drafts and high-risk holds are hidden).
  - View product details, add items to cart, complete purchases (which persist orders and decrement stock in SQLite), and track **My Orders**.
- **Admin Control Center (`role: 'admin'`)**:
  - Full access to the **Listing Studio** (photo upload, product notes, marketplace & tone presets, AI listing generation, authenticity screening, inline editing, stock quantities, and **Publish / Save as Draft**), **Catalog**, **Customer Orders & Fulfillment**, **User View** preview, and **Trust Guide**.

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
