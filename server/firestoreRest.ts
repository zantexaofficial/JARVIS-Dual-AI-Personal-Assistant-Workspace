import fs from 'node:fs';
import path from 'node:path';
import type { AssistantId, MemoryItem, MemoryScope, MemorySection } from '../src/types.ts';
import { deriveMemoryTitle, inferMemorySection, isSafeDurableMemory } from '../src/utils/memory.ts';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig) return cachedConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '../firebase-applet-config.json'),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<FirebaseAppletConfig>;
      if (raw.projectId && raw.apiKey && raw.firestoreDatabaseId) {
        cachedConfig = {
          projectId: raw.projectId,
          apiKey: raw.apiKey,
          firestoreDatabaseId: raw.firestoreDatabaseId,
        };
        return cachedConfig;
      }
    } catch {
      // Ignore unreadable candidate
    }
  }
  return null;
}

export interface VerifiedAuthUser {
  uid: string;
  idToken: string;
  emailVerified: boolean;
  email?: string;
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined,
): Promise<VerifiedAuthUser | null> {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const idToken = match[1].trim();
  if (!idToken || idToken.length < 20) return null;

  const cfg = loadFirebaseConfig();
  if (!cfg) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      idToken,
      emailVerified: Boolean(user.emailVerified),
      email: user.email,
    };
  } catch {
    return null;
  }
}

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function getUserDocUrl(uid: string): string | null {
  const cfg = loadFirebaseConfig();
  if (!cfg) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
}

function getMemoriesBaseUrl(uid: string): string | null {
  const userUrl = getUserDocUrl(uid);
  return userUrl ? `${userUrl}/memories` : null;
}

interface FirestoreRestValue {
  stringValue?: string;
  timestampValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  nullValue?: null;
}

interface FirestoreRestDoc {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
  createTime?: string;
  updateTime?: string;
}

interface FirestoreRunQueryRow {
  document?: FirestoreRestDoc;
  readTime?: string;
}

export interface MemoryRestOptions {
  emailVerified?: boolean;
  fetchImpl?: typeof fetch;
  fallbackMemories?: MemoryItem[];
}

function readStr(fields: Record<string, FirestoreRestValue> | undefined, key: string): string {
  const val = fields?.[key];
  if (!val) return '';
  if (typeof val.stringValue === 'string') return val.stringValue;
  if (typeof val.timestampValue === 'string') return val.timestampValue;
  return '';
}

function fromRestDoc(doc: FirestoreRestDoc): MemoryItem | null {
  const fields = doc.fields;
  if (!fields) return null;
  const docId = doc.name ? doc.name.split('/').pop() || '' : '';
  const id = readStr(fields, 'id') || docId;
  const content = readStr(fields, 'content').trim();
  if (!id || !content) return null;

  const rawCat = readStr(fields, 'category');
  const category: MemoryItem['category'] =
    rawCat === 'preference' || rawCat === 'project' || rawCat === 'workflow' || rawCat === 'fact'
      ? rawCat
      : 'fact';
  const rawSource = readStr(fields, 'sourceAssistant');
  const sourceAssistant: AssistantId = rawSource === 'hania' ? 'hania' : 'jarvis';
  const rawScope = readStr(fields, 'scope');
  const scope: MemoryScope = rawScope === 'personal' ? 'personal' : 'shared';
  const rawPersona = readStr(fields, 'ownerPersona');
  const ownerPersona: AssistantId =
    rawPersona === 'hania' || rawPersona === 'jarvis' ? rawPersona : sourceAssistant;
  const rawSection = readStr(fields, 'section');
  const section: MemorySection =
    rawSection === 'you' || rawSection === 'area' ? rawSection : inferMemorySection(category);
  const title = readStr(fields, 'title').trim() || deriveMemoryTitle(content, category);
  const createdAt = readStr(fields, 'createdAt') || doc.createTime || new Date().toISOString();
  const updatedAt = readStr(fields, 'updatedAt') || doc.updateTime || createdAt;

  return {
    id,
    title,
    content,
    category,
    sourceAssistant,
    scope,
    ownerPersona,
    section,
    createdAt,
    updatedAt,
  };
}

export function buildOwnerMemoriesRunQuery(uid: string, limit = 100) {
  return {
    structuredQuery: {
      from: [{ collectionId: 'memories' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'ownerId' },
          op: 'EQUAL',
          value: { stringValue: uid },
        },
      },
      limit,
    },
  };
}

