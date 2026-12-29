/** Examples for the Developers page. They hold placeholders only, never a real key. */
export const KEY = 'YOUR_API_KEY';

export const quickStart = (base: string) => `curl ${base}/api/v1/products?limit=5 \\
  -H "Authorization: Bearer ${KEY}"`;

export const createProduct = {
  curl: (base: string) => `curl -X POST ${base}/api/v1/products \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: tshirt-001" \\
  -d '{
    "name": "Oversized cotton T-shirt",
    "brand": "Loom",
    "price": "₹799",
    "stock": 12,
    "variants": [
      { "size": "M", "colour": "Black", "sku": "LOOM-M-BLK", "priceCents": 79900, "stock": 12 }
    ]
  }'`,
  javascript: (base: string) => `// Node.js 20 or later. Keep the key on your server, never in a web page.
const response = await fetch("${base}/api/v1/products", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.CATALOG_GENIUS_KEY}\`,
    "Content-Type": "application/json",
    "Idempotency-Key": "tshirt-001",
  },
  body: JSON.stringify({ name: "Oversized cotton T-shirt", brand: "Loom", price: "₹799", stock: 12 }),
});
const data = await response.json();
if (!response.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.id, data.status); // The product is a draft.`,
  python: (base: string) => `import os, requests

response = requests.post(
    "${base}/api/v1/products",
    headers={
        "Authorization": f"Bearer {os.environ['CATALOG_GENIUS_KEY']}",
        "Idempotency-Key": "tshirt-001",
    },
    json={"name": "Oversized cotton T-shirt", "brand": "Loom", "price": "₹799", "stock": 12},
    timeout=60,
)
data = response.json()
if not response.ok:
    raise RuntimeError(f"{data['error']['code']}: {data['error']['message']}")
print(data["id"], data["status"])  # The product is a draft.`,
};

export const generateImages = {
  curl: (base: string) => `# 1. Start the job. It answers at once with an ID.
curl -X POST ${base}/api/v1/images/generate \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{ "productId": "PRODUCT_ID", "instructions": "On a light oak table", "views": ["white-background"] }'

# 2. Ask every 5 to 10 seconds until the status is succeeded, failed or cancelled.
curl ${base}/api/v1/jobs/JOB_ID -H "Authorization: Bearer ${KEY}"

# 3. After a person has looked at the images, save the chosen ones to the product.
curl -X POST ${base}/api/v1/jobs/JOB_ID/approve \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{ "imageIds": ["IMAGE_ID"], "productId": "PRODUCT_ID", "confirm": true }'`,
  javascript: (base: string) => `const api = async (path, body) => {
  const response = await fetch("${base}/api/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: \`Bearer \${process.env.CATALOG_GENIUS_KEY}\`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
  return data;
};

let job = await api("/images/generate", { productId: "PRODUCT_ID", instructions: "On a light oak table" });
while (["queued", "running"].includes(job.status)) {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  job = await api(\`/jobs/\${job.id}\`);
}
if (job.status !== "succeeded") throw new Error(job.error?.message ?? job.status);
console.log(job.result.images);`,
  python: (base: string) => `import os, time, requests

session = requests.Session()
session.headers["Authorization"] = f"Bearer {os.environ['CATALOG_GENIUS_KEY']}"
base = "${base}/api/v1"

def check(response):
    data = response.json()
    if not response.ok:
        raise RuntimeError(f"{data['error']['code']}: {data['error']['message']}")
    return data

job = check(session.post(f"{base}/images/generate", timeout=60, json={
    "productId": "PRODUCT_ID", "instructions": "On a light oak table",
}))
while job["status"] in ("queued", "running"):
    time.sleep(5)
    job = check(session.get(f"{base}/jobs/{job['id']}", timeout=60))
print(job["status"], job["result"])`,
};

export const bulkJob = {
  curl: (base: string) => `# 1. Start the job. "images" also makes pictures; "import" uses no AI.
curl -X POST ${base}/api/v1/bulk/jobs \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: spring-list-1" \\
  -d '{
    "mode": "listings",
    "products": [
      { "name": "Oversized cotton T-shirt", "brand": "Loom", "sku": "LOOM-1", "price": "₹799", "stock": 0 },
      { "name": "Canvas tote", "sku": "TOTE-1", "price": "₹349", "stock": 20 }
    ]
  }'

# 2. Follow it. Every item shows its steps, and why it failed if it did.
curl ${base}/api/v1/bulk/jobs/JOB_ID -H "Authorization: Bearer ${KEY}"

# 3. Correct a failed item and run only that one again.
curl -X POST ${base}/api/v1/bulk/jobs/JOB_ID/retry \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{ "items": [{ "index": 1, "changes": { "price": "₹399" } }] }'

# 4. After a person has looked at the drafts, publish them.
curl -X POST ${base}/api/v1/bulk/jobs/JOB_ID/publish \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{ "confirm": true }'`,
};

export const checkFidelity = {
  curl: (base: string) => `curl -X POST ${base}/api/v1/images/validate \\
  -H "Authorization: Bearer ${KEY}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "image": { "imageId": "IMAGE_ID" },
    "product": { "name": "Oversized cotton T-shirt", "brand": "Loom", "colour": "Black" },
    "referenceImages": [{ "url": "https://example.com/your-real-photo.jpg" }]
  }'`,
};

export const exportCatalog = {
  curl: (base: string) => `# Products with unconfirmed photo rights are left out. X-Left-Out-Count says how many.
curl ${base}/api/v1/exports/shopify.csv \\
  -H "Authorization: Bearer ${KEY}" -o products.csv -D -

# The same for WooCommerce. Ask for JSON to also get the warnings.
curl ${base}/api/v1/exports/woocommerce.csv \\
  -H "Authorization: Bearer ${KEY}" -H "Accept: application/json"`,
};

export const claudeCode = (base: string) => `claude mcp add --transport http catalog-genius ${base}/api/mcp \\
  --header "Authorization: Bearer ${KEY}"`;

export const mcpConfig = (base: string) =>
  JSON.stringify(
    { mcpServers: { 'catalog-genius': { type: 'http', url: `${base}/api/mcp`, headers: { Authorization: `Bearer ${KEY}` } } } },
    null,
    2
  );

export const ERRORS: Array<[string, string, string]> = [
  ['400', 'INVALID_INPUT', 'A field is missing, unknown or has the wrong type. "details" names each field.'],
  ['401', 'INVALID_API_KEY, API_KEY_EXPIRED, API_KEY_REVOKED', 'Check the key, or create a new one.'],
  ['403', 'INSUFFICIENT_SCOPE, AI_NOT_ENABLED', 'The key lacks a permission, or AI is off for the workspace.'],
  ['404', 'PRODUCT_NOT_FOUND, JOB_NOT_FOUND', 'It does not exist in your workspace.'],
  ['409', 'IDEMPOTENCY_KEY_REUSED, JOB_RUNNING, JOB_FINISHED, NOTHING_FAILED', 'The request does not fit the current state.'],
  ['422', 'IMPORT_FAILED', 'The web page could not be read.'],
  ['429', 'RATE_LIMITED, CREDIT_LIMIT_REACHED', 'Wait for the number of seconds in the Retry-After header.'],
  ['502', 'AI_FAILED, GEMINI_ERROR', 'The AI or search provider failed. Try again later.'],
  ['503', 'GEMINI_NOT_CONFIGURED, STORE_NOT_CONFIGURED', 'The server is missing a service that this request needs.'],
];
