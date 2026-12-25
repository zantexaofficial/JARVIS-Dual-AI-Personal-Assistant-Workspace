import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFocusedSearchQuery,
  buildWebSearchSystemPolicy,
  detectTavilyTopic,
  formatTavilyContextForPrompt,
  getTavilyApiKey,
  isReputableDomain,
  normalizeTavilyResults,
  redactTavilyKey,
  resolveCurrentDateLabel,
  sanitizeTavilySearchParams,
  searchTavily,
  searchTavilySmart,
  shouldAutoSearchWeb,
} from '../tavily.ts';

test('getTavilyApiKey sanitizes surrounding quotes and whitespace', () => {
  assert.equal(getTavilyApiKey({ TAVILY_API_KEY: '  "tvly-abc123"  ' }), 'tvly-abc123');
  assert.equal(getTavilyApiKey({ TAVILY_API_KEY: "'tvly-xyz'" }), 'tvly-xyz');
  assert.equal(getTavilyApiKey({ TAVILY_API_KEY: '   ' }), '');
  assert.equal(getTavilyApiKey({}), '');
});

test('redactTavilyKey scrubs API keys from error messages', () => {
  assert.equal(
    redactTavilyKey('Auth failed for tvly-secret_Key-999 please retry'),
    'Auth failed for [REDACTED] please retry',
  );
});

test('shouldAutoSearchWeb triggers on live/time-sensitive EN & Roman Urdu queries and skips timeless prompts', () => {
  assert.equal(shouldAutoSearchWeb('top world news today'), true);
  assert.equal(shouldAutoSearchWeb('aaj ki taaza khabar batao'), true);
  assert.equal(shouldAutoSearchWeb('what is the USD to PKR rate right now?'), true);
  assert.equal(shouldAutoSearchWeb('Bitcoin price'), true);
  assert.equal(shouldAutoSearchWeb('Karachi weather forecast'), true);
  assert.equal(shouldAutoSearchWeb('who is the current CEO of OpenAI'), true);
  assert.equal(shouldAutoSearchWeb('2 + 2 * 5'), false);
  assert.equal(shouldAutoSearchWeb('define polymorphism in OOP'), false);
  assert.equal(shouldAutoSearchWeb('explain closures in JavaScript'), false);
  assert.equal(shouldAutoSearchWeb('write a function to reverse a string'), false);
});

test('detectTavilyTopic and buildFocusedSearchQuery classify topics and attach current month/year', () => {
  assert.equal(detectTavilyTopic('aaj ki taaza khabar'), 'news');
  assert.equal(detectTavilyTopic('Bitcoin price and market cap'), 'finance');
  assert.equal(detectTavilyTopic('Node.js latest LTS release'), 'general');

  const newsQ = buildFocusedSearchQuery('Please tell me aaj ki taaza khabar', 'news', 'Friday, December 25, 2026');
  assert.match(newsQ, /latest news/i);
  assert.match(newsQ, /December 2026/);

  const explicitYearQ = buildFocusedSearchQuery('world news March 2025', 'news', 'Friday, December 25, 2026');
  assert.equal(explicitYearQ, 'world news March 2025');
});

test('resolveCurrentDateLabel prefers valid client date and falls back cleanly', () => {
  assert.match(resolveCurrentDateLabel('2026-12-25T10:00:00Z'), /December 25, 2026/);
  assert.match(resolveCurrentDateLabel('invalid', new Date('2026-12-25T12:00:00Z')), /December 25, 2026/);
});

test('isReputableDomain recognizes official, wire, and established news domains', () => {
  assert.equal(isReputableDomain('www.reuters.com'), true);
  assert.equal(isReputableDomain('bbc.co.uk'), true);
  assert.equal(isReputableDomain('sub.nasa.gov'), true);
  assert.equal(isReputableDomain('dawn.com'), true);
  assert.equal(isReputableDomain('random-top-news-blog.xyz'), false);
});

test('sanitizeTavilySearchParams validates, clamps bounds, forwards days only for news, and filters domains', () => {
  assert.equal(sanitizeTavilySearchParams(null), null);
  assert.equal(sanitizeTavilySearchParams({ query: '   ' }), null);

  const newsParams = sanitizeTavilySearchParams({
    query: '  latest Node.js news  ',
    searchDepth: 'advanced',
    maxResults: 99,
    topic: 'news',
    days: 3,
    includeDomains: ['www.NodeJS.org', 'javascript:alert(1)', 'http://bad.com/path', 'nodejs.org', 'github.com'],
    excludeDomains: ['spam.example', 'localhost'],
  });
  assert.ok(newsParams);
  assert.equal(newsParams.query, 'latest Node.js news');
  assert.equal(newsParams.searchDepth, 'advanced');
  assert.equal(newsParams.maxResults, 10);
  assert.equal(newsParams.topic, 'news');
  assert.equal(newsParams.days, 3);
  assert.deepEqual(newsParams.includeDomains, ['nodejs.org', 'github.com']);
  assert.deepEqual(newsParams.excludeDomains, ['spam.example']);

  const generalParams = sanitizeTavilySearchParams({ query: 'test', topic: 'general', days: 3 });
  assert.equal(generalParams?.days, undefined);
});

