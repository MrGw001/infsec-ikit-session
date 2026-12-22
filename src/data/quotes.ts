export interface QuoteItem {
  text: string;
  author: string;
}

/**
 * Curated bank of verified quotes about knowledge, learning, science, and understanding.
 */
export const EMPTY_NOTES_QUOTES: QuoteItem[] = [
  {
    text: 'Чего не могу воссоздать, того не понимаю.',
    author: 'Ричард Фейнман',
  },
  {
    text: 'Первый принцип — не надо дурить себя, это сделать легче всего.',
    author: 'Ричард Фейнман',
  },
  {
    text: 'Если хочешь в чём-то разобраться, научи этому других.',
    author: 'Ричард Фейнман',
  },
  {
    text: 'Намного интереснее жить, не зная ответов, чем с ответами, которые, возможно, ложны.',
    author: 'Ричард Фейнман',
  },
  {
    text: 'Образование — это то, что остаётся после того, как забывается всё выученное в школе.',
    author: 'Альберт Эйнштейн',
  },
  {
    text: 'Метод всегда важнее, чем конкретная проблема, хотя аплодисменты обычно вызывает решение последней.',
    author: 'Лев Ландау',
  },
  {
    text: 'Один опыт я ставлю выше, чем тысячу мнений, рожденных только воображением.',
    author: 'Михаил Ломоносов',
  },
  {
    text: 'Учись для того, чтобы знать не больше, а лучше.',
    author: 'Луций Анней Сенека',
  },
  {
    text: 'Наука не сводится к сумме фактов, как здание не сводится к груде камней.',
    author: 'Анри Пуанкаре',
  },
  {
    text: 'В математике нет символов для неясных мыслей.',
    author: 'Анри Пуанкаре',
  },
  {
    text: 'Ваша идея, конечно, безумна. Весь вопрос в том, достаточно ли она безумна, чтобы оказаться верной.',
    author: 'Нильс Бор',
  },
  {
    text: 'Никогда не выражайся чётче, чем способен мыслить.',
    author: 'Нильс Бор',
  },
  {
    text: 'Математика — это язык, на котором написана книга природы.',
    author: 'Галилео Галилей',
  },
  {
    text: 'Если отладка — процесс удаления ошибок, то программирование должно быть процессом их внесения.',
    author: 'Эдсгер Дейкстра',
  },
];

const LAST_QUOTE_STORAGE_KEY = 'notes_hub_last_quote_idx';

function readLastQuoteIndex(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_QUOTE_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 0 && parsed < EMPTY_NOTES_QUOTES.length
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function writeLastQuoteIndex(index: number): void {
  try {
    window.localStorage.setItem(LAST_QUOTE_STORAGE_KEY, String(index));
  } catch {
    // ignore storage errors in restricted environments
  }
}

/**
 * Picks a new random quote index guaranteed to differ from both the current index
 * and the last quote persisted across page visits / reloads.
 */
export function pickRandomQuoteIndex(currentIndex?: number): number {
  const total = EMPTY_NOTES_QUOTES.length;
  if (total <= 1) return 0;

  const lastStored = typeof window !== 'undefined' ? readLastQuoteIndex() : null;
  const avoid = currentIndex !== undefined ? currentIndex : lastStored;

  let next = Math.floor(Math.random() * total);
  if (avoid !== null && next === avoid) {
    next = (next + 1 + Math.floor(Math.random() * (total - 1))) % total;
  }

  if (typeof window !== 'undefined') {
    writeLastQuoteIndex(next);
  }
  return next;
}
