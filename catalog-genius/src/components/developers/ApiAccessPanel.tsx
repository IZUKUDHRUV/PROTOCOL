import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { ApiKey, ApiUsage, ApiWorkspace, DeveloperOverview } from '../../types/developer';
import { PillButton } from '../ui/editorial';
import { CopyButton } from './CodeBlock';

const FIELD = 'mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-espresso';
const CARD = 'rounded-xl border border-line bg-surface p-5 space-y-4';

const when = (value: string | null) => (value ? new Date(value).toLocaleString() : 'Never');
const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

const NewKeyForm: React.FC<{
  workspace: ApiWorkspace;
  scopes: DeveloperOverview['scopes'];
  onCreated: (secret: string) => void;
}> = ({ workspace, scopes, onCreated }) => {
  const allowed = scopes.filter((s) => workspace.kind === 'live' || s.name !== 'stores:publish');
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>(['catalog:read']);
  const [days, setDays] = useState('90');
  const [rate, setRate] = useState('60');
  const [credits, setCredits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { secret } = await api.createApiKey(workspace.id, {
        name,
        scopes: chosen,
        expiresAt: days ? new Date(Date.now() + Number(days) * 86_400_000).toISOString() : null,
        ratePerMinute: Number(rate),
        dailyCredits: credits === '' ? null : Number(credits),
      });
      setName('');
      onCreated(secret);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-line bg-canvas p-4">
      <h4 className="text-sm font-medium text-espresso">Create a key</h4>
      {workspace.kind === 'live' && (
        <p className="text-xs text-espresso">
          This key works on your real catalog and orders. For customers, create a test workspace instead.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-xs text-muted sm:col-span-2">
          Name
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Website integration" className={FIELD} />
        </label>
        <label className="text-xs text-muted">
          Expires
          <select value={days} onChange={(e) => setDays(e.target.value)} className={FIELD}>
            <option value="7">In 7 days</option>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In 1 year</option>
            <option value="">Never</option>
          </select>
        </label>
        <label className="text-xs text-muted">
          Requests per minute
          <input type="number" min={1} max={300} required value={rate} onChange={(e) => setRate(e.target.value)} className={FIELD} />
        </label>
        <label className="text-xs text-muted sm:col-span-2">
          AI credits per day (empty: {workspace.kind === 'live' ? '200' : 'the workspace limit'})
          <input type="number" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} className={FIELD} />
        </label>
      </div>
      <fieldset>
        <legend className="text-xs text-muted">Permissions</legend>
        <div className="mt-1 grid gap-1.5 sm:grid-cols-2">
          {allowed.map((scope) => (
            <label key={scope.name} className="flex items-start gap-2 text-xs text-espresso">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={chosen.includes(scope.name)}
                onChange={(e) => setChosen(e.target.checked ? [...chosen, scope.name] : chosen.filter((s) => s !== scope.name))}
              />
              <span>
                <code className="font-mono">{scope.name}</code>
                <span className="block text-muted">{scope.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className="text-xs text-terracotta-deep">{error}</p>}
      <PillButton type="submit" variant="primary" disabled={busy || !chosen.length}>
        {busy ? 'Creating…' : 'Create key'}
      </PillButton>
    </form>
  );
};

const Usage: React.FC<{ workspace: ApiWorkspace; keys: ApiKey[] }> = ({ workspace, keys }) => {
  const [usage, setUsage] = useState<ApiUsage | null>(null);
  const [error, setError] = useState('');
  const [onlyErrors, setOnlyErrors] = useState(false);
  const load = useCallback(async () => {
    setError('');
    try {
      setUsage(await api.getApiUsage(workspace.id));
    } catch (err) {
      setError(messageOf(err));
    }
  }, [workspace.id]);
  useEffect(() => {
    setUsage(null);
    void load();
  }, [load]);

  if (error) return <p role="alert" className="text-xs text-terracotta-deep">{error}</p>;
  if (!usage) return <p className="text-xs text-muted">Loading usage…</p>;
  const today = usage.days[new Date().toISOString().slice(0, 10)] || { requests: 0, errors: 0, credits: 0 };
  const month = Object.values(usage.days).reduce((sum, d) => sum + d.requests, 0);
  const entries = usage.entries.filter((e) => !onlyErrors || e.status >= 400).slice(0, 50);
  const nameOf = (id: string | null) => (id ? keys.find((k) => k.id === id)?.name || 'Removed key' : 'Admin login');
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Requests today', today.requests],
          ['Errors today', today.errors],
          ['AI credits today', workspace.dailyCredits === null ? today.credits : `${today.credits} of ${workspace.dailyCredits}`],
          ['Requests in 31 days', month],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-canvas p-3">
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="text-lg text-espresso">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-espresso">Request history</h4>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-espresso">
            <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Only errors
          </label>
          <PillButton onClick={() => void load()}>Refresh</PillButton>
        </div>
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-muted">Nothing here yet.</p>
      ) : (
        <div className="max-h-80 overflow-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 bg-sandstone text-muted">
              <tr>{['Time', 'Key', 'Through', 'Operation', 'Result', 'Time taken', 'Credits'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-line text-espresso">
                  <td className="whitespace-nowrap px-3 py-1.5">{when(e.at)}</td>
                  <td className="px-3 py-1.5">{nameOf(e.keyId)}</td>
                  <td className="px-3 py-1.5">{e.via === 'mcp' ? 'MCP' : 'REST'}</td>
                  <td className="px-3 py-1.5 font-mono">{e.operation}</td>
                  <td className="px-3 py-1.5">{e.status}{e.code ? ` ${e.code}` : ''}</td>
                  <td className="px-3 py-1.5">{e.ms} ms</td>
                  <td className="px-3 py-1.5">{e.credits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

/** Key management for the signed-in person. The server decides what they may see and change. */
export const ApiAccessPanel: React.FC = () => {
  const [data, setData] = useState<DeveloperOverview | null>(null);
  const [selected, setSelected] = useState('');
  const [secret, setSecret] = useState('');
  const [newName, setNewName] = useState('');
  const [credits, setCredits] = useState('');
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getDeveloperOverview());
    } catch (err) {
      setNote({ text: messageOf(err), failed: true });
    }
  }, []);
  useEffect(() => void load(), [load]);

  const workspace = data?.workspaces.find((w) => w.id === selected) || data?.workspaces.find((w) => w.kind === 'sandbox') || data?.workspaces[0];
  useEffect(() => setCredits(String(workspace?.dailyCredits ?? '')), [workspace?.id, workspace?.dailyCredits]);

  const act = async (work: () => Promise<unknown>, done: string) => {
    setNote(null);
    setAsking(null);
    try {
      await work();
      setNote({ text: done, failed: false });
    } catch (err) {
      setNote({ text: messageOf(err), failed: true });
    }
    await load();
  };

  /** The first press asks, the second one acts. */
  const confirmButton = (id: string, label: string, question: string, work: () => Promise<unknown>, done: string) => (
    <PillButton onClick={() => (asking === id ? void act(work, done) : setAsking(id))} onBlur={() => setAsking((now) => (now === id ? null : now))}>
      {asking === id ? question : label}
    </PillButton>
  );

  if (!data) return <p className="text-sm text-muted">{note?.text || 'Loading your API access…'}</p>;
  const keys = data.keys.filter((k) => k.workspaceId === workspace?.id);
  const canCreateWorkspace = data.isAdmin || !data.workspaces.length;

  return (
    <div className="space-y-5">
      {note && (
        <p role={note.failed ? 'alert' : 'status'} className={`text-sm ${note.failed ? 'text-terracotta-deep' : 'text-espresso'}`}>{note.text}</p>
      )}
      {secret && (
        <div className="space-y-2 rounded-xl border border-gold bg-gold-tint p-4" role="status">
          <p className="text-sm font-medium text-espresso">Copy your new key now. It is shown only once.</p>
          <code className="block break-all rounded-lg bg-paper p-2 font-mono text-xs text-espresso">{secret}</code>
          <div className="flex gap-2">
            <CopyButton text={secret} label="Copy key" />
            <PillButton onClick={() => setSecret('')}>I have saved it</PillButton>
          </div>
        </div>
      )}

      {canCreateWorkspace && (
        <form
          className={CARD}
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const { workspace: made } = await api.createApiWorkspace(newName);
              setNewName('');
              setSelected(made.id);
            }, 'The test workspace is ready, with sample products.');
          }}
        >
          <div>
            <h3 className="font-serif text-lg text-espresso">{data.isAdmin ? 'New test workspace' : 'Create your test workspace'}</h3>
            <p className="text-xs text-muted">
              It starts with sample products and is separate from every other workspace and from the real store.
              {!data.isAdmin && ' AI starts switched off. Ask the Catalog Genius team for AI credits.'}
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-[14rem] flex-1 text-xs text-muted">
              {data.isAdmin ? 'Client name' : 'Workspace name'}
              <input required maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} className={FIELD} />
            </label>
            <PillButton type="submit" variant="primary" size="md">Create workspace</PillButton>
          </div>
        </form>
      )}

      {workspace && (
        <section className={CARD}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="min-w-[14rem] text-xs text-muted">
              Workspace
              <select value={workspace.id} onChange={(e) => { setSelected(e.target.value); setSecret(''); setNote(null); }} className={FIELD}>
                {data.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}{w.kind === 'live' ? ' (real data)' : ' (test)'}</option>)}
              </select>
            </label>
            {workspace.kind === 'sandbox' && (
              <div className="flex flex-wrap items-end gap-2">
                {data.isAdmin && (
                  <>
                    <label className="w-32 text-xs text-muted">
                      AI credits a day
                      <input type="number" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} className={FIELD} />
                    </label>
                    <PillButton onClick={() => void act(() => api.updateApiWorkspace(workspace.id, { dailyCredits: Number(credits) }), 'The AI credits were changed.')}>Save</PillButton>
                  </>
                )}
                {confirmButton('reset', 'Reset test data', 'Delete the changes and restore samples?', () => api.resetApiWorkspace(workspace.id), 'The sample data is back. Your keys still work.')}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-sm font-medium text-espresso">API keys</h4>
            {keys.length === 0 && <p className="text-xs text-muted">No keys yet.</p>}
            {keys.map((key) => (
              <div key={key.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas p-3">
                <div className="min-w-0 text-xs text-muted">
                  <p className="text-sm text-espresso">{key.name} <span className="text-xs text-muted">({key.status})</span></p>
                  <p className="font-mono">{key.hint}</p>
                  <p>{key.scopes.join(', ')}</p>
                  <p>
                    {key.ratePerMinute} requests a minute. {key.dailyCredits === null ? 'Workspace AI limit' : `${key.dailyCredits} AI credits a day`}. Expires: {when(key.expiresAt)}
                  </p>
                </div>
                {key.status === 'active' && (
                  <div className="flex gap-2">
                    {confirmButton(`rotate-${key.id}`, 'Rotate', 'Replace it? The old key stops now.', async () => setSecret((await api.rotateApiKey(key.id)).secret), 'The key was replaced.')}
                    {confirmButton(`revoke-${key.id}`, 'Revoke', 'Stop this key for good?', () => api.revokeApiKey(key.id), 'The key no longer works.')}
                  </div>
                )}
              </div>
            ))}
          </div>
          <NewKeyForm key={workspace.id} workspace={workspace} scopes={data.scopes} onCreated={(made) => { setSecret(made); setNote(null); void load(); }} />
          <Usage workspace={workspace} keys={keys} />
          {data.audit.some((a) => a.workspaceId === workspace.id) && (
            <details className="text-xs text-muted">
              <summary className="cursor-pointer text-espresso">Changes to keys and workspaces</summary>
              <ul className="mt-2 space-y-1">
                {data.audit.filter((a) => a.workspaceId === workspace.id).map((a) => (
                  <li key={a.id}>{when(a.at)}: {a.username}, {a.action} ({a.name})</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
};
