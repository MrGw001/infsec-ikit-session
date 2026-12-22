import { ExternalLink } from 'lucide-react';
import { STATUS_META, type HubMeta, type SubjectStatus } from '../types';
import { StatusLabel } from './StatusLabel';

interface AboutViewProps {
  meta: HubMeta;
}

const STATUS_ORDER: SubjectStatus[] = ['ready', 'in-progress', 'planned'];

export function AboutView({ meta }: AboutViewProps) {
  return (
    <div className="space-y-12 max-w-3xl">
      <section className="space-y-3 border-b border-[#252522] pb-8 pt-2">
        <h1 className="text-3xl font-medium tracking-[-0.02em] text-[#ECEAE3]">
          О проекте
        </h1>
        <p className="text-[15px] leading-relaxed text-[#8F8D85]">
          Единый индекс предметных сайтов с конспектами на Quartz и GitHub Pages
          {meta.specialty ? (
            <>
              {' '}для направления <span className="text-[#ECEAE3]">{meta.specialty}</span>
            </>
          ) : null}
          {meta.faculty ? (
            <>
              {' '}({meta.faculty})
            </>
          ) : null}
          .
        </p>
        {meta.repoUrl && (
          <div className="pt-1">
            <a
              href={meta.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-[#D89B3C] hover:text-[#ECEAE3] transition-colors"
            >
              <span>Репозиторий на GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-medium text-[#ECEAE3]">Статусы конспектов</h2>
        <div className="divide-y divide-[#22221F] border-y border-[#252522]">
          {STATUS_ORDER.map((status) => (
            <div
              key={status}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 py-4 items-baseline"
            >
              <div className="sm:col-span-3">
                <StatusLabel status={status} />
              </div>
              <p className="sm:col-span-9 text-sm leading-relaxed text-[#8F8D85]">
                {STATUS_META[status].description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 border-t border-[#252522] pt-6">
        <h2 className="text-lg font-medium text-[#ECEAE3]">Памятка для следующих потоков</h2>
        <ol className="space-y-2.5 text-sm leading-relaxed text-[#8F8D85] list-decimal pl-5 marker:font-mono marker:text-[#5F5D57]">
          <li>Каждая дисциплина живет в отдельном репозитории Quartz, чтобы ее легко было обновлять и форкать.</li>
          <li>В корне курса указывайте год, преподавателя и дату последней правки.</li>
          <li>Если программа меняется, билеты и архивные материалы выносите в отдельную заметку, а не удаляйте старые конспекты.</li>
          <li>Для доступа к редактированию общего каталога и карты связей используется панель управления.</li>
        </ol>
      </section>
    </div>
  );
}
