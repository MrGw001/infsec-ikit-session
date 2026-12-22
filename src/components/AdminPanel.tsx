import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  Copy,
  Download,
  ExternalLink,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from '../firebase';
import {
  addAdminRecord,
  createSubject,
  deleteSubject,
  fetchAdmins,
  removeAdminRecord,
  saveHubSettings,
  updateSubject,
  type SubjectInput,
} from '../services/firestoreService';
import type {
  AdminRecord,
  AssessmentType,
  HubMeta,
  Subject,
  SubjectStatus,
} from '../types';
import {
  buildGitHubNewFileUrl,
  buildGitHubSubjectUrls,
  sanitizeMarkdownFileName,
  sanitizeNoteSubpath,
} from '../utils/github';
import {
  isValidOptionalUrl,
  slugifyTitle,
  wouldCreateCycle,
} from '../utils/graph';
import { getNotesForSubject } from '../utils/notes';
import { NoteViewer } from './NoteViewer';
import { StatusLabel } from './StatusLabel';

interface AdminPanelProps {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  adminCheckLoading: boolean;
  meta: HubMeta;
  subjects: Subject[];
  onRefreshData: () => Promise<void>;
  onRefreshAdminCheck: () => Promise<void>;
  onNotify: (msg: string) => void;
  onExitAdmin: () => void;
}

type AdminTab = 'subjects' | 'draft' | 'settings' | 'admins' | 'guide';

const DRAFT_SNIPPETS: { label: string; title: string; text: string }[] = [
  {
    label: 'Формула $$',
    title: 'Блочная формула LaTeX',
    text: '\n$$\n\\int_{a}^{b} f(x)\\,dx = F(b) - F(a)\n$$\n',
  },
  {
    label: '$…$',
    title: 'Строчная формула LaTeX',
    text: '$x_1 + x_2$',
  },
  {
    label: 'Таблица',
    title: 'Вставить таблицу GFM',
    text: '\n| Параметр | Обозначение | Единицы |\n| --- | --- | --- |\n| Значение | $X$ | — |\n',
  },
  {
    label: 'Callout',
    title: 'Вставить выноску Obsidian',
    text: '\n> [!note] Важное замечание\n> Текст пояснения с формулой $E = mc^2$.\n',
  },
  {
    label: '[[ссылка]]',
    title: 'Внутренняя ссылка на заметку',
    text: '[[Название заметки|подпись]]',
  },
  {
    label: '![[чертеж]]',
    title: 'Вставить изображение или чертеж',
    text: '![[чертеж.png|480]]',
  },
  {
    label: '==выделение==',
    title: 'Маркер выделения',
    text: '==ключевая мысль==',
  },
  {
    label: '```latex',
    title: 'Блок кода с подсветкой LaTeX',
    text: '\n```latex\n\\begin{theorem}[Пифагора]\n  a^2 + b^2 = c^2\n\\end{theorem}\n```\n',
  },
];

const OBSIDIAN_SYNTAX_GUIDE: { syntax: string; result: string }[] = [
  {
    syntax: '$a^2 + b^2 = c^2$  ·  $$\\sum_{i=1}^n i$$  ·  \\(...\\)  ·  \\[...\\]',
    result: 'Строчные и вынесенные формулы LaTeX (рендерятся через KaTeX без потери исходного синтаксиса).',
  },
  {
    syntax: '```latex ... ```  ·  ```python ... ```',
    result: 'Блоки кода с подсветкой синтаксиса для LaTeX/TeX, Python, C/C++, Bash, JSON, SQL, MATLAB и других языков.',
  },
  {
    syntax: '[[Лекция 2]]  ·  [[Лекция 2|второй лекции]]  ·  [[Лекция 2#Вывод]]',
    result: 'Ссылки между заметками внутри одного предмета. На сайте автоматически появляются «Обратные ссылки».',
  },
  {
    syntax: '![[чертеж.png]]  ·  ![[чертеж.png|480]]  ·  ![подпись](img/схема.svg)',
    result: 'Картинки и чертежи из папки предмета (включая подпапку img/). По клику открывается просмотр во весь экран.',
  },
  {
    syntax: '> [!note] Заголовок  ·  > [!warning]  ·  > [!tip]  ·  > [!example]',
    result: 'Выноски Obsidian (callout). Работают и без заголовка, внутри можно писать формулы и ссылки.',
  },
  {
    syntax: '==выделенный фрагмент==  ·  <details><summary>...</summary></details>',
    result: 'Аккуратное выделение важного определения, клавиш <kbd>Ctrl</kbd> и сворачиваемые спойлеры.',
  },
];

const SUBJECT_FIELD_GUIDE: {
  field: string;
  required: string;
  limit: string;
  advice: string;
}[] = [
  {
    field: 'Название',
    required: 'обяз.',
    limit: 'до 120 симв.',
    advice: 'Полное официальное название курса как в учебном плане или расписании (например, «Математический анализ»).',
  },
  {
    field: 'Коротко (для графа)',
    required: 'опц.',
    limit: 'до 40 симв.',
    advice: 'Короткое имя для прямоугольника на карте связей (до 15–20 символов, чтобы не обрезалось). Если оставить пустым — возьмется начало названия.',
  },
  {
    field: 'Код',
    required: 'обяз.',
    limit: 'до 24 симв.',
    advice: 'Единый префикс по блоку + номер семестра и предмета, например: МАТ-101, ИНФ-202, ФИЗ-301. По коду дисциплины сортируются внутри семестра.',
  },
  {
    field: 'ID (slug)',
    required: 'обяз.',
    limit: 'до 64 симв.',
    advice: 'Строчные латинские буквы, цифры и дефис (подставляется автоматически при вводе названия). Используется в адресе страницы /subject/<id> — после создания не меняется.',
  },
  {
    field: 'Курс и Семестр',
    required: 'обяз.',
    limit: '1–6 / 1–12',
    advice: 'Указывайте сквозной номер семестра: для 1 курса это 1 и 2, для 2 курса — 3 и 4, для 3 курса — 5 и 6 и так далее.',
  },
  {
    field: 'Контроль',
    required: 'обяз.',
    limit: 'выбор',
    advice: 'Один из трех вариантов: Экзамен, Зачет или Курсовая работа.',
  },
  {
    field: 'Статус',
    required: 'обяз.',
    limit: 'выбор',
    advice: '«Готово» — конспект и билеты полностью выложены; «В процессе» — часть лекций уже добавлена в notes/, остальное дополняется; «В планах» — карточка заведена заранее.',
  },
  {
    field: 'Преподаватель',
    required: 'опц.',
    limit: 'до 160 симв.',
    advice: 'ФИО лектора и при необходимости семинариста через запятую. Поле участвует в поиске по каталогу.',
  },
  {
    field: 'Сложность',
    required: 'опц.',
    limit: 'до 80 симв.',
    advice: 'Пишется свободно своими словами (например, «6/10», «средне, много практики» или «просто, если сдавать вовремя»). Лучше кратко, чтобы строка в сводке оставалась ровной.',
  },
  {
    field: 'Кратко о сдаче',
    required: 'опц.',
    limit: 'до 1000 симв.',
    advice: 'Самое полезное для будущих потоков: есть ли автомат, формат экзамена (устный/письменный), сколько лаб или домашек нужно закрыть для допуска, на что обращает внимание преподаватель. Переносы строк сохраняются.',
  },
  {
    field: 'Ссылка на Quartz',
    required: 'опц.',
    limit: 'https://…',
    advice: 'Прямой адрес опубликованного сайта конспектов на GitHub Pages. Если оставить пустым, на странице будет пометка «Конспект еще не опубликован».',
  },
  {
    field: 'Ссылка на екурсы',
    required: 'опц.',
    limit: 'https://…',
    advice: 'Прямая ссылка на страницу дисциплины в системе екурсов.',
  },
  {
    field: 'GitHub / Билеты',
    required: 'опц.',
    limit: 'https://…',
    advice: 'Ссылка на исходный репозиторий предмета (для исправления опечаток) и отдельная ссылка на заметку с билетами или вопросами.',
  },
  {
    field: 'Описание',
    required: 'опц.',
    limit: 'до 1000 симв.',
    advice: '1–2 предложения о содержании курса. Показывается в общем списке и на странице-сводке.',
  },
  {
    field: 'Темы',
    required: 'опц.',
    limit: 'до 25 шт.',
    advice: 'Перечисляйте через запятую или с новой строки. По темам работает мгновенный поиск в индексе.',
  },
  {
    field: 'Пререквизиты',
    required: 'опц.',
    limit: 'до 20 шт.',
    advice: 'Отметьте предметы из прошлых семестров, которые реально нужны до этого курса. Они автоматически нарисуются стрелками на карте связей. Циклы (A → B → A) система заблокирует.',
  },
];

