import { analyzeImageForensics } from './imageForensics.mjs';
import { buildShopifyCsv } from './shopifyExport.mjs';
import { checkImportedPhotos, publishingBlock } from './services/imageRights.mjs';
import { scrapeProductFromUrl } from './urlImporter.mjs';

export const MCP_PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = [
  {
    name: 'list_catalog_products',
    description:
      'List products stored in Catalog Genius along with prices, stock, and per-image AI disclosure statuses.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of products to return (default 20, max 100).',
        },
        onlyPublished: {
          type: 'boolean',
          description: 'When true, returns only published storefront products.',
        },
      },
    },
  },
  {
    name: 'import_product_from_url',
    description:
      'Fetch a public product webpage URL and extract structured product metadata (JSON-LD, OpenGraph, HTML) for Catalog Genius.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Public http(s) URL of the product page to import.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'check_image_authenticity',
    description:
      'Run content-based image forensics and C2PA provenance checks on an image data URL or base64 payload, returning a calibrated 5-tier disclosure status.',
    inputSchema: {
      type: 'object',
      properties: {
        imageDataUrl: {
          type: 'string',
          description: 'Base64 data URL (data:image/png;base64,... or jpeg/webp) of the image.',
        },
        sellerDeclaration: {
          type: 'string',
          enum: ['ai_generated', 'ai_modified', 'original', 'unsure'],
          description: 'Optional seller disclosure for the image.',
        },
      },
      required: ['imageDataUrl'],
    },
  },
  {
    name: 'export_shopify_csv',
    description:
      'Generate a Shopify-compatible product import CSV for Catalog Genius products.',
    inputSchema: {
      type: 'object',
      properties: {
        productIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional array of product IDs to export. Omit to export all products.',
        },
      },
    },
  },
];

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function jsonRpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function mapForensicsToDisclosureStatus(report, sellerDeclaration) {
  if (sellerDeclaration === 'ai_generated') return 'AI_GENERATED';
  if (sellerDeclaration === 'ai_modified') return 'AI_MODIFIED';
  if (report?.classification === 'likely_ai') return 'AI_SUSPECTED';
  if (report?.classification === 'potential_manipulation') return 'AI_MODIFIED';
  if (sellerDeclaration === 'original' && report?.classification === 'likely_authentic') {
    return 'SELLER_DECLARED_ORIGINAL';
  }
  return 'ORIGIN_UNVERIFIED';
}

export function getMcpDiscoveryMetadata(baseUrl = '') {
  return {
    name: 'catalog-genius-mcp',
    version: '1.0.0',
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: 'streamable-http',
    endpoint: baseUrl ? `${baseUrl.replace(/\/$/, '')}/api/mcp` : '/api/mcp',
    authentication: 'Bearer token via POST /api/auth/login (admin role required for write/forensics/export tools)',
    tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  };
}

