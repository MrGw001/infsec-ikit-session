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
  const normalized = raw.replace(/\r\n/g, '\n');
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
const RAW_NOTE_FILES = import.meta.glob<string>('/notes/**/*.md', {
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

  // 3. Vault-style basename match within the same subject
  const targetBase = getBasename(decoded).toLowerCase();
  const subjectPrefix = `/notes/${subjectId}/`;
  for (const [assetPath, url] of Object.entries(NOTE_ASSET_URLS)) {
    if (
      assetPath.startsWith(subjectPrefix) &&
      getBasename(assetPath).toLowerCase() === targetBase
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

/**
 * Builds an indexed map of all notes grouped by subjectId.
 */
const NOTES_BY_SUBJECT: Map<string, SubjectNote[]> = (() => {
  const grouped = new Map<string, SubjectNote[]>();

  for (const [sourcePath, rawContent] of Object.entries(RAW_NOTE_FILES)) {
    // Ignore Obsidian internal folders
    if (
      sourcePath.includes('/.obsidian/') ||
      sourcePath.includes('/.trash/') ||
      sourcePath.includes('/.git/')
    ) {
      continue;
    }

    const match = sourcePath.match(/^\/notes\/([^/]+)\/(.+)\.md$/);
    if (!match) continue;

    const subjectId = match[1];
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
  return NOTES_BY_SUBJECT.get(subjectId) ?? [];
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
 * Safely transforms Obsidian-specific syntax (`![[img|w]]`, `[[note|label]]`, `==mark==`)
 * into standard Markdown links/images while leaving fenced code, inline code, and math untouched.
 */
export function preprocessObsidianMarkdown(
  body: string,
  subjectId: string,
  currentNotePath: string,
  subjectNotes: SubjectNote[],
): string {
  const lines = body.split('\n');
  const out: string[] = [];
  let inFence = false;
  let inMathBlock = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    // Track standalone $$ math blocks
    if (/^\s*\$\$\s*$/.test(line)) {
      inMathBlock = !inMathBlock;
      out.push(line);
      continue;
    }
    if (inMathBlock) {
      out.push(line);
      continue;
    }

    // Split by inline code (`...`) and inline math ($...$) so we never mutate them
    const segments = line.split(/(`[^`\n]*`|\$\$[^$\n]*\$\$|\$[^$\n]+\$)/g);
    const transformed = segments.map((seg, idx) => {
      // Odd indices are code/math spans
      if (idx % 2 === 1) return seg;

      // 1. Obsidian image embeds: ![[path.png]] or ![[path.png|480]] or ![[path.png|480x300]]
      let next = seg.replace(/!\[\[([^\]]+)\]\]/g, (_full, inner: string) => {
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

      // 2. Standard relative Markdown images: ![alt](img/file.png)
      next = next.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_full, alt: string, url: string) => {
        const trimmedUrl = url.trim().replace(/^<|>$/g, '');
        if (
          /^https?:\/\//i.test(trimmedUrl) ||
          trimmedUrl.startsWith('data:') ||
          trimmedUrl.startsWith('obsidian-missing-asset:') ||
          trimmedUrl.includes('#w=')
        ) {
          return `![${alt}](<${trimmedUrl}>)`;
        }
        const resolvedUrl = resolveNoteAssetUrl(trimmedUrl, subjectId, currentNotePath);
        if (!resolvedUrl) {
          return `![${alt || trimmedUrl}](<obsidian-missing-asset:${encodeURIComponent(trimmedUrl)}>)`;
        }
        return `![${alt}](<${resolvedUrl}>)`;
      });

      // 3. Obsidian wikilinks: [[Target#Heading|Display]]
      next = next.replace(/\[\[([^\]]+)\]\]/g, (_full, inner: string) => {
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
