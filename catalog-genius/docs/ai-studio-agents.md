# AI Studio: two agents, one workflow

## Architecture

Before: five manual steps in the browser, each calling its own route, with Gemini (or Qwen) image generation, a fidelity review and a separate image-origin check.

Now:

```
AI Studio screen -> /api/studio/workflows -> orchestrator -> AI Studio agent ----MCP---> shared services
                                                         \-> Copyright agent --MCP--/
```

| Part | File |
| --- | --- |
| Routes, input checks, streaming, ownership | `server/studioWorkflowRoutes.mjs` |
| Order of stages, saving, retries, time limits, cancellation, licence policy | `server/agents/workflowOrchestrator.mjs` |
| The agents | `server/agents/studioAgent.mjs`, `server/agents/copyrightAgent.mjs` |
| MCP servers and which agent may use which tool | `server/mcp/agentServer.mjs` |
| MCP tools and result schemas | `server/mcp/studioTools.mjs`, `copyrightTools.mjs`, `toolSchemas.mjs` |
| Photo search, ranking, licences, pixel work, generation, storage | `server/services/` |
| Screen | `src/components/studio/`, `src/api/studioWorkflows.ts` |

The five manual steps are unchanged under **Manual tools**, and both views use the same generation and saving code.

The agents are task-specific code with tools, not free-running chat models. The order is fixed; Gemini is used inside tools (reading references, making images, reviewing them, writing the listing). Licence statuses come from fixed rules, never from a model.

## How the agents communicate

Each agent has its own MCP server, built with the official TypeScript SDK (v2). Messages go through the SDK's HTTP handler inside the server process, so no port is opened. Tools exchange IDs and typed results, not image data. An agent cannot see or call a tool that is not on its list. The public MCP endpoint at `/api/mcp` is separate and is described in `public-api.md`; its image jobs run this same workflow.

| Agent | Tools |
| --- | --- |
| AI Studio | `analyze_product_context`, `search_product_references`, `rank_reference_images`, `analyze_reference_image`, `construct_generation_prompt`, `generate_product_images`, `enhance_product_images`, `validate_generated_images`, `generate_listing_copy`, `get_generation_status`, `update_product_record`, `get_copyright_report` |
| Copyright | `inspect_source_licence`, `evaluate_commercial_use`, `check_attribution_requirements`, `assess_image_licensing`, `get_copyright_report` |
| Both | `get_product_context`, `get_reference_metadata`, `get_workflow_status` |

Every tool takes `workflowId`. Some also take `referenceId`, `imageId` or `planIndex`. Failures return `isError` with a code in `_meta["catalog-genius/code"]`. The copyright agent uses `inspect_source_licence` and `assess_image_licensing` in the normal run; the second includes the commercial-use and attribution checks, which are also available as separate tools.

## Reference photos and licences

