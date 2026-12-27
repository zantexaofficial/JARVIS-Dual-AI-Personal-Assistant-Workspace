import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromCache,
  getDocs,
  getDocsFromCache,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  AppSettings,
  AssistantId,
  ChatAttachment,
  ChatMessage,
  Conversation,
  MemoryItem,
  Project,
  UserProfile,
} from '../types.ts';
import {
  deriveMemoryTitle,
  inferMemorySection,
  isSafeDurableMemory,
  normalizeMemoryItem,
} from '../utils/memory.ts';
import { DEFAULT_SETTINGS, normalizeSettings } from '../utils/settings.ts';
import {
  fitMessagesWithinByteBudget,
  isFirestoreNotFoundError,
  isFirestorePermissionDeniedError,
} from '../utils/workspaceSync.ts';

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function sanitizeFirestoreId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  if (cleaned && VALID_ID_RE.test(cleaned)) return cleaned;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function resolveExistingDocId(raw: string, fallbackPrefix: string): string {
  const trimmed = raw.trim();
  if (trimmed && !trimmed.includes('/') && trimmed.length <= 128) {
    return trimmed;
  }
  return sanitizeFirestoreId(raw, fallbackPrefix);
}

function toIsoString(val: unknown, fallback = ''): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: unknown }).toDate === 'function') {
    try {
      return ((val as { toDate: () => Date }).toDate()).toISOString();
    } catch {
      return fallback;
    }
  }
  if (typeof val === 'string' && val.trim()) return val;
  return fallback;
}

function deriveMessageFallbackIso(messages: ChatMessage[], createdFallback = ''): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const ts = messages[i]?.timestamp;
    if (typeof ts === 'string' && ts.trim() && !Number.isNaN(new Date(ts).getTime())) {
      return ts;
    }
  }
  return createdFallback;
}

function sanitizeAttachmentsForFirestore(
  attachments: ChatAttachment[] | undefined,
): ChatAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.slice(0, 10).map((att) => {
    const clean: ChatAttachment = {
      id: String(att.id || '').slice(0, 80),
      kind: att.kind === 'image' ? 'image' : 'file',
      name: String(att.name || 'file').slice(0, 120),
      mimeType: String(att.mimeType || 'application/octet-stream').slice(0, 80),
    };
    if (typeof att.sizeBytes === 'number' && Number.isFinite(att.sizeBytes) && att.sizeBytes >= 0) {
      clean.sizeBytes = Math.round(att.sizeBytes);
    }
    if (typeof att.url === 'string' && att.url.trim()) {
      clean.url = att.url.trim().slice(0, 2000);
    }
    if (typeof att.thumbnailUrl === 'string' && att.thumbnailUrl.trim()) {
      clean.thumbnailUrl = att.thumbnailUrl.trim().slice(0, 2000);
    }
    if (typeof att.fileId === 'string' && att.fileId.trim()) {
      clean.fileId = att.fileId.trim().slice(0, 120);
    }
    if (typeof att.isCloud === 'boolean') {
      clean.isCloud = att.isCloud;
    }
    // Avoid persisting huge base64 image/binary dataUrls to keep conversation docs compact (< 1MB)
    if (typeof att.textContent === 'string' && att.textContent.length > 0) {
      clean.textContent = att.textContent.slice(0, 8000);
    }
    return clean;
  });
}

