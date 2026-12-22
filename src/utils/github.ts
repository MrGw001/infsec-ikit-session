/**
 * Helpers for building safe GitHub web URLs to browse, upload, or create
 * Markdown notes inside `notes/<subjectId>/` without storing any API tokens.
 */

export function parseGitHubRepoBase(repoUrl?: string | null): string | null {
  if (!repoUrl) return null;
  const trimmed = repoUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
      return null;
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!owner || !repo) return null;
    return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  } catch {
    return null;
  }
}

export function sanitizeNoteSubpath(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim().replace(/[:*?"<>|]/g, '-'))
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

export function sanitizeMarkdownFileName(raw: string): string {
  const cleaned = (raw.trim() || 'note.md')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'note';
  return base.toLowerCase().endsWith('.md') ? base : `${base}.md`;
}

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export interface GitHubSubjectUrls {
  /** Opens existing folder on GitHub, or creates a starter file inside it when empty */
  folderOrInitUrl: string;
  /** Opens GitHub's drag-and-drop uploader for an existing folder */
  uploadUrl: string | null;
}

export function buildGitHubSubjectUrls(
  repoUrl: string | null | undefined,
  subjectId: string,
  hasNotes: boolean,
  branch = 'main',
): GitHubSubjectUrls | null {
  const base = parseGitHubRepoBase(repoUrl);
  if (!base) return null;

  const safeId = sanitizeNoteSubpath(subjectId);
  if (!safeId) return null;

  const folderPath = `notes/${safeId}`;
  const encodedFolder = encodePathSegments(folderPath);

  if (hasNotes) {
    return {
      folderOrInitUrl: `${base}/tree/${encodeURIComponent(branch)}/${encodedFolder}`,
      uploadUrl: `${base}/upload/${encodeURIComponent(branch)}/${encodedFolder}`,
    };
  }

  return {
    folderOrInitUrl: `${base}/new/${encodeURIComponent(branch)}?filename=${encodeURIComponent(`${folderPath}/lecture-01.md`)}`,
    uploadUrl: null,
  };
}

export function buildGitHubNewFileUrl(
  repoUrl: string | null | undefined,
  subjectId: string,
  subfolder: string,
  fileName: string,
  content: string,
  branch = 'main',
): { url: string; contentPrefilled: boolean } | null {
  const base = parseGitHubRepoBase(repoUrl);
  if (!base) return null;

  const safeId = sanitizeNoteSubpath(subjectId);
  if (!safeId) return null;

  const safeFolder = sanitizeNoteSubpath(subfolder);
  const safeFile = sanitizeMarkdownFileName(fileName);
  const fullPath = safeFolder
    ? `notes/${safeId}/${safeFolder}/${safeFile}`
    : `notes/${safeId}/${safeFile}`;

  const baseUrl = `${base}/new/${encodeURIComponent(branch)}?filename=${encodeURIComponent(fullPath)}`;
  const withValue = `${baseUrl}&value=${encodeURIComponent(content)}`;

  // Keep query string safely under browser/proxy URL length limits
  if (content && withValue.length <= 3500) {
    return { url: withValue, contentPrefilled: true };
  }

  return { url: baseUrl, contentPrefilled: false };
}
