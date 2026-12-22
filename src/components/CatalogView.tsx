import { useMemo, type RefObject } from 'react';
import { ArrowUpRight, GitFork, RotateCcw, Search, X } from 'lucide-react';
import type { CatalogViewMode, HubMeta, Subject, SubjectStatus } from '../types';
import { formatDateRu, pluralSubjects, pluralTopics } from '../utils/graph';
import { StatusLabel } from './StatusLabel';

interface CatalogViewProps {
  meta: HubMeta;
  loading: boolean;
  allSubjects: Subject[];
  filteredSubjects: Subject[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedYear: number | null;
  onYearChange: (year: number | null) => void;
  selectedSemester: number | null;
  onSemesterChange: (sem: number | null) => void;
  selectedStatus: SubjectStatus | 'all';
  onStatusChange: (status: SubjectStatus | 'all') => void;
  viewMode: CatalogViewMode;
  onViewModeChange: (mode: CatalogViewMode) => void;
  onResetFilters: () => void;
  onSelectSubject: (subject: Subject) => void;
  onShowInGraph: (subjectId: string) => void;
  onOpenAdmin: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
}

const STATUS_OPTIONS: { value: SubjectStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'ready', label: 'Готово' },
  { value: 'in-progress', label: 'В процессе' },
  { value: 'planned', label: 'В планах' },
];

