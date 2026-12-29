import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { AuthUser } from '../../types/catalog';
import type { McpServerInfo } from '../../types/developer';
import { Eyebrow, PillButton, SegmentedControl } from '../ui/editorial';
import { ApiAccessPanel } from './ApiAccessPanel';
import { CodeBlock } from './CodeBlock';
import { bulkJob, checkFidelity, claudeCode, createProduct, ERRORS, exportCatalog, generateImages, mcpConfig, quickStart } from './examples';

type Language = 'curl' | 'javascript' | 'python';
const LANGUAGES: Array<{ value: Language; label: string }> = [
  { value: 'curl', label: 'cURL' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
];

interface Route {
  method: string;
  path: string;
  summary: string;
  description: string;
}

const Section: React.FC<{ id: string; title: string; children: React.ReactNode }> = ({ id, title, children }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="space-y-3 border-t border-line pt-8">
    <h2 id={`${id}-title`} className="font-serif text-2xl text-espresso">{title}</h2>
    {children}
  </section>
);

const TestConnection: React.FC = () => {
  const [key, setKey] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    setResult(await api.testApiKey(key.trim()));
    setBusy(false);
  };
  return (
    <form onSubmit={test} className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <label className="block text-xs text-muted">
        Paste a key to check it. It is sent only to this website and is not saved.
        <input type="password" autoComplete="off" required value={key} onChange={(e) => setKey(e.target.value)} placeholder="cg_test_..." className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 font-mono text-sm text-espresso" />
      </label>
      <PillButton type="submit" variant="primary" disabled={busy}>{busy ? 'Testing…' : 'Test connection'}</PillButton>
      {result && <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-espresso' : 'text-terracotta-deep'}`}>{result.text}</p>}
    </form>
  );
};

/** Public documentation, with key management for people who are signed in. */
export const DevelopersPage: React.FC<{ user: AuthUser | null }> = ({ user }) => {
  const base = window.location.origin;
  const [language, setLanguage] = useState<Language>('curl');
  const [mcp, setMcp] = useState<McpServerInfo | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    document.title = 'Developers | Catalog Genius';
    Promise.all([api.getMcpServerInfo(), api.getOpenApi()])
      .then(([info, spec]) => {
        setMcp(info);
        setRoutes(
          Object.entries(spec.paths).flatMap(([path, methods]) =>
            Object.entries(methods).map(([method, op]) => ({ method: method.toUpperCase(), path, summary: op.summary, description: op.description }))
          )
        );
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'The reference could not be loaded.'));
  }, []);

  const pick = (examples: Partial<Record<Language, (b: string) => string>>) => (examples[language] || examples.curl)!(base);
  const label = (examples: Partial<Record<Language, unknown>>) => LANGUAGES.find((l) => l.value === (examples[language] ? language : 'curl'))!.label;

  return (
    <div className="min-h-screen bg-canvas text-espresso">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <a href="/" className="font-serif text-xl">Catalog Genius</a>
          <nav aria-label="On this page" className="flex flex-wrap gap-4 text-sm text-muted">
            {[['access', 'API keys'], ['start', 'Quick start'], ['mcp', 'MCP'], ['reference', 'Reference'], ['errors', 'Errors']].map(([id, text]) => (
              <a key={id} href={`#${id}`} className="hover:text-espresso">{text}</a>
            ))}
            <a href={user?.role === 'admin' ? '/admin' : '/'} className="hover:text-espresso">{user ? 'Back to the app' : 'Sign in'}</a>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-10 px-4 py-10">
        <div className="space-y-3">
          <Eyebrow>Developers</Eyebrow>
          <h1 className="font-serif text-4xl">Use Catalog Genius from your own software</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted">
            Create products, make and check product images, and export your catalog over a REST API. AI assistants can do the same through MCP. Both use the same keys, permissions and limits.
          </p>
          <p className="text-sm">API address: <code className="font-mono">{base}/api/v1</code></p>
        </div>

        <Section id="access" title="API keys">
          {user ? <ApiAccessPanel /> : (
            <p className="text-sm text-muted">
              <a href="/" className="text-terracotta-deep underline">Sign in or create an account</a>, then come back to this page to make a test workspace and a key.
            </p>
          )}
        </Section>

        <Section id="start" title="Quick start">
          <p className="text-sm text-muted">
            Send your key in the Authorization header of every request. A key in the web address is never accepted. Keep keys on your server, not in a web page or an app.
          </p>
          <CodeBlock title="List your products" code={quickStart(base)} />
          <TestConnection />
        </Section>

        <Section id="workflows" title="Common tasks">
          <SegmentedControl label="Language of the examples" value={language} options={LANGUAGES} onChange={setLanguage} />
          <h3 className="text-sm font-medium">Create a product</h3>
          <p className="text-sm text-muted">
            New products are drafts. Prices are in rupees. Stock 0 means sold out. With an Idempotency-Key, a repeated request returns the first result for 24 hours and creates nothing twice.
          </p>
          <CodeBlock title={label(createProduct)} code={pick(createProduct)} />
          <h3 className="pt-3 text-sm font-medium">Generate images with a job</h3>
          <p className="text-sm text-muted">
            Images take a minute or more, so the API returns a job ID at once. Nothing is added to a product until you approve it.
          </p>
          <CodeBlock title={label(generateImages)} code={pick(generateImages)} />
          <h3 className="pt-3 text-sm font-medium">Run many products in one job</h3>
          <p className="text-sm text-muted">
            Up to 100 products, or 20 with images. One failed product does not stop the others, and nothing is published until you say so. A job with images ends with needs_review: send the chosen images to /bulk/jobs/JOB_ID/review.
          </p>
          <CodeBlock title="cURL" code={bulkJob.curl(base)} />
          <h3 className="pt-3 text-sm font-medium">Check that an image shows the real product</h3>
          <CodeBlock title="cURL" code={checkFidelity.curl(base)} />
          <h3 className="pt-3 text-sm font-medium">Export the catalog</h3>
          <CodeBlock title="cURL" code={exportCatalog.curl(base)} />
        </Section>

        <Section id="mcp" title="Connect an AI assistant with MCP">
          <p className="text-sm text-muted">
            Address: <code className="font-mono text-espresso">{base}/api/mcp</code>. Transport: Streamable HTTP.
            {mcp && ` Protocol versions: ${mcp.protocolVersions.join(', ')}.`} The assistant sees only the tools that your key allows.
          </p>
          <CodeBlock title="Claude Code" code={claudeCode(base)} />
          <CodeBlock title="Clients with a JSON configuration, such as Cursor" code={mcpConfig(base)} />
          {mcp && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {mcp.tools.map((t) => (
                <li key={t.name} className="rounded-xl border border-line bg-surface p-3 text-xs">
                  <p className="font-mono text-espresso">{t.name}</p>
                  <p className="mt-0.5 text-muted">{t.description}</p>
                  <p className="mt-1 text-muted">Permission: {t.scopes.join(', ')}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="reference" title="REST reference">
          <p className="text-sm text-muted">
            The <a href="/api/v1/openapi.json" className="text-terracotta-deep underline">OpenAPI file</a> has every field and can be opened in Postman and similar tools. Lists return nextCursor; send it back as cursor to get the next page.
          </p>
          {loadError && <p role="alert" className="text-sm text-terracotta-deep">{loadError}</p>}
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {routes.map((r) => (
              <details key={`${r.method} ${r.path}`} className="px-4 py-2.5">
                <summary className="cursor-pointer text-sm">
                  <span className="inline-block w-16 font-mono text-xs">{r.method}</span>
                  <code className="break-all font-mono text-xs">{r.path}</code>
                  <span className="ml-2 text-xs text-muted">{r.summary}</span>
                </summary>
                <p className="mt-2 whitespace-pre-line text-xs text-muted">{r.description}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section id="limits" title="Limits">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>Each key has a limit of requests per minute. RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset show where you are.</li>
            <li>AI work uses credits from a daily limit that resets at 00:00 UTC: 1 for each generated image, 2 for listing text, 1 for a photo search or an image check. Failed and unused work gives them back.</li>
            <li>When a limit is reached, the answer is 429 and Retry-After says how many seconds to wait.</li>
            <li>A request can be up to 4.4 MB. An image inside a request can be up to 3 MB; an image from a web address up to 7 MB.</li>
          </ul>
        </Section>

        <Section id="errors" title="Errors">
          <CodeBlock title="Every error has this form" code={JSON.stringify({ error: { code: 'INVALID_INPUT', message: 'Check the input. price: ...', details: [{ field: 'price', problem: '...' }], requestId: 'req_...' } }, null, 2)} />
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="bg-sandstone text-muted"><tr>{['Status', 'Codes', 'What to do'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {ERRORS.map(([status, codes, help]) => (
                  <tr key={status} className="border-t border-line align-top"><td className="px-3 py-2">{status}</td><td className="px-3 py-2 font-mono">{codes}</td><td className="px-3 py-2 text-muted">{help}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </main>
    </div>
  );
};
