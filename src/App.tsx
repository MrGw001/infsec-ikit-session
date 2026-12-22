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
import { SubjectPage } from './components/SubjectPage';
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

function detectAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const path = stripBase(window.location.pathname).toLowerCase();
  return host.startsWith('admin.') || path === '/admin' || path.startsWith('/admin/');
}

function detectSubjectRouteFromPath(): { subjectId: string | null; noteSlug: string | null } {
  if (typeof window === 'undefined') return { subjectId: null, noteSlug: null };
  const path = stripBase(window.location.pathname);
  const match = path.match(/^\/subject\/([^/?#]+)(?:\/([^/?#]+))?\/?$/i);
  if (match && match[1]) {
    let subjectId: string | null = null;
    let noteSlug: string | null = null;
    try {
      subjectId = decodeURIComponent(match[1]);
    } catch {
      subjectId = match[1];
    }
    if (match[2]) {
      try {
        noteSlug = decodeURIComponent(match[2]);
      } catch {
        noteSlug = match[2];
      }
    }
    return { subjectId, noteSlug };
  }
  const params = new URLSearchParams(window.location.search);
  return { subjectId: params.get('subject'), noteSlug: params.get('note') };
}

function readInitialUrlState() {
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get('tab') as NavTab | null;
  const tab: NavTab = rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'catalog';

  const q = params.get('q') ?? '';
  const rawYear = Number(params.get('year'));
  const year = Number.isInteger(rawYear) && rawYear >= 1 && rawYear <= 6 ? rawYear : null;

  const rawSem = Number(params.get('semester'));
  const semester = Number.isInteger(rawSem) && rawSem >= 1 && rawSem <= 12 ? rawSem : null;

  const rawStatus = params.get('status') as SubjectStatus | 'all' | null;
  const status: SubjectStatus | 'all' =
    rawStatus && VALID_STATUSES.includes(rawStatus) ? rawStatus : 'all';

  const rawView = params.get('view');
  const view: CatalogViewMode = rawView === 'compact' ? 'compact' : 'index';

  const { subjectId, noteSlug } = detectSubjectRouteFromPath();

  return { tab, q, year, semester, status, view, subjectId, noteSlug };
}

export default function App() {
  const initialUrl = useMemo(() => readInitialUrlState(), []);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => detectAdminRoute());
  const [activeTab, setActiveTab] = useState<NavTab>(initialUrl.tab);
  const [searchQuery, setSearchQuery] = useState(initialUrl.q);
  const [selectedYear, setSelectedYear] = useState<number | null>(initialUrl.year);
  const [selectedSemester, setSelectedSemester] = useState<number | null>(initialUrl.semester);
  const [selectedStatus, setSelectedStatus] = useState<SubjectStatus | 'all'>(initialUrl.status);
  const [viewMode, setViewMode] = useState<CatalogViewMode>(initialUrl.view);

  const [hubMeta, setHubMeta] = useState<HubMeta>(EMPTY_HUB_META);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckLoading, setAdminCheckLoading] = useState(false);

  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(initialUrl.subjectId);
  const [activeNoteSlug, setActiveNoteSlug] = useState<string | null>(initialUrl.noteSlug);
  const [focusedGraphId, setFocusedGraphId] = useState<string | null>(initialUrl.subjectId);

  const notesCounts = useMemo(() => getAllNotesCountBySubject(), []);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const notify = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2800);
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

  useEffect(() => {
    if (isAdminRoute) {
      document.title = `Управление — ${hubMeta.wordmark}`;
    } else if (activeSubject && activeNote) {
      document.title = `${activeNote.title} — ${activeSubject.shortTitle} — ${hubMeta.wordmark}`;
    } else if (activeSubject) {
      document.title = `${activeSubject.title} — ${hubMeta.wordmark}`;
    } else {
      document.title = hubMeta.title || hubMeta.wordmark;
    }
  }, [hubMeta.title, hubMeta.wordmark, isAdminRoute, activeSubject, activeNote]);

  // Sync with browser back/forward buttons
  useEffect(() => {
    const onPopState = () => {
      const nextAdmin = detectAdminRoute();
      setIsAdminRoute(nextAdmin);
      if (!nextAdmin) {
        const route = detectSubjectRouteFromPath();
        setActiveSubjectId(route.subjectId);
        setActiveNoteSlug(route.noteSlug);
      } else {
        setActiveSubjectId(null);
        setActiveNoteSlug(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToSubject = useCallback((subject: Subject) => {
    setIsAdminRoute(false);
    setActiveSubjectId(subject.id);
    setActiveNoteSlug(null);
    window.history.pushState(null, '', withBase(`/subject/${encodeURIComponent(subject.id)}`));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToNoteSlug = useCallback(
    (slug: string | null) => {
      if (!activeSubjectId) return;
      setActiveNoteSlug(slug);
      const nextPath = slug
        ? `/subject/${encodeURIComponent(activeSubjectId)}/${encodeURIComponent(slug)}`
        : `/subject/${encodeURIComponent(activeSubjectId)}`;
      window.history.pushState(null, '', withBase(nextPath));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [activeSubjectId],
  );

  const closeSubjectPage = useCallback(() => {
    setActiveSubjectId(null);
    setActiveNoteSlug(null);
    const params = new URLSearchParams();
    if (activeTab !== 'catalog') params.set('tab', activeTab);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (selectedYear !== null) params.set('year', String(selectedYear));
    if (selectedSemester !== null) params.set('semester', String(selectedSemester));
    if (selectedStatus !== 'all') params.set('status', selectedStatus);
    if (viewMode !== 'index') params.set('view', viewMode);
    const qs = params.toString();
    window.history.pushState(null, '', withBase(`/${qs ? `?${qs}` : ''}`));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTab, searchQuery, selectedYear, selectedSemester, selectedStatus, viewMode]);

  const openAdmin = useCallback(() => {
    const host = window.location.hostname.toLowerCase();
    if (!host.startsWith('admin.') && stripBase(window.location.pathname) !== '/admin') {
      window.history.pushState(null, '', withBase('/admin'));
    }
    setActiveSubjectId(null);
    setActiveNoteSlug(null);
    setIsAdminRoute(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const exitAdmin = useCallback(() => {
    const host = window.location.hostname.toLowerCase();
    if (!host.startsWith('admin.')) {
      window.history.pushState(null, '', withBase('/'));
    }
    setIsAdminRoute(false);
    setActiveSubjectId(null);
    setActiveNoteSlug(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const toggleAdmin = useCallback(() => {
    if (isAdminRoute) exitAdmin();
    else openAdmin();
  }, [isAdminRoute, openAdmin, exitAdmin]);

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

  // Sync URL query params only when browsing catalog/graph/about (not /admin or /subject/:id)
  useEffect(() => {
    if (isAdminRoute || activeSubjectId) return;
    const params = new URLSearchParams();
    if (activeTab !== 'catalog') params.set('tab', activeTab);
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (selectedYear !== null) params.set('year', String(selectedYear));
    if (selectedSemester !== null) params.set('semester', String(selectedSemester));
    if (selectedStatus !== 'all') params.set('status', selectedStatus);
    if (viewMode !== 'index') params.set('view', viewMode);

    const qs = params.toString();
    window.history.replaceState(null, '', `${withBase(`/${qs ? `?${qs}` : ''}`)}${window.location.hash}`);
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
          setActiveTab('catalog');
          window.setTimeout(() => searchInputRef.current?.focus(), 0);
        } else {
          searchInputRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, isAdminRoute, activeSubjectId]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedYear(null);
    setSelectedSemester(null);
    setSelectedStatus('all');
  };

  const handleShowInGraph = (subjectId: string) => {
    setActiveSubjectId(null);
    setActiveNoteSlug(null);
    setFocusedGraphId(subjectId);
    setIsAdminRoute(false);
    setActiveTab('graph');
    window.history.pushState(null, '', withBase('/?tab=graph'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCopySubjectLink = async (
    subject: Subject,
    note?: { slug: string; title: string } | null,
  ) => {
    const path = note
      ? `/subject/${encodeURIComponent(subject.id)}/${encodeURIComponent(note.slug)}`
      : `/subject/${encodeURIComponent(subject.id)}`;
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
        onSelectTab={(tab) => {
          setIsAdminRoute(false);
          setActiveSubjectId(null);
          setActiveNoteSlug(null);
          setActiveTab(tab);
          const qs = tab !== 'catalog' ? `?tab=${tab}` : '';
          window.history.pushState(null, '', withBase(`/${qs}`));
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAdmin={toggleAdmin}
      />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {loadError && !isAdminRoute && (
          <div className="mb-8 border border-[#E07A5F]/40 bg-[#E07A5F]/10 px-4 py-3 text-sm text-[#F2B5A7]">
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
            <div className="py-12 font-mono text-xs text-[#8F8D85]">
              Загрузка сводки...
            </div>
          ) : activeSubject ? (
            <SubjectPage
              subject={activeSubject}
              allSubjects={subjects}
              notes={activeSubjectNotes}
              activeNoteSlug={activeNoteSlug}
              onSelectNoteSlug={navigateToNoteSlug}
              onBack={closeSubjectPage}
              onSelectSubject={navigateToSubject}
              onShowInGraph={handleShowInGraph}
              onCopyLink={handleCopySubjectLink}
            />
          ) : (
            <div className="py-16 space-y-4 border-b border-[#252522] max-w-lg">
              <p className="font-mono text-xs text-[#D89B3C]">404</p>
              <h1 className="text-2xl font-medium text-[#ECEAE3]">Дисциплина не найдена</h1>
              <p className="text-sm text-[#8F8D85]">
                Возможно, предмет был удален или его идентификатор изменился.
              </p>
              <button
                type="button"
                onClick={closeSubjectPage}
                className="border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] cursor-pointer"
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
            onFocusSubjectChange={setFocusedGraphId}
            onOpenSubjectDrawer={navigateToSubject}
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
              onClick={() => {
                setIsAdminRoute(false);
                setActiveSubjectId(null);
                setActiveNoteSlug(null);
                setActiveTab('about');
                window.history.pushState(null, '', withBase('/?tab=about'));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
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
          className="fixed bottom-5 right-5 z-[60] flex items-center gap-2 border border-[#3A3A35] bg-[#141412] px-4 py-2.5 font-mono text-xs text-[#ECEAE3]"
        >
          <Check className="w-3.5 h-3.5 text-[#6EB387] shrink-0" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