`STEEL_API_KEY` turns on product research with [Steel](https://docs.steel.dev), a cloud browser service. It is step 2 of the AI Studio agent (`search_product_references`), not an agent of its own. Steel is not a search engine, so the app decides where to look:

1. Links the seller gave (**Product page links**, or the **Reference URLs** column in Bulk Studio).
2. Source pages already recorded on the product's photos.
3. The brand's own site: `www.<brand>.com`, kept only if the page names the brand, then its product links or its own search page.
4. A public web search (DuckDuckGo's plain HTML page). User posts and paid stock libraries are never opened. `REFERENCE_WEB_SEARCH=off` skips this step.
5. Openly licensed photos from the Wikimedia Commons API, which needs no browser.

It stops after step 3 or 4 once three pages with photos were found; step 5 always runs. Without a Steel key the whole step is skipped and images are made from uploads and details.

| File | Role |
| --- | --- |
| `server/services/steelClient.mjs` | The only code that talks to Steel: scrape, one search session, release, limits, retries, error codes, logs |
| `server/services/robots.mjs` | Reads and follows `robots.txt` |
| `server/services/pageExtraction.mjs` | Product facts, photos, links and search forms out of a page |
| `server/services/steelReferences.mjs` | The order above, time and page limits, cache, source log |
| `server/services/references.mjs` | Checks that photos open, removes repeats, ranks |

**Scrape or session.** Pages are read with Steel's quick scrape. A browser session opens only when a brand's site has a search box but no search address, at most once per product. It uses Steel's commands API over HTTP, so no Playwright or browser is needed on Vercel. The session is released in a `finally` block, also after a cancel, and has a 60-second life of its own in case the server stops.

**Limits.** 8 pages and 75 seconds per product, 3 open requests and 18 starts a minute per server process. Vercel may run several processes, so Steel's own limit can still answer 429; that is retried once if Steel asks for 15 seconds or less. A refused key, used-up credit or repeated 429 stops further requests at once. Results are cached in memory for 30 minutes.

**Closed sites.** Every page is checked against `robots.txt` first. A login, a CAPTCHA or a refusal (401, 403, 429 and so on) is recorded under **Where we looked** and the next source is tried. No proxy, CAPTCHA solving or stealth option is used, and private addresses are refused.

**Photos.** Each candidate is opened once to check its status, type, size and content, and its bytes are dropped. Broken, blank, repeated and small photos (under 200 pixels) are left out with a reason. Paid stock photos are not downloaded. A photo is downloaded again for the image model only after the licence check allows it, three at most. External photos are never saved as product photos.

Each reference holds the page address, domain, page title, photo address, measured size, alt text, the name, brand, model and colour that the page states, how it was found (`origin`), `extractionStatus` and the time. What a page does not state is `null`.

`workflow.research` counts the real Steel requests and sessions of a run. Each request is logged as `steel.request` with its kind, host, result and time, never with the key or full address.

| Status | Meaning | Used? |
| --- | --- | --- |
| `PERMITTED` | The licence found covers commercial, modified use | Yes |
| `ATTRIBUTION_REQUIRED` | Allowed with credit | Yes, and the credit line is shown |
| `REVIEW_REQUIRED` | Evidence is mixed, or it is a brand or retailer site without stated permission | Only if the user approves it and confirms their rights |
| `UNKNOWN` | No licence found | Same as above |
| `RESTRICTED` | Terms forbid this use, or paid stock | Never |

A seller can confirm their rights for the links they give in a Bulk Studio file. That covers unclear photos from those pages, never `RESTRICTED` ones.

This is an assessment of evidence, not legal advice. "Official brand" is inferred from the domain name only.

Search results are not kept longer than needed. They are cached in memory for 30 minutes. A saved run drops them when its images are approved or it is cancelled, and otherwise after one hour without changes. The source link and licence assessment of photos that were used are kept.

## Step 5: checks and corrections

Step 5 is part of the AI Studio agent, not an agent or service of its own. `validate_generated_images` makes one Gemini review call per finished image (the same review as the manual studio) plus file checks. `server/services/fidelityCheck.mjs` holds the rules that turn the answers into a result:

| Check | Looks at |
| --- | --- |
| Same product | Product, brand and model |
| Product details | Shape, colour, material, logo and text, against the references and the seller's details |
| Visible defects | Warped or duplicated parts, garbled text, stray objects |
| Reference photos | Differences from the photos used |
| Picture quality | Sharpness, light, composition, size, shape and blank output |

A wrong product, a score below 70, a fault marked major or a blank image counts as a significant mismatch. The orchestrator then passes typed corrections (`attribute`, `problem`, `instruction`, `severity`) to step 4 as the `correction` input of `generate_product_images`. The faulty image is edited, or made again from the plan if it shows the wrong product. It is then enhanced and checked again.

`STUDIO_MAX_CORRECTIONS` sets how often one image may go back (default 2, 0 to 5, 0 turns it off). Each attempt is one more paid image generation and one more review. The best attempt is shown; the others are kept under **Attempts not used**. If a mismatch remains, the image is shown with a warning. An outage of the review is never treated as a mismatch.

Without a reference photo, the review still looks for defects and contradictions with the seller's details, but "Same product" and "Reference photos" say "Not checked" and the image never gets "Checks passed".

These are a model's judgements, not measurements. A person still approves every image.

## Runs

- Progress is a server-sent event stream of real stage states. Work continues if the page is closed.
- A run saves after each image. Near Vercel's 300-second limit it saves, stops as `interrupted`, and the page starts the next request. Finished stages and images are not repeated.
- If the page is closed at that moment, the run waits under **Recent** until someone presses **Continue**.
- Each admin sees only their own workflows, uploads and unsaved images. Up to three run at once per admin.
- Enhancement in the run changes only light, contrast, size and padding. The **Enhance** button asks the image model for an edit and makes a new version. Originals are kept.
- Nothing is published. Approving saves to a draft, or adds images to a product the user picks.

## API

All routes need an admin login. Errors are `{ "error", "code" }`.

| Request | Purpose |
| --- | --- |
| `POST /api/studio/workflows` | Create: `productInfo`, `instructions`, `settings`, `productId` |
| `GET /api/studio/workflows`, `GET .../:id` | List own runs, read one |
| `POST .../:id/run` | Start, retry or continue; streams `workflow` and `end` events |
| `POST .../:id/cancel` | Cancel |
| `POST .../:id/references/review` | `approvedIds`, `confirmRights`, optional `rights` (see Image rights) |
| `POST .../:id/regenerate` | New version: optional `prompt`, `views` |
| `POST .../:id/images/:imageId/enhance` | New version of one image: `instruction` |
| `POST .../:id/approve` | `imageIds`, `productId`, `applyListing` |

Reference uploads use the existing `POST /api/studio/sessions/:sessionId/references`, which needs `rights` (see Image rights).

## Bulk AI Studio

A batch is a saved list of products. Each product runs as one Automatic workflow, so there is no second image generator.
Code: `shared/spreadsheet.mjs` and `shared/xlsx/` (files), `shared/bulkRows.mjs` (row rules and limits),
`server/services/bulkBatches.mjs` (runs), `server/services/batchStore.mjs` (storage), `src/components/bulk/` (screen).

- `POST /api/admin/bulk-batches` saves the rows. Photos follow one per request, then each product is started with
  `POST /api/admin/bulk-batches/:id/items/:index/run`. Running a finished product again does nothing and costs nothing.
- Columns for research and prompts: **Image Prompt** or **Generation Instructions** (this row's wish), **Reference URLs** (product pages, up to 5)
  and **Model**. Each row's prompt is built from the style, its own wish, the instruction for every product, its details and its references.
- Links in **Reference URLs** are always opened. The wider search runs only if it is switched on and the row has no photo of its own.
- `research` on each product and `researchPages` on the batch count the pages that were really opened.
- Modes: `images` (text and images), `photos` (images only; an existing product keeps its text, price and stock), `listings` and `import`.
  The Product Catalog uses `photos` for products without an image.
- The open page starts at most 2 products at a time (`BULK_CONCURRENCY`, 1 to 3). A closed page can be continued later from the saved state.
- Limits: 100 rows, 20 products with images that are not reviewed yet, 4 photos per product, 1 to 4 images per product.
  Workflows with unreviewed bulk images are never removed by the 40-workflow clean-up.
- Credits: 2 for AI text and 1 per image made, charged once and only for finished work. Importing without AI is free.
- A missing key, used-up quota or too few credits pauses the batch. Other failures stop only their own product.
- `providerCalls` on each product counts the real requests to the image model, including failed ones.
- Generated images reach a product only through `POST .../approve`. Nothing is published.
- Pictures in Excel are placed by their anchor in the sheet. Pictures without one clear row are shown to the user, and
  unreadable ones are named with their sheet and row.
- Exports read the saved products. A CSV file can hold only links to photos. The Excel export also holds the pictures, and
  can be imported again. The `Product ID` column ties each row to its product.

## Data

SQLite gets one new table, `studio_workflows`, created at start-up. On Vercel the same records are in `studioWorkflows` in the state document, limited to the newest 40. No existing table or record is changed.

When images are stored in Redis, generated PNGs are saved at full size as high-quality JPEG (WebP if transparent), because the same small database holds the catalog. Uploads, and images in any other storage, are kept as they are.

SQLite keeps batches in the `bulk_batches` table, which is created at start. The Vercel backend keeps them in `bulkBatches` in the state document.

## Tests

`npm test` runs everything. `server/studio-workflow.test.mjs` runs the same scenarios on both backends. Steel, Gemini and source websites are simulated there by `server/testing/outsideWorld.mjs`; no test calls a live service. `server/steel-research.test.mjs` covers the research on its own, with the real Steel SDK and simulated answers. For a live check, use **Test connection** at Steel under **MCP & Connectors**: it opens one page for real.

## Image rights

The rules are in `server/services/imageRights.mjs` and both backends use them. Each product photo has a `rights` record: `basis` (`OWN_PHOTO`, `BRAND_PERMISSION`, `LICENSED`, `WEB_LICENCE` or `UNCONFIRMED`), who confirmed it and when (set by the server), the source, licence, credit line and note.

- **Uploads** need `rights: { basis, confirmed: true, licenceName, licenceUrl, creditLine, note }`. Without it the answer is 400 `RIGHTS_NOT_CONFIRMED` and nothing is saved. `LICENSED` needs a licence name or link, and `BRAND_PERMISSION` needs a note.
- **Photos from links** go through the licence check. A found licence is recorded as `WEB_LICENCE`, a restricted photo is left out, and anything else starts as `UNCONFIRMED`.
- **Confirming a saved photo:** send `rightsConfirmation` on that image in a product create or update. A `rights` record sent by the browser is ignored.
- **Publishing** a product with an `UNCONFIRMED` photo is refused with `RIGHTS_UNCONFIRMED`, and so are Shopify pushes. Drafts can be saved.
- **Photos without a record** were there before this feature. They show as "Rights not recorded" and are never blocked or confirmed automatically.
- **AI images** take the rights of the photos they were made from: every credit is kept and the strictest basis applies. An image made without photos has `basis: null`.
- **Shoppers** only receive `credit`. Exports put credits at the end of the description.

## Copywriting Agent

Fills in the product form from a rough description. It is separate from the Copyright & Licensing Agent, which only assesses licences.

- `POST /api/studio/copywriting/suggest` (admin) with `{ prompt, confirmed, fields?, previous? }`. It returns `suggestions`, `leftOut`, `toConfirm` and `model`, and saves nothing. Code: `server/agents/copywritingAgent.mjs`.
- Uses `GEMINI_API_KEY` and `GEMINI_TEXT_MODEL`. Without a key it answers 503; there is no made-up fallback.
- `server/services/copyFacts.mjs` compares every answer with the seller's own words. Brand, price, SKU, colours, sizes, material, dimensions and specifications must appear there, and sentences with other factual claims are removed. The word list is finite, so a person still reviews the text.
- The form fills empty fields only (`src/utils/productDraft.ts`). Reviewed values are sent as `copy` when a workflow is created and are placed over the drafted listing by `server/services/approvedCopy.mjs`. Suggestions nobody reviewed are named in the product's `listingConfidenceNotes`.
