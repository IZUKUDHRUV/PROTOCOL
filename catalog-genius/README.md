# Catalog Genius

AI-Powered Product Generation & Authenticity Screening prototype for online sellers.

## Features

- **Listing Studio**: Upload product photos (drag & drop or file picker), add product name/notes and asking price, and select a target marketplace (`Shopify`, `eBay`, `Amazon`, `Etsy`, `Poshmark`) and listing tone.
- **Editable AI Output**: Review and edit the generated **Title**, **Category**, **Description**, **Search Tags**, and **Suggested Product Attributes**.
- **Authenticity Screening**: View an automated status (`No obvious concerns`, `Needs review`, or `High risk`) backed by transparent visual & metadata signals, photo inspection links, and a clear disclaimer that automated screening is not a guarantee of authenticity.
- **Actions**: **Regenerate**, **Edit**, **Save as Draft** (`localStorage`), and **Preview Listing** in a buyer-facing modal.
- **Catalog & Drafts + Trust Guide**: Filter and manage sample products and saved drafts, or review photo and provenance best practices.

## Run Locally

```bash
cd catalog-genius
npm install
npm run dev
```

## Test & Build

```bash
npm test
npm run build
```
