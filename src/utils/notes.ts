export interface NoteFrontmatter {
  title?: string;
  order?: number;
  tags: string[];
  aliases: string[];
  date?: string;
}

export interface TocItem {
  level: number;
  text: string;
  id: string;
}

export interface SubjectNote {
  /** Subject folder name under /notes/<subjectId>/ */
  subjectId: string;
  /** Path relative to /notes/<subjectId>/ without .md, e.g. "Лекция 1" or "Раздел/Векторы" */
  relativePath: string;
  /** Directory inside /notes/<subjectId>/ (empty string if root) */
  folder: string;
  /** Filename without .md */
  fileName: string;
  /** URL-safe deterministic slug inside the subject */
  slug: string;
  /** Display title (frontmatter.title or filename) */
  title: string;
  /** Full raw file content (excluding frontmatter) */
  body: string;
  /** Parsed YAML frontmatter */
  frontmatter: NoteFrontmatter;
  /** Heading table of contents */
  toc: TocItem[];
  /** Outgoing wikilink target strings (raw before anchor) */
  outgoingTargets: string[];
  /** Resolved slugs of other notes in the same subject linked from this note */
  outgoingSlugs: string[];
  /** Slugs of notes in the same subject that link back to this note */
  backlinkSlugs: string[];
  /** Original vault path (/notes/...) for relative image resolution */
  sourcePath: string;
  /** Sort order (from frontmatter.order or Infinity) */
  order: number;
}

const CYRILLIC_SLUG_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/**
 * Deterministic slug generator supporting Cyrillic and Latin headings/paths.
 */