function sanitizeMessagesForFirestore(messages: ChatMessage[]): Array<Record<string, unknown>> {
  const sanitized = messages.slice(-200).map((m) => {
    const entry: Record<string, unknown> = {
      id: String(m.id || '').slice(0, 100),
      role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user',
      content: String(m.content || '').slice(0, 16000),
      timestamp: typeof m.timestamp === 'string' ? m.timestamp : new Date().toISOString(),
    };
    if (m.assistantId === 'jarvis' || m.assistantId === 'hania') entry.assistantId = m.assistantId;
    if (m.via === 'typed' || m.via === 'voice') entry.via = m.via;
    if (m.status) entry.status = m.status;
    if (m.error) entry.error = String(m.error).slice(0, 300);
    const atts = sanitizeAttachmentsForFirestore(m.attachments);
    if (atts && atts.length > 0) entry.attachments = atts;
    if (Array.isArray(m.skillsUsed) && m.skillsUsed.length > 0) {
      entry.skillsUsed = m.skillsUsed.slice(0, 8);
    }
    if (Array.isArray(m.sources) && m.sources.length > 0) {
      entry.sources = m.sources.slice(0, 20).map((s) => ({
        url: String(s.url || '').slice(0, 1000),
        title: String(s.title || '').slice(0, 200),
        ...(s.domain ? { domain: String(s.domain).slice(0, 100) } : {}),
        ...(s.faviconUrl ? { faviconUrl: String(s.faviconUrl).slice(0, 1000) } : {}),
        ...(s.publishedDate ? { publishedDate: String(s.publishedDate).slice(0, 50) } : {}),
        ...(s.snippet ? { snippet: String(s.snippet).slice(0, 400) } : {}),
      }));
    }
    if (Array.isArray(m.activityEvents) && m.activityEvents.length > 0) {
      entry.activityEvents = m.activityEvents.slice(-30).map((ev) => ({
        id: String(ev.id || '').slice(0, 100),
        type: ev.type,
        status: ev.status,
        title: String(ev.title || '').slice(0, 200),
        detail: String(ev.detail || '').slice(0, 1200),
        startedAt: typeof ev.startedAt === 'string' ? ev.startedAt : new Date().toISOString(),
        ...(typeof ev.endedAt === 'string' ? { endedAt: ev.endedAt } : {}),
        ...(typeof ev.memoryTopic === 'string' && ev.memoryTopic ? { memoryTopic: ev.memoryTopic.slice(0, 160) } : {}),
        ...(typeof ev.memoryContent === 'string' && ev.memoryContent ? { memoryContent: ev.memoryContent.slice(0, 1200) } : {}),
        ...(typeof ev.searchSuggestionsHtml === 'string' && ev.searchSuggestionsHtml
          ? { searchSuggestionsHtml: ev.searchSuggestionsHtml.slice(0, 12000) }
          : {}),
        ...(Array.isArray(ev.results) && ev.results.length > 0
          ? {
              results: ev.results.slice(0, 12).map((r) => ({
                url: String(r.url || '').slice(0, 1000),
                title: String(r.title || '').slice(0, 200),
                ...(r.domain ? { domain: String(r.domain).slice(0, 100) } : {}),
                ...(r.faviconUrl ? { faviconUrl: String(r.faviconUrl).slice(0, 1000) } : {}),
                ...(r.publishedDate ? { publishedDate: String(r.publishedDate).slice(0, 50) } : {}),
                ...(r.snippet ? { snippet: String(r.snippet).slice(0, 300) } : {}),
              })),
            }
          : {}),
      }));
    }
    if (typeof m.searchSuggestionsHtml === 'string' && m.searchSuggestionsHtml.trim()) {
      entry.searchSuggestionsHtml = m.searchSuggestionsHtml.slice(0, 12000);
    }
    return entry;
  });
  return fitMessagesWithinByteBudget(sanitized, 750_000);
}

export interface RemoteWorkspaceSnapshot {
  profile: UserProfile | null;
  memories: MemoryItem[];
  conversations: Conversation[];
  projects: Project[];
  remoteMemoryIds: Set<string>;
  remoteConversationIds: Set<string>;
  remoteProjectIds: Set<string>;
}

