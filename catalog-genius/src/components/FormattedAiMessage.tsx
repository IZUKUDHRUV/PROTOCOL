import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded border border-line bg-sandstone px-1 py-0.5 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function stripMarkdownForPlainCopy(text: string): string {
  return String(text || '')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export const FormattedAiMessage: React.FC<{ text: string }> = ({ text }) => {
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');

  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let orderedItems: string[] = [];

  const flushLists = (keyPrefix: string) => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`${keyPrefix}-ul`} className="my-1.5 space-y-1 pl-4 list-disc">
          {listItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      elements.push(
        <ol key={`${keyPrefix}-ol`} className="my-1.5 space-y-1 pl-4 list-decimal">
          {orderedItems.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      orderedItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushLists(`sp-${idx}`);
      return;
    }

    const headingMatch = /^#{1,4}\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushLists(`hd-${idx}`);
      elements.push(
        <p key={`h-${idx}`} className="mt-2 first:mt-0 text-[11px] font-medium uppercase tracking-widest">
          {renderInline(headingMatch[1])}
        </p>
      );
      return;
    }

    const bulletMatch = /^(?:[-*•])\s+(.+)$/.exec(line);
    if (bulletMatch) {
      if (orderedItems.length > 0) flushLists(`sw-${idx}`);
      listItems.push(bulletMatch[1]);
      return;
    }

    const numMatch = /^\d+[.)]\s+(.+)$/.exec(line);
    if (numMatch) {
      if (listItems.length > 0) flushLists(`sw-${idx}`);
      orderedItems.push(numMatch[1]);
      return;
    }

    const quoteMatch = /^>\s*(.+)$/.exec(line);
    if (quoteMatch) {
      flushLists(`qt-${idx}`);
      elements.push(
        <blockquote
          key={`q-${idx}`}
          className="my-1.5 border-l-2 border-terracotta bg-sandstone/40 px-2.5 py-1.5 italic leading-relaxed"
        >
          {renderInline(quoteMatch[1])}
        </blockquote>
      );
      return;
    }

    flushLists(`p-${idx}`);
    elements.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInline(line)}
      </p>
    );
  });

  flushLists('end');
  return <div className="space-y-1.5 text-xs">{elements}</div>;
};
