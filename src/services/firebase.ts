import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  getDocs,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AcademicSubject,
  ChatMessage,
  Conversation,
  GroundingSource,
  LessonModule,
  LessonPath,
  TutorModelMode,
  UserPreferences,
} from '../types.ts';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Firestore connection at startup
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// Auth helpers
export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

export function subscribeToAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

// Safe ID generator matching ^[a-zA-Z0-9_-]+$
export function generateSafeId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`.slice(0, 120);
}

// Sanitization helpers matching firebase-blueprint.json limits
const clampStr = (val: string | undefined, max: number) => (val ?? '').slice(0, max);

// User Profile CRUD
export async function syncUserProfile(user: User): Promise<UserPreferences> {
  const userRef = doc(db, 'users', user.uid);
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(userRef);
    const now = new Date().toISOString();
    if (snap.exists()) {
      const data = snap.data() as UserPreferences;
      return data;
    }
    const newProfile: UserPreferences = {
      userId: user.uid,
      email: clampStr(user.email || '', 256),
      displayName: clampStr(user.displayName || 'SPARK Learner', 128),
      preferredModel: 'balanced',
      targetGradeLevel: 'High School / University',
      voicePersona: 'Zephyr',
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(userRef, newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  userId: string,
  updates: Partial<Pick<UserPreferences, 'preferredModel' | 'targetGradeLevel' | 'voicePersona' | 'displayName'>>
) {
  const userRef = doc(db, 'users', userId);
  const path = `users/${userId}`;
  try {
    await updateDoc(userRef, {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Conversations CRUD
export function subscribeToConversations(
  userId: string,
  onUpdate: (conversations: Conversation[]) => void,
  onError: (err: Error) => void
) {
  const path = 'conversations';
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Conversation[] = snapshot.docs.map((d) => d.data() as Conversation);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createCloudConversation(conv: Conversation): Promise<void> {
  const path = `conversations/${conv.id}`;
  const payload: Conversation = {
    id: clampStr(conv.id, 128),
    userId: clampStr(conv.userId, 128),
    title: clampStr(conv.title || 'New Learning Session', 200),
    subject: clampStr(conv.subject || 'General', 64) as AcademicSubject,
    modelPreference: clampStr(conv.modelPreference || 'balanced', 64) as TutorModelMode,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
  try {
    await setDoc(doc(db, 'conversations', conv.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameCloudConversation(conversationId: string, title: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      title: clampStr(title.trim() || 'Untitled Session', 200),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function touchCloudConversation(
  conversationId: string,
  updates?: Partial<Pick<Conversation, 'title' | 'subject' | 'modelPreference'>>
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      ...(updates?.title ? { title: clampStr(updates.title, 200) } : {}),
      ...(updates?.subject ? { subject: clampStr(updates.subject, 64) } : {}),
      ...(updates?.modelPreference ? { modelPreference: clampStr(updates.modelPreference, 64) } : {}),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudConversation(conversationId: string, userId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    // Delete subcollection messages first
    const msgsSnap = await getDocs(
      query(
        collection(db, `conversations/${conversationId}/messages`),
        where('userId', '==', userId)
      )
    );
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'conversations', conversationId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Messages CRUD
export function subscribeToMessages(
  conversationId: string,
  userId: string,
  onUpdate: (messages: ChatMessage[]) => void,
  onError: (err: Error) => void
) {
  const path = `conversations/${conversationId}/messages`;
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ChatMessage[] = snapshot.docs.map((d) => {
        const raw = d.data() as {
          id: string;
          conversationId: string;
          userId: string;
          role: 'user' | 'assistant';
          content: string;
          modelUsed?: string;
          groundingSources?: string;
          mediaUrl?: string;
          mediaType?: 'image' | 'video';
          createdAt: string;
        };
        let parsedSources: GroundingSource[] | undefined;
        if (raw.groundingSources) {
          try {
            parsedSources = JSON.parse(raw.groundingSources) as GroundingSource[];
          } catch {
            parsedSources = undefined;
          }
        }
        return {
          id: raw.id,
          conversationId: raw.conversationId,
          userId: raw.userId,
          role: raw.role,
          content: raw.content,
          modelUsed: raw.modelUsed,
          groundingSources: parsedSources,
          mediaUrl: raw.mediaUrl,
          mediaType: raw.mediaType,
          createdAt: raw.createdAt,
        };
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveCloudMessage(msg: ChatMessage): Promise<void> {
  const path = `conversations/${msg.conversationId}/messages/${msg.id}`;
  // Never exceed Firestore rule bounds (30,000 content, 5,000 sources/mediaUrl)
  const serializedSources = msg.groundingSources?.length
    ? clampStr(JSON.stringify(msg.groundingSources), 4900)
    : undefined;
  const safeMediaUrl =
    msg.mediaUrl && msg.mediaUrl.length <= 4900 ? msg.mediaUrl : undefined;

  const payload: Record<string, unknown> = {
    id: clampStr(msg.id, 128),
    conversationId: clampStr(msg.conversationId, 128),
    userId: clampStr(msg.userId, 128),
    role: msg.role,
    content: clampStr(msg.content, 29500),
    createdAt: msg.createdAt,
  };
  if (msg.modelUsed) payload.modelUsed = clampStr(msg.modelUsed, 64);
  if (serializedSources) payload.groundingSources = serializedSources;
  if (safeMediaUrl) payload.mediaUrl = safeMediaUrl;
  if (safeMediaUrl && msg.mediaType) payload.mediaType = msg.mediaType;

  try {
    await setDoc(doc(db, 'conversations', msg.conversationId, 'messages', msg.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Lesson Paths CRUD
export function subscribeToLessonPaths(
  userId: string,
  onUpdate: (paths: LessonPath[]) => void,
  onError: (err: Error) => void
) {
  const path = 'lessonPaths';
  const q = query(
    collection(db, path),
    where('userId', '==', userId),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: LessonPath[] = snapshot.docs.map((d) => {
        const raw = d.data() as {
          id: string;
          userId: string;
          title: string;
          subject: AcademicSubject;
          description?: string;
          difficulty: string;
          totalModules: number;
          completedModules: number;
          modulesData?: string;
          createdAt: string;
          updatedAt: string;
        };
        let modules: LessonModule[] = [];
        if (raw.modulesData) {
          try {
            modules = JSON.parse(raw.modulesData) as LessonModule[];
          } catch {
            modules = [];
          }
        }
        return {
          id: raw.id,
          userId: raw.userId,
          title: raw.title,
          subject: raw.subject,
          description: raw.description || '',
          difficulty: raw.difficulty,
          totalModules: raw.totalModules,
          completedModules: raw.completedModules,
          modules,
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        };
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveCloudLessonPath(lesson: LessonPath): Promise<void> {
  const path = `lessonPaths/${lesson.id}`;
  const payload = {
    id: clampStr(lesson.id, 128),
    userId: clampStr(lesson.userId, 128),
    title: clampStr(lesson.title, 200),
    subject: clampStr(lesson.subject, 64),
    description: clampStr(lesson.description, 1900),
    difficulty: clampStr(lesson.difficulty, 64),
    totalModules: Math.max(0, Math.floor(lesson.totalModules)),
    completedModules: Math.max(0, Math.floor(lesson.completedModules)),
    modulesData: clampStr(JSON.stringify(lesson.modules), 19500),
    createdAt: lesson.createdAt,
    updatedAt: lesson.updatedAt,
  };
  try {
    await setDoc(doc(db, 'lessonPaths', lesson.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudLessonPath(lessonId: string): Promise<void> {
  const path = `lessonPaths/${lessonId}`;
  try {
    await deleteDoc(doc(db, 'lessonPaths', lessonId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Local Storage Fallback for Unauthenticated Sessions (Explicitly local-only, never labeled cloud-synced)
const LOCAL_CONVS_KEY = 'spark2_local_conversations';
const LOCAL_MSGS_KEY = 'spark2_local_messages';
const LOCAL_PATHS_KEY = 'spark2_local_lesson_paths';
const LOCAL_PREFS_KEY = 'spark2_local_prefs';

export const localStore = {
  getConversations(): Conversation[] {
    try {
      const raw = localStorage.getItem(LOCAL_CONVS_KEY);
      return raw ? (JSON.parse(raw) as Conversation[]) : [];
    } catch {
      return [];
    }
  },
  saveConversations(convs: Conversation[]) {
    try {
      localStorage.setItem(LOCAL_CONVS_KEY, JSON.stringify(convs));
    } catch (e) {
      console.error('Failed to save conversations locally:', e);
    }
  },
  getMessages(conversationId: string): ChatMessage[] {
    try {
      const raw = localStorage.getItem(LOCAL_MSGS_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, ChatMessage[]>) : {};
      return map[conversationId] || [];
    } catch {
      return [];
    }
  },
  saveMessages(conversationId: string, messages: ChatMessage[]) {
    try {
      const raw = localStorage.getItem(LOCAL_MSGS_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, ChatMessage[]>) : {};
      // Strip giant inline base64 attachments from localStorage so quota isn't exceeded
      map[conversationId] = messages.map((m) => ({
        ...m,
        mediaUrl: m.mediaUrl && m.mediaUrl.length > 50000 ? undefined : m.mediaUrl,
      }));
      localStorage.setItem(LOCAL_MSGS_KEY, JSON.stringify(map));
    } catch (e) {
      console.error('Failed to save messages locally:', e);
    }
  },
  deleteConversationMessages(conversationId: string) {
    try {
      const raw = localStorage.getItem(LOCAL_MSGS_KEY);
      const map = raw ? (JSON.parse(raw) as Record<string, ChatMessage[]>) : {};
      delete map[conversationId];
      localStorage.setItem(LOCAL_MSGS_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  },
  getLessonPaths(): LessonPath[] {
    try {
      const raw = localStorage.getItem(LOCAL_PATHS_KEY);
      return raw ? (JSON.parse(raw) as LessonPath[]) : [];
    } catch {
      return [];
    }
  },
  saveLessonPaths(paths: LessonPath[]) {
    try {
      localStorage.setItem(LOCAL_PATHS_KEY, JSON.stringify(paths));
    } catch (e) {
      console.error('Failed to save lesson paths locally:', e);
    }
  },
  getPreferences(): Partial<UserPreferences> {
    try {
      const raw = localStorage.getItem(LOCAL_PREFS_KEY);
      return raw ? (JSON.parse(raw) as Partial<UserPreferences>) : {};
    } catch {
      return {};
    }
  },
  savePreferences(prefs: Partial<UserPreferences>) {
    try {
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  },
};