test('normalizeTavilyResults preserves published dates, drops unsafe URLs, ranks reputable outlets higher, and dedupes', () => {
  const normalized = normalizeTavilyResults(
    {
      query: 'test query',
      answer: 'A concise grounded answer.',
      results: [
        { title: 'Random Blog', url: 'https://unknown-blog.xyz/post', content: 'Snippet', score: 0.78 },
        {
          title: 'Reuters Report',
          url: 'https://www.reuters.com/world/story',
          content: 'Verified wire report',
          published_date: '2026-12-24',
          score: 0.74,
        },
        { title: 'Duplicate', url: 'https://www.reuters.com/world/story', content: 'Ignored' },
        { title: 'Bad JS', url: 'javascript:alert(1)', content: 'Must drop' },
        { title: 'Bad Data', url: 'data:text/html,<h1>x</h1>', content: 'Must drop' },
      ],
    },
    'fallback',
  );

  assert.equal(normalized.results.length, 2);
  assert.equal(normalized.results[0].url, 'https://www.reuters.com/world/story');
  assert.equal(normalized.results[0].publishedDate, '2026-12-24');
  assert.equal(normalized.results[0].isReputable, true);
  assert.equal(normalized.results[1].isReputable, false);
  assert.equal(normalized.results[1].publishedDate, undefined);
});

test('formatTavilyContextForPrompt includes window notes, dates, low-reliability warning, and numbered URLs', () => {
  const reputableCtx = formatTavilyContextForPrompt({
    query: 'world news December 2026',
    topic: 'news',
    searchWindowDays: 7,
    widenedWindow: true,
    results: [
      {
        title: 'BBC Headline',
        url: 'https://www.bbc.com/news/world-1',
        content: 'Summary here.',
        publishedDate: '2026-12-24',
        domain: 'bbc.com',
        isReputable: true,
      },
    ],
    sources: [{ url: 'https://www.bbc.com/news/world-1', title: 'BBC Headline' }],
  });
  assert.match(reputableCtx, /widened to last 7 days/i);
  assert.match(reputableCtx, /Published: 2026-12-24/);
  assert.match(reputableCtx, /reputable\/official source/);
  assert.doesNotMatch(reputableCtx, /reliability may be low/i);

  const lowTrustCtx = formatTavilyContextForPrompt({
    query: 'rumor',
    results: [
      {
        title: 'Blog Post',
        url: 'https://some-blog.example/a',
        content: 'Unverified',
        domain: 'some-blog.example',
        isReputable: false,
      },
    ],
    sources: [{ url: 'https://some-blog.example/a', title: 'Blog Post' }],
  });
  assert.match(lowTrustCtx, /reliability may be low/i);
  assert.match(lowTrustCtx, /date unclear/i);

  const policy = buildWebSearchSystemPolicy('Friday, December 25, 2026');
  assert.match(policy, /Friday, December 25, 2026/);
  assert.match(policy, /two independent sources/i);
  assert.match(policy, /Roman Urdu/i);
});

test('searchTavilySmart widens news window from 3 to 7 days when initial hits are thin', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    calls.push(body);
    if (body.days === 3) {
      return new Response(
        JSON.stringify({
          query: body.query,
          results: [{ title: 'One Hit', url: 'https://www.bbc.com/news/1', content: 'A', published_date: '2026-12-24' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        query: body.query,
        answer: 'Two major headlines.',
        results: [
          { title: 'One Hit', url: 'https://www.bbc.com/news/1', content: 'A', published_date: '2026-12-24' },
          { title: 'Second Hit', url: 'https://www.reuters.com/world/2', content: 'B', published_date: '2026-12-20' },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const res = await searchTavilySmart('top world news today', {
    currentDateLabel: 'Friday, December 25, 2026',
    apiKey: 'tvly-test',
    fetchImpl: mockFetch,
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].topic, 'news');
  assert.equal(calls[0].days, 3);
  assert.equal(calls[1].days, 7);
  assert.equal(res.widenedWindow, true);
  assert.equal(res.searchWindowDays, 7);
  assert.equal(res.results.length, 2);
});

test('searchTavily posts to fixed HTTPS endpoint with Bearer auth and redacts keys on failure', async () => {
  let capturedUrl = '';
  let capturedAuth = '';

  const mockFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    const headers = new Headers(init?.headers);
    capturedAuth = headers.get('Authorization') || '';
    return new Response(
      JSON.stringify({
        query: 'weather',
        answer: 'Sunny',
        results: [{ title: 'Forecast', url: 'https://weather.com/today', content: '25C sunny' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const res = await searchTavily(
    { query: 'weather', searchDepth: 'advanced', maxResults: 3 },
    { apiKey: '"tvly-test-key"', fetchImpl: mockFetch },
  );

  assert.equal(capturedUrl, 'https://api.tavily.com/search');
  assert.equal(capturedAuth, 'Bearer tvly-test-key');
  assert.equal(res.answer, 'Sunny');
  assert.equal(res.sources.length, 1);

  const errFetch = (async () => {
    throw new Error('Failed with tvly-leak-12345');
  }) as typeof fetch;

  await assert.rejects(
    () => searchTavily({ query: 'weather' }, { apiKey: 'tvly-leak-12345', fetchImpl: errFetch }),
    (err: Error) => {
      assert.ok(!err.message.includes('tvly-leak-12345'));
      assert.match(err.message, /\[REDACTED\]/);
      return true;
    },
  );
});
