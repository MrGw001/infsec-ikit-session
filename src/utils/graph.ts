import type { Subject } from '../types';

export interface ChainResult {
  ancestors: Set<string>;
  descendants: Set<string>;
  directPrereqs: Set<string>;
  directNext: Set<string>;
}

/**
 * Находит всех прямых и косвенных предков (пререквизитов)
 * и потомков (следующих предметов) для выбранной дисциплины.
 */
export function getDependencyChain(subjectId: string, subjects: Subject[]): ChainResult {
  const byId = new Map<string, Subject>();
  const childrenMap = new Map<string, string[]>();

  for (const s of subjects) {
    byId.set(s.id, s);
    childrenMap.set(s.id, []);
  }

  for (const s of subjects) {
    for (const preId of s.prerequisites) {
      if (childrenMap.has(preId)) {
        childrenMap.get(preId)!.push(s.id);
      }
    }
  }

  const directPrereqs = new Set<string>(
    (byId.get(subjectId)?.prerequisites ?? []).filter((id) => byId.has(id)),
  );
  const directNext = new Set<string>(childrenMap.get(subjectId) ?? []);

  const ancestors = new Set<string>();
  const ancestorQueue: string[] = [...directPrereqs];
  while (ancestorQueue.length > 0) {
    const current = ancestorQueue.shift()!;
    if (ancestors.has(current) || current === subjectId) continue;
    ancestors.add(current);
    const subj = byId.get(current);
    if (subj) {
      for (const p of subj.prerequisites) {
        if (byId.has(p) && !ancestors.has(p)) {
          ancestorQueue.push(p);
        }
      }
    }
  }

  const descendants = new Set<string>();
  const descQueue: string[] = [...directNext];
  while (descQueue.length > 0) {
    const current = descQueue.shift()!;
    if (descendants.has(current) || current === subjectId) continue;
    descendants.add(current);
    for (const nextId of childrenMap.get(current) ?? []) {
      if (!descendants.has(nextId)) {
        descQueue.push(nextId);
      }
    }
  }

  return { ancestors, descendants, directPrereqs, directNext };
}

/**
 * Возвращает список предметов, которые опираются на данный предмет.
 */
export function getDirectDependents(subjectId: string, subjects: Subject[]): Subject[] {
  return subjects
    .filter((s) => s.prerequisites.includes(subjectId))
    .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code, 'ru'));
}

/**
 * Проверяет, возникнет ли цикл в графе зависимостей, если предмету `targetId`
 * задать указанный список пререквизитов `newPrerequisites`.
 */
export function wouldCreateCycle(
  targetId: string,
  newPrerequisites: string[],
  existingSubjects: Subject[],
): boolean {
  if (!targetId) return false;
  if (newPrerequisites.includes(targetId)) return true;

  const adj = new Map<string, string[]>();
  for (const s of existingSubjects) {
    if (s.id === targetId) continue;
    adj.set(s.id, [...s.prerequisites]);
  }
  adj.set(targetId, [...newPrerequisites]);

  // Ищем путь из любого пререквизита обратно к targetId
  const visited = new Set<string>();
  const stack = [...newPrerequisites];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === targetId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const p of adj.get(curr) ?? []) {
      if (!visited.has(p)) stack.push(p);
    }
  }
  return false;
}

/**
 * Проверка URL (пустая строка допускается для опциональных полей).
 */
export function isValidOptionalUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Генерация читаемого slug-идентификатора из названия (поддерживает кириллицу).
 */
const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .split('')
    .map((ch) => (ch in CYRILLIC_MAP ? CYRILLIC_MAP[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
}

/**
 * Человекочитаемое форматирование даты YYYY-MM-DD в русский формат.
 */
export function formatDateRu(isoDate: string): string {
  if (!isoDate) return '—';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const [, year, month, day] = match;
  return `${day}.${month}.${year}`;
}

export function pluralSubjects(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} предмет`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} предмета`;
  return `${count} предметов`;
}

export function pluralTopics(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} тема`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} темы`;
  return `${count} тем`;
}
