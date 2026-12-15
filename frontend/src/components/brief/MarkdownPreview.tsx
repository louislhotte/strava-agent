import { Fragment, type ReactNode } from 'react';

/**
 * Renders the Markdown subset the Coach Brief uses (headings, bullets, blockquotes,
 * GFM tables, rules, **bold**, _italic_, `code`). It builds React elements only, so
 * no HTML from the payload is ever injected.
 */
export function MarkdownPreview({ markdown }: { markdown: string }) {
  const blocks: ReactNode[] = [];
  const lines = markdown.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;

    if (line.trim() === '') {
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push(
        <h1 key={key} className="text-lg font-bold text-slate-900 tracking-tight">
          {inline(line.slice(2))}
        </h1>,
      );
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(
        <h2 key={key} className="pt-2 text-sm font-semibold text-slate-900 border-b border-slate-200 pb-1">
          {inline(line.slice(3))}
        </h2>,
      );
      i += 1;
      continue;
    }
    if (line.trim() === '---') {
      blocks.push(<hr key={key} className="border-slate-200" />);
      i += 1;
      continue;
    }
    if (line.startsWith('> ')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) quote.push(lines[i++].slice(2));
      blocks.push(
        <blockquote key={key} className="border-l-4 border-[#fc4c02]/40 bg-orange-50/40 pl-3 py-1.5 text-xs text-slate-600 space-y-1">
          {quote.map((q, j) => (
            <p key={j}>{inline(q)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }
    if (line.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2));
      blocks.push(
        <ul key={key} className="list-disc pl-5 space-y-1 text-xs text-slate-700 leading-relaxed">
          {items.map((item, j) => (
            <li key={j}>{inline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const [header, separator, ...body] = rows;
      const rightAligned = (separator ?? []).map((cell) => cell.trim().endsWith(':'));
      blocks.push(
        <div key={key} className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                {header.map((cell, j) => (
                  <th key={j} className={`py-1.5 pr-3 font-semibold ${rightAligned[j] ? 'text-right' : 'text-left'}`}>
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {body.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, j) => (
                    <td key={j} className={`py-1.5 pr-3 text-slate-700 ${rightAligned[j] ? 'text-right' : ''}`}>
                      {inline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    blocks.push(
      <p key={key} className="text-xs text-slate-700 leading-relaxed">
        {inline(line)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-3">{blocks}</div>;
}

/** Split a GFM table row on unescaped pipes and unescape `\|`. */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let k = 0; k < body.length; k += 1) {
    if (body[k] === '\\' && body[k + 1] === '|') {
      current += '|';
      k += 1;
    } else if (body[k] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += body[k];
    }
  }
  cells.push(current.trim());
  return cells;
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g;

function inline(text: string): ReactNode {
  const parts = text.split(INLINE_PATTERN);
  return parts.map((part, k) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={k} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={k} className="px-1 py-px rounded bg-slate-100 font-mono text-[0.92em] text-slate-800">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      return <em key={k}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={k}>{part}</Fragment>;
  });
}
