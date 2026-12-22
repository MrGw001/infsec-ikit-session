import {
  Children,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import latex from 'highlight.js/lib/languages/latex';
import markdown from 'highlight.js/lib/languages/markdown';
import matlab from 'highlight.js/lib/languages/matlab';
import php from 'highlight.js/lib/languages/php';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import r from 'highlight.js/lib/languages/r';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  HelpCircle,
  ImageOff,
  Info,
  Lightbulb,
  X,
} from 'lucide-react';
import {
  preprocessObsidianMarkdown,
  slugifyHeading,
  type SubjectNote,
} from '../utils/notes';

const HIGHLIGHT_OPTIONS = {
  detect: false,
  plainText: ['text', 'txt', 'plaintext'],
  languages: {
    latex,
    python,
    json,
    bash,
    shell,
    javascript,
    typescript,
    c,
    cpp,
    csharp,
    java,
    go,
    rust,
    sql,
    yaml,
    xml,
    css,
    markdown,
    diff,
    matlab,
    r,
    php,
    plaintext,
  },
  aliases: {
    latex: ['tex'],
    python: ['py'],
    bash: ['sh', 'zsh'],
    javascript: ['js', 'jsx'],
    typescript: ['ts', 'tsx'],
    cpp: ['c++', 'cc', 'hpp'],
    csharp: ['cs'],
    xml: ['html', 'svg'],
    yaml: ['yml'],
    markdown: ['md'],
  },
};

interface NoteViewerProps {
  markdownBody: string;
  subjectId: string;
  currentNotePath: string;
  subjectNotes: SubjectNote[];
  onNavigateNote?: (slug: string, headingId?: string) => void;
}

const CALLOUT_STYLES: Record<
  string,
  { label: string; border: string; titleColor: string; Icon: typeof Info }
> = {
  note: { label: 'Заметка', border: 'border-[#3A3A35]', titleColor: 'text-[#ECEAE3]', Icon: Info },
  info: { label: 'Информация', border: 'border-[#3A3A35]', titleColor: 'text-[#ECEAE3]', Icon: Info },
  abstract: { label: 'Кратко', border: 'border-[#3A3A35]', titleColor: 'text-[#ECEAE3]', Icon: BookOpen },
  summary: { label: 'Итог', border: 'border-[#3A3A35]', titleColor: 'text-[#ECEAE3]', Icon: BookOpen },
  tip: { label: 'Совет', border: 'border-[#6EB387]/50', titleColor: 'text-[#6EB387]', Icon: Lightbulb },
  hint: { label: 'Подсказка', border: 'border-[#6EB387]/50', titleColor: 'text-[#6EB387]', Icon: Lightbulb },
  success: { label: 'Важно', border: 'border-[#6EB387]/50', titleColor: 'text-[#6EB387]', Icon: Check },
  warning: { label: 'Внимание', border: 'border-[#D89B3C]/60', titleColor: 'text-[#D89B3C]', Icon: AlertTriangle },
  caution: { label: 'Осторожно', border: 'border-[#D89B3C]/60', titleColor: 'text-[#D89B3C]', Icon: AlertTriangle },
  important: { label: 'Важно', border: 'border-[#D89B3C]/60', titleColor: 'text-[#D89B3C]', Icon: AlertTriangle },
  danger: { label: 'Ошибка / опасно', border: 'border-[#E07A5F]/60', titleColor: 'text-[#E07A5F]', Icon: AlertTriangle },
  error: { label: 'Ошибка', border: 'border-[#E07A5F]/60', titleColor: 'text-[#E07A5F]', Icon: AlertTriangle },
  question: { label: 'Вопрос', border: 'border-[#3A3A35]', titleColor: 'text-[#D89B3C]', Icon: HelpCircle },
  example: { label: 'Пример', border: 'border-[#3A3A35]', titleColor: 'text-[#ECEAE3]', Icon: BookOpen },
  quote: { label: 'Цитата', border: 'border-[#3A3A35]', titleColor: 'text-[#8F8D85]', Icon: Info },
};

/**
 * Safely splits plain string nodes containing `==highlight==` or `<kbd>...</kbd>`
 * into styled React elements without using raw HTML injection.
 */
function highlightChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child !== 'string') return child;
    if (!child.includes('==') && !/<kbd>/i.test(child)) return child;

    const parts = child.split(/(==[^=\n]+==|<kbd>[^<\n]+<\/kbd>)/gi);
    return parts.map((part, idx) => {
      if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
        return (
          <mark
            key={idx}
            className="bg-[#D89B3C]/20 text-[#ECEAE3] px-0.5"
          >
            {part.slice(2, -2)}
          </mark>
        );
      }
      const kbdMatch = part.match(/^<kbd>([^<\n]+)<\/kbd>$/i);
      if (kbdMatch) {
        return (
          <kbd
            key={idx}
            className="inline-block border border-[#3A3A35] border-b-2 bg-[#161614] px-1.5 py-[1px] font-mono text-[11.5px] leading-tight text-[#ECEAE3]"
          >
            {kbdMatch[1]}
          </kbd>
        );
      }
      return part;
    });
  });
}

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

interface ParsedCallout {
  kind: string;
  customTitle: string;
  bodyChildren: ReactNode[];
}

/**
 * Detects an Obsidian callout header (`[!type] Optional title`) on the first line
 * of a blockquote paragraph while preserving inline React nodes (math, links, code)
 * in the remaining body lines.
 */
function parseCalloutFromParagraph(children: ReactNode): ParsedCallout | null {
  const arr = Children.toArray(children);
  if (arr.length === 0) return null;
  const first = arr[0];
  if (typeof first !== 'string') return null;

  const match = first.match(/^\[!([a-zA-Z0-9_-]+)\][+-]?[ \t]*([^\n]*)(?:\n([\s\S]*))?$/);
  if (!match) return null;

  const kind = match[1].toLowerCase();
  const customTitle = match[2]?.trim() ?? '';
  const bodyChildren: ReactNode[] = [];

  if (match[3] !== undefined) {
    if (match[3].length > 0) bodyChildren.push(match[3]);
    bodyChildren.push(...arr.slice(1));
  } else if (arr.length > 1) {
    const rest = arr.slice(1);
    const next = rest[0];
    if (typeof next === 'string' && next.startsWith('\n')) {
      const stripped = next.slice(1);
      if (stripped.length > 0) bodyChildren.push(stripped);
      bodyChildren.push(...rest.slice(1));
    } else if (isValidElement(next) && next.type === 'br') {
      bodyChildren.push(...rest.slice(1));
    } else {
      bodyChildren.push(...rest);
    }
  }

  return { kind, customTitle, bodyChildren };
}

type MarkdownSegment =
  | { type: 'markdown'; content: string }
  | { type: 'details'; summary: string; body: string };

/**
 * Safely extracts top-level `<details><summary>...</summary>...</details>` blocks
 * outside of fenced code blocks so inner Markdown renders cleanly without rehype-raw.
 */
