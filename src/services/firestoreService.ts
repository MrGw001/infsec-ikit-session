import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { AdminRecord, AssessmentType, HubMeta, Subject, SubjectStatus } from '../types';

const CONFIG_PATH = 'config/hub';
const SUBJECTS_COL = 'subjects';
const ADMINS_COL = 'admins';

export const EMPTY_HUB_META: HubMeta = {
  wordmark: 'Конспекты',
  title: 'Конспекты',
  specialty: '',
  faculty: '',
  description: '',
  repoUrl: '',
};

function tsToIsoDate(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString().slice(0, 10);
  }
  if (typeof val === 'string' && val.length >= 10) {
    return val.slice(0, 10);
  }
  return '';
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function sanitizeOptionalUrl(val: string): string {
  const trimmed = val.trim().slice(0, 300);
  if (!trimmed) return '';
  if (!/^https?:\/\/.+/.test(trimmed)) return '';
  return trimmed;
}

export async function fetchHubSettings(): Promise<{ meta: HubMeta; exists: boolean }> {
  try {
    const snap = await getDoc(doc(db, 'config', 'hub'));
    if (!snap.exists()) {
      return { meta: EMPTY_HUB_META, exists: false };
    }
    const d = snap.data();
    return {
      exists: true,
      meta: {
        wordmark: typeof d.wordmark === 'string' && d.wordmark ? d.wordmark : 'Конспекты',
        title: typeof d.title === 'string' && d.title ? d.title : 'Конспекты',
        specialty: typeof d.specialty === 'string' ? d.specialty : '',
        faculty: typeof d.faculty === 'string' ? d.faculty : '',
        description: typeof d.description === 'string' ? d.description : '',
        repoUrl: typeof d.repoUrl === 'string' ? d.repoUrl : '',
        updatedAt: tsToIsoDate(d.updatedAt),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, CONFIG_PATH);
  }
}

export async function saveHubSettings(meta: HubMeta, uid: string): Promise<void> {
  const payload = {
    wordmark: clampString(meta.wordmark || 'Конспекты', 40),
    title: clampString(meta.title || 'Конспекты', 80),
    specialty: clampString(meta.specialty, 160),
    faculty: clampString(meta.faculty, 160),
    description: clampString(meta.description, 600),
    repoUrl: sanitizeOptionalUrl(meta.repoUrl),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    await setDoc(doc(db, 'config', 'hub'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, CONFIG_PATH);
  }
}

export async function fetchSubjects(): Promise<Subject[]> {
  try {
    // Explicit year bounds satisfy the hardened firestore.rules allow list check.
    const q = query(
      collection(db, SUBJECTS_COL),
      where('year', '>=', 1),
      where('year', '<=', 6),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          code: String(d.code ?? ''),
          title: String(d.title ?? ''),
          shortTitle: String(d.shortTitle ?? d.title ?? ''),
          year: Number(d.year ?? 1),
          semester: Number(d.semester ?? 1),
          assessment: (d.assessment as AssessmentType) ?? 'Экзамен',
          status: (d.status as SubjectStatus) ?? 'planned',
          teacher: typeof d.teacher === 'string' ? d.teacher : '',
          difficulty: typeof d.difficulty === 'string' ? d.difficulty : '',
          examNotes: typeof d.examNotes === 'string' ? d.examNotes : '',
          ecoursesUrl: typeof d.ecoursesUrl === 'string' && d.ecoursesUrl ? d.ecoursesUrl : undefined,
          quartzUrl: typeof d.quartzUrl === 'string' && d.quartzUrl ? d.quartzUrl : undefined,
          repoUrl: typeof d.repoUrl === 'string' && d.repoUrl ? d.repoUrl : undefined,
          ticketsUrl: typeof d.ticketsUrl === 'string' && d.ticketsUrl ? d.ticketsUrl : undefined,
          summary: String(d.summary ?? ''),
          topics: Array.isArray(d.topics) ? d.topics.map(String) : [],
          prerequisites: Array.isArray(d.prerequisites) ? d.prerequisites.map(String) : [],
          updatedAt: tsToIsoDate(d.updatedAt),
        } satisfies Subject;
      })
      .sort((a, b) => a.year - b.year || a.semester - b.semester || a.code.localeCompare(b.code, 'ru'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SUBJECTS_COL);
  }
}

export interface SubjectInput {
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
  ecoursesUrl: string;
  quartzUrl: string;
  repoUrl: string;
  ticketsUrl: string;
  summary: string;
  topics: string[];
  prerequisites: string[];
}

export async function createSubject(input: SubjectInput, uid: string): Promise<void> {
  const cleanId = input.id.trim().toLowerCase().slice(0, 64);
  const path = `${SUBJECTS_COL}/${cleanId}`;
  const payload = {
    id: cleanId,
    code: clampString(input.code.toUpperCase(), 24),
    title: clampString(input.title, 120),
    shortTitle: clampString(input.shortTitle || input.title, 40),
    year: Math.min(6, Math.max(1, Math.trunc(input.year))),
    semester: Math.min(12, Math.max(1, Math.trunc(input.semester))),
    assessment: input.assessment,
    status: input.status,
    teacher: clampString(input.teacher, 160),
    difficulty: clampString(input.difficulty, 80),
    examNotes: clampString(input.examNotes, 1000),
    ecoursesUrl: sanitizeOptionalUrl(input.ecoursesUrl),
    quartzUrl: sanitizeOptionalUrl(input.quartzUrl),
    repoUrl: sanitizeOptionalUrl(input.repoUrl),
    ticketsUrl: sanitizeOptionalUrl(input.ticketsUrl),
    summary: clampString(input.summary, 1000),
    topics: input.topics.map((t) => clampString(t, 120)).filter(Boolean).slice(0, 25),
    prerequisites: input.prerequisites
      .map((p) => p.trim().toLowerCase())
      .filter((p) => Boolean(p) && p !== cleanId)
      .slice(0, 20),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    await setDoc(doc(db, SUBJECTS_COL, cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSubject(input: SubjectInput, uid: string): Promise<void> {
  const cleanId = input.id.trim().toLowerCase().slice(0, 64);
  const path = `${SUBJECTS_COL}/${cleanId}`;
  const payload = {
    code: clampString(input.code.toUpperCase(), 24),
    title: clampString(input.title, 120),
    shortTitle: clampString(input.shortTitle || input.title, 40),
    year: Math.min(6, Math.max(1, Math.trunc(input.year))),
    semester: Math.min(12, Math.max(1, Math.trunc(input.semester))),
    assessment: input.assessment,
    status: input.status,
    teacher: clampString(input.teacher, 160),
    difficulty: clampString(input.difficulty, 80),
    examNotes: clampString(input.examNotes, 1000),
    ecoursesUrl: sanitizeOptionalUrl(input.ecoursesUrl),
    quartzUrl: sanitizeOptionalUrl(input.quartzUrl),
    repoUrl: sanitizeOptionalUrl(input.repoUrl),
    ticketsUrl: sanitizeOptionalUrl(input.ticketsUrl),
    summary: clampString(input.summary, 1000),
    topics: input.topics.map((t) => clampString(t, 120)).filter(Boolean).slice(0, 25),
    prerequisites: input.prerequisites
      .map((p) => p.trim().toLowerCase())
      .filter((p) => Boolean(p) && p !== cleanId)
      .slice(0, 20),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  try {
    await updateDoc(doc(db, SUBJECTS_COL, cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSubject(subjectId: string): Promise<void> {
  const path = `${SUBJECTS_COL}/${subjectId}`;
  try {
    await deleteDoc(doc(db, SUBJECTS_COL, subjectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function checkIsUserAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, ADMINS_COL, user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAdmins(): Promise<AdminRecord[]> {
  try {
    const q = query(
      collection(db, ADMINS_COL),
      where('uid', '!=', ''),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        uid: docSnap.id,
        email: String(d.email ?? ''),
        addedAt: tsToIsoDate(d.addedAt),
        addedBy: String(d.addedBy ?? ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ADMINS_COL);
  }
}

export async function addAdminRecord(
  uid: string,
  email: string,
  addedByUid: string,
): Promise<void> {
  const cleanUid = uid.trim();
  const path = `${ADMINS_COL}/${cleanUid}`;
  try {
    await setDoc(doc(db, ADMINS_COL, cleanUid), {
      uid: cleanUid,
      email: clampString(email, 160),
      addedAt: serverTimestamp(),
      addedBy: addedByUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminRecord(uid: string): Promise<void> {
  const path = `${ADMINS_COL}/${uid}`;
  try {
    await deleteDoc(doc(db, ADMINS_COL, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