export function CatalogView({
  meta,
  loading,
  allSubjects,
  filteredSubjects,
  searchQuery,
  onSearchChange,
  selectedYear,
  onYearChange,
  selectedSemester,
  onSemesterChange,
  selectedStatus,
  onStatusChange,
  viewMode,
  onViewModeChange,
  onResetFilters,
  onSelectSubject,
  onShowInGraph,
  onOpenAdmin,
  searchInputRef,
}: CatalogViewProps) {
  const stats = useMemo(() => {
    const total = allSubjects.length;
    const ready = allSubjects.filter((s) => s.status === 'ready').length;
    const inProgress = allSubjects.filter((s) => s.status === 'in-progress').length;
    const planned = allSubjects.filter((s) => s.status === 'planned').length;
    return { total, ready, inProgress, planned };
  }, [allSubjects]);

  const availableYears = useMemo(
    () => Array.from(new Set(allSubjects.map((s) => s.year))).sort((a, b) => a - b),
    [allSubjects],
  );

  const availableSemesters = useMemo(() => {
    const pool = selectedYear
      ? allSubjects.filter((s) => s.year === selectedYear)
      : allSubjects;
    return Array.from(new Set(pool.map((s) => s.semester))).sort((a, b) => a - b);
  }, [allSubjects, selectedYear]);

  const groupedByYearAndSemester = useMemo(() => {
    const yearMap = new Map<number, Map<number, Subject[]>>();
    const sorted = [...filteredSubjects].sort(
      (a, b) =>
        a.year - b.year ||
        a.semester - b.semester ||
        a.code.localeCompare(b.code, 'ru'),
    );

    for (const s of sorted) {
      if (!yearMap.has(s.year)) yearMap.set(s.year, new Map<number, Subject[]>());
      const semMap = yearMap.get(s.year)!;
      if (!semMap.has(s.semester)) semMap.set(s.semester, []);
      semMap.get(s.semester)!.push(s);
    }

    return Array.from(yearMap.entries()).map(([year, semMap]) => ({
      year,
      semesters: Array.from(semMap.entries()).map(([semester, subjects]) => ({
        semester,
        subjects,
      })),
    }));
  }, [filteredSubjects]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedYear !== null ||
    selectedSemester !== null ||
    selectedStatus !== 'all';

  return (
    <div className="space-y-10">
      {/* Masthead: raw typographic ledger, zero cards or badges */}
      <section className="border-b border-[#252522] pb-8 pt-2">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:items-end">
          <div className="lg:col-span-8 space-y-3">
            {(meta.specialty || meta.faculty) && (
              <p className="font-mono text-xs text-[#8F8D85]">
                {meta.specialty}
                {meta.specialty && meta.faculty && (
                  <span aria-hidden="true" className="mx-2 text-[#3A3A35]">/</span>
                )}
                {meta.faculty}
              </p>
            )}
            <h1 className="text-3xl sm:text-[40px] font-medium tracking-[-0.02em] leading-[1.1] text-[#ECEAE3] text-balance">
              {meta.title}
            </h1>
            {meta.description && (
              <p className="text-[15px] leading-relaxed text-[#8F8D85] max-w-[62ch]">
                {meta.description}
              </p>
            )}
          </div>

          <div className="lg:col-span-4 lg:text-right font-mono text-xs space-y-1.5 text-[#8F8D85] tabular-nums">
            <div className="flex lg:justify-end gap-5">
              <span>
                Всего: <strong className="font-medium text-[#ECEAE3]">{stats.total}</strong>
              </span>
              <span>
                Готово: <strong className="font-medium text-[#6EB387]">{stats.ready}</strong>
              </span>
              <span>
                В работе: <strong className="font-medium text-[#D89B3C]">{stats.inProgress}</strong>
              </span>
            </div>
            {meta.updatedAt && (
              <p className="text-[#5F5D57]">
                Последнее изменение: {formatDateRu(meta.updatedAt)}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Initial loading skeleton */}
      {loading ? (
        <div className="space-y-3" aria-label="Загрузка каталога">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-12 w-full border-b border-[#1E1E1B] bg-[#141412]/70 animate-pulse"
            />
          ))}
        </div>
      ) : allSubjects.length === 0 ? (
        /* Honest zero-state with no mock data */
        <section className="py-16 border-b border-[#252522] space-y-4 max-w-xl">
          <p className="font-mono text-xs text-[#D89B3C]">База пуста</p>
          <h2 className="text-2xl font-medium text-[#ECEAE3]">
            В каталоге пока нет дисциплин
          </h2>
          <p className="text-sm leading-relaxed text-[#8F8D85]">
            Откройте панель управления, войдите под аккаунтом администратора и задайте данные направления вместе с первыми предметами. Все изменения сразу сохраняются в облачную базу и становятся видны студентам.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenAdmin}
              className="bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors cursor-pointer"
            >
              Перейти в панель управления
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Filter bar: flat hairline controls */}
          <section aria-label="Поиск и фильтры" className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-lg border-b border-[#3A3A35] focus-within:border-[#D89B3C] transition-colors">
                <Search
                  className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 text-[#5F5D57]"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Найти предмет, код или тему..."
                  aria-label="Найти предмет, код или тему"
                  className="w-full bg-transparent py-2 pl-7 pr-12 text-sm text-[#ECEAE3] placeholder:text-[#5F5D57] focus:outline-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Очистить поиск"
                    className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <kbd className="pointer-events-none hidden sm:inline-block font-mono text-[11px] text-[#5F5D57] absolute right-0 top-1/2 -translate-y-1/2">
                    /
                  </kbd>
                )}
              </div>

              <div className="flex items-center gap-5 font-mono text-xs">
                <span className="text-[#8F8D85] tabular-nums whitespace-nowrap">
                  {pluralSubjects(filteredSubjects.length)}
                </span>
                <div role="group" aria-label="Вид списка" className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onViewModeChange('index')}
                    aria-pressed={viewMode === 'index'}
                    className={`pb-0.5 border-b transition-colors whitespace-nowrap cursor-pointer ${
                      viewMode === 'index'
                        ? 'border-[#ECEAE3] text-[#ECEAE3]'
                        : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
                    }`}
                  >
                    Подробно
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewModeChange('compact')}
                    aria-pressed={viewMode === 'compact'}
                    className={`pb-0.5 border-b transition-colors whitespace-nowrap cursor-pointer ${
                      viewMode === 'compact'
                        ? 'border-[#ECEAE3] text-[#ECEAE3]'
                        : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
                    }`}
                  >
                    Компактно
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-y border-[#252522] py-2.5 font-mono text-xs">
              {/* Year */}
              <div className="flex items-center gap-2">
                <span className="text-[#5F5D57]">Курс:</span>
                <button
                  type="button"
                  onClick={() => {
                    onYearChange(null);
                    onSemesterChange(null);
                  }}
                  className={`px-1 transition-colors cursor-pointer ${
                    selectedYear === null
                      ? 'text-[#D89B3C] underline underline-offset-4'
                      : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                  }`}
                >
                  все
                </button>
                {availableYears.map((yr) => (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => {
                      onYearChange(yr);
                      if (
                        selectedSemester !== null &&
                        !allSubjects.some((s) => s.year === yr && s.semester === selectedSemester)
                      ) {
                        onSemesterChange(null);
                      }
                    }}
                    className={`px-1 tabular-nums transition-colors cursor-pointer ${
                      selectedYear === yr
                        ? 'text-[#D89B3C] underline underline-offset-4'
                        : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                    }`}
                  >
                    {yr}
                  </button>
                ))}
              </div>

              {/* Semester */}
              <div className="flex items-center gap-2">
                <span className="text-[#5F5D57]">Семестр:</span>
                <button
                  type="button"
                  onClick={() => onSemesterChange(null)}
                  className={`px-1 transition-colors cursor-pointer ${
                    selectedSemester === null
                      ? 'text-[#D89B3C] underline underline-offset-4'
                      : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                  }`}
                >
                  все
                </button>
                {availableSemesters.map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => onSemesterChange(sem)}
                    className={`px-1 tabular-nums transition-colors cursor-pointer ${
                      selectedSemester === sem
                        ? 'text-[#D89B3C] underline underline-offset-4'
                        : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                    }`}
                  >
                    {sem}
                  </button>
                ))}
              </div>

              {/* Status */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[#5F5D57]">Статус:</span>
                {STATUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onStatusChange(opt.value)}
                    className={`px-1 transition-colors whitespace-nowrap cursor-pointer ${
                      selectedStatus === opt.value
                        ? 'text-[#D89B3C] underline underline-offset-4'
                        : 'text-[#8F8D85] hover:text-[#ECEAE3]'
                    }`}
                  >
                    {opt.label.toLowerCase()}
                  </button>
                ))}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="ml-auto inline-flex items-center gap-1 text-[#ECEAE3] hover:text-[#D89B3C] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>сбросить</span>
                </button>
              )}
            </div>
          </section>

          {/* Filtered empty */}
          {filteredSubjects.length === 0 ? (
            <div className="border-b border-[#252522] py-14 space-y-3">
              <p className="text-sm text-[#ECEAE3]">По выбранным условиям ничего не найдено.</p>
              <button
                type="button"
                onClick={onResetFilters}
                className="font-mono text-xs text-[#D89B3C] underline underline-offset-4 hover:text-[#ECEAE3] cursor-pointer"
              >
                Сбросить фильтры
              </button>
            </div>
          ) : (
            /* Pure hairline syllabus index — no SaaS cards */
            <div className="space-y-12">
              {groupedByYearAndSemester.map(({ year, semesters }) => (
                <section key={year} aria-labelledby={`year-${year}`} className="space-y-7">
                  <div className="flex items-baseline justify-between border-b border-[#3A3A35] pb-2">
                    <h2 id={`year-${year}`} className="text-lg font-medium text-[#ECEAE3]">
                      {year} курс
                    </h2>
                    <span className="font-mono text-xs tabular-nums text-[#8F8D85]">
                      {pluralSubjects(semesters.reduce((sum, sem) => sum + sem.subjects.length, 0))}
                    </span>
                  </div>

                  <div className="space-y-8">
                    {semesters.map(({ semester, subjects }) => (
                      <div key={semester} className="space-y-2">
                        <h3 className="font-mono text-xs text-[#8F8D85] tabular-nums">
                          Семестр {semester}
                        </h3>

                        {viewMode === 'index' ? (
                          <div className="divide-y divide-[#22221F] border-y border-[#252522]">
                            {subjects.map((subject) => (
                              <div
                                key={subject.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => onSelectSubject(subject)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectSubject(subject);
                                  }
                                }}
                                className="group grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-2 py-4 px-2 -mx-2 hover:bg-[#161614] transition-colors cursor-pointer"
                              >
                                <div className="md:col-span-2 flex md:flex-col justify-between gap-1 font-mono text-xs tabular-nums">
                                  <span className="text-[#8F8D85]">{subject.code}</span>
                                  <span className="text-[#5F5D57]">{subject.assessment}</span>
                                </div>

                                <div className="md:col-span-6 space-y-1 min-w-0">
                                  <h4 className="text-[15.5px] font-medium text-[#ECEAE3] group-hover:text-[#D89B3C] transition-colors">
                                    {subject.title}
                                  </h4>
                                  {subject.summary && (
                                    <p className="text-[13px] leading-relaxed text-[#8F8D85] line-clamp-2 max-w-[60ch]">
                                      {subject.summary}
                                    </p>
                                  )}
                                  {subject.topics.length > 0 && (
                                    <p className="font-mono text-[11px] text-[#5F5D57] truncate">
                                      {pluralTopics(subject.topics.length)} · {subject.topics.slice(0, 3).join(', ')}
                                    </p>
                                  )}
                                </div>

                                <div className="md:col-span-2 flex md:items-start md:justify-end">
                                  <StatusLabel status={subject.status} compact />
                                </div>

                                <div className="md:col-span-2 flex items-center md:flex-col md:items-end justify-start gap-2 font-mono text-xs">
                                  {subject.quartzUrl ? (
                                    <a
                                      href={subject.quartzUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-[#ECEAE3] hover:text-[#D89B3C] transition-colors whitespace-nowrap"
                                    >
                                      <span>Quartz</span>
                                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                                    </a>
                                  ) : (
                                    <span className="text-[#5F5D57]">нет ссылки</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onShowInGraph(subject.id);
                                    }}
                                    className="inline-flex items-center gap-1 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    <GitFork className="w-3 h-3" aria-hidden="true" />
                                    <span>связи ({subject.prerequisites.length})</span>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[640px] border-collapse text-left text-sm border-y border-[#252522]">
                              <thead>
                                <tr className="border-b border-[#252522] font-mono text-[11px] text-[#5F5D57]">
                                  <th className="py-2 pr-4 font-normal">Код</th>
                                  <th className="py-2 pr-4 font-normal">Дисциплина</th>
                                  <th className="py-2 pr-4 font-normal">Контроль</th>
                                  <th className="py-2 pr-4 font-normal">Статус</th>
                                  <th className="py-2 pr-4 font-normal">Обновлено</th>
                                  <th className="py-2 text-right font-normal">Переход</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#1E1E1B]">
                                {subjects.map((subject) => (
                                  <tr
                                    key={subject.id}
                                    onClick={() => onSelectSubject(subject)}
                                    className="group hover:bg-[#161614] transition-colors cursor-pointer"
                                  >
                                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-[#8F8D85] whitespace-nowrap">
                                      {subject.code}
                                    </td>
                                    <td className="py-2.5 pr-4 text-[#ECEAE3] group-hover:text-[#D89B3C] transition-colors">
                                      {subject.title}
                                    </td>
                                    <td className="py-2.5 pr-4 font-mono text-xs text-[#8F8D85] whitespace-nowrap">
                                      {subject.assessment}
                                    </td>
                                    <td className="py-2.5 pr-4 whitespace-nowrap">
                                      <StatusLabel status={subject.status} compact />
                                    </td>
                                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-[#5F5D57] whitespace-nowrap">
                                      {formatDateRu(subject.updatedAt)}
                                    </td>
                                    <td className="py-2.5 text-right font-mono text-xs whitespace-nowrap">
                                      {subject.quartzUrl ? (
                                        <a
                                          href={subject.quartzUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center gap-0.5 text-[#ECEAE3] hover:text-[#D89B3C]"
                                        >
                                          <span>Quartz</span>
                                          <ArrowUpRight className="w-3 h-3" />
                                        </a>
                                      ) : (
                                        <span className="text-[#5F5D57]">—</span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