const PUBLISH_CHECKLIST = [
  'Создан отдельный репозиторий Quartz для предмета и проверена его публичная ссылка.',
  'Указан единый код дисциплины, правильный курс и сквозной номер семестра.',
  'Заполнено поле «Кратко о сдаче» (допуск, автомат, формат) — оно экономит больше всего времени перед сессией.',
  'Отмечены реальные пререквизиты, чтобы на карте связей выстраивалась понятная цепочка.',
  'Все ссылки начинаются с https:// и открываются без входа в ваш личный аккаунт GitHub.',
];

const ASSESSMENT_OPTIONS: AssessmentType[] = ['Экзамен', 'Зачет', 'Курсовая работа'];
const STATUS_OPTIONS: { value: SubjectStatus; label: string }[] = [
  { value: 'ready', label: 'Готово' },
  { value: 'in-progress', label: 'В процессе' },
  { value: 'planned', label: 'В планах' },
];

function translateAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Неверный email или пароль.';
    case 'auth/invalid-email':
      return 'Проверьте формат email.';
    case 'auth/operation-not-allowed':
      return 'Вход по паролю еще не включен в Firebase Console (Authentication → Sign-in method → Email/Password). Пока можно войти через Google.';
    case 'auth/too-many-requests':
      return 'Слишком много попыток входа. Подождите немного и попробуйте снова.';
    case 'auth/popup-closed-by-user':
      return 'Окно входа закрыто.';
    case 'auth/network-request-failed':
      return 'Нет соединения с сервером авторизации.';
    default:
      return 'Не удалось выполнить вход. Проверьте данные или настройки Firebase.';
  }
}

