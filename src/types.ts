export type SubjectStatus = 'ready' | 'in-progress' | 'planned';

export type AssessmentType = 'Экзамен' | 'Зачет' | 'Курсовая работа';

export type NavTab = 'catalog' | 'graph' | 'about';

export type CatalogViewMode = 'index' | 'compact';

export interface Subject {
  id: string;
  code: string;
  title: string;
  shortTitle: string;
  year: number;
  semester: number;
  assessment: AssessmentType;
  status: SubjectStatus;
  teacher: string;
  difficulty: string;
  examNotes: string;
  ecoursesUrl?: string;
  quartzUrl?: string;
  repoUrl?: string;
  ticketsUrl?: string;
  summary: string;
  topics: string[];
  prerequisites: string[];
  updatedAt: string;
}

export interface HubMeta {
  wordmark: string;
  title: string;
  specialty: string;
  faculty: string;
  description: string;
  repoUrl: string;
  updatedAt?: string;
}

export interface AdminRecord {
  uid: string;
  email: string;
  addedAt: string;
  addedBy: string;
}

export interface StatusConfig {
  label: string;
  shortLabel: string;
  description: string;
  textClass: string;
  dotColor: string;
}

export const STATUS_META: Record<SubjectStatus, StatusConfig> = {
  ready: {
    label: 'Готово',
    shortLabel: 'Готово',
    description: 'Конспект охватывает курс и билеты, можно готовиться к экзамену.',
    textClass: 'text-[#6EB387]',
    dotColor: '#6EB387',
  },
  'in-progress': {
    label: 'В процессе',
    shortLabel: 'В процессе',
    description: 'Часть лекций опубликована, оставшиеся темы или билеты дополняются.',
    textClass: 'text-[#D89B3C]',
    dotColor: '#D89B3C',
  },
  planned: {
    label: 'В планах',
    shortLabel: 'В планах',
    description: 'Дисциплина добавлена в учебный план; ссылка на Quartz появится позже.',
    textClass: 'text-[#8F8D85]',
    dotColor: '#7A7870',
  },
};