export function slugifyHeading(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .split('')
    .map((ch) => (ch in CYRILLIC_SLUG_MAP ? CYRILLIC_SLUG_MAP[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'section';
}

function normalizeLookupKey(value: string): string {
  return value
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.md$/i, '')
    .toLowerCase();
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parses simple Obsidian YAML frontmatter without external dependencies.
 */
export function parseFrontmatter(raw: string): { frontmatter: NoteFrontmatter; body: string } {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const frontmatter: NoteFrontmatter = { tags: [], aliases: [] };

  if (!normalized.startsWith('---\n')) {
    return { frontmatter, body: normalized };
  }

  const endIdx = normalized.indexOf('\n---\n', 4);
  const altEnd = normalized.endsWith('\n---') && endIdx === -1 ? normalized.length - 4 : -1;
  const closeIdx = endIdx !== -1 ? endIdx : altEnd;

  if (closeIdx === -1) {
    return { frontmatter, body: normalized };
  }

  const yamlBlock = normalized.slice(4, closeIdx);
  const body = endIdx !== -1 ? normalized.slice(closeIdx + 5) : '';

  const lines = yamlBlock.split('\n');
  let activeListKey: 'tags' | 'aliases' | null = null;

  for (const rawLine of lines) {
    const listMatch = rawLine.match(/^\s*-\s+(.+)$/);
    if (listMatch && activeListKey) {
      const item = stripOuterQuotes(listMatch[1]).replace(/^#/, '');
      if (item) frontmatter[activeListKey].push(item);
      continue;
    }

    const kvMatch = rawLine.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kvMatch) {
      activeListKey = null;
      continue;
    }

    const key = kvMatch[1].toLowerCase();
    const val = kvMatch[2].trim();
    activeListKey = null;

    if (key === 'title' && val) {
      frontmatter.title = stripOuterQuotes(val);
    } else if (key === 'date' && val) {
      frontmatter.date = stripOuterQuotes(val);
    } else if (key === 'order' && val) {
      const num = Number(val);
      if (Number.isFinite(num)) frontmatter.order = num;
    } else if (key === 'tags' || key === 'aliases') {
      if (!val) {
        activeListKey = key;
      } else if (val.startsWith('[') && val.endsWith(']')) {
        const items = val
          .slice(1, -1)
          .split(',')
          .map((x) => stripOuterQuotes(x).replace(/^#/, ''))
          .filter(Boolean);
        frontmatter[key].push(...items);
      } else {
        const items = val
          .split(/[\s,]+/)
          .map((x) => stripOuterQuotes(x).replace(/^#/, ''))
          .filter(Boolean);
        frontmatter[key].push(...items);
      }
    }
  }

  return { frontmatter, body };
}

/**
 * Extracts ## and ### headings outside of fenced code blocks for the TOC.
 */
export function extractToc(markdownBody: string): TocItem[] {
  const lines = markdownBody.split('\n');
  const toc: TocItem[] = [];
  const usedIds = new Map<string, number>();
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = line.match(/^(#{2,3})\s+(.+?)\s*#*$/);
    if (!match) continue;
    const level = match[1].length;
    const rawText = match[2]
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    const baseId = slugifyHeading(rawText);
    const seen = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen}`;
    toc.push({ level, text: rawText, id });
  }

  return toc;
}

/**
 * Extracts Obsidian wikilink target note names (excluding ![[image]] embeds and code blocks).
 */
export function extractOutgoingWikilinks(markdownBody: string): string[] {
  const targets: string[] = [];
  const withoutFences = markdownBody.replace(/(```|~~~)[\s\S]*?\1/g, '');
  const withoutInlineCode = withoutFences.replace(/`[^`\n]+`/g, '');
  const regex = /(?<!!)\[\[([^\]]+)\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(withoutInlineCode)) !== null) {
    const inside = match[1];
    const [targetPart] = inside.split('|');
    const [noteName] = targetPart.split('#');
    const cleaned = noteName.trim();
    if (cleaned) targets.push(cleaned);
  }
  return Array.from(new Set(targets));
}

// Eagerly bundle all Markdown notes and media files stored under /notes/
const RAW_NOTE_FILES = import.meta.glob<string>('/notes/**/*.{md,MD}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const NOTE_ASSET_URLS = import.meta.glob<string>(
  '/notes/**/*.{png,jpg,jpeg,gif,svg,webp,avif,PNG,JPG,JPEG,GIF,SVG,WEBP,AVIF}',
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
);

function normalizePath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return `/${resolved.join('/')}`;
}

function getDirname(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx > 0 ? filePath.slice(0, idx) : '';
}

function getBasename(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

/**
 * Resolves an image reference (relative path or bare Obsidian filename) to a bundled URL.
 */
export function resolveNoteAssetUrl(
  rawRef: string,
  subjectId: string,
  currentNotePath: string,
): string | null {
  const trimmed = rawRef.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) {
    return trimmed;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }

  // 1. Direct relative path from current note folder
  const noteDir = getDirname(currentNotePath);
  const candidateRel = normalizePath(`${noteDir}/${decoded}`);
  if (candidateRel in NOTE_ASSET_URLS) {
    return NOTE_ASSET_URLS[candidateRel];
  }

  // 2. Direct path from subject root (/notes/<subjectId>/...)
  const candidateRoot = normalizePath(`/notes/${subjectId}/${decoded}`);
  if (candidateRoot in NOTE_ASSET_URLS) {
    return NOTE_ASSET_URLS[candidateRoot];
  }

  // 3. Vault-style basename match within the same subject (case & Unicode normalized)
  const targetBase = getBasename(decoded).normalize('NFC').toLowerCase();
  const normalizedSubject = normalizeSubjectKey(subjectId);
  const subjectPrefix = `/notes/${normalizedSubject}/`;
  for (const [assetPath, url] of Object.entries(NOTE_ASSET_URLS)) {
    if (
      assetPath.normalize('NFC').toLowerCase().startsWith(subjectPrefix) &&
      getBasename(assetPath).normalize('NFC').toLowerCase() === targetBase
    ) {
      return url;
    }
  }

  // 4. Fallback: exact basename match anywhere in /notes/
  for (const [assetPath, url] of Object.entries(NOTE_ASSET_URLS)) {
    if (getBasename(assetPath).toLowerCase() === targetBase) {
      return url;
    }
  }

  return null;
}

function normalizeSubjectKey(subjectId: string): string {
  return subjectId.trim().normalize('NFC').toLowerCase();
}

/**
 * Builds an indexed map of all notes grouped by normalized subjectId.
 */
const NOTES_BY_SUBJECT: Map<string, SubjectNote[]> = (() => {
  const grouped = new Map<string, SubjectNote[]>();

  for (const [rawSourcePath, rawContent] of Object.entries(RAW_NOTE_FILES)) {
    const sourcePath = rawSourcePath.replace(/\\/g, '/');
    // Ignore Obsidian internal folders
    if (
      sourcePath.includes('/.obsidian/') ||
      sourcePath.includes('/.trash/') ||
      sourcePath.includes('/.git/')
    ) {
      continue;
    }

    if (typeof rawContent !== 'string') continue;

    const match = sourcePath.match(/(?:^|\/)notes\/([^/]+)\/(.+)\.md$/i);
    if (!match) continue;

    const subjectId = normalizeSubjectKey(match[1]);
    const relativePath = match[2];
    const lastSlash = relativePath.lastIndexOf('/');
    const folder = lastSlash >= 0 ? relativePath.slice(0, lastSlash) : '';
    const fileName = lastSlash >= 0 ? relativePath.slice(lastSlash + 1) : relativePath;

    const { frontmatter, body } = parseFrontmatter(rawContent);
    const title = frontmatter.title || fileName;
    const slug = slugifyHeading(relativePath);
    const toc = extractToc(body);
    const outgoingTargets = extractOutgoingWikilinks(body);

    const note: SubjectNote = {
      subjectId,
      relativePath,
      folder,
      fileName,
      slug,
      title,
      body,
      frontmatter,
      toc,
      outgoingTargets,
      outgoingSlugs: [],
      backlinkSlugs: [],
      sourcePath,
      order: frontmatter.order ?? Number.POSITIVE_INFINITY,
    };

    if (!grouped.has(subjectId)) grouped.set(subjectId, []);
    grouped.get(subjectId)!.push(note);
  }

  // Deduplicate slugs within each subject, sort, and build wikilink backlink graph
  for (const [, notes] of grouped.entries()) {
    const slugCounts = new Map<string, number>();
    for (const note of notes) {
      const count = slugCounts.get(note.slug) ?? 0;
      slugCounts.set(note.slug, count + 1);
      if (count > 0) note.slug = `${note.slug}-${count}`;
    }

    // Build flexible lookup table: relative path, filename, title, aliases
    const lookup = new Map<string, SubjectNote>();
    for (const note of notes) {
      lookup.set(normalizeLookupKey(note.relativePath), note);
      lookup.set(normalizeLookupKey(note.fileName), note);
      lookup.set(normalizeLookupKey(note.title), note);
      lookup.set(normalizeLookupKey(note.slug), note);
      for (const alias of note.frontmatter.aliases) {
        lookup.set(normalizeLookupKey(alias), note);
      }
    }

    const backlinksMap = new Map<string, Set<string>>();
    for (const note of notes) {
      const resolved = new Set<string>();
      for (const target of note.outgoingTargets) {
        const matchNote = lookup.get(normalizeLookupKey(target));
        if (matchNote && matchNote.slug !== note.slug) {
          resolved.add(matchNote.slug);
          if (!backlinksMap.has(matchNote.slug)) {
            backlinksMap.set(matchNote.slug, new Set());
          }
          backlinksMap.get(matchNote.slug)!.add(note.slug);
        }
      }
      note.outgoingSlugs = Array.from(resolved);
    }

    for (const note of notes) {
      note.backlinkSlugs = Array.from(backlinksMap.get(note.slug) ?? []);
    }

    notes.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      const folderCmp = a.folder.localeCompare(b.folder, 'ru');
      if (folderCmp !== 0) return folderCmp;
      return a.title.localeCompare(b.title, 'ru', { numeric: true });
    });
  }

  return grouped;
})();

export function getNotesForSubject(subjectId: string): SubjectNote[] {
  return NOTES_BY_SUBJECT.get(normalizeSubjectKey(subjectId)) ?? [];
}

export function getAllNotesCountBySubject(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [id, notes] of NOTES_BY_SUBJECT.entries()) {
    counts.set(id, notes.length);
  }
  return counts;
}

export function resolveWikilinkTarget(
  targetName: string,
  notes: SubjectNote[],
): SubjectNote | null {
  const key = normalizeLookupKey(targetName);
  if (!key) return null;
  for (const note of notes) {
    if (
      normalizeLookupKey(note.relativePath) === key ||
      normalizeLookupKey(note.fileName) === key ||
      normalizeLookupKey(note.title) === key ||
      normalizeLookupKey(note.slug) === key ||
      note.frontmatter.aliases.some((alias) => normalizeLookupKey(alias) === key)
    ) {
      return note;
    }
  }
  return null;
}

/**
 * Splits a single line around unescaped inline code (`...`) and math ($...$ / $$...$$)
 * so transforms only run on plain Markdown text segments.
 */
function splitOutsideCodeAndMath(line: string): string[] {
  const result: string[] = [];
  let buf = '';
  let i = 0;

  while (i < line.length) {
    const ch = line[i];

    // Preserve escaped characters verbatim so \` or \$ never start a code/math span
    if (ch === '\\' && i + 1 < line.length) {
      buf += ch + line[i + 1];
      i += 2;
      continue;
    }

    // Inline code span `...`
    if (ch === '`') {
      let tickLen = 1;
      while (i + tickLen < line.length && line[i + tickLen] === '`') tickLen += 1;
      const fence = '`'.repeat(tickLen);
      const closeIdx = line.indexOf(fence, i + tickLen);
      if (closeIdx !== -1) {
        if (buf) result.push(buf);
        buf = '';
        result.push(line.slice(i, closeIdx + tickLen));
        i = closeIdx + tickLen;
        continue;
      }
      buf += fence;
      i += tickLen;
      continue;
    }

    // Inline display math $$...$$ or inline math $...$
    if (ch === '$') {
      const isDouble = line[i + 1] === '$';
      const delim = isDouble ? '$$' : '$';
      const start = i + delim.length;
      let closeIdx = -1;
      for (let j = start; j < line.length; j += 1) {
        if (line[j] === '\\') {
          j += 1;
          continue;
        }
        if (isDouble && line[j] === '$' && line[j + 1] === '$') {
          closeIdx = j;
          break;
        }
        if (!isDouble && line[j] === '$') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1 && (isDouble || closeIdx > start)) {
        if (buf) result.push(buf);
        buf = '';
        result.push(line.slice(i, closeIdx + delim.length));
        i = closeIdx + delim.length;
        continue;
      }
    }

    buf += ch;
    i += 1;
  }

  if (buf) result.push(buf);
  return result;
}

function isCodeOrMathSegment(seg: string): boolean {
  if (seg.startsWith('`') && seg.endsWith('`') && seg.length >= 2) return true;
  if (seg.startsWith('$$') && seg.endsWith('$$') && seg.length >= 4) return true;
  if (seg.startsWith('$') && seg.endsWith('$') && seg.length >= 3) return true;
  return false;
}

function convertInlineLatexAndMark(seg: string): string {
  // Convert unescaped \(...\) inline LaTeX to $...$
  let next = seg.replace(/(?<!\\)\\\((.+?)(?<!\\)\\\)/g, (_full, inner: string) => {
    const trimmed = inner.trim();
    return trimmed ? `$${trimmed}$` : _full;
  });

  // Convert unescaped \[...\] display LaTeX (ignoring escaped Markdown links like \[text](url))
  next = next.replace(
    /(?<!\\)\\\[([^\]\n]+?)(?<!\\)\\\](?!\()/g,
    (_full, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) return _full;
      return `\n$$\n${trimmed}\n$$\n`;
    },
  );

  // Convert safe inline <mark>...</mark> HTML into ==...== highlight syntax
  next = next.replace(/<mark>([^<\n]+)<\/mark>/gi, '==$1==');

  return next;
}

function splitMarkdownImageDestination(rawDest: string): { url: string; title: string } {
  const trimmed = rawDest.trim();
  // Match optional title in double or single quotes at the end of destination
  const titleMatch = trimmed.match(/^(.+?)\s+("([^"]*)"|'([^']*)')$/);
  if (titleMatch) {
    return {
      url: titleMatch[1].trim().replace(/^<|>$/g, ''),
      title: ` "${(titleMatch[3] ?? titleMatch[4] ?? '').replace(/"/g, '&quot;')}"`,
    };
  }
  return { url: trimmed.replace(/^<|>$/g, ''), title: '' };
}

/**
 * Safely transforms Obsidian-specific syntax (`![[img|w]]`, `[[note|label]]`, `==mark==`,
 * `\(...\)`, `\[...\]`, inline `<mark>`) into standard Markdown while leaving fenced code,
 * inline code, and math untouched.
 */
export function preprocessObsidianMarkdown(
  body: string,
  subjectId: string,
  currentNotePath: string,
  subjectNotes: SubjectNote[],
): string {
  const lines = body.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceMarker = '';
  let inMathBlock = false;
  let inBracketMathBlock = false;

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch && !inMathBlock && !inBracketMathBlock) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fenceMatch[1][0];
      } else if (fenceMatch[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    // Track standalone $$ math blocks
    if (/^\s*\$\$\s*$/.test(line) && !inBracketMathBlock) {
      inMathBlock = !inMathBlock;
      out.push(line);
      continue;
    }
    if (inMathBlock) {
      out.push(line);
      continue;
    }

    // Track multi-line \[ ... \] display math blocks
    if (inBracketMathBlock) {
      const endMatch = line.match(/^(.*?)(?<!\\)\\\]\s*$/);
      if (endMatch) {
        if (endMatch[1].trim()) out.push(endMatch[1]);
        out.push('$$');
        inBracketMathBlock = false;
      } else {
        out.push(line);
      }
      continue;
    }

    const startBracketMatch = line.match(/^\s*\\\[\s*(.*)$/);
    if (startBracketMatch && !line.includes('\\](')) {
      const rest = startBracketMatch[1];
      const sameLineEnd = rest.match(/^(.*?)(?<!\\)\\\]\s*$/);
      if (sameLineEnd) {
        out.push('$$');
        if (sameLineEnd[1].trim()) out.push(sameLineEnd[1].trim());
        out.push('$$');
      } else {
        inBracketMathBlock = true;
        out.push('$$');
        if (rest.trim()) out.push(rest);
      }
      continue;
    }

    // Split by unescaped inline code (`...`) and math ($...$) so we never mutate them
    const segments = splitOutsideCodeAndMath(line);
    const transformed = segments.map((seg) => {
      if (isCodeOrMathSegment(seg)) return seg;

      // 1. LaTeX \(...\) / \[...\] and inline <mark>
      let next = convertInlineLatexAndMark(seg);

      // 2. Obsidian image embeds: ![[path.png]] or ![[path.png|480]] or ![[path.png|480x300]]
      next = next.replace(/!\[\[([^\]]+)\]\]/g, (_full, inner: string) => {
        const [rawPath, sizeOrAlt] = inner.split('|').map((p) => p.trim());
        const resolvedUrl = resolveNoteAssetUrl(rawPath, subjectId, currentNotePath);
        if (!resolvedUrl) {
          return `![Файл не найден: ${rawPath}](obsidian-missing-asset:${encodeURIComponent(rawPath)})`;
        }
        const widthMatch = sizeOrAlt?.match(/^(\d+)(?:x\d+)?$/);
        const alt = widthMatch ? getBasename(rawPath) : sizeOrAlt || getBasename(rawPath);
        const widthSuffix = widthMatch ? `#w=${widthMatch[1]}` : '';
        return `![${alt}](<${resolvedUrl}${widthSuffix}>)`;
      });

      // 3. Standard relative Markdown images: ![alt](img/file.png "title")
      next = next.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_full, alt: string, rawDest: string) => {
        const { url: trimmedUrl, title } = splitMarkdownImageDestination(rawDest);
        if (
          /^https?:\/\//i.test(trimmedUrl) ||
          trimmedUrl.startsWith('data:') ||
          trimmedUrl.startsWith('obsidian-missing-asset:') ||
          trimmedUrl.includes('#w=')
        ) {
          return `![${alt}](<${trimmedUrl}>${title})`;
        }
        const resolvedUrl = resolveNoteAssetUrl(trimmedUrl, subjectId, currentNotePath);
        if (!resolvedUrl) {
          return `![${alt || trimmedUrl}](<obsidian-missing-asset:${encodeURIComponent(trimmedUrl)}>${title})`;
        }
        return `![${alt}](<${resolvedUrl}>${title})`;
      });

      // 4. Obsidian wikilinks: [[Target#Heading|Display]] (skip escaped \[)
      next = next.replace(/(?<!\\)\[\[([^\]]+)\]\]/g, (_full, inner: string) => {
        const parts = inner.split('|');
        const targetRaw = parts[0].trim();
        const customLabel = parts[1]?.trim();

        const hashIdx = targetRaw.indexOf('#');
        const notePart = (hashIdx >= 0 ? targetRaw.slice(0, hashIdx) : targetRaw).trim();
        const headingPart = hashIdx >= 0 ? targetRaw.slice(hashIdx + 1).trim() : '';

        const label =
          customLabel ||
          (notePart && headingPart
            ? `${notePart} › ${headingPart}`
            : notePart || headingPart);

        if (!notePart && headingPart) {
          return `[${label}](#${slugifyHeading(headingPart)})`;
        }

        const matchedNote = resolveWikilinkTarget(notePart, subjectNotes);
        const headingSuffix = headingPart ? `::${slugifyHeading(headingPart)}` : '';
        if (matchedNote) {
          return `[${label}](#wiki-ok:${encodeURIComponent(matchedNote.slug)}${headingSuffix})`;
        }
        return `[${label}](#wiki-miss:${encodeURIComponent(notePart)})`;
      });

      return next;
    });

    out.push(transformed.join(''));
  }

  return out.join('\n');
}
