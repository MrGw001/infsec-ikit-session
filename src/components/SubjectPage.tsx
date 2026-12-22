import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ExternalLink,
  FileText,
  GitFork,
  GraduationCap,
  Link2,
} from 'lucide-react';
import type { Subject } from '../types';
import { formatDateRu, getDirectDependents } from '../utils/graph';
import { StatusLabel } from './StatusLabel';

interface SubjectPageProps {
  subject: Subject;
  allSubjects: Subject[];
  onBack: () => void;
  onSelectSubject: (subject: Subject) => void;
  onShowInGraph: (subjectId: string) => void;
  onCopyLink: (subject: Subject) => void;
}

export function SubjectPage({
  subject,
  allSubjects,
  onBack,
  onSelectSubject,
  onShowInGraph,
  onCopyLink,
}: SubjectPageProps) {
  const byId = new Map(allSubjects.map((s) => [s.id, s]));
  const prerequisites = subject.prerequisites
    .map((id) => byId.get(id))
    .filter((s): s is Subject => Boolean(s))
    .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code, 'ru'));

  const dependents = getDirectDependents(subject.id, allSubjects);

  return (
    <article className="space-y-10 max-w-4xl">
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
            onClick={() => onCopyLink(subject)}
            className="inline-flex items-center gap-1.5 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Скопировать ссылку</span>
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

        {/* Primary external links */}
        <div className="flex flex-wrap items-center gap-3 pt-2">
          {subject.quartzUrl ? (
            <a
              href={subject.quartzUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Конспект (Quartz)</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          ) : (
            <span className="inline-flex items-center gap-2 border border-[#252522] px-4 py-2 font-mono text-xs text-[#5F5D57]">
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Конспект еще не опубликован</span>
            </span>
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

          {subject.repoUrl && (
            <a
              href={subject.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 border border-[#3A3A35] px-3.5 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] transition-colors"
            >
              <span>GitHub</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8F8D85]" aria-hidden="true" />
            </a>
          )}
        </div>
      </header>

      {/* Summary metadata ledger — raw hairline rows, no SaaS cards */}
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

      {/* Brief exam / grading notes */}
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

      {/* General course summary */}
      {subject.summary && (
        <section className="space-y-2.5 border-t border-[#252522] pt-7">
          <h2 className="font-mono text-xs text-[#8F8D85]">О дисциплине</h2>
          <p className="text-[15px] leading-relaxed text-[#8F8D85] whitespace-pre-line max-w-[68ch]">
            {subject.summary}
          </p>
        </section>
      )}

      {/* Topics */}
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

      {/* Curriculum links (prerequisites & dependents) */}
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
    </article>
  );
}
