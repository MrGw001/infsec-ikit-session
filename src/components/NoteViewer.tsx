import {
  Children,
  isValidElement,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import {
  AlertTriangle,
  BookOpen,
  Check,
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
 * Safely splits plain string nodes containing `==highlight==` into <mark> elements.
 */
function highlightChildren(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === 'string' && child.includes('==')) {
      const parts = child.split(/(==[^=\n]+==)/g);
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
        return part;
      });
    }
    return child;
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
    // Remaining children may start with a newline or <br /> after the callout title
    const rest = arr.slice(1);
    const next = rest[0];
    if (typeof next === 'string' && next.startsWith('\n')) {
      const stripped = next.slice(1);
      if (stripped.length > 0) bodyChildren.push(stripped);
      bodyChildren.push(...rest.slice(1));
    } else if (isValidElement(next) && next.type === 'br') {
      bodyChildren.push(...rest.slice(1));
    } else if (!customTitle) {
      // No newline — remaining children continue the first line
      bodyChildren.push(...rest);
    } else {
      bodyChildren.push(...rest);
    }
  }

  return { kind, customTitle, bodyChildren };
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

export function NoteViewer({
  markdownBody,
  subjectId,
  currentNotePath,
  subjectNotes,
  onNavigateNote,
}: NoteViewerProps) {
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const headingCountsRef = useRef<Map<string, number>>(new Map());

  const processed = useMemo(
    () => preprocessObsidianMarkdown(markdownBody, subjectId, currentNotePath, subjectNotes),
    [markdownBody, subjectId, currentNotePath, subjectNotes],
  );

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
    p: ({ children }) => (
      <p className="my-3.5 text-[15px] leading-[1.72] text-[#DCD9D0] max-w-[74ch]">
        {highlightChildren(children)}
      </p>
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
    li: ({ children, className }) => (
      <li
        className={
          className?.includes('task-list-item')
            ? 'flex items-baseline gap-2.5 list-none'
            : ''
        }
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
      // Detect Obsidian callout: `> [!note] Optional title`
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
        <blockquote className="my-5 border border-[#252522] bg-[#121210] px-4 py-2.5 text-[#A6A39B] [&>p]:my-1.5">
          {children}
        </blockquote>
      );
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
    th: ({ children }) => (
      <th className="py-2.5 px-3 font-medium text-[#ECEAE3] whitespace-nowrap">
        {highlightChildren(children)}
      </th>
    ),
    td: ({ children }) => (
      <td className="py-2.5 px-3 text-[#DCD9D0] align-top">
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
      <code className="border border-[#252522] bg-[#161614] px-1 py-0.5 font-mono text-[13px] text-[#ECEAE3]">
        {children}
      </code>
    ),
    a: ({ href, children }) => {
      const url = href ?? '';

      // Internal resolved Obsidian wikilink
      if (url.startsWith('#wiki-ok:')) {
        const rest = url.slice('#wiki-ok:'.length);
        const [encodedSlug, headingId] = rest.split('::');
        const targetSlug = decodeURIComponent(encodedSlug);
        return (
          <button
            type="button"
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

      // Same-note heading anchor
      if (url.startsWith('#')) {
        return (
          <a
            href={url}
            className="text-[#D89B3C] underline decoration-[#D89B3C]/50 underline-offset-4 hover:text-[#ECEAE3]"
          >
            {children}
          </a>
        );
      }

      return (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-baseline gap-1 text-[#ECEAE3] underline decoration-[#5F5D57] underline-offset-4 hover:text-[#D89B3C] hover:decoration-[#D89B3C] transition-colors"
        >
          <span>{children}</span>
          <ExternalLink className="w-3 h-3 shrink-0 self-center text-[#8F8D85]" aria-hidden="true" />
        </a>
      );
    },
    img: ({ src, alt }) => {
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
        <figure className="my-6 space-y-2">
          <button
            type="button"
            onClick={() => setLightbox({ src: cleanSrc, alt: alt ?? '' })}
            className="block max-w-full border border-[#252522] bg-[#121210] p-1 hover:border-[#3A3A35] transition-colors cursor-zoom-in"
            style={maxWidth ? { width: `min(100%, ${maxWidth}px)` } : undefined}
          >
            <img
              src={cleanSrc}
              alt={alt ?? ''}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="block max-w-full h-auto"
            />
          </button>
          {alt && (
            <figcaption className="font-mono text-[11px] text-[#5F5D57]">
              {alt}
            </figcaption>
          )}
        </figure>
      );
    },
  };

  return (
    <>
      <div className="min-w-0">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex]}
          components={components}
        >
          {processed}
        </ReactMarkdown>
      </div>

      {/* Image lightbox for detailed drawings and diagrams */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр изображения"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 anim-fade-in"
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
        </div>
      )}
    </>
  );
}
