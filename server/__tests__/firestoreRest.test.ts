import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOwnerMemoriesRunQuery,
  deleteMemoryRest,
  listMemoriesRest,
  matchMemoriesByTopic,
  parseMemoryQueryRows,
} from '../firestoreRest.ts';

test('buildOwnerMemoriesRunQuery filters strictly by ownerId == uid', () => {
  const q = buildOwnerMemoriesRunQuery('user_abc', 100);
  assert.deepEqual(q.structuredQuery.from, [{ collectionId: 'memories' }]);
  assert.deepEqual(q.structuredQuery.where, {
    fieldFilter: {
      field: { fieldPath: 'ownerId' },
      op: 'EQUAL',
      value: { stringValue: 'user_abc' },
    },
  });
  assert.equal(q.structuredQuery.limit, 100);
});

test('parseMemoryQueryRows parses runQuery rows, skips empty readTime rows, and sorts newest first', () => {
  const rows = [
    { readTime: '2026-12-30T08:00:00Z' },
    {
      document: {
        name: 'projects/p/databases/d/documents/users/u1/memories/mem_old',
        fields: {
          id: { stringValue: 'mem_old' },
          title: { stringValue: 'Old Topic' },
          content: { stringValue: 'Likes tea.' },
          category: { stringValue: 'preference' },
          sourceAssistant: { stringValue: 'jarvis' },
          updatedAt: { timestampValue: '2026-12-01T10:00:00Z' },
        },
      },
    },
    {
      document: {
        name: 'projects/p/databases/d/documents/users/u1/memories/mem_poetry',
        fields: {
          id: { stringValue: 'mem_poetry' },
          title: { stringValue: 'Poetry Preference' },
          content: { stringValue: 'Enjoys Urdu ghazals.' },
          category: { stringValue: 'preference' },
          sourceAssistant: { stringValue: 'hania' },
          updatedAt: { timestampValue: '2026-12-30T08:00:00Z' },
        },
      },
    },
  ];

  const parsed = parseMemoryQueryRows(rows);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].id, 'mem_poetry');
  assert.equal(parsed[0].title, 'Poetry Preference');
  assert.equal(parsed[1].id, 'mem_old');
});

test('matchMemoriesByTopic finds exact id, exact title, and partial keyword matches', () => {
  const sample = [
    {
      id: 'mem_poetry_123',
      title: 'Poetry Preference',
      content: 'Loves Jaun Elia poetry.',
      category: 'preference' as const,
      sourceAssistant: 'hania' as const,
      createdAt: '2026-12-20T00:00:00Z',
      updatedAt: '2026-12-20T00:00:00Z',
    },
  ];

  assert.equal(matchMemoriesByTopic(sample, 'mem_poetry_123')[0]?.id, 'mem_poetry_123');
  assert.equal(matchMemoriesByTopic(sample, 'poetry preference')[0]?.id, 'mem_poetry_123');
  assert.equal(matchMemoriesByTopic(sample, 'Jaun Elia')[0]?.id, 'mem_poetry_123');
  assert.equal(matchMemoriesByTopic(sample, 'Poetry Preference note')[0]?.id, 'mem_poetry_123');
  assert.equal(matchMemoriesByTopic(sample, 'unrelated topic').length, 0);
});

test('listMemoriesRest uses POST :runQuery with ownerId filter and Bearer token', async () => {
  let calledUrl = '';
  let calledMethod = '';
  let calledAuth = '';
  let calledBody = '';

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calledUrl = String(input);
    calledMethod = init?.method || 'GET';
    calledAuth = new Headers(init?.headers).get('Authorization') || '';
    calledBody = String(init?.body || '');
    return new Response(
      JSON.stringify([
        {
          document: {
            name: 'projects/p/databases/d/documents/users/u1/memories/mem_poetry',
            fields: {
              id: { stringValue: 'mem_poetry' },
              title: { stringValue: 'Poetry Preference' },
              content: { stringValue: 'Likes poetry.' },
              category: { stringValue: 'preference' },
              sourceAssistant: { stringValue: 'hania' },
              updatedAt: { timestampValue: '2026-12-30T08:00:00Z' },
            },
          },
        },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const res = await listMemoriesRest('tok_test_12345678901234567890', 'u1', {
    emailVerified: true,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, true);
  assert.equal(calledMethod, 'POST');
  assert.ok(calledUrl.endsWith('/users/u1:runQuery'));
  assert.equal(calledAuth, 'Bearer tok_test_12345678901234567890');
  const parsedBody = JSON.parse(calledBody) as {
    structuredQuery: { where: { fieldFilter: { value: { stringValue: string } } } };
  };
  assert.equal(parsedBody.structuredQuery.where.fieldFilter.value.stringValue, 'u1');
  assert.equal(res.memories.length, 1);
  assert.equal(res.memories[0].id, 'mem_poetry');
});

test('deleteMemoryRest falls back to known memory ID and issues DELETE if runQuery returns 403', async () => {
  const calls: Array<{ method: string; url: string }> = [];
  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    calls.push({ method, url });
    if (url.endsWith(':runQuery')) {
      return new Response('Missing or insufficient permissions.', { status: 403 });
    }
    if (method === 'DELETE' && url.endsWith('/memories/mem_poetry_99')) {
      return new Response('{}', { status: 200 });
    }
    return new Response('unexpected', { status: 500 });
  }) as typeof fetch;

  const res = await deleteMemoryRest('tok_test_12345678901234567890', 'u1', 'Poetry Preference', {
    emailVerified: true,
    fetchImpl: mockFetch,
    fallbackMemories: [
      {
        id: 'mem_poetry_99',
        title: 'Poetry Preference',
        content: 'Enjoys classical poetry.',
        category: 'preference',
        sourceAssistant: 'hania',
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      },
    ],
  });

  assert.equal(res.ok, true);
  assert.equal(res.deletedId, 'mem_poetry_99');
  assert.equal(res.deletedTopic, 'Poetry Preference');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[1].method, 'DELETE');
});

test('listMemoriesRest explains email verification when HTTP 403 occurs for unverified user', async () => {
  const mockFetch = (async () =>
    new Response('Missing or insufficient permissions.', { status: 403 })) as typeof fetch;

  const res = await listMemoriesRest('tok_test_12345678901234567890', 'u1', {
    emailVerified: false,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.match(res.error || '', /verify your email/i);
});
