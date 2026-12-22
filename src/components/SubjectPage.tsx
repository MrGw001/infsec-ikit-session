import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Folder,
  GitFork,
  GraduationCap,
  Link2,
  Search,
  X,
} from 'lucide-react';
import type { Subject } from '../types';
import { formatDateRu, getDirectDependents } from '../utils/graph';
import type { SubjectNote } from '../utils/notes';
import { NoteViewer } from './NoteViewer';
import { StatusLabel } from './StatusLabel';

type SubjectTab = 'summary' | 'notes';

interface SubjectPageProps {
  subject: Subject;
  allSubjects: Subject[];
  notes: SubjectNote[];
  activeNoteSlug: string | null;
  onSelectNoteSlug: (slug: string | null) => void;
  onBack: () => void;
  onSelectSubject: (subject: Subject) => void;
  onShowInGraph: (subjectId: string) => void;
  onCopyLink: (subject: Subject, note?: SubjectNote | null) => void;
}

export function SubjectPage({
  subject,
  allSubjects,
  notes,
  activeNoteSlug,
  onSelectNoteSlug,
  onBack,
  onSelectSubject,
  onShowInGraph,
  onCopyLink,
}: SubjectPageProps) {
  const [tab, setTab] = useState<SubjectTab>(activeNoteSlug ? 'notes' : 'summary');
  const [noteSearch, setNoteSearch] = useState('');
  const [mobileListOpen, setMobileListOpen] = useState(false);

  // Sync tab when URL note slug changes (e.g., browser back/forward)
  useEffect(() => {
    if (activeNoteSlug) {
      setTab('notes');
    } else {
      setTab('summary');
    }
  }, [activeNoteSlug, subject.id]);

  // Reset local note search when switching subjects
  useEffect(() => {
    setNoteSearch('');
    setMobileListOpen(false);
  }, [subject.id]);

  const byId = useMemo(() => new Map(allSubjects.map((s) => [s.id, s])), [allSubjects]);
  const prerequisites = useMemo(
    () =>
      subject.prerequisites
        .map((id) => byId.get(id))
        .filter((s): s is Subject => Boolean(s))
        .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code, 'ru')),
    [subject.prerequisites, byId],
  );
  const dependents = useMemo(
    () => getDirectDependents(subject.id, allSubjects),
    [subject.id, allSubjects],
  );

  const notesBySlug = useMemo(() => new Map(notes.map((n) => [n.slug, n])), [notes]);

  const activeNote = useMemo(
    () => (activeNoteSlug ? notesBySlug.get(activeNoteSlug) ?? null : null),
    [activeNoteSlug, notesBySlug],
  );

  const activeIndex = useMemo(
    () => (activeNote ? notes.findIndex((n) => n.slug === activeNote.slug) : -1),
    [activeNote, notes],
  );
  const prevNote = activeIndex > 0 ? notes[activeIndex - 1] : null;
  const nextNote = activeIndex >= 0 && activeIndex < notes.length - 1 ? notes[activeIndex + 1] : null;

  const backlinkNotes = useMemo(
    () =>
      activeNote
        ? activeNote.backlinkSlugs
            .map((slug) => notesBySlug.get(slug))
            .filter((n): n is SubjectNote => Boolean(n))
        : [],
    [activeNote, notesBySlug],
  );

  const filteredNotes = useMemo(() => {
    const q = noteSearch.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => {
      const hay = [
        n.title,
        n.relativePath,
        n.folder,
        ...n.frontmatter.tags,
        ...n.frontmatter.aliases,
        n.body,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [notes, noteSearch]);

  const groupedNotes = useMemo(() => {
    const map = new Map<string, SubjectNote[]>();
    for (const note of filteredNotes) {
      const key = note.folder || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(note);
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (!a && b) return -1;
      if (a && !b) return 1;
      return a.localeCompare(b, 'ru');
    });
  }, [filteredNotes]);

  const handleOpenNotesTab = () => {
    setTab('notes');
    if (!activeNoteSlug && notes.length > 0) {
      onSelectNoteSlug(notes[0].slug);
    }
  };

  const handleOpenSummaryTab = () => {
    setTab('summary');
    onSelectNoteSlug(null);
  };

  const handleNavigateNote = (slug: string, headingId?: string) => {
    setTab('notes');
    setMobileListOpen(false);
    onSelectNoteSlug(slug);
    if (headingId) {
      window.setTimeout(() => {
        const el = document.getElementById(headingId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const handleHeadingJump = (headingId: string) => {
    const el = document.getElementById(headingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isReadingMode = tab === 'notes';

  return (
    <article className={`space-y-8 ${isReadingMode ? 'w-full' : 'max-w-4xl'}`}>
      {/* Top navigation row */}
      <div className="flex flex-wrap items-center justify-between gap-4 font-mono text-xs border-b border-[#252522] pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Назад к индексу</span>
        </button>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <button
            type="button"
            onClick={() => onShowInGraph(subject.id)}
            className="inline-flex items-center gap-1.5 text-[#8F8D85] hover:text-[#D89B3C] transition-colors cursor-pointer"
          >
            <GitFork className="w-3.5 h-3.5" aria-hidden="true" />
            <span>На карте связей</span>
          </button>

          <button
            type="button"
            onClick={() => onCopyLink(subject, tab === 'notes' ? activeNote : null)}
            className="inline-flex items-center gap-1.5 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tab === 'notes' && activeNote ? 'Ссылка на заметку' : 'Скопировать ссылку'}</span>
          </button>
        </div>
      </div>

      {/* Subject heading */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[#8F8D85]">
          <span className="tabular-nums">{subject.code}</span>
          <span aria-hidden="true" className="text-[#3A3A35]">·</span>
          <StatusLabel status={subject.status} />
          {subject.updatedAt && (
            <>
              <span aria-hidden="true" className="text-[#3A3A35]">·</span>
              <span className="tabular-nums text-[#5F5D57]">
                обновлено {formatDateRu(subject.updatedAt)}
              </span>
            </>
          )}
        </div>

        <h1 className="text-3xl sm:text-[38px] font-medium tracking-[-0.02em] leading-[1.12] text-[#ECEAE3] text-balance">
          {subject.title}
        </h1>

        {/* Primary action links */}
        {tab === 'summary' && (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {notes.length > 0 ? (
              <button
                type="button"
                onClick={handleOpenNotesTab}
                className="inline-flex items-center gap-2 bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Читать конспекты ({notes.length})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenNotesTab}
                className="inline-flex items-center gap-2 border border-[#252522] px-4 py-2 font-mono text-xs text-[#8F8D85] hover:border-[#3A3A35] hover:text-[#ECEAE3] transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Конспекты еще не добавлены</span>
              </button>
            )}

            {subject.ecoursesUrl && (
              <a
                href={subject.ecoursesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] hover:text-[#D89B3C] transition-colors"
              >
                <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Екурсы</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}

            {subject.ticketsUrl && (
              <a
                href={subject.ticketsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 border border-[#3A3A35] px-3.5 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-[#8F8D85]" aria-hidden="true" />
                <span>Билеты</span>
              </a>
            )}
          </div>
        )}
      </header>

      {/* Hairline tab bar: Сводка | Конспекты */}
      <div className="flex items-center gap-7 border-b border-[#252522] font-mono text-xs">
        <button
          type="button"
          onClick={handleOpenSummaryTab}
          className={`pb-3 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'summary'
              ? 'border-[#D89B3C] text-[#ECEAE3]'
              : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Сводка
        </button>
        <button
          type="button"
          onClick={handleOpenNotesTab}
          className={`pb-3 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            tab === 'notes'
              ? 'border-[#D89B3C] text-[#ECEAE3]'
              : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Конспекты ({notes.length})
        </button>
      </div>

      {/* TAB 1: СВОДКА */}
      {tab === 'summary' && (
        <div className="space-y-10">
          <section aria-label="Сводка по дисциплине" className="border-y border-[#3A3A35]">
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-[#22221F]">
              <div className="py-4 pr-4">
                <dt className="font-mono text-[11px] text-[#5F5D57]">Курс</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[#ECEAE3]">
                  {subject.year}
                </dd>
              </div>
              <div className="py-4 pr-4">
                <dt className="font-mono text-[11px] text-[#5F5D57]">Семестр</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-[#ECEAE3]">
                  {subject.semester}
                </dd>
              </div>
              <div className="py-4 pr-4">
                <dt className="font-mono text-[11px] text-[#5F5D57]">Контроль</dt>
                <dd className="mt-1 text-sm text-[#ECEAE3]">
                  {subject.assessment}
                </dd>
              </div>
              <div className="py-4 pr-4">
                <dt className="font-mono text-[11px] text-[#5F5D57]">Преподаватель</dt>
                <dd className="mt-1 text-sm text-[#ECEAE3] break-words">
                  {subject.teacher || <span className="text-[#5F5D57]">—</span>}
                </dd>
              </div>
              <div className="py-4 col-span-2 sm:col-span-1">
                <dt className="font-mono text-[11px] text-[#5F5D57]">Сложность</dt>
                <dd className="mt-1 text-sm text-[#ECEAE3] break-words">
                  {subject.difficulty || <span className="text-[#5F5D57]">—</span>}
                </dd>
              </div>
            </dl>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-mono text-xs text-[#D89B3C]">Кратко о сдаче</h2>
            {subject.examNotes ? (
              <p className="text-[15px] leading-relaxed text-[#ECEAE3] whitespace-pre-line max-w-[68ch]">
                {subject.examNotes}
              </p>
            ) : (
              <p className="text-sm text-[#5F5D57]">
                Информация о формате сдачи пока не заполнена.
              </p>
            )}
          </section>

          {subject.summary && (
            <section className="space-y-2.5 border-t border-[#252522] pt-7">
              <h2 className="font-mono text-xs text-[#8F8D85]">О дисциплине</h2>
              <p className="text-[15px] leading-relaxed text-[#8F8D85] whitespace-pre-line max-w-[68ch]">
                {subject.summary}
              </p>
            </section>
          )}

          {subject.topics.length > 0 && (
            <section className="space-y-4 border-t border-[#252522] pt-7">
              <h2 className="font-mono text-xs text-[#8F8D85]">
                Ключевые темы ({subject.topics.length})
              </h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm text-[#ECEAE3]">
                {subject.topics.map((topic, idx) => (
                  <li key={`${topic}-${idx}`} className="flex items-baseline gap-3">
                    <span className="font-mono text-[11px] tabular-nums text-[#5F5D57] shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <span>{topic}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid grid-cols-1 md:grid-cols-2 gap-10 border-t border-[#252522] pt-7">
            <div className="space-y-3">
              <h2 className="font-mono text-xs text-[#8F8D85]">
                Нужно изучить до ({prerequisites.length})
              </h2>
              {prerequisites.length > 0 ? (
                <div className="divide-y divide-[#1E1E1B] border-y border-[#252522]">
                  {prerequisites.map((pre) => (
                    <button
                      key={pre.id}
                      type="button"
                      onClick={() => onSelectSubject(pre)}
                      className="flex w-full items-center justify-between gap-3 py-3 px-1 text-left hover:bg-[#161614] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-[#5F5D57] tabular-nums">
                          {pre.code} · {pre.semester} сем.
                        </span>
                        <p className="truncate text-sm text-[#ECEAE3]">{pre.title}</p>
                      </div>
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0 text-[#D89B3C]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#5F5D57]">Пререквизиты не указаны.</p>
              )}
            </div>

            <div className="space-y-3">
              <h2 className="font-mono text-xs text-[#8F8D85]">
                Открывает далее ({dependents.length})
              </h2>
              {dependents.length > 0 ? (
                <div className="divide-y divide-[#1E1E1B] border-y border-[#252522]">
                  {dependents.map((dep) => (
                    <button
                      key={dep.id}
                      type="button"
                      onClick={() => onSelectSubject(dep)}
                      className="flex w-full items-center justify-between gap-3 py-3 px-1 text-left hover:bg-[#161614] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-[#5F5D57] tabular-nums">
                          {dep.code} · {dep.semester} сем.
                        </span>
                        <p className="truncate text-sm text-[#ECEAE3]">{dep.title}</p>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#6EB387]" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#5F5D57]">Зависимые дисциплины не указаны.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: КОНСПЕКТЫ (OBSIDIAN MARKDOWN) */}
      {tab === 'notes' && (
        notes.length === 0 ? (
          <section className="max-w-2xl space-y-5 py-6 border-b border-[#252522]">
            <div className="space-y-2">
              <p className="font-mono text-xs text-[#D89B3C]">Папка пуста</p>
              <h2 className="text-xl font-medium text-[#ECEAE3]">
                Конспекты для этой дисциплины пока не добавлены
              </h2>
              <p className="text-sm leading-relaxed text-[#8F8D85]">
                Положите обычные файлы Obsidian (<code className="font-mono text-[#ECEAE3]">.md</code>) в папку{' '}
                <code className="font-mono text-[#ECEAE3]">notes/{subject.id}/</code> внутри репозитория — они автоматически появятся здесь после сборки сайта в том же дизайне.
              </p>
            </div>

            <div className="border border-[#252522] bg-[#141412] p-4 font-mono text-xs leading-relaxed text-[#8F8D85] space-y-1">
              <p className="text-[#ECEAE3]">notes/</p>
              <p className="pl-4 text-[#ECEAE3]">{subject.id}/</p>
              <p className="pl-8">01 Лекция — Введение.md</p>
              <p className="pl-8">02 Теоремы.md</p>
              <p className="pl-8">img/</p>
              <p className="pl-12">чертеж-1.png</p>
            </div>

            <p className="text-xs leading-relaxed text-[#5F5D57]">
              Поддерживаются формулы LaTeX (<code className="font-mono text-[#8F8D85]">$...$</code> и{' '}
              <code className="font-mono text-[#8F8D85]">$$...$$</code>), таблицы, callouts{' '}
              <code className="font-mono text-[#8F8D85]">&gt; [!note]</code>, ссылки между заметками{' '}
              <code className="font-mono text-[#8F8D85]">[[Название]]</code> и вставка чертежей{' '}
              <code className="font-mono text-[#8F8D85]">![[чертеж-1.png|480]]</code>.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_200px] gap-8 items-start">
            {/* Left sidebar: notes list + search */}
            <aside aria-label="Список конспектов" className="lg:sticky lg:top-6 space-y-4">
              {/* Mobile toggle */}
              <button
                type="button"
                onClick={() => setMobileListOpen((prev) => !prev)}
                className="flex w-full items-center justify-between border border-[#252522] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] lg:hidden cursor-pointer"
              >
                <span>Список заметок ({notes.length})</span>
                {mobileListOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[#8F8D85]" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[#8F8D85]" />
                )}
              </button>

              <div className={`${mobileListOpen ? 'block' : 'hidden'} lg:block space-y-4`}>
                <div className="relative border-b border-[#3A3A35] focus-within:border-[#D89B3C] transition-colors">
                  <Search
                    className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#5F5D57]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={noteSearch}
                    onChange={(e) => setNoteSearch(e.target.value)}
                    placeholder="Поиск по конспектам..."
                    aria-label="Поиск по конспектам предмета"
                    className="w-full bg-transparent py-1.5 pl-6 pr-6 text-xs text-[#ECEAE3] placeholder:text-[#5F5D57] focus:outline-none"
                  />
                  {noteSearch && (
                    <button
                      type="button"
                      onClick={() => setNoteSearch('')}
                      aria-label="Очистить поиск по конспектам"
                      className="absolute right-0 top-1/2 -translate-y-1/2 text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {groupedNotes.length === 0 ? (
                  <p className="font-mono text-xs text-[#5F5D57]">Ничего не найдено.</p>
                ) : (
                  <nav className="space-y-4 max-h-[68vh] overflow-y-auto pr-1">
                    {groupedNotes.map(([folderName, items]) => (
                      <div key={folderName || '__root__'} className="space-y-1">
                        {folderName && (
                          <div className="flex items-center gap-1.5 px-1 pb-1 font-mono text-[11px] text-[#5F5D57]">
                            <Folder className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{folderName}</span>
                          </div>
                        )}
                        <ul className="space-y-0.5">
                          {items.map((note) => {
                            const isActive = activeNote?.slug === note.slug;
                            return (
                              <li key={note.slug}>
                                <button
                                  type="button"
                                  onClick={() => handleNavigateNote(note.slug)}
                                  className={`w-full px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors cursor-pointer border ${
                                    isActive
                                      ? 'border-[#D89B3C]/60 bg-[#161614] text-[#ECEAE3]'
                                      : 'border-transparent text-[#8F8D85] hover:bg-[#141412] hover:text-[#ECEAE3]'
                                  }`}
                                >
                                  {note.title}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </nav>
                )}
              </div>
            </aside>

            {/* Center column: active note reader */}
            <div className="min-w-0 space-y-8">
              {!activeNote ? (
                <div className="space-y-4 border-b border-[#252522] py-10">
                  <p className="font-mono text-xs text-[#D89B3C]">Заметка не найдена</p>
                  <p className="text-sm text-[#8F8D85]">
                    Файл по этому адресу отсутствует или был переименован в папке{' '}
                    <code className="font-mono text-[#ECEAE3]">notes/{subject.id}/</code>.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSelectNoteSlug(notes[0].slug)}
                    className="border border-[#3A3A35] px-3.5 py-1.5 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] cursor-pointer"
                  >
                    Открыть «{notes[0].title}»
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-3 border-b border-[#252522] pb-5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#5F5D57]">
                      <span>{activeNote.relativePath}.md</span>
                      {activeNote.frontmatter.date && (
                        <>
                          <span aria-hidden="true" className="text-[#3A3A35]">·</span>
                          <span className="tabular-nums">{activeNote.frontmatter.date}</span>
                        </>
                      )}
                      {activeNote.frontmatter.tags.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#3A3A35]">·</span>
                          <span className="text-[#8F8D85]">
                            {activeNote.frontmatter.tags.map((t) => `#${t}`).join(' ')}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="text-2xl sm:text-[28px] font-medium tracking-[-0.015em] leading-[1.2] text-[#ECEAE3]">
                      {activeNote.title}
                    </h2>
                  </div>

                  {/* Markdown + LaTeX + Obsidian content */}
                  <NoteViewer
                    markdownBody={activeNote.body}
                    subjectId={subject.id}
                    currentNotePath={activeNote.sourcePath}
                    subjectNotes={notes}
                    onNavigateNote={handleNavigateNote}
                  />

                  {/* Backlinks */}
                  {backlinkNotes.length > 0 && (
                    <section className="space-y-3 border-t border-[#252522] pt-6">
                      <h3 className="font-mono text-xs text-[#8F8D85]">
                        Обратные ссылки ({backlinkNotes.length})
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {backlinkNotes.map((bl) => (
                          <button
                            key={bl.slug}
                            type="button"
                            onClick={() => handleNavigateNote(bl.slug)}
                            className="border border-[#252522] bg-[#141412] px-3 py-1.5 text-xs text-[#ECEAE3] hover:border-[#D89B3C] hover:text-[#D89B3C] transition-colors cursor-pointer"
                          >
                            {bl.title}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Prev / Next navigation */}
                  {(prevNote || nextNote) && (
                    <nav
                      aria-label="Переход между заметками"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#252522] pt-6"
                    >
                      {prevNote ? (
                        <button
                          type="button"
                          onClick={() => handleNavigateNote(prevNote.slug)}
                          className="group flex flex-col items-start gap-1 border border-[#252522] px-4 py-3 text-left hover:border-[#3A3A35] hover:bg-[#141412] transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5F5D57]">
                            <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                            <span>Предыдущая</span>
                          </span>
                          <span className="text-sm text-[#ECEAE3] group-hover:text-[#D89B3C] transition-colors">
                            {prevNote.title}
                          </span>
                        </button>
                      ) : (
                        <div />
                      )}

                      {nextNote && (
                        <button
                          type="button"
                          onClick={() => handleNavigateNote(nextNote.slug)}
                          className="group flex flex-col items-end gap-1 border border-[#252522] px-4 py-3 text-right hover:border-[#3A3A35] hover:bg-[#141412] transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5F5D57]">
                            <span>Следующая</span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </span>
                          <span className="text-sm text-[#ECEAE3] group-hover:text-[#D89B3C] transition-colors">
                            {nextNote.title}
                          </span>
                        </button>
                      )}
                    </nav>
                  )}
                </>
              )}
            </div>

            {/* Right column: Table of contents (desktop xl+) */}
            <aside
              aria-label="Содержание заметки"
              className="hidden xl:block sticky top-6 space-y-2.5 border-l border-[#252522] pl-4"
            >
              <p className="font-mono text-[11px] text-[#5F5D57]">Содержание</p>
              {activeNote && activeNote.toc.length > 0 ? (
                <ul className="space-y-1.5 text-xs leading-snug max-h-[68vh] overflow-y-auto">
                  {activeNote.toc.map((item) => (
                    <li key={item.id} className={item.level === 3 ? 'pl-3' : ''}>
                      <button
                        type="button"
                        onClick={() => handleHeadingJump(item.id)}
                        className="text-left text-[#8F8D85] hover:text-[#D89B3C] transition-colors cursor-pointer"
                      >
                        {item.text}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5F5D57]">Нет подзаголовков</p>
              )}
            </aside>
          </div>
        )
      )}
    </article>
  );
}