export function parseMemoryQueryRows(raw: unknown): MemoryItem[] {
  const docs: FirestoreRestDoc[] = Array.isArray(raw)
    ? (raw as FirestoreRunQueryRow[])
        .map((row) => row?.document)
        .filter((d): d is FirestoreRestDoc => Boolean(d))
    : ((raw as { documents?: FirestoreRestDoc[] } | null)?.documents ?? []);

  return docs
    .map(fromRestDoc)
    .filter((m): m is MemoryItem => Boolean(m))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function matchMemoriesByTopic(memories: MemoryItem[], topicOrQuery: string): MemoryItem[] {
  const needle = topicOrQuery.trim().toLowerCase();
  if (!needle) return memories.slice(0, 5);

  const exactId = memories.find((m) => m.id.toLowerCase() === needle);
  if (exactId) return [exactId];

  const exactTitle = memories.find((m) => (m.title || '').trim().toLowerCase() === needle);
  if (exactTitle) return [exactTitle];

  const tokens = needle.split(/\s+/).filter((t) => t.length >= 2);
  const allMatch = memories.filter((m) => {
    const hay = `${m.title || ''} ${m.content} ${m.category}`.toLowerCase();
    return hay.includes(needle) || (tokens.length > 0 && tokens.every((t) => hay.includes(t)));
  });
  if (allMatch.length > 0) return allMatch;

  if (tokens.length > 0) {
    return memories.filter((m) => {
      const hay = `${m.title || ''} ${m.content}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
  }
  return [];
}

function formatPermissionError(
  action: 'list' | 'save' | 'delete',
  status: number,
  errText: string,
  emailVerified?: boolean,
): string {
  if (status === 403 && emailVerified === false) {
    return `Please verify your email address before trying to ${action} cloud memories.`;
  }
  return `Firestore ${action} failed (HTTP ${status}): ${errText.slice(0, 180)}`;
}

function makeMemoryId(topic: string): string {
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return slug ? `mem_${slug}_${suffix}`.slice(0, 120) : `mem_${suffix}`;
}

export interface MemoryListResult {
  ok: boolean;
  status: number;
  memories: MemoryItem[];
  error?: string;
}

export async function listMemoriesRest(
  idToken: string,
  uid: string,
  options?: MemoryRestOptions,
): Promise<MemoryListResult> {
  const userDocUrl = getUserDocUrl(uid);
  if (!userDocUrl) {
    return { ok: false, status: 500, memories: [], error: 'Firebase configuration missing on server.' };
  }
  const doFetch = options?.fetchImpl ?? fetch;
  try {
    // Use owner-scoped runQuery instead of unfiltered GET so strict rules checking
    // `resource.data.ownerId == request.auth.uid` prove tenant ownership and succeed.
    const resp = await doFetch(`${userDocUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildOwnerMemoriesRunQuery(uid, 100)),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status,
        memories: [],
        error: formatPermissionError('list', resp.status, errText, options?.emailVerified),
      };
    }
    const data = await resp.json();
    const memories = parseMemoryQueryRows(data);
    return { ok: true, status: resp.status, memories };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      memories: [],
      error: err instanceof Error ? err.message : 'Network error reading memories.',
    };
  }
}

export async function readMemoryRest(
  idToken: string,
  uid: string,
  topicOrQuery: string,
  options?: MemoryRestOptions,
): Promise<{ ok: boolean; status: number; memory: MemoryItem | null; matches: MemoryItem[]; error?: string }> {
  const listRes = await listMemoriesRest(idToken, uid, options);
  if (!listRes.ok) {
    return { ok: false, status: listRes.status, memory: null, matches: [], error: listRes.error };
  }
  const matches = matchMemoriesByTopic(listRes.memories, topicOrQuery);
  return {
    ok: true,
    status: listRes.status,
    memory: matches[0] ?? null,
    matches: matches.slice(0, 5),
  };
}

