/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Check, ExternalLink } from 'lucide-react';
import { AboutView } from './components/AboutView';
import { AdminPanel } from './components/AdminPanel';
import { CatalogView } from './components/CatalogView';
import { DependencyGraphView } from './components/DependencyGraphView';
import { Header } from './components/Header';
import { SubjectPage, type SubjectTab } from './components/SubjectPage';
import { auth, testConnection } from './firebase';
import {
  checkIsUserAdmin,
  EMPTY_HUB_META,
  fetchHubSettings,
  fetchSubjects,
} from './services/firestoreService';
import type { CatalogViewMode, HubMeta, NavTab, Subject, SubjectStatus } from './types';
import { getAllNotesCountBySubject, getNotesForSubject } from './utils/notes';

const VALID_TABS: NavTab[] = ['catalog', 'graph', 'about'];
const VALID_STATUSES: Array<SubjectStatus | 'all'> = ['all', 'ready', 'in-progress', 'planned'];

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');

function stripBase(pathname: string): string {
  if (!BASE_PREFIX) return pathname || '/';
  if (pathname === BASE_PREFIX) return '/';
  if (pathname.startsWith(`${BASE_PREFIX}/`)) {
    return pathname.slice(BASE_PREFIX.length) || '/';
  }
  return pathname || '/';
}