function splitDetailsBlocks(markdown: string): MarkdownSegment[] {
  const lines = markdown.split('\n');
  const segments: MarkdownSegment[] = [];
  let mdBuffer: string[] = [];
  let inFence = false;
  let fenceMarker = '';
  let i = 0;

  const flushMd = () => {
    const text = mdBuffer.join('\n');
    if (text.trim().length > 0) {
      segments.push({ type: 'markdown', content: text });
    }
    mdBuffer = [];
  };

  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fenceMatch[1][0];
      } else if (fenceMatch[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      mdBuffer.push(line);
      i += 1;
      continue;
    }

    if (!inFence && /^\s*<details(?:\s+open)?>\s*$/i.test(line)) {
      // Find matching closing </details> outside fences
      let depth = 1;
      let j = i + 1;
      let innerFence = false;
      let innerMarker = '';
      let foundClose = -1;

      while (j < lines.length) {
        const innerLine = lines[j];
        const innerFenceMatch = innerLine.match(/^\s*(```+|~~~+)/);
        if (innerFenceMatch) {
          if (!innerFence) {
            innerFence = true;
            innerMarker = innerFenceMatch[1][0];
          } else if (innerFenceMatch[1][0] === innerMarker) {
            innerFence = false;
            innerMarker = '';
          }
        } else if (!innerFence) {
          if (/^\s*<details(?:\s+open)?>\s*$/i.test(innerLine)) {
            depth += 1;
          } else if (/^\s*<\/details>\s*$/i.test(innerLine)) {
            depth -= 1;
            if (depth === 0) {
              foundClose = j;
              break;
            }
          }
        }
        j += 1;
      }

      if (foundClose !== -1) {
        flushMd();
        const innerLines = lines.slice(i + 1, foundClose);
        let summary = 'Подробнее';
        let bodyStart = 0;

        for (let k = 0; k < innerLines.length; k += 1) {
          const sumMatch = innerLines[k].match(/^\s*<summary>(.*?)<\/summary>\s*$/i);
          if (sumMatch) {
            summary = sumMatch[1].trim() || summary;
            bodyStart = k + 1;
            break;
          }
          if (innerLines[k].trim() !== '') break;
        }

        segments.push({
          type: 'details',
          summary,
          body: innerLines.slice(bodyStart).join('\n').trim(),
        });
        i = foundClose + 1;
        continue;
      }
    }

    mdBuffer.push(line);
    i += 1;
  }

  flushMd();
  return segments;
}

function getTableAlignClass(style?: CSSProperties): string {
  const align = style?.textAlign;
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const langMatch = className?.match(/language-([a-zA-Z0-9_-]+)/);
  const lang = langMatch?.[1] ?? '';
  const rawText = extractPlainText(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="my-5 border border-[#252522] bg-[#141412]">
      <div className="flex items-center justify-between border-b border-[#252522] px-3.5 py-1.5 font-mono text-[11px] text-[#8F8D85]">
        <span>{lang || 'текст'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-[#ECEAE3] transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#6EB387]" aria-hidden="true" />
              <span className="text-[#6EB387]">скопировано</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" aria-hidden="true" />
              <span>копировать</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-relaxed text-[#ECEAE3]">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

function SafeImage({
  src,
  alt,
  title,
  maxWidth,
  onOpenLightbox,
}: {
  src: string;
  alt: string;
  title?: string;
  maxWidth?: number;
  onOpenLightbox: (payload: { src: string; alt: string }) => void;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <figure className="my-5 flex items-start gap-3 border border-dashed border-[#3A3A35] bg-[#141412] px-4 py-3 text-xs text-[#8F8D85]">
        <ImageOff className="mt-0.5 w-4 h-4 shrink-0 text-[#5F5D57]" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="text-[#DCD9D0] break-words">
            {alt || 'Не удалось загрузить изображение'}
          </p>
          <p className="font-mono text-[11px] text-[#5F5D57] break-all">
            {src}
          </p>
        </div>
      </figure>
    );
  }

  return (
    <figure className="my-6 space-y-2">
      <button
        type="button"
        title={title}
        onClick={() => onOpenLightbox({ src, alt })}
        className="block max-w-full border border-[#252522] bg-[#121210] p-1 hover:border-[#3A3A35] transition-colors cursor-zoom-in"
        style={maxWidth ? { width: `min(100%, ${maxWidth}px)` } : undefined}
      >
        <img
          src={src}
          alt={alt}
          title={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="block max-w-full h-auto"
        />
      </button>
      {(alt || title) && (
        <figcaption className="font-mono text-[11px] text-[#5F5D57]">
          {alt || title}
          {alt && title && title !== alt ? ` · ${title}` : ''}
        </figcaption>
      )}
    </figure>
  );
}

export function NoteViewer({
  markdownBody,
  subjectId,
  currentNotePath,
  subjectNotes,
  onNavigateNote,
}: NoteViewerProps) {
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const headingCountsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  const processed = useMemo(
    () => preprocessObsidianMarkdown(markdownBody, subjectId, currentNotePath, subjectNotes),
    [markdownBody, subjectId, currentNotePath, subjectNotes],
  );

  const segments = useMemo(() => splitDetailsBlocks(processed), [processed]);

  // Reset heading deduplication map before each render pass
  headingCountsRef.current = new Map();

  const nextHeadingId = (text: string): string => {
    const base = slugifyHeading(text);
    const seen = headingCountsRef.current.get(base) ?? 0;
    headingCountsRef.current.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };

  const components: Components = {
    h1: ({ children }) => {
      const id = `title-${slugifyHeading(extractPlainText(children))}`;
      return (
        <h1
          id={id}
          className="mt-8 mb-4 scroll-mt-20 border-b border-[#252522] pb-2 text-2xl font-medium tracking-[-0.015em] text-[#ECEAE3]"
        >
          {highlightChildren(children)}
        </h1>
      );
    },
    h2: ({ children }) => {
      const id = nextHeadingId(extractPlainText(children));
      return (
        <h2
          id={id}
          className="group mt-9 mb-3 scroll-mt-20 border-b border-[#1E1E1B] pb-1.5 text-xl font-medium tracking-[-0.01em] text-[#ECEAE3]"
        >
          <a href={`#${id}`} className="no-underline hover:text-[#D89B3C] transition-colors">
            {highlightChildren(children)}
          </a>
        </h2>
      );
    },
    h3: ({ children }) => {
      const id = nextHeadingId(extractPlainText(children));
      return (
        <h3
          id={id}
          className="mt-7 mb-2.5 scroll-mt-20 text-base font-medium text-[#ECEAE3]"
        >
          <a href={`#${id}`} className="no-underline hover:text-[#D89B3C] transition-colors">
            {highlightChildren(children)}
          </a>
        </h3>
      );
    },
    h4: ({ children }) => (
      <h4 className="mt-5 mb-2 text-sm font-medium text-[#ECEAE3]">
        {highlightChildren(children)}
      </h4>
    ),
    h5: ({ children }) => (
      <h5 className="mt-4 mb-1.5 font-mono text-xs font-medium uppercase tracking-[0.06em] text-[#DCD9D0]">
        {highlightChildren(children)}
      </h5>
    ),
    h6: ({ children }) => (
      <h6 className="mt-4 mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#8F8D85]">
        {highlightChildren(children)}
      </h6>
    ),
    p: ({ children }) => (
      <p className="my-3.5 text-[15px] leading-[1.72] text-[#DCD9D0] max-w-[74ch]">
        {highlightChildren(children)}
      </p>
    ),
    del: ({ children }) => (
      <del className="line-through decoration-[#5F5D57] text-[#8F8D85]">
        {highlightChildren(children)}
      </del>
    ),
    ul: ({ children, className }) => {
      const isTask = className?.includes('contains-task-list');
      return (
        <ul
          className={`my-3.5 space-y-1.5 text-[15px] leading-[1.65] text-[#DCD9D0] max-w-[74ch] ${
            isTask ? 'list-none pl-0' : 'list-disc pl-6 marker:text-[#5F5D57]'
          }`}
        >
          {children}
        </ul>
      );
    },
    ol: ({ children }) => (
      <ol className="my-3.5 list-decimal space-y-1.5 pl-6 text-[15px] leading-[1.65] text-[#DCD9D0] max-w-[74ch] marker:font-mono marker:text-xs marker:text-[#8F8D85]">
        {children}
      </ol>
    ),
    li: ({ id, children, className }) => (
      <li
        id={id}
        className={`${id ? 'scroll-mt-20 ' : ''}${
          className?.includes('task-list-item')
            ? 'flex items-baseline gap-2.5 list-none'
            : ''
        }`}
      >
        {highlightChildren(children)}
      </li>
    ),
    input: ({ type, checked }) => {
      if (type === 'checkbox') {
        return (
          <input
            type="checkbox"
            checked={Boolean(checked)}
            readOnly
            className="mt-0.5 accent-[#6EB387] shrink-0"
          />
        );
      }
      return null;
    },
    hr: () => <hr className="my-8 border-0 border-t border-[#252522]" />,
    strong: ({ children }) => (
      <strong className="font-semibold text-[#ECEAE3]">{children}</strong>
    ),
    em: ({ children }) => <em className="italic text-[#DCD9D0]">{children}</em>,
    blockquote: ({ children }) => {
      const childArray = Children.toArray(children).filter(
        (c) => !(typeof c === 'string' && c.trim() === ''),
      );
      const firstEl = childArray[0];
      if (isValidElement<{ children?: ReactNode }>(firstEl) && firstEl.type === 'p') {
        const parsed = parseCalloutFromParagraph(firstEl.props.children);
        if (parsed) {
          const style = CALLOUT_STYLES[parsed.kind] ?? CALLOUT_STYLES.note;
          const IconComp = style.Icon;
          const hasInlineBody = parsed.bodyChildren.some(
            (n) => !(typeof n === 'string' && n.trim() === ''),
          );

          return (
            <aside className={`my-5 border ${style.border} bg-[#141412] px-4 py-3.5 space-y-2`}>
              <div className={`flex items-center gap-2 font-mono text-xs font-medium ${style.titleColor}`}>
                <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{parsed.customTitle || style.label}</span>
              </div>
              {hasInlineBody && (
                <p className="text-[14.5px] leading-relaxed text-[#DCD9D0] whitespace-pre-line">
                  {highlightChildren(parsed.bodyChildren)}
                </p>
              )}
              {childArray.slice(1).length > 0 && (
                <div className="space-y-2 [&>p]:my-1.5 [&>p]:text-[14.5px]">
                  {childArray.slice(1)}
                </div>
              )}
            </aside>
          );
        }
      }

      return (
        <blockquote className="my-5 border border-[#252522] bg-[#121210] px-4 py-2.5 text-[#A6A39B] [&>p]:my-1.5 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-l-[#3A3A35] [&_blockquote]:bg-[#161614]">
          {children}
        </blockquote>
      );
    },
    section: ({ children, className, ...props }) => {
      const isFootnotes =
        className?.includes('footnotes') ||
        'data-footnotes' in (props as Record<string, unknown>);
      if (isFootnotes) {
        return (
          <section
            className="mt-10 border-t border-[#252522] pt-5 text-xs text-[#8F8D85] [&>h2]:sr-only [&_ol]:my-0 [&_ol]:space-y-2 [&_p]:my-0 [&_p]:inline [&_p]:text-xs [&_p]:text-[#8F8D85]"
            aria-label="Сноски"
          >
            <p className="mb-3 font-mono text-[11px] text-[#5F5D57]">Сноски</p>
            {children}
          </section>
        );
      }
      return <section className={className}>{children}</section>;
    },
    table: ({ children }) => (
      <div className="my-6 overflow-x-auto border-y border-[#252522]">
        <table className="w-full min-w-[420px] border-collapse text-left text-sm">
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => (
      <thead className="border-b border-[#3A3A35] font-mono text-xs text-[#8F8D85]">
        {children}
      </thead>
    ),
    tbody: ({ children }) => (
      <tbody className="divide-y divide-[#1E1E1B]">{children}</tbody>
    ),
    th: ({ children, style }) => (
      <th
        style={style}
        className={`py-2.5 px-3 font-medium text-[#ECEAE3] whitespace-nowrap ${getTableAlignClass(style)}`}
      >
        {highlightChildren(children)}
      </th>
    ),
    td: ({ children, style }) => (
      <td
        style={style}
        className={`py-2.5 px-3 text-[#DCD9D0] align-top ${getTableAlignClass(style)}`}
      >
        {highlightChildren(children)}
      </td>
    ),
    pre: ({ children }) => {
      const onlyChild = Children.toArray(children)[0];
      if (isValidElement<{ className?: string; children?: ReactNode }>(onlyChild)) {
        return (
          <CodeBlock className={onlyChild.props.className}>
            {onlyChild.props.children}
          </CodeBlock>
        );
      }
      return <pre className="my-5 overflow-x-auto border border-[#252522] bg-[#141412] p-4 font-mono text-xs">{children}</pre>;
    },
    code: ({ children }) => (
      <code className="border border-[#252522] bg-[#161614] px-1 py-0.5 font-mono text-[13px] text-[#ECEAE3] break-words [overflow-wrap:anywhere]">
        {children}
      </code>
    ),
    sup: ({ children }) => (
      <sup className="ml-0.5 font-mono text-[10px] text-[#D89B3C]">{children}</sup>
    ),
    a: ({ id, href, title, children }) => {
      const url = href ?? '';

      // Internal resolved Obsidian wikilink
      if (url.startsWith('#wiki-ok:')) {
        const rest = url.slice('#wiki-ok:'.length);
        const [encodedSlug, headingId] = rest.split('::');
        const targetSlug = decodeURIComponent(encodedSlug);
        return (
          <button
            type="button"
            title={title}
            onClick={() => onNavigateNote?.(targetSlug, headingId)}
            className="text-[#D89B3C] underline decoration-[#D89B3C]/50 underline-offset-4 hover:text-[#ECEAE3] hover:decoration-[#ECEAE3] transition-colors cursor-pointer"
          >
            {children}
          </button>
        );
      }

      // Unresolved wikilink
      if (url.startsWith('#wiki-miss:')) {
        const targetName = decodeURIComponent(url.slice('#wiki-miss:'.length));
        return (
          <span
            title={`Заметка «${targetName}» еще не добавлена в эту папку`}
            className="text-[#8F8D85] underline decoration-dashed decoration-[#5F5D57] underline-offset-4 cursor-help"
          >
            {children}
          </span>
        );
      }

      // Same-note heading or footnote anchor
      if (url.startsWith('#')) {
        return (
          <a
            id={id}
            href={url}
            title={title}
            className={`${id ? 'scroll-mt-20 ' : ''}text-[#D89B3C] underline decoration-[#D89B3C]/50 underline-offset-4 hover:text-[#ECEAE3]`}
          >
            {children}
          </a>
        );
      }

      return (
        <a
          id={id}
          href={url}
          title={title}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-baseline gap-1 text-[#ECEAE3] underline decoration-[#5F5D57] underline-offset-4 hover:text-[#D89B3C] hover:decoration-[#D89B3C] transition-colors break-words"
        >
          <span>{children}</span>
          <ExternalLink className="w-3 h-3 shrink-0 self-center text-[#8F8D85]" aria-hidden="true" />
        </a>
      );
    },
    img: ({ src, alt, title }) => {
      const rawSrc = src ?? '';
      if (rawSrc.startsWith('obsidian-missing-asset:')) {
        const missingName = decodeURIComponent(rawSrc.slice('obsidian-missing-asset:'.length));
        return (
          <figure className="my-5 flex items-center gap-3 border border-dashed border-[#3A3A35] bg-[#141412] px-4 py-3 font-mono text-xs text-[#8F8D85]">
            <ImageOff className="w-4 h-4 shrink-0 text-[#5F5D57]" aria-hidden="true" />
            <span>
              Изображение не найдено в папке <code className="text-[#ECEAE3]">notes/{subjectId}/</code>: {missingName}
            </span>
          </figure>
        );
      }

      // Extract optional Obsidian width marker `#w=480`
      const widthMatch = rawSrc.match(/#w=(\d+)$/);
      const cleanSrc = widthMatch ? rawSrc.slice(0, widthMatch.index) : rawSrc;
      const maxWidth = widthMatch ? Number(widthMatch[1]) : undefined;

      return (
        <SafeImage
          key={cleanSrc}
          src={cleanSrc}
          alt={alt ?? ''}
          title={title}
          maxWidth={maxWidth}
          onOpenLightbox={setLightbox}
        />
      );
    },
  };

  return (
    <>
      <div className="min-w-0">
        {segments.map((segment, index) => {
          if (segment.type === 'details') {
            return (
              <details
                key={`details-${index}`}
                className="group my-5 border border-[#252522] bg-[#141412] open:border-[#3A3A35]"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-mono text-xs text-[#ECEAE3] hover:text-[#D89B3C] transition-colors select-none [&::-webkit-details-marker]:hidden">
                  <ChevronRight
                    className="w-3.5 h-3.5 shrink-0 text-[#8F8D85] transition-transform duration-200 group-open:rotate-90 group-open:text-[#D89B3C]"
                    aria-hidden="true"
                  />
                  <span>{segment.summary}</span>
                </summary>
                <div className="border-t border-[#252522] px-4 py-3 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex, [rehypeHighlight, HIGHLIGHT_OPTIONS]]}
                    components={components}
                  >
                    {segment.body}
                  </ReactMarkdown>
                </div>
              </details>
            );
          }

          return (
            <ReactMarkdown
              key={`md-${index}`}
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex, [rehypeHighlight, HIGHLIGHT_OPTIONS]]}
              components={components}
            >
              {segment.content}
            </ReactMarkdown>
          );
        })}
      </div>

      {/* Image lightbox portaled to document.body so it always covers the full viewport */}
      {lightbox &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Просмотр изображения"
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-4 anim-fade-in"
            onClick={() => setLightbox(null)}
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              aria-label="Закрыть изображение"
              className="fixed top-4 right-4 inline-flex h-9 w-9 items-center justify-center border border-[#3A3A35] bg-[#0F0F0E] text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightbox.src}
              alt={lightbox.alt}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] max-w-[95vw] object-contain border border-[#252522] bg-[#0F0F0E] anim-scale-in"
            />
          </div>,
          document.body,
        )}
    </>
  );
}
