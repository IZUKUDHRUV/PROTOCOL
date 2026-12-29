import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export const CopyButton: React.FC<{ text: string; label?: string }> = ({ text, label = 'Copy' }) => {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('copied');
    } catch {
      setResult('failed');
    }
    setTimeout(() => setResult('idle'), 2000);
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-live="polite"
      className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[11px] font-medium text-espresso hover:border-line-strong"
    >
      {result === 'copied' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {result === 'copied' ? 'Copied' : result === 'failed' ? 'Select and copy it yourself' : label}
    </button>
  );
};

export const CodeBlock: React.FC<{ title: string; code: string }> = ({ title, code }) => (
  <figure className="overflow-hidden rounded-xl border border-line bg-canvas">
    <figcaption className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-[11px] font-medium text-muted">
      {title}
      <CopyButton text={code} />
    </figcaption>
    <pre tabIndex={0} className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-espresso">{code}</pre>
  </figure>
);