export async function handleMcpJsonRpc(
  payload,
  { user = null, listAllProducts, urlImporterOptions = {} }
) {
  if (!payload || typeof payload !== 'object' || payload.jsonrpc !== '2.0' || !payload.method) {
    return {
      status: 400,
      body: jsonRpcError(payload?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request.'),
    };
  }

  const { id, method, params = {} } = payload;

  if (method === 'notifications/initialized') {
    return { status: 202, body: { ok: true } };
  }

  if (method === 'ping') {
    return { status: 200, body: jsonRpcResult(id, {}) };
  }

  if (method === 'initialize') {
    return {
      status: 200,
      body: jsonRpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: 'catalog-genius-mcp',
          version: '1.0.0',
        },
      }),
    };
  }

  if (method === 'tools/list') {
    return {
      status: 200,
      body: jsonRpcResult(id, { tools: MCP_TOOLS }),
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params?.name || '').trim();
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};

    if (!toolName) {
      return {
        status: 400,
        body: jsonRpcError(id, -32602, 'Tool name is required.'),
      };
    }

    if (toolName === 'list_catalog_products') {
      const all = await listAllProducts();
      const isAdmin = user?.role === 'admin';
      const onlyPublished = isAdmin ? Boolean(args.onlyPublished) : true;
      const limit = Math.min(100, Math.max(1, Number(args.limit) || 20));
      const filtered = (Array.isArray(all) ? all : [])
        .filter((p) => !onlyPublished || p.isPublished === true)
        .slice(0, limit)
        .map((p) => ({
          id: p.id,
          title: p.generatedTitle || p.productNameInput || 'Untitled',
          vendor: p.vendor || '',
          category: p.generatedCategory || '',
          price: p.askingPrice || '',
          published: p.isPublished === true,
          imageCount: Array.isArray(p.images) ? p.images.length : 0,
          disclosures: Array.isArray(p.images)
            ? p.images.map((img) => ({
                id: img.id,
                disclosureStatus: img.disclosureStatus || 'ORIGIN_UNVERIFIED',
              }))
            : [],
        }));

      const data = { count: filtered.length, scope: isAdmin ? 'admin' : 'public', products: filtered };
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
        }),
      };
    }

    // All remaining tools require admin authentication
    if (!user) {
      return {
        status: 401,
        body: jsonRpcError(id, -32001, 'Authentication required. Pass Authorization: Bearer <token>.'),
      };
    }
    if (user.role !== 'admin') {
      return {
        status: 403,
        body: jsonRpcError(id, -32003, 'Admin role required for this MCP tool.'),
      };
    }

    if (toolName === 'import_product_from_url') {
      try {
        const imported = await checkImportedPhotos(
          await scrapeProductFromUrl(args.url, urlImporterOptions),
          urlImporterOptions
        );
        return {
          status: 200,
          body: jsonRpcResult(id, {
            content: [{ type: 'text', text: JSON.stringify(imported, null, 2) }],
            structuredContent: imported,
          }),
        };
      } catch (err) {
        return {
          status: 200,
          body: jsonRpcResult(id, {
            isError: true,
            content: [
              {
                type: 'text',
                text: err instanceof Error ? err.message : 'Failed to import product from URL.',
              },
            ],
          }),
        };
      }
    }

    if (toolName === 'check_image_authenticity') {
      const imageDataUrl = String(args.imageDataUrl || '').trim();
      if (!imageDataUrl) {
        return {
          status: 400,
          body: jsonRpcError(id, -32602, 'imageDataUrl is required.'),
        };
      }
      const sellerDeclaration = args.sellerDeclaration
        ? String(args.sellerDeclaration)
        : undefined;
      const report = await analyzeImageForensics({ imageDataUrl });
      const disclosureStatus = mapForensicsToDisclosureStatus(report, sellerDeclaration);
      const data = {
        disclosureStatus,
        classification: report.classification,
        confidenceScore: report.confidenceScore,
        explanation: report.explanation,
        provenance: report.technicalEvidence?.c2pa || null,
        forensics: report,
      };
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
        }),
      };
    }

    if (toolName === 'export_shopify_csv') {
      const all = await listAllProducts();
      const idFilter = Array.isArray(args.productIds)
        ? new Set(args.productIds.map((x) => String(x)))
        : null;
      const selected = (Array.isArray(all) ? all : []).filter(
        (p) => !idFilter || idFilter.has(String(p.id))
      );
      const leftOut = selected
        .map((p) => ({ productId: p.id, reason: publishingBlock(p) }))
        .filter((p) => p.reason);
      const ready = selected.filter((p) => !leftOut.some((l) => l.productId === p.id));
      const csv = buildShopifyCsv(ready);
      const data = { exportedCount: ready.length, csv, leftOut };
      return {
        status: 200,
        body: jsonRpcResult(id, {
          content: [
            { type: 'text', text: csv },
            ...leftOut.map((p) => ({ type: 'text', text: `Not exported: ${p.reason}` })),
          ],
          structuredContent: data,
        }),
      };
    }

    return {
      status: 404,
      body: jsonRpcError(id, -32601, `Unknown MCP tool "${toolName}".`),
    };
  }

  return {
    status: 404,
    body: jsonRpcError(id, -32601, `Unsupported MCP method "${method}".`),
  };
}
