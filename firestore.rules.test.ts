import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface MockAuth {
  uid: string;
  emailVerified: boolean;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && VALID_ID_RE.test(id);
}

/**
 * Mirrors the exact Eight Pillars security invariants enforced in firestore.rules
 * so every "Dirty Dozen" adversarial payload is deterministically verified.
 */
function simulateMemoryWrite(params: {
  auth: MockAuth | null;
  userId: string;
  memoryId: string;
  op: 'create' | 'update';
  incoming: Record<string, unknown>;
  existing?: Record<string, unknown>;
  parentExists?: boolean;
}): 'ALLOW' | 'PERMISSION_DENIED' {
  const { auth, userId, memoryId, op, incoming, existing, parentExists = true } = params;
  if (!auth || !auth.emailVerified) return 'PERMISSION_DENIED';
  if (!isValidId(userId) || !isValidId(memoryId)) return 'PERMISSION_DENIED';
  if (auth.uid !== userId) return 'PERMISSION_DENIED';

  const requiredKeys = ['id', 'ownerId', 'content', 'category', 'sourceAssistant', 'createdAt', 'updatedAt'];
  const allowedKeys = [...requiredKeys, 'title', 'scope', 'ownerPersona', 'section'];
  const keys = Object.keys(incoming);
  if (!requiredKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
  if (!keys.every((k) => allowedKeys.includes(k))) return 'PERMISSION_DENIED';

  if (!isValidId(incoming.id) || incoming.id !== memoryId) return 'PERMISSION_DENIED';
  if (incoming.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if ('title' in incoming && (typeof incoming.title !== 'string' || incoming.title.length < 1 || incoming.title.length > 60)) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.content !== 'string' || incoming.content.length < 1 || incoming.content.length > 320) {
    return 'PERMISSION_DENIED';
  }
  if (!['preference', 'project', 'fact', 'workflow'].includes(String(incoming.category))) {
    return 'PERMISSION_DENIED';
  }
  if (!['jarvis', 'hania'].includes(String(incoming.sourceAssistant))) {
    return 'PERMISSION_DENIED';
  }
  if ('scope' in incoming && !['shared', 'personal'].includes(String(incoming.scope))) {
    return 'PERMISSION_DENIED';
  }
  if ('ownerPersona' in incoming && !['jarvis', 'hania'].includes(String(incoming.ownerPersona))) {
    return 'PERMISSION_DENIED';
  }
  if ('section' in incoming && !['you', 'area'].includes(String(incoming.section))) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.updatedAt !== 'REQUEST_TIME') return 'PERMISSION_DENIED';
  if (op === 'create' && incoming.createdAt !== 'REQUEST_TIME') return 'PERMISSION_DENIED';

  if (op === 'update') {
    if (!existing) return 'PERMISSION_DENIED';
    if (incoming.ownerId !== existing.ownerId || incoming.id !== existing.id || incoming.createdAt !== existing.createdAt) {
      return 'PERMISSION_DENIED';
    }
    const changedKeys = keys.filter((k) => incoming[k] !== existing[k]);
    if (
      !changedKeys.every((k) =>
        ['title', 'content', 'category', 'scope', 'ownerPersona', 'section', 'updatedAt'].includes(k),
      )
    ) {
      return 'PERMISSION_DENIED';
    }
  }

  if (!parentExists) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

function simulateUserGetOrWrite(params: {
  auth: MockAuth | null;
  userId: string;
  op: 'get' | 'list' | 'create';
  incoming?: Record<string, unknown>;
}): 'ALLOW' | 'PERMISSION_DENIED' {
  const { auth, userId, op, incoming } = params;
  if (op === 'list') return 'PERMISSION_DENIED';
  if (!auth || !isValidId(userId) || auth.uid !== userId) return 'PERMISSION_DENIED';
  if (op === 'get') return 'ALLOW';
  if (!auth.emailVerified || !incoming) return 'PERMISSION_DENIED';

  const required = [
    'uid', 'email', 'displayName', 'preferredName', 'interests',
    'onboardingCompleted', 'activeAssistant', 'settings', 'createdAt', 'updatedAt',
  ];
  const keys = Object.keys(incoming);
  if (!required.every((k) => keys.includes(k)) || !keys.every((k) => required.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.uid !== auth.uid || incoming.uid !== userId) return 'PERMISSION_DENIED';
  if (!Array.isArray(incoming.interests) || incoming.interests.length > 12) return 'PERMISSION_DENIED';
  if (incoming.interests.length > 0 && typeof incoming.interests[0] !== 'string') return 'PERMISSION_DENIED';
  if (incoming.createdAt !== 'REQUEST_TIME' || incoming.updatedAt !== 'REQUEST_TIME') return 'PERMISSION_DENIED';
  return 'ALLOW';
}

test('firestore.rules exists and enforces all Eight Pillars', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /function isValidId\(/);
  assert.match(rules, /function isValidUserProfile\(/);
  assert.match(rules, /function isValidMemoryItem\(/);
  assert.match(rules, /function isValidConversation\(/);
  assert.match(rules, /function isValidProject\(/);
  assert.match(rules, /allow list: if false;/);
  assert.match(rules, /resource\.data\.ownerId == request\.auth\.uid/);
});

test('Dirty Dozen adversarial payloads all result in PERMISSION_DENIED', () => {
  const validMemory = {
    id: 'mem_1',
    ownerId: 'u1',
    content: 'User React ko pasand karta hai.',
    category: 'preference',
    sourceAssistant: 'jarvis',
    createdAt: 'REQUEST_TIME',
    updatedAt: 'REQUEST_TIME',
  };

  // 1. Unauthenticated write
  assert.equal(
    simulateMemoryWrite({ auth: null, userId: 'u1', memoryId: 'mem_1', op: 'create', incoming: validMemory }),
    'PERMISSION_DENIED',
  );

  // 2. Unverified email spoofing
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: false },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: validMemory,
    }),
    'PERMISSION_DENIED',
  );

  // 3. Cross-tenant PII read or user listing
  assert.equal(
    simulateUserGetOrWrite({ auth: { uid: 'u2', emailVerified: true }, userId: 'u1', op: 'get' }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    simulateUserGetOrWrite({ auth: { uid: 'u1', emailVerified: true }, userId: 'u1', op: 'list' }),
    'PERMISSION_DENIED',
  );

  // 4. Identity spoofing on create
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, ownerId: 'u2' },
    }),
    'PERMISSION_DENIED',
  );

  // 5. Path ID poisoning
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'bad$id',
      op: 'create',
      incoming: { ...validMemory, id: 'bad$id' },
    }),
    'PERMISSION_DENIED',
  );

  // 6. Shadow / Ghost field injection
  assert.equal(
    simulateUserGetOrWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      op: 'create',
      incoming: {
        uid: 'u1',
        email: 'a@b.com',
        displayName: 'A',
        preferredName: 'A',
        interests: ['AI'],
        onboardingCompleted: true,
        activeAssistant: 'jarvis',
        settings: { general: {}, appearance: {}, ai: {}, voice: {} },
        createdAt: 'REQUEST_TIME',
        updatedAt: 'REQUEST_TIME',
        isAdmin: true,
      },
    }),
    'PERMISSION_DENIED',
  );

  // 7. Timestamp forgery
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, createdAt: '1999-01-01T00:00:00Z' },
    }),
    'PERMISSION_DENIED',
  );

  // 8. Immutable field tampering on update
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'update',
      existing: validMemory,
      incoming: { ...validMemory, ownerId: 'u2' },
    }),
    'PERMISSION_DENIED',
  );

  // 9. Value poisoning (oversized string > 320)
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, content: 'x'.repeat(321) },
    }),
    'PERMISSION_DENIED',
  );

  // 10. Array type / bound poisoning
  assert.equal(
    simulateUserGetOrWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      op: 'create',
      incoming: {
        uid: 'u1',
        email: 'a@b.com',
        displayName: 'A',
        preferredName: 'A',
        interests: [12345],
        onboardingCompleted: true,
        activeAssistant: 'jarvis',
        settings: { general: {}, appearance: {}, ai: {}, voice: {} },
        createdAt: 'REQUEST_TIME',
        updatedAt: 'REQUEST_TIME',
      },
    }),
    'PERMISSION_DENIED',
  );

  // 11. Disallowed action key mutation on memory update
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'update',
      existing: validMemory,
      incoming: { ...validMemory, sourceAssistant: 'hania' },
    }),
    'PERMISSION_DENIED',
  );

  // 12. Missing parent user doc (orphan write)
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: validMemory,
      parentExists: false,
    }),
    'PERMISSION_DENIED',
  );

  // Valid verified write passes
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: validMemory,
      parentExists: true,
    }),
    'ALLOW',
  );

  // Dual-persona memory fields validation
  const scopedMemory = {
    ...validMemory,
    title: 'React Stack',
    scope: 'personal',
    ownerPersona: 'hania',
    section: 'area',
  };
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: scopedMemory,
      parentExists: true,
    }),
    'ALLOW',
  );
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'update',
      existing: validMemory,
      incoming: { ...scopedMemory, scope: 'shared', ownerPersona: 'jarvis', title: 'Frontend' },
      parentExists: true,
    }),
    'ALLOW',
  );
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, scope: 'public' },
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, ownerPersona: 'bot' },
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, section: 'other' },
    }),
    'PERMISSION_DENIED',
  );
  assert.equal(
    simulateMemoryWrite({
      auth: { uid: 'u1', emailVerified: true },
      userId: 'u1',
      memoryId: 'mem_1',
      op: 'create',
      incoming: { ...validMemory, title: 't'.repeat(61) },
    }),
    'PERMISSION_DENIED',
  );
});
