import { z } from 'zod';
import { SCOPES } from './accounts.mjs';
import { OPERATIONS } from './operations.mjs';

const toSchema = (schema, io) => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' });
  return rest;
};

export const pathParams = (path) => [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

/** The query fields a GET or DELETE route takes, with their JSON types. */
export function querySchema(operation) {
  const { properties = {}, required = [] } = toSchema(operation.schema, 'input');
  const inPath = pathParams(operation.http[1]);
  return Object.entries(properties)
    .filter(([name]) => !inPath.includes(name) && !(operation.http[0] === 'DELETE' && name === 'confirm'))
    .map(([name, schema]) => ({ name, schema, required: required.includes(name) }));
}

const ERROR = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message', 'requestId'],
      properties: {
        code: { type: 'string', example: 'INVALID_INPUT' },
        message: { type: 'string' },
        requestId: { type: 'string' },
        details: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, problem: { type: 'string' } } } },
      },
    },
  },
};

export function buildOpenApi(baseUrl) {
  const paths = {};
  const errors = Object.fromEntries(
    Object.entries({
      400: 'The input is not valid', 401: 'The key is missing, wrong, expired or revoked', 403: 'The key may not do this',
      404: 'Not found in your workspace', 409: 'Conflicts with the current state', 429: 'A limit is reached. Wait for Retry-After seconds',
      502: 'An AI or search provider failed', 503: 'A needed service is not configured or not available',
    }).map(([status, description]) => [status, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])
  );
  const routes = OPERATIONS.flatMap((operation) => [operation.http, ...operation.aliases.map((a) => [...a, operation.http[2]])].map((http, i) => ({ operation, http, i })));
  for (const { operation, http, i } of routes) {
    const [method, path, status = 200] = http;
    const hasBody = ['POST', 'PATCH'].includes(method);
    const parameters = pathParams(path).map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
    let requestBody;
    if (hasBody) {
      const schema = toSchema(operation.schema, 'input');
      for (const name of [...pathParams(path), 'idempotencyKey']) delete schema.properties[name];
      schema.required = (schema.required || []).filter((name) => name in schema.properties);
      if (!schema.required.length) delete schema.required;
      if (Object.keys(schema.properties).length) requestBody = { required: Boolean(schema.required), content: { 'application/json': { schema } } };
      if (operation.idempotent) parameters.push({ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' }, description: 'Repeating a request with the same key returns the first result.' });
    } else {
      parameters.push(...querySchema(operation).map((q) => ({ ...q, in: 'query', ...(q.schema.type === 'array' && { style: 'form', explode: false }) })));
    }
    (paths[path] ||= {})[method.toLowerCase()] = {
      operationId: i ? `${operation.name}_${i + 1}` : operation.name, // An ID can be used once.
      summary: operation.title,
      description: `${operation.description}\n\nPermission: ${operation.scopes.map((s) => `\`${s}\``).join(', ')}.`,
      tags: [operation.group],
      ...(parameters.length && { parameters }),
      ...(requestBody && { requestBody }),
      responses: {
        [status]: {
          description: 'Success',
          content: {
            'application/json': { schema: toSchema(operation.output, 'output') },
            ...(path.endsWith('.csv') && { 'text/csv': { schema: { type: 'string' } } }),
          },
        },
        ...errors,
      },
    };
  }
  const file = (summary, names) => ({
    get: {
      summary, tags: ['AI and images'], description: 'Permission: `catalog:read`.',
      parameters: names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
      responses: { 200: { description: 'The image file', content: { 'image/*': { schema: { type: 'string', format: 'binary' } } } }, ...errors },
    },
  });
  paths['/images/{imageId}/content'] = file('Download an image', ['imageId']);
  paths['/products/{productId}/images/{imageId}'] = file('Download a product photo', ['productId', 'imageId']);
  return {
    openapi: '3.1.0',
    info: {
      title: 'Catalog Genius API',
      version: '1.0.0',
      description: `Products, AI images, orders and exports of one workspace.\n\nPermissions:\n${Object.entries(SCOPES).map(([k, v]) => `- \`${k}\`: ${v}`).join('\n')}`,
    },
    servers: [{ url: `${baseUrl}/api/v1` }],
    security: [{ apiKey: [] }],
    paths,
    components: {
      securitySchemes: { apiKey: { type: 'http', scheme: 'bearer', description: 'Your API key, such as cg_test_...' } },
      schemas: { Error: ERROR },
    },
  };
}
