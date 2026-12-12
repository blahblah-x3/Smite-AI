import React, { useState } from 'react';
import katex from 'katex';
import { Check, Copy } from 'lucide-react';

interface MathMarkdownProps {
  content: string;
}

function renderKatex(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      output: 'htmlAndMathml',
    });
  } catch {
    return displayMode ? `$$${latex}$$` : `$${latex}$`;
  }
}

/**
 * Normalize \[ ... \] and \( ... \) into $$ ... $$ and $ ... $ outside code fences.
 */
function normalizeDelimiters(input: string): string {
  return input
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `\n$$\n${inner.trim()}\n$$\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner.trim()}$`);
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="my-3 rounded-xl border border-slate-800 bg-[#0B101B] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-slate-800/80 bg-[#101726]">
        <span className="text-xs font-mono text-slate-400">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          aria-label="Copy code block"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-sm leading-relaxed text-slate-200 font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string): React.ReactNode[] {
  // Split inline code, inline math ($...$), bold (**...**), italic (*...*), links ([text](url))
  const tokenRegex = /(`[^`\n]+`|\$[^$\n]+?\$|\*\*[^*]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-slate-800/90 text-sky-300 font-mono text-[0.88em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
      const html = renderKatex(part.slice(1, -1), false);
      return (
        <span
          key={idx}
          className="inline-block align-middle max-w-full overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-100">
          {renderInline(part.slice(2, -2))}
        </strong>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return (
        <em key={idx} className="italic text-slate-200">
          {renderInline(part.slice(1, -1))}
        </em>
      );
    }

    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 underline underline-offset-4 hover:text-sky-300 transition-colors"
        >
          {linkMatch[1]}
        </a>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderMarkdownBlocks(segment: string): React.ReactNode[] {
  const normalized = normalizeDelimiters(segment);

  // Split out display math blocks $$ ... $$
  const mathSplit = normalized.split(/(\$\$[\s\S]*?\$\$)/g);
  const output: React.ReactNode[] = [];

  mathSplit.forEach((chunk, chunkIdx) => {
    if (!chunk) return;
    if (chunk.startsWith('$$') && chunk.endsWith('$$') && chunk.length >= 4) {
      const html = renderKatex(chunk.slice(2, -2), true);
      output.push(
        <div
          key={`math-${chunkIdx}`}
          className="my-3 px-4 py-2 rounded-xl bg-[#0D1320] border border-slate-800/70 overflow-x-auto max-w-full"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
      return;
    }

    const lines = chunk.split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Headings
      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        const cls =
          level === 1
            ? 'text-xl font-semibold text-slate-100 mt-5 mb-2.5'
            : level === 2
              ? 'text-lg font-semibold text-slate-100 mt-4 mb-2'
              : 'text-base font-semibold text-slate-100 mt-3.5 mb-1.5';
        output.push(
          <div key={`h-${chunkIdx}-${i}`} className={`font-display ${cls}`}>
            {renderInline(text)}
          </div>
        );
        i++;
        continue;
      }

      // Markdown table
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
      ) {
        const parseRow = (row: string) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim());

        const headers = parseRow(trimmed);
        i += 2; // skip header and separator
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }

        output.push(
          <div
            key={`tbl-${chunkIdx}-${i}`}
            className="my-3 overflow-x-auto rounded-xl border border-slate-800"
          >
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[#11192A] text-slate-200 border-b border-slate-800">
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={hIdx} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                      {renderInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 bg-[#0B101B]">
                {rows.map((r, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-900/50 transition-colors">
                    {headers.map((_, cIdx) => (
                      <td key={cIdx} className="px-3.5 py-2 text-slate-300 tabular-nums">
                        {renderInline(r[cIdx] || '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Bullet list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i++;
        }
        output.push(
          <ul
            key={`ul-${chunkIdx}-${i}`}
            className="my-2.5 pl-5 space-y-1.5 list-disc marker:text-sky-400/80 text-slate-200"
          >
            {items.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {renderInline(item)}
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
          i++;
        }
        output.push(
          <ol
            key={`ol-${chunkIdx}-${i}`}
            className="my-2.5 pl-5 space-y-1.5 list-decimal marker:text-sky-400/80 marker:font-mono text-slate-200"
          >
            {items.map((item, idx) => (
              <li key={idx} className="leading-relaxed">
                {renderInline(item)}
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        output.push(
          <blockquote
            key={`bq-${chunkIdx}-${i}`}
            className="my-3 px-4 py-2.5 rounded-xl bg-slate-900/70 border border-slate-800 text-slate-300 leading-relaxed"
          >
            {renderInline(quoteLines.join(' '))}
          </blockquote>
        );
        continue;
      }

      // Horizontal rule
      if (/^---+$/.test(trimmed)) {
        output.push(<hr key={`hr-${chunkIdx}-${i}`} className="my-4 border-slate-800" />);
        i++;
        continue;
      }

      // Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,4})\s+/.test(lines[i].trim()) &&
        !/^[-*•]\s+/.test(lines[i].trim()) &&
        !/^\d+\.\s+/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('>') &&
        !/^---+$/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      output.push(
        <p key={`p-${chunkIdx}-${i}`} className="my-2 leading-[1.68] text-slate-200">
          {renderInline(paraLines.join(' '))}
        </p>
      );
    }
  });

  return output;
}

export const MathMarkdown: React.FC<MathMarkdownProps> = ({ content }) => {
  // Split out fenced code blocks first so LaTeX/Markdown inside code isn't parsed
  const codeFenceRegex = /(```[\w-]*\n[\s\S]*?```)/g;
  const segments = content.split(codeFenceRegex);

  return (
    <div className="text-[15px] leading-relaxed break-words max-w-none space-y-1">
      {segments.map((segment, idx) => {
        if (!segment) return null;
        if (segment.startsWith('```') && segment.endsWith('```')) {
          const firstNewline = segment.indexOf('\n');
          const language = segment.slice(3, firstNewline).trim();
          const code = segment.slice(firstNewline + 1, -3).replace(/\n$/, '');
          return <CodeBlock key={`code-${idx}`} language={language} code={code} />;
        }
        return <React.Fragment key={`seg-${idx}`}>{renderMarkdownBlocks(segment)}</React.Fragment>;
      })}
    </div>
  );
};