export async function saveMemoryRest(
  idToken: string,
  uid: string,
  input: {
    topic?: string;
    content: string;
    category?: MemoryItem['category'];
    scope?: MemoryScope;
    assistantId?: AssistantId;
  },
  options?: MemoryRestOptions,
): Promise<{
  ok: boolean;
  status: number;
  action: 'created' | 'updated';
  memory: MemoryItem | null;
  error?: string;
}> {
  const baseUrl = getMemoriesBaseUrl(uid);
  if (!baseUrl) {
    return { ok: false, status: 500, action: 'created', memory: null, error: 'Firebase configuration missing on server.' };
  }
  const doFetch = options?.fetchImpl ?? fetch;
  const content = (input.content || '').trim().replace(/\s+/g, ' ').slice(0, 320);
  if (content.length < 3) {
    return { ok: false, status: 400, action: 'created', memory: null, error: 'Memory content is too short.' };
  }
  if (!isSafeDurableMemory(content)) {
    return {
      ok: false,
      status: 400,
      action: 'created',
      memory: null,
      error: 'Sensitive credentials or financial numbers cannot be saved to memory.',
    };
  }
  const category: MemoryItem['category'] =
    input.category === 'preference' ||
    input.category === 'project' ||
    input.category === 'workflow' ||
    input.category === 'fact'
      ? input.category
      : 'fact';
  const title = (input.topic?.trim() || deriveMemoryTitle(content, category)).slice(0, 60);
  const scope: MemoryScope = input.scope === 'personal' ? 'personal' : 'shared';
  const sourceAssistant: AssistantId = input.assistantId === 'hania' ? 'hania' : 'jarvis';
  const section: MemorySection = inferMemorySection(category);

  // Check if an existing memory matches this topic so we update rather than duplicate
  const listRes = await listMemoriesRest(idToken, uid, options);
  const existing = listRes.ok
    ? listRes.memories.find(
        (m) =>
          (m.title || '').trim().toLowerCase() === title.toLowerCase() ||
          m.content.trim().toLowerCase() === content.toLowerCase(),
      )
    : undefined;

  const id = existing ? existing.id : makeMemoryId(title);
  const action: 'created' | 'updated' = existing ? 'updated' : 'created';
  const nowIso = new Date().toISOString();
  const createdAt = existing?.createdAt || nowIso;

  const fields: Record<string, FirestoreRestValue> = {
    id: { stringValue: id },
    ownerId: { stringValue: uid },
    title: { stringValue: title },
    content: { stringValue: content },
    category: { stringValue: category },
    sourceAssistant: { stringValue: sourceAssistant },
    scope: { stringValue: scope },
    ownerPersona: { stringValue: existing?.ownerPersona || sourceAssistant },
    section: { stringValue: section },
    createdAt: { timestampValue: createdAt },
    updatedAt: { timestampValue: nowIso },
  };

  try {
    const resp = await doFetch(`${baseUrl}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status,
        action,
        memory: null,
        error: formatPermissionError('save', resp.status, errText, options?.emailVerified),
      };
    }
    const savedDoc = (await resp.json()) as FirestoreRestDoc;
    const memory = fromRestDoc(savedDoc) || {
      id,
      title,
      content,
      category,
      sourceAssistant,
      scope,
      ownerPersona: existing?.ownerPersona || sourceAssistant,
      section,
      createdAt,
      updatedAt: nowIso,
    };
    return { ok: true, status: resp.status, action, memory };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      action,
      memory: null,
      error: err instanceof Error ? err.message : 'Network error saving memory.',
    };
  }
}

export async function deleteMemoryRest(
  idToken: string,
  uid: string,
  topicOrId: string,
  options?: MemoryRestOptions,
): Promise<{ ok: boolean; status: number; deletedId?: string; deletedTopic?: string; error?: string }> {
  const baseUrl = getMemoriesBaseUrl(uid);
  if (!baseUrl) {
    return { ok: false, status: 500, error: 'Firebase configuration missing on server.' };
  }
  const doFetch = options?.fetchImpl ?? fetch;
  const readRes = await readMemoryRest(idToken, uid, topicOrId, options);

  let target: { id: string; title?: string } | null = readRes.ok ? readRes.memory : null;

  // If the query returned 403 or missed a local/synced memory, try matching the authenticated
  // client's known memory list (or a direct safe doc ID) and let Firestore enforce allow delete.
  if (!target && options?.fallbackMemories && options.fallbackMemories.length > 0) {
    const localMatch = matchMemoriesByTopic(options.fallbackMemories, topicOrId).find(
      (m) => VALID_DOC_ID_RE.test(m.id) && !/^m_\d+$/.test(m.id),
    );
    if (localMatch) {
      target = { id: localMatch.id, title: localMatch.title };
    }
  }
  if (!target && !readRes.ok && VALID_DOC_ID_RE.test(topicOrId.trim())) {
    target = { id: topicOrId.trim(), title: topicOrId.trim() };
  }

  if (!target) {
    if (!readRes.ok) {
      return { ok: false, status: readRes.status, error: readRes.error };
    }
    return { ok: false, status: 404, error: `No saved memory found matching "${topicOrId}".` };
  }

  try {
    const resp = await doFetch(`${baseUrl}/${encodeURIComponent(target.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: resp.status,
        error: formatPermissionError('delete', resp.status, errText, options?.emailVerified),
      };
    }
    return {
      ok: true,
      status: resp.status,
      deletedId: target.id,
      deletedTopic: target.title || target.id,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Network error deleting memory.',
    };
  }
}
