import { useEffect, useMemo, useState } from 'react';
import {
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertCircle,
  Download,
  ExternalLink,
  LogOut,
  Pencil,
  Plus,
  Trash2,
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
  isValidOptionalUrl,
  slugifyTitle,
  wouldCreateCycle,
} from '../utils/graph';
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

type AdminTab = 'subjects' | 'settings' | 'admins';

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

  // Dashboard state
  const [tab, setTab] = useState<AdminTab>('subjects');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
      <div className="max-w-md py-10 space-y-8">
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
            Войти через Google ({BOOTSTRAPPED_ADMIN_EMAIL})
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

      {/* Tabs */}
      <div className="flex items-center gap-7 border-b border-[#252522] font-mono text-xs">
        <button
          type="button"
          onClick={() => setTab('subjects')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer ${
            tab === 'subjects'
              ? 'border-[#D89B3C] text-[#ECEAE3]'
              : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Дисциплины ({subjects.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer ${
            tab === 'settings'
              ? 'border-[#D89B3C] text-[#ECEAE3]'
              : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Настройки хаба
        </button>
        <button
          type="button"
          onClick={() => setTab('admins')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer ${
            tab === 'admins'
              ? 'border-[#D89B3C] text-[#ECEAE3]'
              : 'border-transparent text-[#8F8D85] hover:text-[#ECEAE3]'
          }`}
        >
          Администраторы
        </button>
      </div>

      {/* Tab 1: Subjects CRUD */}
      {tab === 'subjects' && (
        <div className="space-y-6">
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
                    <th className="py-2.5 pr-4 font-normal">Quartz</th>
                    <th className="py-2.5 text-right font-normal">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E1E1B]">
                  {subjects.map((subject) => (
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
                        {subject.quartzUrl ? (
                          <a
                            href={subject.quartzUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#8F8D85] hover:text-[#D89B3C]"
                          >
                            <span>ссылка</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[#5F5D57]">—</span>
                        )}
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
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Hub Settings */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="max-w-xl space-y-5">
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
        <div className="max-w-2xl space-y-8">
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

      {/* Subject Create/Edit Drawer */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="editor-title"
        >
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setEditorOpen(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleSaveSubject}
            className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[#252522] bg-[#0F0F0E]"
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
