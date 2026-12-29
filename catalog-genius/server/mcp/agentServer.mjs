import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { COPYRIGHT_TOOLS } from './copyrightTools.mjs';
import { STUDIO_TOOLS, summarizeReference } from './studioTools.mjs';
import * as shapes from './toolSchemas.mjs';

const { workflowInput } = shapes;
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const SHARED_TOOLS = [
  {
    name: 'get_product_context',
    description: 'Returns the product details exactly as the seller gave them, with the instructions and settings.',
    input: workflowInput,
    output: z.object({ productId: z.string().nullable(), product: shapes.productContext, instructions: z.string() }),
    annotations: readOnly,
    handler: async (_args, { workflow }) => ({
      productId: workflow.productId,
      product: workflow.productInfo,
      instructions: workflow.instructions,
    }),
  },
  {
    name: 'get_reference_metadata',
    description: 'Returns the reference photos in this workflow with their source, score and licence status.',
    input: workflowInput,
    output: z.object({ references: z.array(shapes.referenceSummary) }),
    annotations: readOnly,
    handler: async (_args, { workflow }) => ({ references: workflow.references.map(summarizeReference) }),
  },
  {
    name: 'get_workflow_status',
    description: 'Returns the real state of every stage of the workflow.',
    input: workflowInput,
    output: shapes.workflowStatus,
    annotations: readOnly,
    handler: async (_args, { workflow }) => ({
      workflowId: workflow.id,
      status: workflow.status,
      version: workflow.version,
      stages: workflow.stages.map(({ id, label, status, detail }) => ({ id, label, status, detail })),
      warnings: workflow.warnings,
    }),
  },
];

/**
 * The one place that says which agent may use which tool. A tool an agent may not use is
 * absent from its server, so it can be neither listed nor called.
 */
const pick = (names) => [...STUDIO_TOOLS, ...COPYRIGHT_TOOLS, ...SHARED_TOOLS].filter((t) => names.includes(t.name));
const names = (tools) => tools.map((t) => t.name);

export const AGENT_TOOLS = {
  studio: pick([...names(STUDIO_TOOLS), ...names(SHARED_TOOLS), 'get_copyright_report']),
  copyright: pick([...names(COPYRIGHT_TOOLS), ...names(SHARED_TOOLS)]),
};

const RETRYABLE = new Set(['RATE_LIMITED', 'NETWORK_ERROR']);

function toolError(err) {
  const code = typeof err?.code === 'string' ? err.code : 'TOOL_ERROR';
  // Only messages written for people are passed on; anything else stays in the server log.
  const safe = Number.isInteger(err?.statusCode);
  return {
    isError: true,
    content: [{ type: 'text', text: safe ? err.message : 'The tool failed unexpectedly.' }],
    _meta: {
      'catalog-genius/code': code,
      'catalog-genius/retryable': RETRYABLE.has(code) || (code === 'GEMINI_ERROR' && [500, 503].includes(err?.statusCode)),
    },
  };
}

export function createAgentServer(role, run) {
  const server = new McpServer({ name: `catalog-genius-${role}`, version: '1.0.0' });
  for (const tool of AGENT_TOOLS[role]) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: z.strictObject(tool.input),
        outputSchema: tool.output,
        annotations: tool.annotations,
      },
      async (args, ctx) => {
        const startedAt = Date.now();
        const log = (fields) =>
          console.info(
            JSON.stringify({ event: 'agent.tool', agent: role, tool: tool.name, workflowId: run.workflow.id, ms: Date.now() - startedAt, ...fields })
          );
        try {
          if (args.workflowId !== run.workflow.id) {
            throw Object.assign(new Error('That workflow is not available to this agent.'), { statusCode: 403, code: 'WRONG_WORKFLOW' });
          }
          const result = await tool.handler(args, run, ctx.mcpReq.signal);
          log({ ok: true });
          return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (err) {
          const failure = toolError(err);
          log({ ok: false, code: failure._meta['catalog-genius/code'], error: err?.name || 'Error' });
          if (!Number.isInteger(err?.statusCode) && !ctx.mcpReq.signal.aborted) console.error('agent.tool failure', tool.name, err);
          return failure;
        }
      }
    );
  }
  return server;
}

export class AgentToolError extends Error {
  constructor(tool, code, message, retryable = false) {
    super(message);
    this.name = 'AgentToolError';
    this.tool = tool;
    this.code = code;
    this.retryable = retryable;
  }
}

/**
 * Connects an agent to its own MCP server. Messages go through the SDK's HTTP handler,
 * which runs in this process, so there is no open port and no extra network hop.
 */
export async function connectAgent(role, run) {
  const handler = createMcpHandler(() => createAgentServer(role, run));
  const client = new Client({ name: `catalog-genius-${role}-agent`, version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://agents.internal/mcp'), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    })
  );
  return {
    role,
    listTools: async () => (await client.listTools()).tools,

    async call(tool, args = {}, { timeoutMs = 60_000, signal } = {}) {
      let result;
      try {
        result = await client.callTool(
          { name: tool, arguments: { workflowId: run.workflow.id, ...args } },
          { timeout: timeoutMs, signal }
        );
      } catch (err) {
        if (signal?.aborted) throw new AgentToolError(tool, 'CANCELLED', 'The run was cancelled.');
        if (err?.code === 'REQUEST_TIMEOUT') {
          throw new AgentToolError(tool, 'TOOL_TIMEOUT', `This step took longer than ${Math.round(timeoutMs / 1000)} seconds.`);
        }
        throw new AgentToolError(tool, 'MCP_ERROR', `The agent tool "${tool}" is not available.`);
      }
      if (result.isError) {
        throw new AgentToolError(
          tool,
          result._meta?.['catalog-genius/code'] || 'INVALID_TOOL_INPUT',
          result.content?.[0]?.text || 'The tool failed.',
          Boolean(result._meta?.['catalog-genius/retryable'])
        );
      }
      return result.structuredContent;
    },

    async close() {
      await client.close();
      await handler.close();
    },
  };
}
