import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  GitFork,
  GraduationCap,
  Link2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { EMPTY_NOTES_QUOTES, pickRandomQuoteIndex } from '../data/quotes';
import type { Subject } from '../types';
import { formatDateRu, getDirectDependents } from '../utils/graph';
import type { SubjectNote } from '../utils/notes';
import { NoteViewer } from './NoteViewer';
import { StatusLabel } from './StatusLabel';

export type SubjectTab = 'summary' | 'notes';

interface FolderTreeNode {
  name: string;
  path: string;
  folders: Map<string, FolderTreeNode>;
  notes: SubjectNote[];
  totalCount: number;
}

interface SubjectPageProps {
  subject: Subject;
  allSubjects: Subject[];
  notes: SubjectNote[];
  subjectTab: SubjectTab;
  onSelectSubjectTab: (tab: SubjectTab) => void;
  activeNoteSlug: string | null;
  onSelectNoteSlug: (slug: string | null, options?: { skipScrollTop?: boolean }) => void;
  onBack: () => void;
  onSelectSubject: (subject: Subject) => void;
  onShowInGraph: (subjectId: string) => void;
  onCopyLink: (subject: Subject, note?: SubjectNote | null) => void;
}

export function SubjectPage({
  subject,
  allSubjects,
  notes,
  subjectTab,
  onSelectSubjectTab,
  activeNoteSlug,
  onSelectNoteSlug,
  onBack,
  onSelectSubject,
  onShowInGraph,
  onCopyLink,
}: SubjectPageProps) {
  const [noteSearch, setNoteSearch] = useState('');
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [quoteIndex, setQuoteIndex] = useState<number>(() => pickRandomQuoteIndex());
  const [readingProgress, setReadingProgress] = useState(0);

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<Record<SubjectTab, HTMLButtonElement | null>>({
    summary: null,
    notes: null,
  });
  const [tabIndicator, setTabIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  // Always pick a fresh non-repeating quote whenever entering the subject or opening the empty notes tab
  const prevTabRef = useRef<SubjectTab>(subjectTab);
  useEffect(() => {
    setNoteSearch('');
    setMobileListOpen(false);
    setQuoteIndex((prev) => pickRandomQuoteIndex(prev));
  }, [subject.id]);

  useEffect(() => {
    if (subjectTab === 'notes' && prevTabRef.current !== 'notes' && notes.length === 0) {
      setQuoteIndex((prev) => pickRandomQuoteIndex(prev));
    }
    prevTabRef.current = subjectTab;
  }, [subjectTab, notes.length]);

  // Sliding ochre hairline indicator under Сводка | Конспекты
  useLayoutEffect(() => {
    const update = () => {
      const bar = tabBarRef.current;
      const btn = tabBtnRefs.current[subjectTab];
      if (!bar || !btn) return;
      const barRect = bar.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      setTabIndicator({ left: btnRect.left - barRect.left, width: btnRect.width });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [subjectTab, notes.length, subject.id]);

  const currentQuote = EMPTY_NOTES_QUOTES[quoteIndex] ?? EMPTY_NOTES_QUOTES[0];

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

  // Reading progress hairline when reading an actual note
  useEffect(() => {
    if (subjectTab !== 'notes' || !activeNote) {
      setReadingProgress(0);
      return;
    }

    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      if (scrollable <= 16) {
        setReadingProgress(0);
        return;
      }
      setReadingProgress(Math.min(1, Math.max(0, window.scrollY / scrollable)));
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    document.addEventListener('toggle', onScroll, true);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('toggle', onScroll, true);
    };
  }, [subjectTab, activeNote]);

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

  const folderTree = useMemo<FolderTreeNode>(() => {
    const root: FolderTreeNode = {
      name: '',
      path: '',
      folders: new Map(),
      notes: [],
      totalCount: 0,
    };

    for (const note of filteredNotes) {
      const parts = note.folder ? note.folder.split('/').filter(Boolean) : [];
      let current = root;
      current.totalCount += 1;
      let builtPath = '';
      for (const part of parts) {
        builtPath = builtPath ? `${builtPath}/${part}` : part;
        let child = current.folders.get(part);
        if (!child) {
          child = {
            name: part,
            path: builtPath,
            folders: new Map(),
            notes: [],
            totalCount: 0,
          };
          current.folders.set(part, child);
        }
        current = child;
        current.totalCount += 1;
      }
      current.notes.push(note);
    }

    return root;
  }, [filteredNotes]);

  // Auto-expand ancestor folders of the active note (and initialize first-level folders on subject change)
  useEffect(() => {
    setExpandedFolders(() => {
      const next = new Set<string>();
      for (const note of notes) {
        if (!note.folder) continue;
        const firstSeg = note.folder.split('/').filter(Boolean)[0];
        if (firstSeg) next.add(firstSeg);
      }
      return next;
    });
  }, [subject.id, notes]);

  useEffect(() => {
    if (!activeNote?.folder) return;
    const parts = activeNote.folder.split('/').filter(Boolean);
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      let built = '';
      for (const part of parts) {
        built = built ? `${built}/${part}` : part;
        next.add(built);
      }
      return next;
    });
  }, [activeNote?.folder]);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const renderFolderBranch = (node: FolderTreeNode, depth: number) => {
    const childFolders = Array.from(node.folders.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'ru', { numeric: true }),
    );
    const forceExpand = noteSearch.trim().length > 0;

    return (
      <div className={depth > 0 ? 'ml-2.5 border-l border-[#252522] pl-2 space-y-0.5' : 'space-y-0.5'}>
        {childFolders.map((folder) => {
          const isOpen = forceExpand || expandedFolders.has(folder.path);
          return (
            <div key={folder.path} className="space-y-0.5">
              <button
                type="button"
                onClick={() => toggleFolder(folder.path)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-1.5 px-1.5 py-1.5 text-left font-mono text-[11.5px] text-[#8F8D85] hover:bg-[#141412] hover:text-[#ECEAE3] transition-colors cursor-pointer"
              >
                <ChevronRight
                  className={`w-3 h-3 shrink-0 text-[#5F5D57] transition-transform duration-150 ${
                    isOpen ? 'rotate-90 text-[#8F8D85]' : ''
                  }`}
                  aria-hidden="true"
                />
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#D89B3C]/80" aria-hidden="true" />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0 text-[#5F5D57]" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                <span className="text-[10.5px] tabular-nums text-[#5F5D57] shrink-0">
                  {folder.totalCount}
                </span>
              </button>
              {isOpen && renderFolderBranch(folder, depth + 1)}
            </div>
          );
        })}

        {node.notes.length > 0 && (
          <ul className="space-y-0.5">
            {node.notes.map((note) => {
              const isActive = activeNote?.slug === note.slug;
              return (
                <li key={note.slug}>
                  <button
                    type="button"
                    onClick={() => handleNavigateNote(note.slug)}
                    className={`w-full px-2.5 py-1.5 text-left text-[13px] leading-snug transition-[color,background-color,border-color,transform] duration-150 cursor-pointer border ${
                      isActive
                        ? 'border-[#D89B3C]/60 bg-[#161614] text-[#ECEAE3]'
                        : 'border-transparent text-[#8F8D85] hover:bg-[#141412] hover:text-[#ECEAE3] hover:translate-x-0.5'
                    }`}
                  >
                    {note.title}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  const handleNavigateNote = (slug: string, headingId?: string) => {
    setMobileListOpen(false);
    onSelectNoteSlug(slug, headingId ? { skipScrollTop: true } : undefined);
    if (headingId) {
      window.setTimeout(() => {
        const el = document.getElementById(headingId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    }
  };

  const handleHeadingJump = (headingId: string) => {
    const el = document.getElementById(headingId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const isReadingMode = subjectTab === 'notes';

  return (
    <article
      key={subject.id}
      className={`space-y-8 anim-rise ${isReadingMode ? 'w-full' : 'max-w-4xl'}`}
    >
      {/* Reading progress hairline portaled to body so parent transform animations never trap it */}
      {subjectTab === 'notes' &&
        activeNote &&
        readingProgress > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            className="fixed top-14 left-0 right-0 z-50 h-[2px] bg-[#252522]/40 pointer-events-none"
          >
            <div
              className="h-full bg-[#D89B3C] origin-left transition-transform duration-75 ease-out"
              style={{ transform: `scaleX(${readingProgress})` }}
            />
          </div>,
          document.body,
        )}

      {/* Top navigation row */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 font-mono text-xs pb-4">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[#252522] anim-line-draw"
        />

        <button
          type="button"
          onClick={onBack}
          className="group inline-flex items-center gap-2 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
        >
          <ArrowLeft
            className="w-3.5 h-3.5 transition-transform duration-200 group-hover:-translate-x-0.5"
            aria-hidden="true"
          />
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
            onClick={() => onCopyLink(subject, subjectTab === 'notes' ? activeNote : null)}
            className="inline-flex items-center gap-1.5 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {subjectTab === 'notes' && activeNote ? 'Ссылка на заметку' : 'Скопировать ссылку'}
            </span>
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
        {subjectTab === 'summary' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 anim-fade-in">
            {notes.length > 0 ? (
              <button
                type="button"
                onClick={() => onSelectSubjectTab('notes')}
                className="inline-flex items-center gap-2 bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Читать конспекты ({notes.length})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectSubjectTab('notes')}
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
                className="group inline-flex items-center gap-2 border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] hover:text-[#D89B3C] transition-colors"
              >
                <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Екурсы</span>
                <ExternalLink
                  className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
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

      {/* Hairline tab bar with smooth sliding ochre indicator */}
      <div
        ref={tabBarRef}
        className="relative flex items-center gap-7 border-b border-[#252522] font-mono text-xs"
      >
        <button
          ref={(el) => {
            tabBtnRefs.current.summary = el;
          }}
          type="button"
          onClick={() => onSelectSubjectTab('summary')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subjectTab === 'summary'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Сводка
        </button>
        <button
          ref={(el) => {
            tabBtnRefs.current.notes = el;
          }}
          type="button"
          onClick={() => onSelectSubjectTab('notes')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            subjectTab === 'notes'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Конспекты ({notes.length})
        </button>

        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px h-[2px] bg-[#D89B3C] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${tabIndicator.width}px`,
            transform: `translateX(${tabIndicator.left}px)`,
          }}
        />
      </div>

      {/* TAB 1: СВОДКА */}
      {subjectTab === 'summary' && (
        <div key="summary" className="space-y-10 anim-fade-in">
          <section aria-label="Сводка по дисциплине" className="border-y border-[#3A3A35]">
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 divide-[#22221F] anim-stagger-fast">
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
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-sm text-[#ECEAE3] anim-stagger-fast">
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
                      className="group flex w-full items-center justify-between gap-3 py-3 px-1 text-left hover:bg-[#161614] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-[#5F5D57] tabular-nums">
                          {pre.code} · {pre.semester} сем.
                        </span>
                        <p className="truncate text-sm text-[#ECEAE3] group-hover:translate-x-0.5 transition-transform duration-200">
                          {pre.title}
                        </p>
                      </div>
                      <ArrowLeft
                        className="w-3.5 h-3.5 shrink-0 text-[#D89B3C] transition-transform duration-200 group-hover:-translate-x-0.5"
                        aria-hidden="true"
                      />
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
                      className="group flex w-full items-center justify-between gap-3 py-3 px-1 text-left hover:bg-[#161614] transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-[#5F5D57] tabular-nums">
                          {dep.code} · {dep.semester} сем.
                        </span>
                        <p className="truncate text-sm text-[#ECEAE3] group-hover:translate-x-0.5 transition-transform duration-200">
                          {dep.title}
                        </p>
                      </div>
                      <ArrowRight
                        className="w-3.5 h-3.5 shrink-0 text-[#6EB387] transition-transform duration-200 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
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
      {subjectTab === 'notes' && (
        notes.length === 0 ? (
          <section key="notes-empty" className="max-w-2xl space-y-6 py-10 border-b border-[#252522] anim-rise">
            <div className="space-y-4">
              <p className="font-mono text-xs text-[#D89B3C]">Лекций пока что еще нет.</p>

              <blockquote
                key={quoteIndex}
                className="space-y-2.5 border border-[#252522] bg-[#141412] px-5 py-4 anim-quote-swap"
              >
                <p className="text-[17px] leading-relaxed text-[#ECEAE3]">
                  «{currentQuote.text}»
                </p>
                <footer className="font-mono text-xs text-[#8F8D85]">
                  — {currentQuote.author}
                </footer>
              </blockquote>

              <button
                type="button"
                onClick={() => setQuoteIndex((prev) => pickRandomQuoteIndex(prev))}
                className="group inline-flex items-center gap-1.5 font-mono text-xs text-[#8F8D85] hover:text-[#D89B3C] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className="w-3 h-3 transition-transform duration-300 group-hover:rotate-180"
                  aria-hidden="true"
                />
                <span>Другая фраза</span>
              </button>
            </div>

            <div className="border-t border-[#252522] pt-5 space-y-2 text-xs leading-relaxed text-[#5F5D57]">
              <p>
                Файлы Obsidian (<code className="font-mono text-[#8F8D85]">.md</code>) и чертежи добавляются в папку{' '}
                <code className="font-mono text-[#8F8D85]">notes/{subject.id}/</code> репозитория — после сборки они автоматически появятся здесь.
              </p>
            </div>
          </section>
        ) : (
          <div
            key="notes-list"
            className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_200px] gap-8 items-start anim-fade-in"
          >
            {/* Left sidebar: notes list + search */}
            <aside aria-label="Список конспектов" className="lg:sticky lg:top-20 space-y-4">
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

              <div className={`${mobileListOpen ? 'block anim-fade-in' : 'hidden'} lg:block space-y-4`}>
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

                {filteredNotes.length === 0 ? (
                  <p className="font-mono text-xs text-[#5F5D57]">Ничего не найдено.</p>
                ) : (
                  <nav className="max-h-[68vh] overflow-y-auto pr-1">
                    {renderFolderBranch(folderTree, 0)}
                  </nav>
                )}
              </div>
            </aside>

            {/* Center column: active note reader */}
            <div className="min-w-0 space-y-8">
              {!activeNote ? (
                <div className="space-y-4 border-b border-[#252522] py-10 anim-fade-in">
                  <p className="font-mono text-xs text-[#D89B3C]">Заметка не найдена</p>
                  <p className="text-sm text-[#8F8D85]">
                    Файл по этому адресу отсутствует или был переименован в папке{' '}
                    <code className="font-mono text-[#ECEAE3]">notes/{subject.id}/</code>.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSelectNoteSlug(notes[0].slug)}
                    className="border border-[#3A3A35] px-3.5 py-1.5 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
                  >
                    Открыть «{notes[0].title}»
                  </button>
                </div>
              ) : (
                <div key={activeNote.slug} className="space-y-8 anim-rise">
                  <div className="relative space-y-3 pb-5">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[#252522] anim-line-draw"
                    />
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
                            <ArrowLeft
                              className="w-3 h-3 transition-transform duration-200 group-hover:-translate-x-0.5"
                              aria-hidden="true"
                            />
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
                            <ArrowRight
                              className="w-3 h-3 transition-transform duration-200 group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </span>
                          <span className="text-sm text-[#ECEAE3] group-hover:text-[#D89B3C] transition-colors">
                            {nextNote.title}
                          </span>
                        </button>
                      )}
                    </nav>
                  )}
                </div>
              )}
            </div>

            {/* Right column: Table of contents (desktop xl+) */}
            <aside
              aria-label="Содержание заметки"
              className="hidden xl:block sticky top-20 space-y-2.5 border-l border-[#252522] pl-4"
            >
              <p className="font-mono text-[11px] text-[#5F5D57]">Содержание</p>
              {activeNote && activeNote.toc.length > 0 ? (
                <ul className="space-y-1.5 text-xs leading-snug max-h-[68vh] overflow-y-auto">
                  {activeNote.toc.map((item) => (
                    <li key={item.id} className={item.level === 3 ? 'pl-3' : ''}>
                      <button
                        type="button"
                        onClick={() => handleHeadingJump(item.id)}
                        className="text-left text-[#8F8D85] hover:text-[#D89B3C] hover:translate-x-0.5 transition-[color,transform] duration-150 cursor-pointer"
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