export function AdminPanel({
  user,
  authReady,
  isAdmin,
  adminCheckLoading,
  meta,
  subjects,
  onRefreshData,
  onRefreshAdminCheck,
  onNotify,
  onExitAdmin,
}: AdminPanelProps) {
  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard state synced with /admin/<tab> for mouse Back/Forward
  const basePrefix = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const readAdminTabFromUrl = (): AdminTab => {
    if (typeof window === 'undefined') return 'subjects';
    const rawPath = window.location.pathname;
    const path =
      basePrefix && rawPath.startsWith(`${basePrefix}/`)
        ? rawPath.slice(basePrefix.length)
        : rawPath;
    const match = path.match(/^(?:\/admin)?\/(draft|settings|admins|guide)\/?$/i);
    if (match && match[1]) return match[1].toLowerCase() as AdminTab;
    return 'subjects';
  };

  const [tab, setTab] = useState<AdminTab>(() => readAdminTabFromUrl());
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const tabBtnRefs = useRef<Record<AdminTab, HTMLButtonElement | null>>({
    subjects: null,
    draft: null,
    settings: null,
    admins: null,
    guide: null,
  });
  const [tabIndicator, setTabIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  const navigateAdminTab = (nextTab: AdminTab) => {
    setTab(nextTab);
    const host = window.location.hostname.toLowerCase();
    const appPath = nextTab === 'subjects' ? '/admin' : `/admin/${nextTab}`;
    const target = host.startsWith('admin.')
      ? nextTab === 'subjects'
        ? '/'
        : `/${nextTab}`
      : `${basePrefix}${appPath}`;
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      setTab(readAdminTabFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const update = () => {
      const bar = tabBarRef.current;
      const btn = tabBtnRefs.current[tab];
      if (!bar || !btn) return;
      setTabIndicator({ left: btn.offsetLeft, width: btn.offsetWidth });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [tab, subjects.length, isAdmin]);

  // Settings form
  const [wordmark, setWordmark] = useState(meta.wordmark);
  const [hubTitle, setHubTitle] = useState(meta.title);
  const [specialty, setSpecialty] = useState(meta.specialty);
  const [faculty, setFaculty] = useState(meta.faculty);
  const [description, setDescription] = useState(meta.description);
  const [repoUrl, setRepoUrl] = useState(meta.repoUrl);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Subject editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [sId, setSId] = useState('');
  const [sIdManual, setSIdManual] = useState(false);
  const [sCode, setSCode] = useState('');
  const [sTitle, setSTitle] = useState('');
  const [sShortTitle, setSShortTitle] = useState('');
  const [sYear, setSYear] = useState(1);
  const [sSemester, setSSemester] = useState(1);
  const [sAssessment, setSAssessment] = useState<AssessmentType>('Экзамен');
  const [sStatus, setSStatus] = useState<SubjectStatus>('in-progress');
  const [sTeacher, setSTeacher] = useState('');
  const [sDifficulty, setSDifficulty] = useState('');
  const [sExamNotes, setSExamNotes] = useState('');
  const [sEcoursesUrl, setSEcoursesUrl] = useState('');
  const [sQuartzUrl, setSQuartzUrl] = useState('');
  const [sRepoUrl, setSRepoUrl] = useState('');
  const [sTicketsUrl, setSTicketsUrl] = useState('');
  const [sSummary, setSSummary] = useState('');
  const [sTopics, setSTopics] = useState('');
  const [sPrereqs, setSPrereqs] = useState<string[]>([]);

  // Admins roster state
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [adminsLoaded, setAdminsLoaded] = useState(false);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminFormError, setAdminFormError] = useState<string | null>(null);

  // Local Markdown draft editor state (zero Firestore writes)
  const [draftFileName, setDraftFileName] = useState('lecture-01.md');
  const [draftSubfolder, setDraftSubfolder] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftOrder, setDraftOrder] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftSubjectId, setDraftSubjectId] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const draftTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isSubdomainAdmin =
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase().startsWith('admin.');

  useEffect(() => {
    setWordmark(meta.wordmark);
    setHubTitle(meta.title);
    setSpecialty(meta.specialty);
    setFaculty(meta.faculty);
    setDescription(meta.description);
    setRepoUrl(meta.repoUrl);
  }, [meta]);

  useEffect(() => {
    if (!isAdmin || tab !== 'admins' || adminsLoaded) return;
    let cancelled = false;
    fetchAdmins()
      .then((list) => {
        if (!cancelled) {
          setAdmins(list);
          setAdminsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          onNotify('Не удалось загрузить список администраторов');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, tab, adminsLoaded, onNotify]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithEmailAndPassword(auth, loginEmail.trim(), loginPassword);
      setLoginPassword('');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setAuthError(translateAuthError(code));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code ?? '';
      setAuthError(translateAuthError(code));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setAdmins([]);
    setAdminsLoaded(false);
    onNotify('Вы вышли из панели управления');
  };

  const handleResendVerification = async () => {
    if (!user) return;
    try {
      await sendEmailVerification(user);
      onNotify('Письмо для подтверждения email отправлено');
    } catch {
      onNotify('Не удалось отправить письмо — попробуйте чуть позже');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!wordmark.trim() || !hubTitle.trim()) {
      setSettingsError('Укажите короткое имя в шапке и основной заголовок.');
      return;
    }
    if (!isValidOptionalUrl(repoUrl)) {
      setSettingsError('Ссылка на GitHub должна начинаться с https:// или http:// (либо оставьте пустой).');
      return;
    }
    setSettingsError(null);
    setSaving(true);
    try {
      await saveHubSettings(
        { wordmark, title: hubTitle, specialty, faculty, description, repoUrl },
        user.uid,
      );
      await onRefreshData();
      onNotify('Настройки хаба сохранены');
    } catch {
      setSettingsError('Не удалось сохранить настройки — проверьте права доступа.');
    } finally {
      setSaving(false);
    }
  };

  const openNewSubject = () => {
    setEditingSubjectId(null);
    setSId('');
    setSIdManual(false);
    setSCode('');
    setSTitle('');
    setSShortTitle('');
    setSYear(1);
    setSSemester(1);
    setSAssessment('Экзамен');
    setSStatus('in-progress');
    setSTeacher('');
    setSDifficulty('');
    setSExamNotes('');
    setSEcoursesUrl('');
    setSQuartzUrl('');
    setSRepoUrl('');
    setSTicketsUrl('');
    setSSummary('');
    setSTopics('');
    setSPrereqs([]);
    setEditorOpen(true);
  };

  const openEditSubject = (subject: Subject) => {
    setEditingSubjectId(subject.id);
    setSId(subject.id);
    setSIdManual(true);
    setSCode(subject.code);
    setSTitle(subject.title);
    setSShortTitle(subject.shortTitle);
    setSYear(subject.year);
    setSSemester(subject.semester);
    setSAssessment(
      ASSESSMENT_OPTIONS.includes(subject.assessment) ? subject.assessment : 'Экзамен',
    );
    setSStatus(subject.status);
    setSTeacher(subject.teacher ?? '');
    setSDifficulty(subject.difficulty ?? '');
    setSExamNotes(subject.examNotes ?? '');
    setSEcoursesUrl(subject.ecoursesUrl ?? '');
    setSQuartzUrl(subject.quartzUrl ?? '');
    setSRepoUrl(subject.repoUrl ?? '');
    setSTicketsUrl(subject.ticketsUrl ?? '');
    setSSummary(subject.summary);
    setSTopics(subject.topics.join(', '));
    setSPrereqs(subject.prerequisites);
    setEditorOpen(true);
  };

  const subjectErrors = useMemo(() => {
    const errs: string[] = [];
    if (!sTitle.trim()) errs.push('Укажите название дисциплины.');
    if (!sCode.trim()) errs.push('Укажите код предмета.');
    if (!sId.trim()) {
      errs.push('Укажите id (slug).');
    } else if (!/^[a-z0-9-]+$/.test(sId.trim())) {
      errs.push('id может содержать только строчные латинские буквы, цифры и дефис.');
    } else if (!editingSubjectId && subjects.some((s) => s.id === sId.trim())) {
      errs.push(`Предмет с id «${sId.trim()}» уже существует.`);
    }
    if (!isValidOptionalUrl(sEcoursesUrl)) errs.push('Некорректный адрес на екурсах.');
    if (!isValidOptionalUrl(sQuartzUrl)) errs.push('Некорректный адрес Quartz.');
    if (!isValidOptionalUrl(sRepoUrl)) errs.push('Некорректный адрес репозитория.');
    if (!isValidOptionalUrl(sTicketsUrl)) errs.push('Некорректный адрес страницы билетов.');
    if (sId.trim() && wouldCreateCycle(sId.trim(), sPrereqs, subjects)) {
      errs.push('Выбранные пререквизиты образуют цикл.');
    }
    return errs;
  }, [sTitle, sCode, sId, sEcoursesUrl, sQuartzUrl, sRepoUrl, sTicketsUrl, sPrereqs, subjects, editingSubjectId]);

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || subjectErrors.length > 0) return;

    const payload: SubjectInput = {
      id: sId.trim().toLowerCase(),
      code: sCode.trim().toUpperCase(),
      title: sTitle.trim(),
      shortTitle: sShortTitle.trim() || sTitle.trim().slice(0, 24),
      year: sYear,
      semester: sSemester,
      assessment: sAssessment,
      status: sStatus,
      teacher: sTeacher.trim(),
      difficulty: sDifficulty.trim(),
      examNotes: sExamNotes.trim(),
      ecoursesUrl: sEcoursesUrl.trim(),
      quartzUrl: sQuartzUrl.trim(),
      repoUrl: sRepoUrl.trim(),
      ticketsUrl: sTicketsUrl.trim(),
      summary: sSummary.trim(),
      topics: sTopics
        .split(/[\n,]/)
        .map((t) => t.trim())
        .filter(Boolean),
      prerequisites: sPrereqs,
    };

    setSaving(true);
    try {
      if (editingSubjectId) {
        await updateSubject(payload, user.uid);
        onNotify('Дисциплина обновлена');
      } else {
        await createSubject(payload, user.uid);
        onNotify('Дисциплина добавлена');
      }
      setEditorOpen(false);
      await onRefreshData();
    } catch {
      onNotify('Ошибка сохранения — проверьте поля и права доступа');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubject = async (id: string) => {
    setSaving(true);
    try {
      await deleteSubject(id);
      setConfirmDeleteId(null);
      await onRefreshData();
      onNotify('Дисциплина удалена');
    } catch {
      onNotify('Не удалось удалить дисциплину');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!newAdminUid.trim() || !/^[a-zA-Z0-9_-]+$/.test(newAdminUid.trim())) {
      setAdminFormError('Укажите корректный Firebase UID.');
      return;
    }
    if (!newAdminEmail.trim() || !newAdminEmail.includes('@')) {
      setAdminFormError('Укажите корректный email.');
      return;
    }
    setAdminFormError(null);
    setSaving(true);
    try {
      await addAdminRecord(newAdminUid.trim(), newAdminEmail.trim(), user.uid);
      setNewAdminUid('');
      setNewAdminEmail('');
      setAdminsLoaded(false);
      onNotify('Администратор добавлен');
    } catch {
      setAdminFormError('Не удалось добавить запись.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAdmin = async (uid: string) => {
    setSaving(true);
    try {
      await removeAdminRecord(uid);
      setAdminsLoaded(false);
      onNotify('Доступ администратора отозван');
    } catch {
      onNotify('Не удалось удалить запись');
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const content = JSON.stringify({ meta, subjects }, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hub-backup.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('Резервная копия hub-backup.json скачана');
  };

  const draftPreviewNotes = useMemo(
    () => (draftSubjectId ? getNotesForSubject(draftSubjectId) : []),
    [draftSubjectId],
  );

  const buildFullDraftMarkdown = () => {
    const fmLines: string[] = [];
    if (draftTitle.trim()) fmLines.push(`title: "${draftTitle.trim().replace(/"/g, '\\"')}"`);
    if (draftOrder.trim() && Number.isFinite(Number(draftOrder.trim()))) {
      fmLines.push(`order: ${Number(draftOrder.trim())}`);
    }
    const parsedTags = draftTags
      .split(/[\s,]+/)
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    if (parsedTags.length > 0) {
      fmLines.push(`tags: [${parsedTags.join(', ')}]`);
    }

    if (fmLines.length === 0) return draftBody;
    return `---\n${fmLines.join('\n')}\n---\n\n${draftBody}`;
  };

  const handleInsertSnippet = (snippet: string) => {
    const textarea = draftTextareaRef.current;
    if (!textarea) {
      setDraftBody((prev) => `${prev}${snippet}`);
      return;
    }
    const start = textarea.selectionStart ?? draftBody.length;
    const end = textarea.selectionEnd ?? draftBody.length;
    const next = `${draftBody.slice(0, start)}${snippet}${draftBody.slice(end)}`;
    setDraftBody(next);
    window.requestAnimationFrame(() => {
      textarea.focus();
      const pos = start + snippet.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  const handleCopyDraft = async () => {
    try {
      await navigator.clipboard.writeText(buildFullDraftMarkdown());
      onNotify('Markdown скопирован в буфер обмена');
    } catch {
      onNotify('Не удалось скопировать текст');
    }
  };

  const handleDownloadDraft = () => {
    const finalName = sanitizeMarkdownFileName(draftFileName);
    const content = buildFullDraftMarkdown();
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify(`Файл «${finalName}» скачан`);
  };

  const fullDraftContent = buildFullDraftMarkdown();
  const normalizedDraftSubfolder = sanitizeNoteSubpath(draftSubfolder);
  const normalizedDraftFile = sanitizeMarkdownFileName(draftFileName);
  const draftTargetPath = `notes/${draftSubjectId || '<id-предмета>'}/${
    normalizedDraftSubfolder ? `${normalizedDraftSubfolder}/` : ''
  }${normalizedDraftFile}`;
  const draftGitHubTarget = draftSubjectId
    ? buildGitHubNewFileUrl(
        meta.repoUrl,
        draftSubjectId,
        draftSubfolder,
        draftFileName,
        fullDraftContent,
      )
    : null;

  const handleCopyFolderPath = async (subjectId: string) => {
    const path = `notes/${subjectId}/`;
    try {
      await navigator.clipboard.writeText(path);
      onNotify(`Скопировано: ${path}`);
    } catch {
      onNotify('Не удалось скопировать путь');
    }
  };

  // Loading auth state
  if (!authReady || adminCheckLoading) {
    return (
      <div className="py-16 font-mono text-xs text-[#8F8D85]">
        Проверка доступа...
      </div>
    );
  }

  // Not signed in
  if (!user) {
    return (
      <div className="max-w-md py-10 space-y-8 anim-rise">
        <div className="space-y-2 border-b border-[#252522] pb-5">
          <p className="font-mono text-xs text-[#D89B3C]">
            {isSubdomainAdmin ? 'admin.*' : '/admin'}
          </p>
          <h1 className="text-2xl font-medium tracking-[-0.02em] text-[#ECEAE3]">
            Вход в панель управления
          </h1>
          <p className="text-sm text-[#8F8D85]">
            Авторизуйтесь, чтобы изменять название направления, добавлять предметы и управлять ссылками Quartz.
          </p>
        </div>

        <form onSubmit={handlePasswordLogin} className="space-y-4">
          <div>
            <label htmlFor="admin-email" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Логин (email)
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="email"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Пароль
            </label>
            <input
              id="admin-password"
              type="password"
              required
              autoComplete="current-password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
            />
          </div>

          {authError && (
            <div className="flex items-start gap-2 border border-[#E07A5F]/50 bg-[#E07A5F]/10 p-3 text-xs text-[#F2B5A7]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="w-full bg-[#ECEAE3] py-2.5 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
          >
            {authBusy ? 'Вход...' : 'Войти по логину и паролю'}
          </button>
        </form>

        <div className="relative border-t border-[#252522] pt-5 space-y-3">
          <button
            type="button"
            disabled={authBusy}
            onClick={handleGoogleLogin}
            className="w-full border border-[#3A3A35] py-2.5 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] disabled:opacity-50 transition-colors cursor-pointer"
          >
            Войти через Google
          </button>

          <p className="text-xs leading-relaxed text-[#5F5D57]">
            Панель автоматически открывается по пути <code className="font-mono text-[#8F8D85]">/admin</code> и на поддомене <code className="font-mono text-[#8F8D85]">admin.ваш-домен</code>. Для входа по паролю включите провайдер Email/Password в Firebase Console.
          </p>
        </div>
      </div>
    );
  }

  // Signed in, but email not verified or not an admin
  if (!isAdmin) {
    return (
      <div className="max-w-lg py-10 space-y-5 border-b border-[#252522]">
        <p className="font-mono text-xs text-[#D89B3C]">Доступ ограничен</p>
        <h1 className="text-2xl font-medium text-[#ECEAE3]">
          {!user.emailVerified
            ? 'Подтвердите email адрес'
            : 'У этого аккаунта нет прав администратора'}
        </h1>
        <p className="text-sm leading-relaxed text-[#8F8D85]">
          Вы вошли как <span className="text-[#ECEAE3] font-mono text-xs">{user.email}</span>.
          {!user.emailVerified
            ? ' Проверьте почту и перейдите по ссылке подтверждения, затем нажмите кнопку проверки.'
            : ' Попросите владельца хаба добавить ваш UID в раздел «Администраторы».'}
        </p>

        <div className="border border-[#252522] bg-[#141412] px-3 py-2 font-mono text-xs text-[#8F8D85] break-all">
          UID: {user.uid}
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          {!user.emailVerified && (
            <>
              <button
                type="button"
                onClick={handleResendVerification}
                className="bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white cursor-pointer"
              >
                Отправить письмо
              </button>
              <button
                type="button"
                onClick={async () => {
                  await user.reload();
                  await onRefreshAdminCheck();
                }}
                className="border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#D89B3C] cursor-pointer"
              >
                Проверить снова
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
          >
            Выйти
          </button>
        </div>
      </div>
    );
  }

  // Authenticated Admin Workspace
  const availablePrereqs = [...subjects]
    .filter((s) => s.id !== editingSubjectId && s.id !== sId.trim())
    .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code, 'ru'));

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[#252522] pb-6 pt-2">
        <div className="space-y-1.5">
          <p className="font-mono text-xs text-[#8F8D85]">
            {user.email} · {isSubdomainAdmin ? 'admin.*' : '/admin'}
          </p>
          <h1 className="text-3xl font-medium tracking-[-0.02em] text-[#ECEAE3]">
            Панель управления
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 border border-[#3A3A35] px-3 py-1.5 text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Экспорт JSON</span>
          </button>
          <button
            type="button"
            onClick={onExitAdmin}
            className="border border-[#3A3A35] px-3 py-1.5 text-[#8F8D85] hover:text-[#ECEAE3] transition-colors cursor-pointer"
          >
            Открыть индекс
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 text-[#8F8D85] hover:text-[#E07A5F] px-2 py-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Выйти</span>
          </button>
        </div>
      </section>

      {/* Tabs with sliding ochre hairline indicator */}
      <div
        ref={tabBarRef}
        className="relative flex items-center gap-7 overflow-x-auto border-b border-[#252522] font-mono text-xs"
      >
        <button
          ref={(el) => {
            tabBtnRefs.current.subjects = el;
          }}
          type="button"
          onClick={() => navigateAdminTab('subjects')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'subjects'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Дисциплины ({subjects.length})
        </button>
        <button
          ref={(el) => {
            tabBtnRefs.current.draft = el;
          }}
          type="button"
          onClick={() => navigateAdminTab('draft')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'draft'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Черновик .md
        </button>
        <button
          ref={(el) => {
            tabBtnRefs.current.settings = el;
          }}
          type="button"
          onClick={() => navigateAdminTab('settings')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'settings'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Настройки хаба
        </button>
        <button
          ref={(el) => {
            tabBtnRefs.current.admins = el;
          }}
          type="button"
          onClick={() => navigateAdminTab('admins')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'admins'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Администраторы
        </button>
        <button
          ref={(el) => {
            tabBtnRefs.current.guide = el;
          }}
          type="button"
          onClick={() => navigateAdminTab('guide')}
          className={`pb-3 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            tab === 'guide'
              ? 'text-[#ECEAE3]'
              : 'text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Полезное
        </button>

        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#D89B3C] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${tabIndicator.width}px`,
            transform: `translateX(${tabIndicator.left}px)`,
          }}
        />
      </div>

      {/* Tab 1: Subjects CRUD */}
      {tab === 'subjects' && (
        <div key="subjects" className="space-y-6 anim-fade-in">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-[#8F8D85]">
              Все изменения сохраняются напрямую в облачную базу Firestore.
            </p>
            <button
              type="button"
              onClick={openNewSubject}
              className="inline-flex items-center gap-1.5 bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Добавить предмет</span>
            </button>
          </div>

          {subjects.length === 0 ? (
            <div className="border-y border-[#252522] py-12 text-sm text-[#8F8D85]">
              Предметов пока нет. Нажмите «Добавить предмет», чтобы создать первую запись.
            </div>
          ) : (
            <div className="overflow-x-auto border-y border-[#252522]">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#252522] font-mono text-[11px] text-[#5F5D57]">
                    <th className="py-2.5 pr-4 font-normal">Курс / Сем.</th>
                    <th className="py-2.5 pr-4 font-normal">Код</th>
                    <th className="py-2.5 pr-4 font-normal">Дисциплина</th>
                    <th className="py-2.5 pr-4 font-normal">Статус</th>
                    <th className="py-2.5 pr-4 font-normal">Папка notes/</th>
                    <th className="py-2.5 text-right font-normal">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1E1B]">
                  {subjects.map((subject) => {
                    const noteCount = getNotesForSubject(subject.id).length;
                    return (
                    <tr key={subject.id} className="hover:bg-[#161614] transition-colors">
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#8F8D85] whitespace-nowrap">
                        {subject.year} к. / {subject.semester} с.
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#ECEAE3] whitespace-nowrap">
                        {subject.code}
                      </td>
                      <td className="py-3 pr-4 text-[#ECEAE3]">{subject.title}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <StatusLabel status={subject.status} compact />
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs whitespace-nowrap">
                        {(() => {
                          const ghUrls = buildGitHubSubjectUrls(
                            meta.repoUrl,
                            subject.id,
                            noteCount > 0,
                          );
                          return (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleCopyFolderPath(subject.id)}
                                title={`Скопировать путь notes/${subject.id}/`}
                                className="inline-flex items-center gap-1.5 text-[#ECEAE3] hover:text-[#D89B3C] transition-colors cursor-pointer"
                              >
                                <span>notes/{subject.id}/</span>
                                <Copy className="w-3 h-3 text-[#5F5D57]" aria-hidden="true" />
                              </button>
                              {noteCount > 0 ? (
                                <span className="text-[#6EB387] tabular-nums">({noteCount})</span>
                              ) : (
                                <span className="text-[#5F5D57]">(0)</span>
                              )}
                              {ghUrls && (
                                <a
                                  href={ghUrls.uploadUrl || ghUrls.folderOrInitUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={
                                    ghUrls.uploadUrl
                                      ? `Загрузить файлы в notes/${subject.id}/ на GitHub`
                                      : `Создать папку notes/${subject.id}/ на GitHub`
                                  }
                                  className="inline-flex items-center text-[#8F8D85] hover:text-[#D89B3C] transition-colors"
                                >
                                  {ghUrls.uploadUrl ? (
                                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </a>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 text-right font-mono text-xs whitespace-nowrap">
                        {confirmDeleteId === subject.id ? (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleDeleteSubject(subject.id)}
                              className="text-[#E07A5F] hover:underline cursor-pointer"
                            >
                              Подтвердить
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
                            >
                              Отмена
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openEditSubject(subject)}
                              className="inline-flex items-center gap-1 text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Изм.</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(subject.id)}
                              className="inline-flex items-center gap-1 text-[#8F8D85] hover:text-[#E07A5F] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Удал.</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab: Черновик .md (локально, без записи в Firestore) */}
      {tab === 'draft' && (
        <div key="draft" className="space-y-6 anim-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[#252522] pb-4">
            <div className="space-y-1">
              <h2 className="text-lg font-medium text-[#ECEAE3]">Черновик заметки (.md)</h2>
              <p className="text-xs leading-relaxed text-[#8F8D85] max-w-[68ch]">
                Быстрая правка или черновик с живым предпросмотром формул и подсветки кода. Целевой путь:{' '}
                <code className="font-mono text-[#ECEAE3] break-all">{draftTargetPath}</code>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs shrink-0">
              <button
                type="button"
                onClick={handleCopyDraft}
                className="inline-flex items-center gap-1.5 border border-[#3A3A35] px-3 py-1.5 text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Копировать</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadDraft}
                className="inline-flex items-center gap-1.5 border border-[#3A3A35] px-3 py-1.5 text-[#ECEAE3] hover:border-[#D89B3C] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Скачать .md</span>
              </button>
              {draftGitHubTarget && (
                <a
                  href={draftGitHubTarget.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    if (!draftGitHubTarget.contentPrefilled) {
                      void navigator.clipboard?.writeText(fullDraftContent).then(() => {
                        onNotify('Файл длинный — текст скопирован в буфер, вставьте его на GitHub (Ctrl+V)');
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 bg-[#ECEAE3] px-3.5 py-1.5 font-medium text-[#0F0F0E] hover:bg-white transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Создать на GitHub</span>
                </a>
              )}
            </div>
          </div>

          {/* Optional metadata bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label htmlFor="dr-subj" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                Предмет
              </label>
              <select
                id="dr-subj"
                value={draftSubjectId}
                onChange={(e) => setDraftSubjectId(e.target.value)}
                className="w-full border border-[#3A3A35] bg-[#141412] px-2 py-1.5 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              >
                <option value="">без привязки</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.shortTitle}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dr-folder" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                Подпапка (опц.)
              </label>
              <input
                id="dr-folder"
                type="text"
                value={draftSubfolder}
                onChange={(e) => setDraftSubfolder(e.target.value)}
                placeholder="Модуль 1/Лекции"
                className="w-full border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 font-mono text-xs text-[#ECEAE3] placeholder:text-[#5F5D57] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="dr-file" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                Имя файла
              </label>
              <input
                id="dr-file"
                type="text"
                value={draftFileName}
                onChange={(e) => setDraftFileName(e.target.value)}
                placeholder="lecture-01.md"
                className="w-full border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="dr-title" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                title (опц.)
              </label>
              <input
                id="dr-title"
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Лекция 1. Введение"
                className="w-full border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 text-xs text-[#ECEAE3] placeholder:text-[#5F5D57] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="dr-order" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                order (опц.)
              </label>
              <input
                id="dr-order"
                type="number"
                value={draftOrder}
                onChange={(e) => setDraftOrder(e.target.value)}
                placeholder="1"
                className="w-full border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 font-mono text-xs text-[#ECEAE3] placeholder:text-[#5F5D57] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="dr-tags" className="block font-mono text-[11px] text-[#5F5D57] mb-1">
                tags (через запятую)
              </label>
              <input
                id="dr-tags"
                type="text"
                value={draftTags}
                onChange={(e) => setDraftTags(e.target.value)}
                placeholder="лекция, теоремы"
                className="w-full border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 text-xs text-[#ECEAE3] placeholder:text-[#5F5D57] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>
          </div>

          {/* Quick-insert Obsidian toolbar */}
          <div className="flex flex-wrap items-center gap-1.5 border-y border-[#252522] py-2 font-mono text-[11px]">
            <span className="text-[#5F5D57] mr-2">Вставить:</span>
            {DRAFT_SNIPPETS.map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.title}
                onClick={() => handleInsertSnippet(item.text)}
                className="border border-[#252522] bg-[#141412] px-2 py-1 text-[#8F8D85] hover:border-[#3A3A35] hover:text-[#ECEAE3] transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Split-pane editor and live preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            <div className="flex flex-col space-y-1.5">
              <span className="font-mono text-[11px] text-[#5F5D57]">Markdown / Obsidian</span>
              <textarea
                ref={draftTextareaRef}
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder={'## Введение\n\nПишите конспект, формулы $x^2 + y^2 = r^2$, таблицы и ссылки [[Лекция 2]].'}
                spellCheck
                className="min-h-[420px] w-full flex-1 border border-[#3A3A35] bg-[#141412] p-4 font-mono text-[13px] leading-relaxed text-[#ECEAE3] placeholder:text-[#5F5D57] focus:border-[#D89B3C] focus:outline-none resize-y"
              />
            </div>

            <div className="flex flex-col space-y-1.5 min-w-0">
              <span className="font-mono text-[11px] text-[#5F5D57]">Предпросмотр</span>
              <div className="min-h-[420px] max-h-[680px] overflow-y-auto border border-[#252522] bg-[#0F0F0E] px-5 py-4">
                {draftBody.trim() ? (
                  <>
                    {draftTitle.trim() && (
                      <h1 className="mb-4 border-b border-[#252522] pb-2 text-2xl font-medium text-[#ECEAE3]">
                        {draftTitle.trim()}
                      </h1>
                    )}
                    <NoteViewer
                      markdownBody={draftBody}
                      subjectId={draftSubjectId || 'draft'}
                      currentNotePath={`/notes/${draftSubjectId || 'draft'}/${draftFileName || 'note.md'}`}
                      subjectNotes={draftPreviewNotes}
                    />
                  </>
                ) : (
                  <p className="py-12 font-mono text-xs text-[#5F5D57]">
                    Начните вводить текст слева, чтобы увидеть оформление, формулы и таблицы.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Hub Settings */}
      {tab === 'settings' && (
        <form key="settings" onSubmit={handleSaveSettings} className="max-w-xl space-y-5 anim-fade-in">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cfg-wordmark" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
                Короткое имя в шапке *
              </label>
              <input
                id="cfg-wordmark"
                type="text"
                maxLength={40}
                value={wordmark}
                onChange={(e) => setWordmark(e.target.value)}
                className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-title" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
                Главный заголовок *
              </label>
              <input
                id="cfg-title"
                type="text"
                maxLength={80}
                value={hubTitle}
                onChange={(e) => setHubTitle(e.target.value)}
                className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cfg-specialty" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Код и название направления
            </label>
            <input
              id="cfg-specialty"
              type="text"
              maxLength={160}
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-faculty" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Вуз / факультет
            </label>
            <input
              id="cfg-faculty"
              type="text"
              maxLength={160}
              value={faculty}
              onChange={(e) => setFaculty(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-desc" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Краткое описание под заголовком
            </label>
            <textarea
              id="cfg-desc"
              rows={3}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none resize-none"
            />
          </div>

          <div>
            <label htmlFor="cfg-repo" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
              Ссылка на GitHub-репозиторий (оставьте пустой, чтобы скрыть)
            </label>
            <input
              id="cfg-repo"
              type="url"
              maxLength={300}
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
            />
          </div>

          {settingsError && (
            <p className="text-xs text-[#E07A5F]">{settingsError}</p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="bg-[#ECEAE3] px-5 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving ? 'Сохранение...' : 'Сохранить настройки'}
          </button>
        </form>
      )}

      {/* Tab 3: Admins */}
      {tab === 'admins' && (
        <div key="admins" className="max-w-2xl space-y-8 anim-fade-in">
          <div className="space-y-2 border-b border-[#252522] pb-5 text-sm text-[#8F8D85]">
            <p>
              Основной администратор: <span className="font-mono text-xs text-[#ECEAE3]">{BOOTSTRAPPED_ADMIN_EMAIL}</span>
            </p>
            <p className="text-xs text-[#5F5D57]">
              Вы можете выдать права редактирования другим студентам по их Firebase UID (он отображается на экране входа после регистрации).
            </p>
          </div>

          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-5">
              <label htmlFor="adm-uid" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
                Firebase UID
              </label>
              <input
                id="adm-uid"
                type="text"
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="adm-email" className="block font-mono text-xs text-[#8F8D85] mb-1.5">
                Email
              </label>
              <input
                id="adm-email"
                type="email"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={saving}
                className="w-full bg-[#ECEAE3] py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white disabled:opacity-50 cursor-pointer"
              >
                Добавить
              </button>
            </div>
          </form>

          {adminFormError && (
            <p className="text-xs text-[#E07A5F]">{adminFormError}</p>
          )}

          <div className="divide-y divide-[#1E1E1B] border-y border-[#252522]">
            {admins.length === 0 ? (
              <p className="py-5 text-sm text-[#8F8D85]">
                Дополнительных администраторов пока нет.
              </p>
            ) : (
              admins.map((adm) => (
                <div key={adm.uid} className="flex items-center justify-between gap-4 py-3 text-xs font-mono">
                  <div className="min-w-0">
                    <p className="text-[#ECEAE3] truncate">{adm.email}</p>
                    <p className="text-[#5F5D57] truncate">{adm.uid}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveAdmin(adm.uid)}
                    className="text-[#8F8D85] hover:text-[#E07A5F] shrink-0 cursor-pointer"
                  >
                    Отозвать
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Полезное — памятка по заполнению */}
      {tab === 'guide' && (
        <div key="guide" className="space-y-10 max-w-4xl anim-fade-in">
          <section className="space-y-2 border-b border-[#252522] pb-5">
            <h2 className="text-xl font-medium text-[#ECEAE3]">
              Памятка по заполнению предмета
            </h2>
            <p className="text-sm leading-relaxed text-[#8F8D85] max-w-[65ch]">
              Короткий справочник по полям карточки дисциплины, чтобы весь архив выглядел единообразно и оставался понятным следующим потокам.
            </p>
          </section>

          <section className="space-y-3">
            <h3 className="font-mono text-xs text-[#D89B3C]">Поля карточки</h3>
            <div className="divide-y divide-[#1E1E1B] border-y border-[#252522]">
              {SUBJECT_FIELD_GUIDE.map((item) => (
                <div
                  key={item.field}
                  className="grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-1.5 py-3.5 items-baseline"
                >
                  <div className="md:col-span-3 space-y-0.5">
                    <p className="text-sm font-medium text-[#ECEAE3]">{item.field}</p>
                    <p className="font-mono text-[11px] text-[#5F5D57]">
                      {item.required} · {item.limit}
                    </p>
                  </div>
                  <p className="md:col-span-9 text-sm leading-relaxed text-[#8F8D85]">
                    {item.advice}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3 border-t border-[#252522] pt-6">
            <h3 className="font-mono text-xs text-[#8F8D85]">
              Быстрый чек-лист перед сохранением
            </h3>
            <ul className="space-y-2.5 text-sm leading-relaxed text-[#ECEAE3]">
              {PUBLISH_CHECKLIST.map((line, idx) => (
                <li key={idx} className="flex items-baseline gap-3">
                  <span className="font-mono text-xs tabular-nums text-[#D89B3C] shrink-0">
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <span className="text-[#8F8D85]">{line}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-4 border-t border-[#252522] pt-8">
            <div className="space-y-1.5">
              <h2 className="text-xl font-medium text-[#ECEAE3]">
                Конспекты из Obsidian (в этом же репозитории)
              </h2>
              <p className="text-sm leading-relaxed text-[#8F8D85] max-w-[68ch]">
                Quartz больше не обязателен: исходные <code className="font-mono text-[#ECEAE3]">.md</code> файлы лежат прямо в папке <code className="font-mono text-[#ECEAE3]">notes/</code> этого же репозитория, открываются как обычное хранилище Obsidian и автоматически публикуются на сайте в общем дизайне.
              </p>
            </div>

            <div className="border border-[#252522] bg-[#141412] p-4 font-mono text-xs leading-relaxed text-[#8F8D85] space-y-1 max-w-xl">
              <p className="text-[#ECEAE3]">notes/</p>
              <p className="pl-4 text-[#ECEAE3]">&lt;id-предмета&gt;/</p>
              <p className="pl-8 text-[#ECEAE3]">Модуль 1/</p>
              <p className="pl-12">01 Введение.md</p>
              <p className="pl-12">02 Теоремы и примеры.md</p>
              <p className="pl-8 text-[#ECEAE3]">img/</p>
              <p className="pl-12">чертеж-01.png</p>
            </div>

            <div className="divide-y divide-[#1E1E1B] border-y border-[#252522]">
              {OBSIDIAN_SYNTAX_GUIDE.map((item) => (
                <div
                  key={item.syntax}
                  className="grid grid-cols-1 md:grid-cols-12 gap-x-6 gap-y-1.5 py-3.5 items-baseline"
                >
                  <code className="md:col-span-5 font-mono text-xs text-[#ECEAE3] break-words">
                    {item.syntax}
                  </code>
                  <p className="md:col-span-7 text-sm leading-relaxed text-[#8F8D85]">
                    {item.result}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-2 text-sm leading-relaxed text-[#8F8D85] max-w-[68ch]">
              <h3 className="font-mono text-xs text-[#D89B3C]">Необязательный заголовок (YAML frontmatter)</h3>
              <pre className="border border-[#252522] bg-[#141412] p-3.5 font-mono text-xs text-[#ECEAE3] overflow-x-auto">
{`---
title: Лекция 1. Предел последовательности
order: 1
tags: [лекция, пределы]
aliases: [Лекция 1]
date: 2026-09-05
---`}
              </pre>
              <p className="text-xs text-[#5F5D57]">
                Поле <code className="font-mono text-[#8F8D85]">order</code> задает порядок в списке конспектов, а <code className="font-mono text-[#8F8D85]">aliases</code> позволяет ссылаться на заметку короткими именами через <code className="font-mono text-[#8F8D85]">[[Лекция 1]]</code>.
              </p>
            </div>

            <div className="space-y-2 text-sm leading-relaxed text-[#8F8D85] max-w-[68ch]">
              <h3 className="font-mono text-xs text-[#8F8D85]">Удобная загрузка в репозиторий</h3>
              <ul className="space-y-1.5 list-disc pl-5 marker:text-[#5F5D57]">
                <li>
                  <span className="text-[#ECEAE3]">Из Obsidian (лучший вариант):</span> откройте папку <code className="font-mono text-[#ECEAE3]">notes/</code> как Vault и поставьте плагин <span className="text-[#ECEAE3]">Obsidian Git</span> — он сам отправляет новые заметки, подпапки и картинки в GitHub.
                </li>
                <li>
                  <span className="text-[#ECEAE3]">С сайта (быстрая заметка):</span> во вкладке <span className="text-[#ECEAE3]">«Черновик .md»</span> выберите предмет, подпапку и нажмите <span className="text-[#ECEAE3]">«Создать на GitHub»</span> (нужна заполненная ссылка на репозиторий в «Настройках»).
                </li>
                <li>
                  <span className="text-[#ECEAE3]">Перетаскиванием файлов:</span> в таблице «Дисциплины» нажмите на иконку загрузки рядом с <code className="font-mono text-[#ECEAE3]">notes/&lt;id&gt;/</code>, чтобы открыть загрузку файлов в нужную папку на GitHub.
                </li>
              </ul>
            </div>
          </section>

          <section className="space-y-2 border-t border-[#252522] pt-6 text-sm leading-relaxed text-[#8F8D85]">
            <h3 className="font-mono text-xs text-[#8F8D85]">Резервная копия и домены</h3>
            <p>
              Периодически нажимайте <span className="text-[#ECEAE3]">«Экспорт JSON»</span> вверху панели управления — скачается полный снимок настроек и всех дисциплин. Если вы откроете админку на новом домене или поддомене <code className="font-mono text-[#ECEAE3]">admin.*</code>, не забудьте добавить его в <code className="font-mono text-[#ECEAE3]">Firebase Console → Authentication → Settings → Authorized domains</code>.
            </p>
          </section>
        </div>
      )}

      {/* Subject Create/Edit Drawer */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="editor-title"
        >
          <div
            className="fixed inset-0 bg-black/75 anim-fade-in"
            onClick={() => setEditorOpen(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleSaveSubject}
            className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[#252522] bg-[#0F0F0E] anim-drawer-in"
          >
            <div className="flex items-center justify-between border-b border-[#252522] px-6 py-4">
              <h2 id="editor-title" className="text-lg font-medium text-[#ECEAE3]">
                {editingSubjectId ? 'Редактировать предмет' : 'Новый предмет'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Закрыть"
                className="inline-flex h-8 w-8 items-center justify-center border border-[#252522] text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div>
                <label htmlFor="ed-title" className="block font-mono text-xs text-[#8F8D85] mb-1">
                  Название *
                </label>
                <input
                  id="ed-title"
                  type="text"
                  maxLength={120}
                  value={sTitle}
                  onChange={(e) => {
                    setSTitle(e.target.value);
                    if (!sIdManual) setSId(slugifyTitle(e.target.value));
                  }}
                  className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-short" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Коротко (для графа)
                  </label>
                  <input
                    id="ed-short"
                    type="text"
                    maxLength={40}
                    value={sShortTitle}
                    onChange={(e) => setSShortTitle(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ed-code" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Код *
                  </label>
                  <input
                    id="ed-code"
                    type="text"
                    maxLength={24}
                    value={sCode}
                    onChange={(e) => setSCode(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ed-id" className="block font-mono text-xs text-[#8F8D85] mb-1">
                  ID (slug, латиница и дефис) *
                </label>
                <input
                  id="ed-id"
                  type="text"
                  maxLength={64}
                  disabled={Boolean(editingSubjectId)}
                  value={sId}
                  onChange={(e) => {
                    setSIdManual(true);
                    setSId(e.target.value.toLowerCase());
                  }}
                  className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-sm text-[#ECEAE3] disabled:opacity-50 focus:border-[#D89B3C] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="ed-year" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Курс
                  </label>
                  <select
                    id="ed-year"
                    value={sYear}
                    onChange={(e) => setSYear(Number(e.target.value))}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-2 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6].map((y) => (
                      <option key={y} value={y}>{y} курс</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ed-sem" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Семестр
                  </label>
                  <select
                    id="ed-sem"
                    value={sSemester}
                    onChange={(e) => setSSemester(Number(e.target.value))}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-2 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((s) => (
                      <option key={s} value={s}>{s} сем.</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ed-ass" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Контроль
                  </label>
                  <select
                    id="ed-ass"
                    value={sAssessment}
                    onChange={(e) => setSAssessment(e.target.value as AssessmentType)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-2 py-2 text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  >
                    {ASSESSMENT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ed-stat" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Статус
                  </label>
                  <select
                    id="ed-stat"
                    value={sStatus}
                    onChange={(e) => setSStatus(e.target.value as SubjectStatus)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-2 py-2 text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-teacher" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Преподаватель
                  </label>
                  <input
                    id="ed-teacher"
                    type="text"
                    maxLength={160}
                    value={sTeacher}
                    onChange={(e) => setSTeacher(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ed-difficulty" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Сложность
                  </label>
                  <input
                    id="ed-difficulty"
                    type="text"
                    maxLength={80}
                    value={sDifficulty}
                    onChange={(e) => setSDifficulty(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ed-exam-notes" className="block font-mono text-xs text-[#8F8D85] mb-1">
                  Кратко о сдаче
                </label>
                <textarea
                  id="ed-exam-notes"
                  rows={3}
                  maxLength={1000}
                  value={sExamNotes}
                  onChange={(e) => setSExamNotes(e.target.value)}
                  className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-quartz" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Ссылка на Quartz
                  </label>
                  <input
                    id="ed-quartz"
                    type="url"
                    maxLength={300}
                    value={sQuartzUrl}
                    onChange={(e) => setSQuartzUrl(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ed-ecourses" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Ссылка на екурсы
                  </label>
                  <input
                    id="ed-ecourses"
                    type="url"
                    maxLength={300}
                    value={sEcoursesUrl}
                    onChange={(e) => setSEcoursesUrl(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ed-repo" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    GitHub-репозиторий
                  </label>
                  <input
                    id="ed-repo"
                    type="url"
                    maxLength={300}
                    value={sRepoUrl}
                    onChange={(e) => setSRepoUrl(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="ed-tickets" className="block font-mono text-xs text-[#8F8D85] mb-1">
                    Ссылка на билеты
                  </label>
                  <input
                    id="ed-tickets"
                    type="url"
                    maxLength={300}
                    value={sTicketsUrl}
                    onChange={(e) => setSTicketsUrl(e.target.value)}
                    className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ed-sum" className="block font-mono text-xs text-[#8F8D85] mb-1">
                  Описание
                </label>
                <textarea
                  id="ed-sum"
                  rows={2}
                  maxLength={1000}
                  value={sSummary}
                  onChange={(e) => setSSummary(e.target.value)}
                  className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none resize-none"
                />
              </div>

              <div>
                <label htmlFor="ed-topics" className="block font-mono text-xs text-[#8F8D85] mb-1">
                  Темы (через запятую или с новой строки, до 25)
                </label>
                <textarea
                  id="ed-topics"
                  rows={2}
                  value={sTopics}
                  onChange={(e) => setSTopics(e.target.value)}
                  className="w-full border border-[#3A3A35] bg-[#141412] px-3 py-2 text-sm text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none resize-none"
                />
              </div>

              {availablePrereqs.length > 0 && (
                <div>
                  <span className="block font-mono text-xs text-[#8F8D85] mb-1.5">
                    Пререквизиты (до 20)
                  </span>
                  <div className="max-h-36 overflow-y-auto border border-[#252522] divide-y divide-[#1E1E1B]">
                    {availablePrereqs.map((item) => {
                      const checked = sPrereqs.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[#161614] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSPrereqs((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((x) => x !== item.id)
                                  : prev.length < 20
                                    ? [...prev, item.id]
                                    : prev,
                              )
                            }
                            className="accent-[#D89B3C]"
                          />
                          <span className="font-mono text-[#5F5D57] tabular-nums shrink-0">
                            Сем. {item.semester} · {item.code}
                          </span>
                          <span className="truncate text-[#ECEAE3]">{item.shortTitle}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {subjectErrors.length > 0 && (
                <div className="border border-[#E07A5F]/50 bg-[#E07A5F]/10 p-3 text-xs text-[#F2B5A7] space-y-1">
                  {subjectErrors.map((err) => (
                    <p key={err}>• {err}</p>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#252522] px-6 py-4">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="border border-[#3A3A35] px-4 py-2 font-mono text-xs text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={saving || subjectErrors.length > 0}
                className="bg-[#ECEAE3] px-5 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white disabled:opacity-40 cursor-pointer"
              >
                {saving ? 'Сохранение...' : editingSubjectId ? 'Сохранить' : 'Создать'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