function withBase(appPath: string): string {
  const normalized = appPath.startsWith('/') ? appPath : `/${appPath}`;
  return `${BASE_PREFIX}${normalized}`;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

interface ParsedRoute {
  page: 'catalog' | 'graph' | 'about' | 'subject' | 'admin';
  subjectId: string | null;
  subjectTab: SubjectTab;
  noteSlug: string | null;
  focusSubjectId: string | null;
  q: string;
  year: number | null;
  semester: number | null;
  status: SubjectStatus | 'all';
  view: CatalogViewMode;
}

/**
 * Single source of truth for parsing browser URL into app state.
 * Supports clean standalone paths (`/`, `/graph`, `/about`, `/subject/:id`,
 * `/subject/:id/notes`, `/subject/:id/:noteSlug`, `/admin`) as well as legacy `?tab=` URLs.
 */
function parseCurrentRoute(): ParsedRoute {
  const defaults: ParsedRoute = {
    page: 'catalog',
    subjectId: null,
    subjectTab: 'summary',
    noteSlug: null,
    focusSubjectId: null,
    q: '',
    year: null,
    semester: null,
    status: 'all',
    view: 'index',
  };

  if (typeof window === 'undefined') return defaults;

  const host = window.location.hostname.toLowerCase();
  const path = stripBase(window.location.pathname).replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);

  const q = params.get('q') ?? '';
  const rawYear = Number(params.get('year'));
  const year = Number.isInteger(rawYear) && rawYear >= 1 && rawYear <= 6 ? rawYear : null;
  const rawSem = Number(params.get('semester'));
  const semester = Number.isInteger(rawSem) && rawSem >= 1 && rawSem <= 12 ? rawSem : null;
  const rawStatus = params.get('status') as SubjectStatus | 'all' | null;
  const status: SubjectStatus | 'all' =
    rawStatus && VALID_STATUSES.includes(rawStatus) ? rawStatus : 'all';
  const view: CatalogViewMode = params.get('view') === 'compact' ? 'compact' : 'index';
  const focusSubjectId = params.get('focus');

  if (host.startsWith('admin.') || path === '/admin' || path.startsWith('/admin/')) {
    return { ...defaults, page: 'admin' };
  }

  const subjectMatch = path.match(/^\/subject\/([^/?#]+)(?:\/([^/?#]+))?$/i);
  if (subjectMatch && subjectMatch[1]) {
    const subjectId = safeDecode(subjectMatch[1]);
    const secondSegment = subjectMatch[2] ? safeDecode(subjectMatch[2]) : null;
    if (secondSegment === 'notes') {
      return {
        ...defaults,
        page: 'subject',
        subjectId,
        subjectTab: 'notes',
        noteSlug: null,
      };
    }
    if (secondSegment) {
      return {
        ...defaults,
        page: 'subject',
        subjectId,
        subjectTab: 'notes',
        noteSlug: secondSegment,
      };
    }
    return {
      ...defaults,
      page: 'subject',
      subjectId,
      subjectTab: 'summary',
      noteSlug: null,
    };
  }

  if (path === '/graph') {
    return { ...defaults, page: 'graph', focusSubjectId };
  }

  if (path === '/about') {
    return { ...defaults, page: 'about' };
  }

  // Legacy query-param compatibility (`/?subject=...`, `/?tab=graph`, `/?tab=about`)
  const legacySubject = params.get('subject');
  if (legacySubject) {
    const legacyNote = params.get('note');
    return {
      ...defaults,
      page: 'subject',
      subjectId: legacySubject,
      subjectTab: legacyNote ? 'notes' : 'summary',
      noteSlug: legacyNote,
    };
  }

  const rawTab = params.get('tab') as NavTab | null;
  if (rawTab && VALID_TABS.includes(rawTab) && rawTab !== 'catalog') {
    return { ...defaults, page: rawTab, focusSubjectId };
  }

  return { ...defaults, page: 'catalog', q, year, semester, status, view };
}

function buildCatalogSearchString(state: {
  q: string;
  year: number | null;
  semester: number | null;
  status: SubjectStatus | 'all';
  view: CatalogViewMode;
}): string {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.year !== null) params.set('year', String(state.year));
  if (state.semester !== null) params.set('semester', String(state.semester));
  if (state.status !== 'all') params.set('status', state.status);
  if (state.view !== 'index') params.set('view', state.view);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export default function App() {
  const initialRoute = useMemo(() => parseCurrentRoute(), []);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(initialRoute.page === 'admin');
  const [activeTab, setActiveTab] = useState<NavTab>(
    initialRoute.page === 'graph' || initialRoute.page === 'about'
      ? initialRoute.page
      : 'catalog',
  );
  const [searchQuery, setSearchQuery] = useState(initialRoute.q);
  const [selectedYear, setSelectedYear] = useState<number | null>(initialRoute.year);
  const [selectedSemester, setSelectedSemester] = useState<number | null>(initialRoute.semester);
  const [selectedStatus, setSelectedStatus] = useState<SubjectStatus | 'all'>(initialRoute.status);
  const [viewMode, setViewMode] = useState<CatalogViewMode>(initialRoute.view);

  const [hubMeta, setHubMeta] = useState<HubMeta>(EMPTY_HUB_META);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);

  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(initialRoute.subjectId);
  const [subjectTab, setSubjectTab] = useState<SubjectTab>(initialRoute.subjectTab);
  const [activeNoteSlug, setActiveNoteSlug] = useState<string | null>(initialRoute.noteSlug);
  const [focusedGraphId, setFocusedGraphId] = useState<string | null>(
    initialRoute.focusSubjectId ?? initialRoute.subjectId,
  );

  const notesCounts = useMemo(() => getAllNotesCountBySubject(), []);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const lastCatalogSearchRef = useRef<string>(
    buildCatalogSearchString({
      q: initialRoute.q,
      year: initialRoute.year,
      semester: initialRoute.semester,
      status: initialRoute.status,
      view: initialRoute.view,
    }),
  );

  const notify = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  const applyParsedRoute = useCallback((route: ParsedRoute) => {
    if (route.page === 'admin') {
      setIsAdminRoute(true);
      setActiveSubjectId(null);
      setSubjectTab('summary');
      setActiveNoteSlug(null);
      return;
    }

    setIsAdminRoute(false);

    if (route.page === 'subject') {
      setActiveSubjectId(route.subjectId);
      setSubjectTab(route.subjectTab);
      setActiveNoteSlug(route.noteSlug);
      return;
    }

    setActiveSubjectId(null);
    setSubjectTab('summary');
    setActiveNoteSlug(null);
    setActiveTab(route.page);

    if (route.page === 'graph' && route.focusSubjectId) {
      setFocusedGraphId(route.focusSubjectId);
    }

    if (route.page === 'catalog') {
      setSearchQuery(route.q);
      setSelectedYear(route.year);
      setSelectedSemester(route.semester);
      setSelectedStatus(route.status);
      setViewMode(route.view);
      lastCatalogSearchRef.current = buildCatalogSearchString(route);
    }
  }, []);

  // Push a clean history entry (skips duplicate consecutive URLs so mouse Back feels instant)
  const pushUrl = useCallback((appPathWithQuery: string) => {
    const target = withBase(appPathWithQuery);
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== target) {
      window.history.pushState(null, '', target);
    }
  }, []);

  const refreshData = useCallback(async () => {
    setLoadError(null);
    try {
      const [settingsRes, subjectsRes] = await Promise.all([
        fetchHubSettings(),
        fetchSubjects(),
      ]);
      setHubMeta(settingsRes.meta);
      setSubjects(subjectsRes);
    } catch {
      setLoadError('Не удалось загрузить данные из базы. Проверьте подключение и попробуйте позже.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  const refreshAdminCheck = useCallback(async (targetUser: User | null) => {
    if (!targetUser) {
      setIsAdmin(false);
      setAdminCheckLoading(false);
      return;
    }
    setAdminCheckLoading(true);
    try {
      const allowed = await checkIsUserAdmin(targetUser);
      setIsAdmin(allowed);
    } finally {
      setAdminCheckLoading(false);
    }
  }, []);

  useEffect(() => {
    void testConnection();
    void refreshData();

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      void refreshAdminCheck(currentUser);
    });

    return unsubscribe;
  }, [refreshData, refreshAdminCheck]);

  // Browser back / forward buttons (mouse Back/Forward) restore full route & filter state
  useEffect(() => {
    const onPopState = () => {
      applyParsedRoute(parseCurrentRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyParsedRoute]);

  const activeSubject = useMemo(
    () => (activeSubjectId ? subjects.find((s) => s.id === activeSubjectId) ?? null : null),
    [activeSubjectId, subjects],
  );

  const activeSubjectNotes = useMemo(
    () => (activeSubjectId ? getNotesForSubject(activeSubjectId) : []),
    [activeSubjectId],
  );

  const activeNote = useMemo(
    () => (activeNoteSlug ? activeSubjectNotes.find((n) => n.slug === activeNoteSlug) ?? null : null),
    [activeNoteSlug, activeSubjectNotes],
  );

  // Sync document title across standalone pages
  useEffect(() => {
    if (isAdminRoute) {
      document.title = `Управление — ${hubMeta.wordmark}`;
    } else if (activeSubject && subjectTab === 'notes' && activeNote) {
      document.title = `${activeNote.title} — ${activeSubject.shortTitle} — ${hubMeta.wordmark}`;
    } else if (activeSubject && subjectTab === 'notes') {
      document.title = `Конспекты — ${activeSubject.shortTitle} — ${hubMeta.wordmark}`;
    } else if (activeSubject) {
      document.title = `${activeSubject.title} — ${hubMeta.wordmark}`;
    } else if (activeTab === 'graph') {
      document.title = `Карта связей — ${hubMeta.wordmark}`;
    } else if (activeTab === 'about') {
      document.title = `О проекте — ${hubMeta.wordmark}`;
    } else {
      document.title = hubMeta.title || hubMeta.wordmark;
    }
  }, [hubMeta.title, hubMeta.wordmark, isAdminRoute, activeSubject, subjectTab, activeNote, activeTab]);

  // Keep catalog filter query params synced ONLY when currently viewing `/`
  useEffect(() => {
    if (isAdminRoute || activeSubjectId || activeTab !== 'catalog') return;
    const qs = buildCatalogSearchString({
      q: searchQuery,
      year: selectedYear,
      semester: selectedSemester,
      status: selectedStatus,
      view: viewMode,
    });
    lastCatalogSearchRef.current = qs;
    const target = `${withBase(`/${qs}`)}${window.location.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current !== target) {
      window.history.replaceState(null, '', target);
    }
  }, [
    isAdminRoute,
    activeSubjectId,
    activeTab,
    searchQuery,
    selectedYear,
    selectedSemester,
    selectedStatus,
    viewMode,
  ]);

  // Navigation handlers
  const navigateToTopTab = useCallback(
    (tab: NavTab) => {
      setIsAdminRoute(false);
      setActiveSubjectId(null);
      setSubjectTab('summary');
      setActiveNoteSlug(null);
      setActiveTab(tab);

      if (tab === 'catalog') {
        pushUrl(`/${lastCatalogSearchRef.current}`);
      } else if (tab === 'graph') {
        const focusQs = focusedGraphId ? `?focus=${encodeURIComponent(focusedGraphId)}` : '';
        pushUrl(`/graph${focusQs}`);
      } else {
        pushUrl('/about');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushUrl, focusedGraphId],
  );

  const navigateToSubject = useCallback(
    (subject: Subject) => {
      setIsAdminRoute(false);
      setActiveSubjectId(subject.id);
      setSubjectTab('summary');
      setActiveNoteSlug(null);
      pushUrl(`/subject/${encodeURIComponent(subject.id)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushUrl],
  );

  const navigateToSubjectTab = useCallback(
    (tab: SubjectTab) => {
      if (!activeSubjectId) return;
      setSubjectTab(tab);
      if (tab === 'summary') {
        setActiveNoteSlug(null);
        pushUrl(`/subject/${encodeURIComponent(activeSubjectId)}`);
      } else {
        const firstSlug = activeSubjectNotes[0]?.slug ?? null;
        if (firstSlug) {
          setActiveNoteSlug(firstSlug);
          pushUrl(`/subject/${encodeURIComponent(activeSubjectId)}/${encodeURIComponent(firstSlug)}`);
        } else {
          setActiveNoteSlug(null);
          pushUrl(`/subject/${encodeURIComponent(activeSubjectId)}/notes`);
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeSubjectId, activeSubjectNotes, pushUrl],
  );

  const navigateToSubjectNotes = useCallback(
    (subject: Subject) => {
      setIsAdminRoute(false);
      setActiveSubjectId(subject.id);
      setSubjectTab('notes');
      const subjectNotes = getNotesForSubject(subject.id);
      const firstSlug = subjectNotes[0]?.slug ?? null;
      setActiveNoteSlug(firstSlug);
      if (firstSlug) {
        pushUrl(`/subject/${encodeURIComponent(subject.id)}/${encodeURIComponent(firstSlug)}`);
      } else {
        pushUrl(`/subject/${encodeURIComponent(subject.id)}/notes`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushUrl],
  );

  const navigateToNoteSlug = useCallback(
    (slug: string | null, options?: { skipScrollTop?: boolean }) => {
      if (!activeSubjectId) return;
      if (slug) {
        setSubjectTab('notes');
        setActiveNoteSlug(slug);
        pushUrl(`/subject/${encodeURIComponent(activeSubjectId)}/${encodeURIComponent(slug)}`);
      } else {
        setSubjectTab('summary');
        setActiveNoteSlug(null);
        pushUrl(`/subject/${encodeURIComponent(activeSubjectId)}`);
      }
      if (!options?.skipScrollTop) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [activeSubjectId, pushUrl],
  );

  const closeSubjectPage = useCallback(() => {
    setActiveSubjectId(null);
    setSubjectTab('summary');
    setActiveNoteSlug(null);
    pushUrl(`/${lastCatalogSearchRef.current}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pushUrl]);

  const openAdmin = useCallback(() => {
    const host = window.location.hostname.toLowerCase();
    if (!host.startsWith('admin.')) {
      pushUrl('/admin');
    }
    setActiveSubjectId(null);
    setSubjectTab('summary');
    setActiveNoteSlug(null);
    setIsAdminRoute(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pushUrl]);

  const exitAdmin = useCallback(() => {
    const host = window.location.hostname.toLowerCase();
    if (!host.startsWith('admin.')) {
      pushUrl(`/${lastCatalogSearchRef.current}`);
    }
    setIsAdminRoute(false);
    setActiveSubjectId(null);
    setSubjectTab('summary');
    setActiveNoteSlug(null);
    setActiveTab('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pushUrl]);

  const toggleAdmin = useCallback(() => {
    if (isAdminRoute) exitAdmin();
    else openAdmin();
  }, [isAdminRoute, openAdmin, exitAdmin]);

  const handleShowInGraph = useCallback(
    (subjectId: string) => {
      setActiveSubjectId(null);
      setSubjectTab('summary');
      setActiveNoteSlug(null);
      setFocusedGraphId(subjectId);
      setIsAdminRoute(false);
      setActiveTab('graph');
      pushUrl(`/graph?focus=${encodeURIComponent(subjectId)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [pushUrl],
  );

  const handleGraphFocusChange = useCallback((subjectId: string | null) => {
    setFocusedGraphId(subjectId);
    const nextPath = subjectId
      ? `/graph?focus=${encodeURIComponent(subjectId)}`
      : '/graph';
    const target = withBase(nextPath);
    if (`${window.location.pathname}${window.location.search}` !== target) {
      window.history.replaceState(null, '', target);
    }
  }, []);

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjects.filter((s) => {
      if (selectedYear !== null && s.year !== selectedYear) return false;
      if (selectedSemester !== null && s.semester !== selectedSemester) return false;
      if (selectedStatus !== 'all' && s.status !== selectedStatus) return false;
      if (!q) return true;

      const subjectNotes = getNotesForSubject(s.id);
      const haystack = [
        s.title,
        s.shortTitle,
        s.code,
        s.id,
        s.summary,
        s.teacher,
        s.examNotes,
        s.difficulty,
        s.assessment,
        ...s.topics,
        ...subjectNotes.map((n) => `${n.title} ${n.frontmatter.tags.join(' ')} ${n.body}`),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [subjects, searchQuery, selectedYear, selectedSemester, selectedStatus]);

  // `/` shortcut focuses search in catalog
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping && !isAdminRoute && !activeSubjectId) {
        e.preventDefault();
        if (activeTab !== 'catalog') {
          navigateToTopTab('catalog');
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        } else {
          searchInputRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, isAdminRoute, activeSubjectId, navigateToTopTab]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedYear(null);
    setSelectedSemester(null);
    setSelectedStatus('all');
  };

  const handleCopySubjectLink = async (
    subject: Subject,
    note?: { slug: string; title: string } | null,
  ) => {
    let path = `/subject/${encodeURIComponent(subject.id)}`;
    if (note) {
      path = `${path}/${encodeURIComponent(note.slug)}`;
    } else if (subjectTab === 'notes') {
      path = `${path}/notes`;
    }
    const url = `${window.location.origin}${withBase(path)}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(
        note
          ? `Ссылка на заметку «${note.title}» скопирована`
          : `Ссылка на «${subject.shortTitle}» скопирована`,
      );
    } catch {
      notify('Не удалось скопировать ссылку');
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0F0F0E] text-[#ECEAE3]">
      <Header
        wordmark={hubMeta.wordmark}
        activeTab={activeTab}
        isAdminRoute={isAdminRoute}
        isSubjectRoute={Boolean(activeSubjectId)}
        onSelectTab={navigateToTopTab}
        onOpenAdmin={toggleAdmin}
      />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {loadError && !isAdminRoute && (
          <div className="mb-8 border border-[#E07A5F]/40 bg-[#E07A5F]/10 px-4 py-3 text-sm text-[#F2B5A7] anim-fade-in">
            {loadError}
          </div>
        )}

        {isAdminRoute ? (
          <AdminPanel
            user={user}
            authReady={authReady}
            isAdmin={isAdmin}
            adminCheckLoading={adminCheckLoading}
            meta={hubMeta}
            subjects={subjects}
            onRefreshData={refreshData}
            onRefreshAdminCheck={() => refreshAdminCheck(auth.currentUser)}
            onNotify={notify}
            onExitAdmin={exitAdmin}
          />
        ) : activeSubjectId ? (
          dataLoading ? (
            <div className="py-12 font-mono text-xs text-[#8F8D85] anim-fade-in">
              Загрузка сводки...
            </div>
          ) : activeSubject ? (
            <SubjectPage
              subject={activeSubject}
              allSubjects={subjects}
              notes={activeSubjectNotes}
              subjectTab={subjectTab}
              onSelectSubjectTab={navigateToSubjectTab}
              activeNoteSlug={activeNoteSlug}
              onSelectNoteSlug={navigateToNoteSlug}
              onBack={closeSubjectPage}
              onSelectSubject={navigateToSubject}
              onShowInGraph={handleShowInGraph}
              onCopyLink={handleCopySubjectLink}
            />
          ) : (
            <div className="py-16 space-y-4 border-b border-[#252522] max-w-lg anim-rise">
              <p className="font-mono text-xs text-[#D89B3C]">404</p>
              <h1 className="text-2xl font-medium text-[#ECEAE3]">Дисциплина не найдена</h1>
              <p className="text-sm text-[#8F8D85]">
                Возможно, предмет был удален или его идентификатор изменился.
              </p>
              <button
                type="button"
                onClick={closeSubjectPage}
                className="border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
              >
                Вернуться к индексу
              </button>
            </div>
          )
        ) : activeTab === 'catalog' ? (
          <CatalogView
            meta={hubMeta}
            loading={dataLoading}
            allSubjects={subjects}
            filteredSubjects={filteredSubjects}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedYear={selectedYear}
            onYearChange={setSelectedYear}
            selectedSemester={selectedSemester}
            onSemesterChange={setSelectedSemester}
            selectedStatus={selectedStatus}
            onStatusChange={setSelectedStatus}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onResetFilters={handleResetFilters}
            onSelectSubject={navigateToSubject}
            onShowInGraph={handleShowInGraph}
            onOpenAdmin={openAdmin}
            searchInputRef={searchInputRef}
            notesCounts={notesCounts}
          />
        ) : activeTab === 'graph' ? (
          <DependencyGraphView
            subjects={subjects}
            focusedSubjectId={focusedGraphId}
            onFocusSubjectChange={handleGraphFocusChange}
            onOpenSubjectDrawer={navigateToSubject}
            onOpenSubjectNotes={navigateToSubjectNotes}
            notesCounts={notesCounts}
            onOpenAdmin={openAdmin}
          />
        ) : (
          <AboutView meta={hubMeta} />
        )}
      </main>

      <footer className="mt-16 border-t border-[#252522] bg-[#0F0F0E]">
        <div className="mx-auto flex max-w-[1200px] flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-4 sm:px-6 lg:px-8 py-6 font-mono text-xs text-[#5F5D57]">
          <p>
            {hubMeta.wordmark}
            {hubMeta.specialty && (
              <>
                <span aria-hidden="true" className="mx-2 text-[#3A3A35]">·</span>
                <span>{hubMeta.specialty}</span>
              </>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={() => navigateToTopTab('about')}
              className="hover:text-[#ECEAE3] transition-colors cursor-pointer"
            >
              О проекте
            </button>
            <button
              type="button"
              onClick={openAdmin}
              className="hover:text-[#ECEAE3] transition-colors cursor-pointer"
            >
              Управление
            </button>
            {hubMeta.repoUrl && (
              <a
                href={hubMeta.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#ECEAE3] transition-colors"
              >
                <span>GitHub</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[60] flex items-center gap-2 border border-[#3A3A35] bg-[#141412] px-4 py-2.5 font-mono text-xs text-[#ECEAE3] anim-scale-in"
        >
          <Check className="w-3.5 h-3.5 text-[#6EB387] shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