async function withCacheFallback<T>(
  networkPromise: Promise<T>,
  cacheFallback: () => Promise<T>,
  timeoutMs = 4500,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      networkPromise,
      new Promise<T>((resolve, reject) => {
        timer = setTimeout(() => {
          cacheFallback().then(resolve).catch(() => reject(new Error('Network timeout')));
        }, timeoutMs);
      }),
    ]);
  } catch (err) {
    try {
      return await cacheFallback();
    } catch {
      throw err;
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function loadUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  try {
    const snap = await withCacheFallback(
      getDoc(docRef),
      () => getDocFromCache(docRef),
    );
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      uid: typeof data.uid === 'string' ? data.uid : uid,
      email: typeof data.email === 'string' ? data.email : '',
      displayName: typeof data.displayName === 'string' ? data.displayName : '',
      preferredName: typeof data.preferredName === 'string' ? data.preferredName : '',
      photoDataUrl:
        typeof data.photoDataUrl === 'string' && data.photoDataUrl.trim()
          ? data.photoDataUrl
          : undefined,
      interests: Array.isArray(data.interests)
        ? data.interests.filter((x): x is string => typeof x === 'string')
        : [],
      onboardingCompleted: data.onboardingCompleted === true,
      activeAssistant: data.activeAssistant === 'hania' ? 'hania' : 'jarvis',
      settings: normalizeSettings(data.settings as Partial<AppSettings>),
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadUserWorkspace(uid: string): Promise<RemoteWorkspaceSnapshot> {
  const memPath = `users/${uid}/memories`;
  const convPath = `users/${uid}/conversations`;
  const projPath = `users/${uid}/projects`;

  // Paginate conversations without a fixed cap so users can keep unlimited chats (no composite index required).
  const qMem = query(collection(db, memPath), where('ownerId', '==', uid), limit(150));
  const qProj = query(collection(db, projPath), where('ownerId', '==', uid), limit(100));

  const mapConversationDoc = (d: QueryDocumentSnapshot<DocumentData>): Conversation => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      title: typeof data.title === 'string' ? data.title : 'New conversation',
      pinned: data.pinned === true,
      archived: data.archived === true,
      projectId: typeof data.projectId === 'string' && data.projectId ? data.projectId : undefined,
      messages: Array.isArray(data.messages) ? (data.messages as ChatMessage[]) : [],
      tasks: Array.isArray(data.tasks) ? (data.tasks as Conversation['tasks']) : [],
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    };
  };

  const loadAllConversations = async (): Promise<Conversation[]> => {
    const PAGE_SIZE = 200;
    const convs: Conversation[] = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    try {
      while (true) {
        const pageQuery: Query<DocumentData> = cursor
          ? query(
              collection(db, convPath),
              where('ownerId', '==', uid),
              startAfter(cursor),
              limit(PAGE_SIZE),
            )
          : query(
              collection(db, convPath),
              where('ownerId', '==', uid),
              limit(PAGE_SIZE),
            );
        const pageSnap: QuerySnapshot<DocumentData> = await withCacheFallback(
          getDocs(pageQuery),
          () => getDocsFromCache(pageQuery),
        );
        for (const d of pageSnap.docs) {
          convs.push(mapConversationDoc(d));
        }
        if (pageSnap.docs.length < PAGE_SIZE) {
          break;
        }
        cursor = pageSnap.docs[pageSnap.docs.length - 1];
      }
      convs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return convs;
    } catch (error) {
      // Fallback query without cursor pagination if index/query error occurs
      try {
        const fallbackQuery = query(collection(db, convPath), where('ownerId', '==', uid), limit(300));
        const fallbackSnap = await getDocs(fallbackQuery);
        const fallbackConvs: Conversation[] = [];
        for (const d of fallbackSnap.docs) {
          fallbackConvs.push(mapConversationDoc(d));
        }
        fallbackConvs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        if (fallbackConvs.length > 0) return fallbackConvs;
      } catch {}

      if (convs.length > 0) {
        convs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return convs;
      }
      handleFirestoreError(error, OperationType.LIST, convPath);
    }
  };

  const [profile, memories, conversations, projects] = await Promise.all([
    loadUserProfile(uid),
    (async (): Promise<MemoryItem[]> => {
      try {
        const memSnap = await withCacheFallback(getDocs(qMem), () => getDocsFromCache(qMem));
        const list = memSnap.docs.map((d): MemoryItem => {
          const data = d.data() as Record<string, unknown>;
          const category: MemoryItem['category'] =
            data.category === 'preference' ||
            data.category === 'project' ||
            data.category === 'workflow' ||
            data.category === 'fact'
              ? data.category
              : 'fact';
          const sourceAssistant: AssistantId = data.sourceAssistant === 'hania' ? 'hania' : 'jarvis';
          const rawItem: MemoryItem = {
            id: d.id,
            title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined,
            content: typeof data.content === 'string' ? data.content : '',
            category,
            sourceAssistant,
            scope: data.scope === 'personal' ? 'personal' : 'shared',
            ownerPersona:
              data.ownerPersona === 'hania' || data.ownerPersona === 'jarvis'
                ? data.ownerPersona
                : sourceAssistant,
            section:
              data.section === 'you' || data.section === 'area'
                ? data.section
                : inferMemorySection(category),
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
          return normalizeMemoryItem(rawItem);
        });
        list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return list;
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, memPath);
      }
    })(),
    loadAllConversations(),
    (async (): Promise<Project[]> => {
      try {
        const projSnap = await withCacheFallback(getDocs(qProj), () => getDocsFromCache(qProj));
        const list = projSnap.docs.map((d): Project => {
          const data = d.data() as Record<string, unknown>;
          const kind: Project['kind'] =
            data.kind === 'client' || data.kind === 'personal' || data.kind === 'product'
              ? data.kind
              : 'product';
          const status: Project['status'] =
            data.status === 'review' || data.status === 'completed' || data.status === 'active'
              ? data.status
              : 'active';
          return {
            id: d.id,
            name: typeof data.name === 'string' ? data.name : 'Project',
            description: typeof data.description === 'string' ? data.description : '',
            kind,
            status,
            stack: Array.isArray(data.stack)
              ? data.stack.filter((s): s is string => typeof s === 'string')
              : [],
            tileGradient:
              typeof data.tileGradient === 'string'
                ? data.tileGradient
                : 'linear-gradient(160deg,#F58A4B,#C2511F)',
            lastFile: typeof data.lastFile === 'string' && data.lastFile ? data.lastFile : undefined,
            files: Array.isArray(data.files) ? (data.files as Project['files']) : [],
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return list;
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, projPath);
      }
    })(),
  ]);

  return {
    profile,
    memories,
    conversations,
    projects,
    remoteMemoryIds: new Set(memories.map((m) => m.id)),
    remoteConversationIds: new Set(conversations.map((c) => c.id)),
    remoteProjectIds: new Set(projects.map((p) => p.id)),
  };
}

export async function completeUserOnboarding(params: {
  user: User;
  preferredName: string;
  interests: string[];
  existingProfile: UserProfile | null;
  currentSettings: AppSettings;
}): Promise<{ profile: UserProfile; savedMemories: MemoryItem[] }> {
  const uid = params.user.uid;
  const cleanName = params.preferredName.trim().slice(0, 40);
  const cleanInterests = params.interests
    .map((i) => i.trim().slice(0, 48))
    .filter((i) => i.length > 0)
    .slice(0, 12);

  const nextSettings: AppSettings = normalizeSettings({
    ...params.currentSettings,
    general: {
      ...params.currentSettings.general,
      addressMeAs: cleanName,
    },
  });

  const userPath = `users/${uid}`;
  const email = (params.user.email || params.existingProfile?.email || 'user@example.com').slice(
    0,
    254,
  );
  const displayName = (params.user.displayName || cleanName || '').slice(0, 80);

  try {
    if (!params.existingProfile) {
      await setDoc(doc(db, 'users', uid), {
        uid,
        email,
        displayName,
        preferredName: cleanName,
        interests: cleanInterests,
        onboardingCompleted: true,
        activeAssistant: 'jarvis',
        settings: nextSettings,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid), {
        displayName,
        preferredName: cleanName,
        interests: cleanInterests,
        onboardingCompleted: true,
        settings: nextSettings,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      params.existingProfile ? OperationType.UPDATE : OperationType.CREATE,
      userPath,
    );
  }

  // Write onboarding facts into real Firestore Memory after parent /users/{uid} exists
  const nowIso = new Date().toISOString();
  const candidates: Array<{
    id: string;
    title: string;
    content: string;
    category: MemoryItem['category'];
    section: MemoryItem['section'];
  }> = [];
  if (cleanName && isSafeDurableMemory(cleanName)) {
    candidates.push({
      id: `mem_onboard_name_${Date.now().toString(36)}`,
      title: 'Profile',
      content: `User's preferred name is ${cleanName}.`,
      category: 'fact',
      section: 'you',
    });
  }
  if (cleanInterests.length > 0) {
    const interestsSummary = `User is interested in ${cleanInterests.join(', ')}.`.slice(0, 320);
    if (isSafeDurableMemory(interestsSummary)) {
      candidates.push({
        id: `mem_onboard_int_${Date.now().toString(36)}`,
        title: 'Interests',
        content: interestsSummary,
        category: 'preference',
        section: 'you',
      });
    }
  }

  const savedMemories: MemoryItem[] = [];
  for (const item of candidates) {
    const mem: MemoryItem = {
      id: sanitizeFirestoreId(item.id, 'mem'),
      title: item.title,
      content: item.content,
      category: item.category,
      sourceAssistant: 'jarvis',
      scope: 'shared',
      ownerPersona: 'jarvis',
      section: item.section,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await upsertMemoryDoc(uid, mem, true);
    savedMemories.push(mem);
  }

  return {
    profile: {
      uid,
      email,
      displayName,
      preferredName: cleanName,
      photoDataUrl: params.existingProfile?.photoDataUrl,
      interests: cleanInterests,
      onboardingCompleted: true,
      activeAssistant: params.existingProfile?.activeAssistant || 'jarvis',
      settings: nextSettings,
      createdAt: params.existingProfile?.createdAt || nowIso,
      updatedAt: nowIso,
    },
    savedMemories,
  };
}

export async function ensureUserProfileDoc(
  user: User,
  seedName = '',
): Promise<UserProfile> {
  const existing = await loadUserProfile(user.uid);
  if (existing) return existing;

  const cleanName = (seedName || user.displayName || '').trim().slice(0, 40);
  const nextSettings = normalizeSettings({
    ...DEFAULT_SETTINGS,
    general: { ...DEFAULT_SETTINGS.general, addressMeAs: cleanName },
  });
  const email = (user.email || '').slice(0, 254);
  const displayName = (user.displayName || cleanName || '').slice(0, 80);

  const path = `users/${user.uid}`;
  try {
    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      email,
      displayName,
      preferredName: cleanName,
      interests: [],
      onboardingCompleted: false,
      activeAssistant: 'jarvis',
      settings: nextSettings,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    uid: user.uid,
    email,
    displayName,
    preferredName: cleanName,
    interests: [],
    onboardingCompleted: false,
    activeAssistant: 'jarvis',
    settings: nextSettings,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function syncUserPreferences(
  uid: string,
  settings: AppSettings,
  activeAssistant: AssistantId,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredName: settings.general.addressMeAs.trim().slice(0, 40),
      activeAssistant,
      settings: normalizeSettings(settings),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserProfilePhoto(
  uid: string,
  photoDataUrl: string | null,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const clean = typeof photoDataUrl === 'string' ? photoDataUrl.trim().slice(0, 40000) : '';
    await updateDoc(doc(db, 'users', uid), {
      photoDataUrl: clean ? clean : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertMemoryDoc(
  uid: string,
  memory: MemoryItem,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeFirestoreId(memory.id, 'mem');
  const path = `users/${uid}/memories/${id}`;
  const cleanContent = memory.content.trim().slice(0, 320);
  if (!cleanContent) return;
  const cleanCategory: MemoryItem['category'] =
    memory.category === 'preference' ||
    memory.category === 'project' ||
    memory.category === 'workflow' ||
    memory.category === 'fact'
      ? memory.category
      : 'fact';
  const cleanSourceAssistant: AssistantId =
    memory.sourceAssistant === 'hania' ? 'hania' : 'jarvis';
  const cleanTitle = (memory.title?.trim() || deriveMemoryTitle(cleanContent, cleanCategory)).slice(0, 60);
  const cleanScope = memory.scope === 'personal' ? 'personal' : 'shared';
  const cleanOwnerPersona: AssistantId =
    memory.ownerPersona === 'hania' || memory.ownerPersona === 'jarvis'
      ? memory.ownerPersona
      : cleanSourceAssistant;
  const cleanSection =
    memory.section === 'you' || memory.section === 'area'
      ? memory.section
      : inferMemorySection(cleanCategory);

  const ref = doc(db, 'users', uid, 'memories', id);
  const createPayload = {
    id,
    ownerId: uid,
    title: cleanTitle,
    content: cleanContent,
    category: cleanCategory,
    sourceAssistant: cleanSourceAssistant,
    scope: cleanScope,
    ownerPersona: cleanOwnerPersona,
    section: cleanSection,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const updatePayload = {
    title: cleanTitle,
    content: cleanContent,
    category: cleanCategory,
    scope: cleanScope,
    ownerPersona: cleanOwnerPersona,
    section: cleanSection,
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      try {
        await setDoc(ref, createPayload);
      } catch (err) {
        // If doc already exists remotely, updateDoc preserves immutable createdAt/ownerId/id.
        if (isFirestorePermissionDeniedError(err)) {
          await updateDoc(ref, updatePayload);
        } else {
          throw err;
        }
      }
    } else {
      try {
        await updateDoc(ref, updatePayload);
      } catch (err) {
        // If doc was missing remotely (e.g., prior create failed offline), create it cleanly.
        if (isFirestoreNotFoundError(err)) {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMemoryDoc(uid: string, memoryId: string): Promise<void> {
  const id = sanitizeFirestoreId(memoryId, 'mem');
  const path = `users/${uid}/memories/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteMemoryDocsBatch(uid: string, memoryIds: string[]): Promise<void> {
  if (memoryIds.length === 0) return;
  const uniqueIds = Array.from(new Set(memoryIds.map((raw) => sanitizeFirestoreId(raw, 'mem'))));
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of uniqueIds.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, 'memories', id));
      }
      await batch.commit();
    }
  } catch (batchErr) {
    let firstRealErr: unknown = null;
    for (const id of uniqueIds) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'memories', id));
      } catch (err) {
        if (!isFirestoreNotFoundError(err) && !firstRealErr) {
          firstRealErr = err;
        }
      }
    }
    if (firstRealErr || (!isFirestoreNotFoundError(batchErr) && uniqueIds.length === 0)) {
      handleFirestoreError(firstRealErr ?? batchErr, OperationType.DELETE, `users/${uid}/memories`);
    }
  }
}

export async function upsertConversationDoc(
  uid: string,
  conv: Conversation,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeFirestoreId(conv.id, 'conv');
  const path = `users/${uid}/conversations/${id}`;
  const cleanTitle = (conv.title.trim() || 'New conversation').slice(0, 120);
  const cleanMessages = sanitizeMessagesForFirestore(conv.messages);
  const cleanTasks = conv.tasks.slice(0, 100).map((t) => {
    const taskObj: Record<string, unknown> = {
      id: String(t.id || '').slice(0, 80),
      text: String(t.text || '').slice(0, 200),
      done: Boolean(t.done),
    };
    if (t.meta) taskObj.meta = String(t.meta).slice(0, 60);
    if (t.source) taskObj.source = t.source;
    if (t.createdAt) taskObj.createdAt = t.createdAt;
    if (t.dueAt) taskObj.dueAt = t.dueAt;
    if (t.reminded !== undefined) taskObj.reminded = Boolean(t.reminded);
    if (t.snoozedUntil) taskObj.snoozedUntil = t.snoozedUntil;
    if (t.repeat && t.repeat !== 'none') taskObj.repeat = t.repeat;
    return taskObj;
  });

  const ref = doc(db, 'users', uid, 'conversations', id);
  const parseValidTimestamp = (iso: string | undefined): Timestamp | null => {
    if (!iso) return null;
    const ms = new Date(iso).getTime();
    if (Number.isNaN(ms) || ms <= 0) return null;
    return Timestamp.fromMillis(ms);
  };
  const preservedCreated = parseValidTimestamp(conv.createdAt);
  const preservedUpdated = parseValidTimestamp(conv.updatedAt);

  const createPayload: Record<string, unknown> = {
    id,
    ownerId: uid,
    title: cleanTitle,
    pinned: Boolean(conv.pinned),
    archived: Boolean(conv.archived),
    messages: cleanMessages,
    tasks: cleanTasks,
    createdAt: preservedCreated ?? serverTimestamp(),
    updatedAt: preservedUpdated ?? serverTimestamp(),
  };
  if (conv.projectId && VALID_ID_RE.test(conv.projectId)) {
    createPayload.projectId = conv.projectId.slice(0, 128);
  }

  const updatePayload: Record<string, unknown> = {
    ownerId: uid,
    title: cleanTitle,
    pinned: Boolean(conv.pinned),
    archived: Boolean(conv.archived),
    messages: cleanMessages,
    tasks: cleanTasks,
    updatedAt: preservedUpdated ?? serverTimestamp(),
    projectId:
      conv.projectId && VALID_ID_RE.test(conv.projectId)
        ? conv.projectId.slice(0, 128)
        : deleteField(),
  };

  try {
    if (isNew) {
      try {
        await setDoc(ref, createPayload);
      } catch (err) {
        // Self-heal when stale client state thought an existing cloud doc was new.
        if (isFirestorePermissionDeniedError(err)) {
          await updateDoc(ref, updatePayload);
        } else {
          throw err;
        }
      }
    } else {
      try {
        await updateDoc(ref, updatePayload);
      } catch (err) {
        // Self-heal when a previous create failed before landing in Firestore.
        if (isFirestoreNotFoundError(err)) {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteConversationDoc(uid: string, convId: string): Promise<void> {
  const id = resolveExistingDocId(convId, 'conv');
  const path = `users/${uid}/conversations/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'conversations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteConversationDocsBatch(uid: string, convIds: string[]): Promise<void> {
  if (convIds.length === 0) return;
  const uniqueIds = Array.from(new Set(convIds.map((raw) => resolveExistingDocId(raw, 'conv'))));
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of uniqueIds.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, 'conversations', id));
      }
      await batch.commit();
    }
  } catch (batchErr) {
    let firstRealErr: unknown = null;
    for (const id of uniqueIds) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'conversations', id));
      } catch (err) {
        if (!isFirestoreNotFoundError(err) && !firstRealErr) {
          firstRealErr = err;
        }
      }
    }
    if (firstRealErr) {
      handleFirestoreError(firstRealErr, OperationType.DELETE, `users/${uid}/conversations`);
    } else if (!isFirestoreNotFoundError(batchErr)) {
      console.warn('Batch delete retried individually and succeeded for conversations.');
    }
  }
}

export async function upsertProjectDoc(
  uid: string,
  proj: Project,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeFirestoreId(proj.id, 'proj');
  const path = `users/${uid}/projects/${id}`;
  const cleanName = (proj.name.trim() || 'Project').slice(0, 80);
  const cleanDesc = (proj.description || '').slice(0, 500);
  const cleanStack = proj.stack
    .map((s) => s.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 16);
  const cleanFiles = proj.files.slice(0, 150).map((f) => {
    const fileObj: Record<string, unknown> = {
      id: String(f.id || '').slice(0, 80),
      name: String(f.name || '').slice(0, 120),
      path: String(f.path || '').slice(0, 240),
      type: f.type === 'folder' ? 'folder' : 'file',
      updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
    };
    if (typeof f.content === 'string') fileObj.content = f.content.slice(0, 60000);
    if (typeof f.language === 'string') fileObj.language = f.language.slice(0, 40);
    if (typeof f.modified === 'boolean') fileObj.modified = f.modified;
    return fileObj;
  });

  const ref = doc(db, 'users', uid, 'projects', id);
  const createPayload: Record<string, unknown> = {
    id,
    ownerId: uid,
    name: cleanName,
    description: cleanDesc,
    kind: proj.kind,
    status: proj.status,
    stack: cleanStack,
    tileGradient: (proj.tileGradient || 'linear-gradient(160deg,#F58A4B,#C2511F)').slice(0, 140),
    files: cleanFiles,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (proj.lastFile) createPayload.lastFile = proj.lastFile.slice(0, 200);

  const updatePayload = {
    name: cleanName,
    description: cleanDesc,
    kind: proj.kind,
    status: proj.status,
    stack: cleanStack,
    tileGradient: (proj.tileGradient || 'linear-gradient(160deg,#F58A4B,#C2511F)').slice(0, 140),
    lastFile: proj.lastFile ? proj.lastFile.slice(0, 200) : deleteField(),
    files: cleanFiles,
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      try {
        await setDoc(ref, createPayload);
      } catch (err) {
        if (isFirestorePermissionDeniedError(err)) {
          await updateDoc(ref, updatePayload);
        } else {
          throw err;
        }
      }
    } else {
      try {
        await updateDoc(ref, updatePayload);
      } catch (err) {
        if (isFirestoreNotFoundError(err)) {
          await setDoc(ref, createPayload);
        } else {
          throw err;
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export interface RealtimeConversationEvent {
  conversations: Conversation[];
  removedIds: string[];
  confirmedRemoteIds: Set<string>;
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export interface RealtimeMemoryEvent {
  memories: MemoryItem[];
  removedIds: string[];
  confirmedRemoteIds: Set<string>;
  fromCache: boolean;
}

export interface RealtimeProjectEvent {
  projects: Project[];
  removedIds: string[];
  confirmedRemoteIds: Set<string>;
  fromCache: boolean;
}

function docToConversation(d: QueryDocumentSnapshot<DocumentData>): Conversation {
  const data = d.data() as Record<string, unknown>;
  const messages = Array.isArray(data.messages) ? (data.messages as ChatMessage[]) : [];
  const rawCreated = toIsoString(data.createdAt, '');
  const rawUpdated = toIsoString(data.updatedAt, '');
  const msgFallback = deriveMessageFallbackIso(messages, rawCreated);
  const resolvedCreated = rawCreated || msgFallback || '';
  const resolvedUpdated = rawUpdated || msgFallback || resolvedCreated;
  return {
    id: d.id,
    title: typeof data.title === 'string' ? data.title : 'New conversation',
    pinned: data.pinned === true,
    archived: data.archived === true,
    projectId: typeof data.projectId === 'string' && data.projectId ? data.projectId : undefined,
    messages,
    tasks: Array.isArray(data.tasks) ? (data.tasks as Conversation['tasks']) : [],
    createdAt: resolvedCreated,
    updatedAt: resolvedUpdated,
  };
}

function docToMemory(d: QueryDocumentSnapshot<DocumentData>): MemoryItem {
  const data = d.data() as Record<string, unknown>;
  const category: MemoryItem['category'] =
    data.category === 'preference' ||
    data.category === 'project' ||
    data.category === 'workflow' ||
    data.category === 'fact'
      ? data.category
      : 'fact';
  const sourceAssistant: AssistantId = data.sourceAssistant === 'hania' ? 'hania' : 'jarvis';
  const rawItem: MemoryItem = {
    id: d.id,
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : undefined,
    content: typeof data.content === 'string' ? data.content : '',
    category,
    sourceAssistant,
    scope: data.scope === 'personal' ? 'personal' : 'shared',
    ownerPersona:
      data.ownerPersona === 'hania' || data.ownerPersona === 'jarvis'
        ? data.ownerPersona
        : sourceAssistant,
    section:
      data.section === 'you' || data.section === 'area'
        ? data.section
        : inferMemorySection(category),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
  return normalizeMemoryItem(rawItem);
}

function docToProject(d: QueryDocumentSnapshot<DocumentData>): Project {
  const data = d.data() as Record<string, unknown>;
  const kind: Project['kind'] =
    data.kind === 'client' || data.kind === 'personal' || data.kind === 'product'
      ? data.kind
      : 'product';
  const status: Project['status'] =
    data.status === 'review' || data.status === 'completed' || data.status === 'active'
      ? data.status
      : 'active';
  return {
    id: d.id,
    name: typeof data.name === 'string' ? data.name : 'Project',
    description: typeof data.description === 'string' ? data.description : '',
    kind,
    status,
    stack: Array.isArray(data.stack)
      ? data.stack.filter((s): s is string => typeof s === 'string')
      : [],
    tileGradient:
      typeof data.tileGradient === 'string'
        ? data.tileGradient
        : 'linear-gradient(160deg,#F58A4B,#C2511F)',
    lastFile: typeof data.lastFile === 'string' && data.lastFile ? data.lastFile : undefined,
    files: Array.isArray(data.files) ? (data.files as Project['files']) : [],
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function subscribeToUserConversations(
  uid: string,
  onEvent: (event: RealtimeConversationEvent) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const convPath = `users/${uid}/conversations`;
  const qConv = query(collection(db, convPath), where('ownerId', '==', uid));
  return onSnapshot(
    qConv,
    { includeMetadataChanges: false },
    (snap) => {
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
        }
      }
      const confirmedRemoteIds = new Set<string>();
      const conversations = snap.docs.map((d) => {
        if (!d.metadata.hasPendingWrites) {
          confirmedRemoteIds.add(d.id);
        }
        return docToConversation(d);
      });
      conversations.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onEvent({
        conversations,
        removedIds,
        confirmedRemoteIds,
        fromCache: snap.metadata.fromCache,
        hasPendingWrites: snap.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('Realtime conversations listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToUserMemories(
  uid: string,
  onEvent: (event: RealtimeMemoryEvent) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const memPath = `users/${uid}/memories`;
  const qMem = query(collection(db, memPath), where('ownerId', '==', uid), limit(150));
  return onSnapshot(
    qMem,
    { includeMetadataChanges: false },
    (snap) => {
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
        }
      }
      const confirmedRemoteIds = new Set<string>();
      const memories = snap.docs.map((d) => {
        if (!d.metadata.hasPendingWrites) {
          confirmedRemoteIds.add(d.id);
        }
        return docToMemory(d);
      });
      memories.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onEvent({
        memories,
        removedIds,
        confirmedRemoteIds,
        fromCache: snap.metadata.fromCache,
      });
    },
    (err) => {
      console.warn('Realtime memories listener error:', err);
      onError?.(err);
    },
  );
}

export function subscribeToUserProjects(
  uid: string,
  onEvent: (event: RealtimeProjectEvent) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const projPath = `users/${uid}/projects`;
  const qProj = query(collection(db, projPath), where('ownerId', '==', uid), limit(100));
  return onSnapshot(
    qProj,
    { includeMetadataChanges: false },
    (snap) => {
      const removedIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          removedIds.push(change.doc.id);
        }
      }
      const confirmedRemoteIds = new Set<string>();
      const projects = snap.docs.map((d) => {
        if (!d.metadata.hasPendingWrites) {
          confirmedRemoteIds.add(d.id);
        }
        return docToProject(d);
      });
      projects.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onEvent({
        projects,
        removedIds,
        confirmedRemoteIds,
        fromCache: snap.metadata.fromCache,
      });
    },
    (err) => {
      console.warn('Realtime projects listener error:', err);
      onError?.(err);
    },
  );
}

export async function deleteProjectDoc(uid: string, projectId: string): Promise<void> {
  const id = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteProjectDocsBatch(uid: string, projectIds: string[]): Promise<void> {
  if (projectIds.length === 0) return;
  const uniqueIds = Array.from(new Set(projectIds.map((raw) => sanitizeFirestoreId(raw, 'proj'))));
  try {
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of uniqueIds.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, 'projects', id));
      }
      await batch.commit();
    }
  } catch (batchErr) {
    let firstRealErr: unknown = null;
    for (const id of uniqueIds) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'projects', id));
      } catch (err) {
        if (!isFirestoreNotFoundError(err) && !firstRealErr) {
          firstRealErr = err;
        }
      }
    }
    if (firstRealErr) {
      handleFirestoreError(firstRealErr, OperationType.DELETE, `users/${uid}/projects`);
    } else if (!isFirestoreNotFoundError(batchErr)) {
      console.warn('Batch delete retried individually and succeeded for projects.');
    }
  }
}
