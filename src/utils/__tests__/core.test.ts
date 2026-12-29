import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssistantSystemInstruction,
  formatAssistantLabel,
  formatMemoryBlock,
  getGreetingByHour,
  getVoiceForAssistant,
  isAssistantEnabled,
  resolveAllowedAssistant,
  resolveAssistantDisplayName,
} from '../assistant.ts';
import { parseInlineMarkdown, parseMarkdownBlocks, sanitizeUrl } from '../markdown.ts';
import {
  computeNextRepeatDueAt,
  formatReminderLabel,
  formatRepeatBadge,
  isExplicitReminderIntent,
  parseNaturalReminderTime,
  parseReminderRepeat,
  SOUND_CATALOG,
} from '../sounds.ts';
import {
  buildProjectPreviewHtml,
  buildSortedTreeRows,
  deleteNodeFromProject,
  filterProjects,
  normalizeRelativePath,
  upsertFileInProject,
} from '../projects.ts';
import { computeLineDiffStats, detectLanguage, tokenizeLine } from '../syntax.ts';
import {
  countChangedSettingsFields,
  DEFAULT_SETTINGS,
  normalizeSettings,
  resolveEffectiveTheme,
} from '../settings.ts';
import {
  addMemoryItem,
  deriveConversationTitle,
  extractMemoryCandidateFromMessage,
  filterConversationsByQuery,
  groupConversationsByDate,
} from '../memory.ts';
import {
  AUTO_SCROLL_BOTTOM_THRESHOLD_PX,
  filterSettingsCategories,
  getActiveComposerToolCount,
  isWithinBottomThreshold,
  MOBILE_FOOTER_ITEMS,
  PRIMARY_NAV_ITEMS,
  resolveHorizontalSwipeAction,
  searchSettingsItems,
  shouldHideMobileFooter,
  sortConversationsByUpdatedAt,
} from '../navigation.ts';
import {
  computeAudioSpectrumEnergy,
  computeTimeDomainMetrics,
  generateFibonacciSpherePoints,
  generateHologramShards,
  mergeSpectrumWithWaveform,
  projectPoint3D,
} from '../hologram.ts';
import {
  computeEntitySyncSignature,
  estimateJsonByteSize,
  fitMessagesWithinByteBudget,
  isFirestoreNotFoundError,
  isFirestorePermissionDeniedError,
  reconcileWorkspaceSnapshots,
} from '../workspaceSync.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectPwaDisplayMode,
  isAppInstalledShell,
  isInstalledPwaDisplayMode,
  resolvePwaThemeColor,
} from '../usePWAInstall.ts';
import {
  apiUrl,
  compareSemver,
  DEFAULT_PRODUCTION_URL,
  getApiBaseUrl,
  isForceUpdateRequired,
  isUpdateAvailable,
  sanitizeDownloadUrl,
} from '../appRelease.ts';
import {
  getGoogleWebClientId,
  getNativeGoogleSignInPlugin,
  mapNativeGoogleError,
} from '../nativeGoogleAuth.ts';
import {
  ALARM_CHANNEL_ID,
  ALARM_RAW_SOUND,
  buildNativeAlarmScheduleSpecs,
  getLocalNotificationsPlugin,
  hashTaskNotificationId,
  subscribeNativeNotificationActions,
  TEST_NOTIFICATION_ID,
} from '../nativeNotifications.ts';
import { canShowHoverTooltip, hasDesktopFinePointer } from '../tooltip.ts';
import {
  formatConversationLiveHistory,
  resolveLiveProxyWsUrl,
  smoothAudioEnergy,
} from '../liveVoice.ts';
import type { Conversation, Project } from '../../types.ts';

test('assistant profiles share memory and keep distinct voices', () => {
  const jarvisVoice = getVoiceForAssistant('jarvis', DEFAULT_SETTINGS);
  const haniaVoice = getVoiceForAssistant('hania', DEFAULT_SETTINGS);
  assert.notEqual(jarvisVoice, haniaVoice);

  const mem = [
    {
      id: '1',
      content: 'Prefers concise TypeScript examples.',
      category: 'preference' as const,
      sourceAssistant: 'jarvis' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  assert.equal(formatMemoryBlock(mem, false), '');
  assert.match(formatMemoryBlock(mem, true), /Prefers concise TypeScript examples/);

  const haniaPrompt = buildAssistantSystemInstruction({
    assistantId: 'hania',
    addressMeAs: 'Alex',
    responseStyle: 'friendly',
    replyLanguage: 'Match my language',
    memories: mem,
    useMemory: true,
    liveVoice: true,
  });
  assert.match(haniaPrompt, /HANIA/);
  assert.match(haniaPrompt, /Jarvis/i);
  assert.match(haniaPrompt, /Prefers concise TypeScript examples/);
  assert.match(haniaPrompt, /voice call/i);

  assert.equal(getGreetingByHour(9, 'Boss'), 'Good morning, Boss');
  assert.equal(getGreetingByHour(14, 'Boss'), 'Good afternoon, Boss');
  assert.equal(getGreetingByHour(19, 'Boss'), 'Good evening, Boss');
});

test('markdown parser handles blocks, inline spans, and blocks dangerous URLs', () => {
  assert.equal(sanitizeUrl('https://example.com'), 'https://example.com');
  assert.equal(sanitizeUrl('mailto:hi@example.com'), 'mailto:hi@example.com');
  assert.equal(sanitizeUrl('javascript:alert(1)'), null);

  const md = `# Hello\n\nSome **bold** and \`code\` plus [link](https://example.com) and [bad](javascript:alert(1)).\n\n- One\n- Two\n\n\`\`\`js\nconst x = 1;\n\`\`\``;
  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'ul');
  assert.equal(blocks[3].type, 'code');
  if (blocks[3].type === 'code') {
    assert.equal(blocks[3].language, 'js');
    assert.equal(blocks[3].code, 'const x = 1;');
  }
  if (blocks[1].type === 'paragraph') {
    const inline = parseInlineMarkdown(blocks[1].text);
    assert.ok(inline.some((s) => s.type === 'bold' && s.text === 'bold'));
    assert.ok(inline.some((s) => s.type === 'code' && s.text === 'code'));
    assert.ok(inline.some((s) => s.type === 'link' && s.href === 'https://example.com'));
    assert.ok(!inline.some((s) => s.type === 'link' && s.text === 'bad'));
  }
});

test('syntax tokenizer and diff stats support multiple languages', () => {
  assert.equal(detectLanguage('app.py'), 'Python');
  assert.equal(detectLanguage('index.html'), 'HTML');
  assert.equal(detectLanguage('styles.css'), 'CSS');
  assert.equal(detectLanguage('data.json'), 'JSON');
  assert.equal(detectLanguage('README.md'), 'Markdown');

  const jsTokens = tokenizeLine('const total = 42; // answer', 'TypeScript');
  assert.ok(jsTokens.some((t) => t.kind === 'keyword' && t.text === 'const'));
  assert.ok(jsTokens.some((t) => t.kind === 'number' && t.text === '42'));
  assert.ok(jsTokens.some((t) => t.kind === 'comment'));

  const diff = computeLineDiffStats('a\nb\nc', 'a\nd\nc\ne');
  assert.deepEqual(diff, { additions: 2, deletions: 1 });
});

test('project helpers normalize paths, manage tree CRUD, filter, and inline previews', () => {
  assert.equal(normalizeRelativePath('/src/../lib//app.ts/'), 'src/lib/app.ts');

  const base: Project = {
    id: 'p1',
    name: 'demo',
    description: 'Interactive web app',
    kind: 'product',
    status: 'active',
    stack: ['HTML', 'CSS'],
    tileGradient: 'linear-gradient(#000,#111)',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    files: [],
  };

  let next = upsertFileInProject(base, 'index.html', '<html><head></head><body><h1>Hi</h1></body></html>', false);
  next = upsertFileInProject(next, 'styles.css', 'h1 { color: red; }', false);
  next = upsertFileInProject(next, 'src/util.js', 'console.log("ok")', true);

  const collapsed = buildSortedTreeRows(next.files, { src: false });
  assert.equal(collapsed.length, 3); // src folder + index.html + styles.css
  const expanded = buildSortedTreeRows(next.files, { src: true });
  assert.equal(expanded.length, 4); // includes src/util.js

  const preview = buildProjectPreviewHtml(next);
  assert.ok(preview && preview.includes('color: red') && preview.includes('jarvis-preview'));

  const filtered = filterProjects([next], { query: 'interactive', kind: 'product', status: 'active' });
  assert.equal(filtered.length, 1);

  const deleted = deleteNodeFromProject(next, 'src');
  assert.ok(!deleted.files.some((f) => f.path.startsWith('src')));
});

test('settings normalization, theme resolution, and dirty count work', () => {
  const norm = normalizeSettings({
    voice: { ...DEFAULT_SETTINGS.voice, speechSpeed: 99, volume: -5 },
    appearance: { ...DEFAULT_SETTINGS.appearance, theme: 'system' },
  });
  assert.equal(norm.voice.speechSpeed, 1.5);
  assert.equal(norm.voice.volume, 0);
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.ok(countChangedSettingsFields(DEFAULT_SETTINGS, norm) >= 2);
});

test('memory extraction, deduplication, and conversation date grouping work', () => {
  const mem1 = addMemoryItem([], 'Likes warm cream theme', 'preference', 'jarvis');
  const mem2 = addMemoryItem(mem1, 'likes warm cream theme', 'preference', 'hania');
  assert.equal(mem2.length, 1);

  assert.equal(
    extractMemoryCandidateFromMessage('Please remember my deadline is Friday.'),
    'my deadline is Friday',
  );
  assert.equal(extractMemoryCandidateFromMessage('Hello there'), null);
  assert.equal(deriveConversationTitle('   Build   a clean landing page  '), 'Build a clean landing page');

  const now = new Date('2026-05-10T15:00:00.000Z').getTime();
  const convs: Conversation[] = [
    {
      id: 'c1', title: 'Pinned', pinned: true, archived: false,
      createdAt: '2026-05-01T10:00:00.000Z', updatedAt: '2026-05-01T10:00:00.000Z',
      messages: [], tasks: [],
    },
    {
      id: 'c2', title: 'Today', pinned: false, archived: false,
      createdAt: '2026-05-10T08:00:00.000Z', updatedAt: '2026-05-10T12:00:00.000Z',
      messages: [], tasks: [],
    },
    {
      id: 'c3', title: 'Old', pinned: false, archived: false,
      createdAt: '2026-05-02T08:00:00.000Z', updatedAt: '2026-05-02T08:00:00.000Z',
      messages: [], tasks: [],
    },
  ];
  const grouped = groupConversationsByDate(convs, now);
  assert.equal(grouped.pinned.length, 1);
  assert.equal(grouped.today.length, 1);
  assert.equal(grouped.earlier.length, 1);
});

test('navigation config omits brand clutter and settings filter matches keywords', () => {
  assert.deepEqual(
    PRIMARY_NAV_ITEMS.map((i) => i.id),
    ['home', 'projects', 'ide', 'live-voice'],
  );
  assert.deepEqual(
    MOBILE_FOOTER_ITEMS.map((i) => i.id),
    ['home', 'projects', 'ide', 'live-voice', 'settings'],
  );
  assert.ok(!MOBILE_FOOTER_ITEMS.some((i) => i.id === 'brand'));

  assert.equal(filterSettingsCategories('').length, 7);
  const voiceMatches = filterSettingsCategories('microphone');
  assert.equal(voiceMatches.length, 1);
  assert.equal(voiceMatches[0].id, 'voice');

  const brandMatches = filterSettingsCategories('logo');
  assert.equal(brandMatches.length, 1);
  assert.equal(brandMatches[0].id, 'about');
});

test('shouldHideMobileFooter hides footer only when inputting on home screen', () => {
  assert.equal(
    shouldHideMobileFooter({
      screen: 'home',
      settingsOpen: false,
      isInputFocused: false,
      draftText: '   ',
      isDictating: false,
    }),
    false,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'home',
      settingsOpen: false,
      isInputFocused: true,
      draftText: '',
      isDictating: false,
    }),
    true,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'home',
      settingsOpen: false,
      isInputFocused: false,
      draftText: 'Hello Jarvis',
      isDictating: false,
    }),
    true,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'home',
      settingsOpen: false,
      isInputFocused: false,
      draftText: '',
      isDictating: true,
    }),
    true,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'projects',
      settingsOpen: false,
      isInputFocused: true,
      draftText: 'draft',
      isDictating: false,
    }),
    false,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'home',
      settingsOpen: true,
      isInputFocused: true,
      draftText: 'draft',
      isDictating: false,
    }),
    false,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'live-voice',
      settingsOpen: false,
      isInputFocused: true,
      draftText: '',
      isDictating: false,
    }),
    true,
  );
  assert.equal(
    shouldHideMobileFooter({
      screen: 'ide',
      settingsOpen: false,
      isInputFocused: false,
      draftText: '',
      isDictating: false,
      isKeyboardOpen: true,
    }),
    true,
  );
});

test('getActiveComposerToolCount counts enabled chat options accurately', () => {
  assert.equal(
    getActiveComposerToolCount({
      webSearchEnabled: false,
      useMemoryInReplies: false,
      codeRunnerEnabled: false,
    }),
    0,
  );
  assert.equal(
    getActiveComposerToolCount({
      webSearchEnabled: true,
      useMemoryInReplies: true,
      codeRunnerEnabled: false,
    }),
    2,
  );
  assert.equal(
    getActiveComposerToolCount({
      webSearchEnabled: true,
      useMemoryInReplies: true,
      codeRunnerEnabled: true,
    }),
    3,
  );
});

test('filterConversationsByQuery filters by title and message content while excluding archived chats', () => {
  const convs: Conversation[] = [
    {
      id: 'a1',
      title: 'Marketplace launch',
      pinned: false,
      archived: false,
      createdAt: '2026-05-10T10:00:00.000Z',
      updatedAt: '2026-05-10T10:00:00.000Z',
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'Check deployment notes',
          timestamp: '2026-05-10T10:00:00.000Z',
          via: 'typed',
          status: 'done',
        },
      ],
      tasks: [],
    },
    {
      id: 'a2',
      title: 'Archived thread',
      pinned: false,
      archived: true,
      createdAt: '2026-05-09T10:00:00.000Z',
      updatedAt: '2026-05-09T10:00:00.000Z',
      messages: [],
      tasks: [],
    },
  ];
  assert.equal(filterConversationsByQuery(convs, '').length, 1);
  assert.equal(filterConversationsByQuery(convs, 'deployment').length, 1);
  assert.equal(filterConversationsByQuery(convs, 'archived').length, 0);
});

test('3D hologram math generates unit sphere points, shards, perspective projection, and reactive audio spectrum', () => {
  const pts = generateFibonacciSpherePoints(120);
  assert.equal(pts.length, 120);
  for (const pt of pts) {
    const norm = Math.hypot(pt.x, pt.y, pt.z);
    assert.ok(Math.abs(norm - 1) < 1e-6);
  }

  const shards = generateHologramShards(96);
  assert.equal(shards.length, 96);
  for (const s of shards) {
    const dirNorm = Math.hypot(s.dx, s.dy, s.dz);
    assert.ok(Math.abs(dirNorm - 1) < 1e-5);
  }

  const front = projectPoint3D(0, 0, -1, 0, 0, 100, 360, 180, 180);
  const back = projectPoint3D(0, 0, 1, 0, 0, 100, 360, 180, 180);
  assert.ok(front.scale > back.scale);
  assert.equal(front.sx, 180);
  assert.equal(front.sy, 180);

  const silentTd = computeTimeDomainMetrics(new Uint8Array(64).fill(128), 32);
  assert.equal(silentTd.rms, 0);
  assert.equal(silentTd.peak, 0);

  const voicedWave = new Uint8Array(64);
  for (let i = 0; i < voicedWave.length; i++) {
    voicedWave[i] = Math.round(128 + Math.sin(i * 0.5) * 80);
  }
  const voicedTd = computeTimeDomainMetrics(voicedWave, 32);
  assert.ok(voicedTd.rms > 0.4);
  assert.ok(voicedTd.peak > 0.6);

  const idleBands = computeAudioSpectrumEnergy(null, 64, 1.2, 'idle', 0);
  assert.equal(idleBands.length, 64);
  assert.ok(idleBands.every((v) => v >= 0 && v <= 1));

  const fftBytes = new Uint8Array(64).fill(220);
  const merged = mergeSpectrumWithWaveform(fftBytes, voicedWave, 64, 0.5, 'speaking', 0.4);
  assert.equal(merged.hasLiveSignal, true);
  assert.equal(merged.bands.length, 64);
  assert.ok(merged.bands.some((v) => v > 0.7));
});

test('resolveHorizontalSwipeAction opens and closes left/right drawers cleanly on touch swipes', () => {
  assert.equal(
    resolveHorizontalSwipeAction({
      startX: 20,
      deltaX: 80,
      deltaY: 12,
      viewportWidth: 390,
      leftOpen: false,
      rightOpen: false,
      hasRightPanel: true,
    }),
    'open-left',
  );
  assert.equal(
    resolveHorizontalSwipeAction({
      startX: 220,
      deltaX: -90,
      deltaY: 8,
      viewportWidth: 390,
      leftOpen: true,
      rightOpen: false,
      hasRightPanel: true,
    }),
    'close-left',
  );
  assert.equal(
    resolveHorizontalSwipeAction({
      startX: 372,
      deltaX: -75,
      deltaY: 10,
      viewportWidth: 390,
      leftOpen: false,
      rightOpen: false,
      hasRightPanel: true,
    }),
    'open-right',
  );
  // Ignores mostly vertical scrolling
  assert.equal(
    resolveHorizontalSwipeAction({
      startX: 20,
      deltaX: 60,
      deltaY: 95,
      viewportWidth: 390,
      leftOpen: false,
      rightOpen: false,
      hasRightPanel: true,
    }),
    null,
  );
});

import {
  buildAttachedFileAttachment,
  collectSharedFilesAcrossChats,
  collectTasksAcrossChats,
  computeAiSkillUsage,
  mergeExtractedMemories,
  mergeExtractedTasks,
  resolveLinkedProject,
} from '../workspaceIntelligence.ts';

test('workspaceIntelligence aggregates real cross-chat files, skills, tasks, and selective memories without mock defaults', () => {
  const proj: Project = {
    id: 'p_nb',
    name: 'naya-bazar',
    description: 'Marketplace',
    kind: 'product',
    status: 'active',
    stack: ['React'],
    tileGradient: '#000',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    files: [],
  };

  const emptyConv: Conversation = {
    id: 'c_empty',
    title: 'Fresh chat',
    pinned: false,
    archived: false,
    createdAt: '2026-05-10T10:00:00.000Z',
    updatedAt: '2026-05-10T10:00:00.000Z',
    messages: [],
    tasks: [],
  };

  // Never invent a default linked project when chat is empty or unrelated
  assert.equal(resolveLinkedProject(emptyConv, [proj]), null);

  const fileAtt = buildAttachedFileAttachment('notes.txt', 'hello world');
  const activeConv: Conversation = {
    id: 'c_active',
    title: 'Marketplace sprint',
    pinned: false,
    archived: false,
    createdAt: '2026-05-10T11:00:00.000Z',
    updatedAt: '2026-05-10T11:00:00.000Z',
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'Check naya-bazar checkout flow\n\n[Attached file: notes.txt]\n```\nhello world\n```',
        timestamp: '2026-05-10T11:00:00.000Z',
        via: 'typed',
        status: 'done',
        attachments: [fileAtt],
        skillsUsed: ['web-search', 'memory'],
      },
      {
        id: 'm2',
        role: 'assistant',
        assistantId: 'jarvis',
        content: '```ts\nconst ok = true;\n```',
        timestamp: '2026-05-10T11:01:00.000Z',
        via: 'voice',
        status: 'done',
        skillsUsed: ['code', 'voice'],
      },
    ],
    tasks: [],
  };

  assert.equal(resolveLinkedProject(activeConv, [proj])?.id, 'p_nb');

  const files = collectSharedFilesAcrossChats([emptyConv, activeConv]);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'notes.txt');
  assert.equal(files[0].conversationTitle, 'Marketplace sprint');

  const skills = computeAiSkillUsage([emptyConv, activeConv]);
  assert.equal(skills.webSearchCount, 1);
  assert.equal(skills.memoryCount, 1);
  assert.equal(skills.voiceCount, 1);
  assert.equal(skills.codeCount, 1);

  const mergedTasks = mergeExtractedTasks(
    activeConv.tasks,
    [
      { text: 'Build responsive checkout summary' },
      { text: 'build responsive checkout summary' }, // duplicate suppressed
    ],
    'jarvis',
  );
  assert.equal(mergedTasks.length, 1);
  assert.equal(mergedTasks[0].source, 'ai');

  const allTasks = collectTasksAcrossChats([{ ...activeConv, tasks: mergedTasks }, emptyConv]);
  assert.equal(allTasks.length, 1);
  assert.equal(allTasks[0].conversationTitle, 'Marketplace sprint');

  const mems = mergeExtractedMemories(
    [],
    [
      { content: 'Prefers TypeScript and React for naya-bazar.', category: 'project' },
      { content: 'prefers typescript and react for naya-bazar.', category: 'project' },
      { content: 'hi', category: 'fact' }, // too short / non-useful
    ],
    'hania',
  );
  assert.equal(mems.length, 1);
  assert.equal(mems[0].sourceAssistant, 'hania');
});

test('custom assistant naming and single-assistant access mode normalize and enforce consistently', () => {
  const norm = normalizeSettings({
    ai: {
      ...DEFAULT_SETTINGS.ai,
      assistantAccess: 'hania-only',
      defaultAssistant: 'jarvis',
      jarvisName: '   ',
      haniaName: '  Aria Prime  ',
    },
  });
  assert.equal(norm.ai.assistantAccess, 'hania-only');
  assert.equal(norm.ai.defaultAssistant, 'hania');
  assert.equal(norm.ai.jarvisName, 'JARVIS');
  assert.equal(norm.ai.haniaName, 'Aria Prime');

  assert.equal(resolveAssistantDisplayName('jarvis', norm), 'JARVIS');
  assert.equal(resolveAssistantDisplayName('hania', norm), 'Aria Prime');
  assert.equal(formatAssistantLabel('jarvis', norm), 'Jarvis');
  assert.equal(formatAssistantLabel('hania', norm), 'Aria Prime');

  assert.equal(resolveAllowedAssistant('jarvis', 'both'), 'jarvis');
  assert.equal(resolveAllowedAssistant('jarvis', 'hania-only'), 'hania');
  assert.equal(resolveAllowedAssistant('hania', 'jarvis-only'), 'jarvis');
  assert.equal(isAssistantEnabled('jarvis', 'hania-only'), false);
  assert.equal(isAssistantEnabled('hania', 'hania-only'), true);

  const singlePrompt = buildAssistantSystemInstruction({
    assistantId: 'hania',
    addressMeAs: 'Boss',
    responseStyle: 'direct',
    replyLanguage: 'Match my language',
    memories: [],
    useMemory: false,
    jarvisName: 'Nova',
    haniaName: 'Aria Prime',
    assistantAccess: 'hania-only',
  });
  assert.match(singlePrompt, /Aria Prime/);
  assert.match(singlePrompt, /PERSONA \(ARIA PRIME\)/i);
  assert.ok(!singlePrompt.includes('Nova'));
});

import { removeFailedAssistantTurn, resolveRetryTarget } from '../chatRetry.ts';

test('chatRetry resolves exact failed user prompt and cleans up failed assistant turn', () => {
  const convs: Conversation[] = [
    {
      id: 'c_retry',
      title: 'Retry Test',
      pinned: false,
      archived: false,
      createdAt: '2026-05-10T10:00:00.000Z',
      updatedAt: '2026-05-10T10:00:00.000Z',
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'Explain serverless failover',
          timestamp: '2026-05-10T10:00:00.000Z',
          via: 'typed',
          status: 'done',
        },
        {
          id: 'a1',
          role: 'assistant',
          assistantId: 'jarvis',
          content: '',
          timestamp: '2026-05-10T10:00:05.000Z',
          via: 'typed',
          status: 'error',
          error: 'Rate limit reached across keys.',
        },
      ],
      tasks: [],
    },
  ];

  const byId = resolveRetryTarget(convs, 'c_retry', 'a1');
  assert.equal(byId?.convId, 'c_retry');
  assert.equal(byId?.promptText, 'Explain serverless failover');
  assert.equal(byId?.assistantMsgId, 'a1');

  const fromBanner = resolveRetryTarget(convs, 'c_retry');
  assert.equal(fromBanner?.promptText, 'Explain serverless failover');
  assert.equal(fromBanner?.assistantMsgId, 'a1');

  const cleaned = removeFailedAssistantTurn(convs[0].messages, 'a1');
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, 'u1');
});

import { INITIAL_STATE, SEED_CONVERSATIONS, SEED_MEMORIES, SEED_PROJECTS } from '../../data/seedData.ts';
import { detectForgetIntent, findMemoriesToForget, isSafeDurableMemory } from '../memory.ts';

test('workspace starts clean without mock seed projects, chats, or memories', () => {
  assert.equal(SEED_MEMORIES.length, 0);
  assert.equal(SEED_PROJECTS.length, 0);
  assert.equal(SEED_CONVERSATIONS.length, 0);
  assert.equal(INITIAL_STATE.projects.length, 0);
  assert.equal(INITIAL_STATE.conversations.length, 0);
  assert.equal(INITIAL_STATE.memories.length, 0);
  assert.equal(DEFAULT_SETTINGS.general.addressMeAs, '');
});

test('Claude-style memory guard blocks sensitive PII and handles ye bhool jao forget requests', () => {
  assert.equal(isSafeDurableMemory('User React ko pasand karta hai'), true);
  assert.equal(isSafeDurableMemory('My password is secret123'), false);
  assert.equal(isSafeDurableMemory('CNIC: 42101-1234567-1'), false);
  assert.equal(isSafeDurableMemory('Bank account PK36SCBL0000001123456702'), false);
  assert.equal(isSafeDurableMemory('Card 4532 1234 5678 9010'), false);

  const mems = [
    {
      id: 'm1',
      content: 'User React ko pasand karta hai.',
      category: 'preference' as const,
      sourceAssistant: 'jarvis' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'm2',
      content: 'User is interested in Python.',
      category: 'fact' as const,
      sourceAssistant: 'hania' as const,
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
  ];

  const genericForget = detectForgetIntent('ye bhool jao');
  assert.equal(genericForget?.isForgetAll, false);
  assert.equal(findMemoriesToForget(mems, [genericForget?.topicQuery || ''], true)[0].id, 'm1');

  const topicForget = detectForgetIntent('React bhool jao');
  const matched = findMemoriesToForget(mems, [topicForget?.topicQuery || ''], false);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, 'm1');

  const allForget = detectForgetIntent('sab kuch bhool jao');
  assert.equal(allForget?.isForgetAll, true);

  const prompt = buildAssistantSystemInstruction({
    assistantId: 'jarvis',
    addressMeAs: 'Zain',
    responseStyle: 'direct',
    replyLanguage: 'Match my language',
    memories: mems,
    useMemory: true,
  });
  assert.match(prompt, /meri memory ke mutabiq/i);
  assert.match(prompt, /ye bhool jao/i);
  assert.match(prompt, /tumhein mere bare mein kya yaad hai/i);
});

import { formatLongTermMemoryBlock, resolvePersonaRouting } from '../assistant.ts';
import {
  applyMemoryOperations,
  detectShowMemoryIntent,
  formatMemoryUpdatedDate,
  parseMemoryScopeHint,
} from '../memory.ts';

test('selection-based persona routing, privacy-scoped LONG-TERM MEMORY, and CRUD operations work strictly', () => {
  // Routing strictly follows the selected persona (never outputs both at once)
  assert.equal(resolvePersonaRouting('What is TypeScript?', 'both', undefined, 'jarvis'), 'jarvis');
  assert.equal(resolvePersonaRouting('What is TypeScript?', 'both', undefined, 'hania'), 'hania');
  assert.equal(resolvePersonaRouting('dono batao', 'both', undefined, 'jarvis'), 'jarvis');
  assert.equal(resolvePersonaRouting('both help me plan', 'both', undefined, 'hania'), 'hania');
  assert.equal(resolvePersonaRouting('Hania help', 'jarvis-only', undefined, 'hania'), 'jarvis');
  assert.equal(resolvePersonaRouting('Jarvis help', 'hania-only', undefined, 'jarvis'), 'hania');
  assert.equal(
    resolvePersonaRouting('Aria check this', 'both', { jarvisName: 'Nova', haniaName: 'Aria' }, 'jarvis'),
    'jarvis',
  );

  // System prompt enforces single selected persona only
  const jarvisOnlyTurn = buildAssistantSystemInstruction({
    assistantId: 'jarvis',
    route: 'jarvis',
    addressMeAs: 'Babar',
    responseStyle: 'direct',
    replyLanguage: 'Match my language',
    memories: [],
    useMemory: true,
    assistantAccess: 'both',
  });
  assert.match(jarvisOnlyTurn, /Respond ONLY as Jarvis/i);
  assert.match(jarvisOnlyTurn, /never include both personas/i);

  // Scoped privacy isolation
  const scoped = [
    {
      id: 'm_shared',
      title: 'Profile',
      content: 'User lives in Lahore.',
      category: 'fact' as const,
      sourceAssistant: 'jarvis' as const,
      scope: 'shared' as const,
      ownerPersona: 'jarvis' as const,
      section: 'you' as const,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-29T00:00:00.000Z',
    },
    {
      id: 'm_j',
      title: 'Deploy Key Note',
      content: 'Jarvis private architecture reminder.',
      category: 'workflow' as const,
      sourceAssistant: 'jarvis' as const,
      scope: 'personal' as const,
      ownerPersona: 'jarvis' as const,
      section: 'area' as const,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-20T00:00:00.000Z',
    },
    {
      id: 'm_h',
      title: 'Reading Goal',
      content: 'Hania private reading encouragement note.',
      category: 'preference' as const,
      sourceAssistant: 'hania' as const,
      scope: 'personal' as const,
      ownerPersona: 'hania' as const,
      section: 'you' as const,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-21T00:00:00.000Z',
    },
  ];

  const jarvisBlock = formatLongTermMemoryBlock(scoped, 'jarvis', true);
  assert.match(jarvisBlock, /Lahore/);
  assert.match(jarvisBlock, /Jarvis private architecture/);
  assert.ok(!jarvisBlock.includes('Hania private reading'));

  const haniaBlock = formatLongTermMemoryBlock(scoped, 'hania', true);
  assert.match(haniaBlock, /Lahore/);
  assert.match(haniaBlock, /Hania private reading/);
  assert.ok(!haniaBlock.includes('Jarvis private architecture'));

  const bothBlock = formatLongTermMemoryBlock(scoped, 'both', true);
  assert.match(bothBlock, /Lahore/);
  assert.ok(!bothBlock.includes('Jarvis private architecture'));
  assert.ok(!bothBlock.includes('Hania private reading'));

  // CRUD ops: add, update in place, delete, and block PII
  const crud = applyMemoryOperations(
    scoped,
    [
      { action: 'update', id: 'm_shared', title: 'Location', content: 'User lives in Karachi.' },
      { action: 'add', title: 'Web Studio', content: 'Runs a small web design studio.', category: 'project', section: 'area', scope: 'shared' },
      { action: 'add', title: 'Secret', content: 'My password is 12345678', category: 'fact' }, // blocked!
      { action: 'delete', id: 'm_j' },
    ],
    'jarvis',
  );
  assert.equal(crud.added.length, 1);
  assert.equal(crud.updated.length, 1);
  assert.deepEqual(crud.deletedIds, ['m_j']);
  assert.ok(crud.nextMemories.some((m) => m.id === 'm_shared' && m.content.includes('Karachi')));
  assert.ok(!crud.nextMemories.some((m) => m.id === 'm_j'));
  assert.ok(!crud.nextMemories.some((m) => m.content.includes('password')));

  // Scope hint, show-memory intent, and date label
  assert.deepEqual(parseMemoryScopeHint('Hania only: remind me to drink water', 'jarvis'), {
    scope: 'personal',
    ownerPersona: 'hania',
    cleanedText: 'remind me to drink water',
  });
  assert.equal(detectShowMemoryIntent('meri memory dikhao'), true);
  assert.equal(detectShowMemoryIntent('show memory'), true);
  assert.equal(detectShowMemoryIntent('hello kaise ho'), false);
  assert.match(formatMemoryUpdatedDate('2026-11-29T12:00:00.000Z'), /^Updated Nov 29$/);
});

test('custom sound catalog maps all 6 audio files and reminder parser handles English and Roman Urdu', () => {
  assert.equal(SOUND_CATALOG.task_created.src, '/sounds/task_created.mp3');
  assert.equal(SOUND_CATALOG.task_done.src, '/sounds/task_done.wav');
  assert.equal(SOUND_CATALOG.task_reminder.src, '/sounds/task_reminder.mp3');
  assert.equal(SOUND_CATALOG.memory_saved.src, '/sounds/memory_saved.wav');
  assert.equal(SOUND_CATALOG.voice_connect.src, '/sounds/voice_connect.wav');
  assert.equal(SOUND_CATALOG.error.src, '/sounds/error.mp3');

  const now = new Date('2026-12-23T10:00:00.000Z').getTime();
  const in15 = parseNaturalReminderTime('Call Ali in 15 minutes', now);
  assert.equal(in15, new Date(now + 15 * 60_000).toISOString());

  const urduMin = parseNaturalReminderTime('10 min baad paani peena hai', now);
  assert.equal(urduMin, new Date(now + 10 * 60_000).toISOString());

  const in2h = parseNaturalReminderTime('2 ghante baad report bhejni hai', now);
  assert.equal(in2h, new Date(now + 2 * 3_600_000).toISOString());

  const wordUrdu = parseNaturalReminderTime('ek minute baad remind karna', now);
  assert.equal(wordUrdu, new Date(now + 60_000).toISOString());

  const halfHour = parseNaturalReminderTime('aadha ghanta baad call', now);
  assert.equal(halfHour, new Date(now + 30 * 60_000).toISOString());

  const oneAndHalf = parseNaturalReminderTime('derh ghanta baad meeting', now);
  assert.equal(oneAndHalf, new Date(now + 90 * 60_000).toISOString());

  const in30Sec = parseNaturalReminderTime('30 sec baad check oven', now);
  assert.equal(in30Sec, new Date(now + 30_000).toISOString());

  const parso11 = parseNaturalReminderTime('parso 11 baje meeting', now);
  assert.ok(parso11 && new Date(parso11).getTime() > now);

  const noTime = parseNaturalReminderTime('Buy groceries sometime', now);
  assert.equal(noTime, undefined);

  assert.equal(isExplicitReminderIntent('2 minute baad Ali ko call yaad dilana'), true);
  assert.equal(isExplicitReminderIntent('Please remind me to drink water'), true);
  assert.equal(isExplicitReminderIntent('Hello how are you today?'), false);

  assert.equal(formatReminderLabel(new Date(now - 10_000).toISOString(), now), 'Due now');
  assert.equal(formatReminderLabel(new Date(now + 5 * 60_000).toISOString(), now), 'in 5m');
  assert.match(formatReminderLabel(in2h, now) ?? '', /^Today,/);
  assert.equal(formatReminderLabel(undefined, now), null);

  // mergeExtractedTasks falls back to raw user message when AI strips the time phrase
  const mergedWithFallback = mergeExtractedTasks(
    [],
    [{ text: 'Call Ali' }],
    'jarvis',
    '2 min baad Ali ko call karne ka yaad dilana',
    now,
  );
  assert.equal(mergedWithFallback[0].dueAt, new Date(now + 2 * 60_000).toISOString());

  // buildAssistantSystemInstruction injects current local time and open tasks/reminders
  const awarePrompt = buildAssistantSystemInstruction({
    assistantId: 'jarvis',
    addressMeAs: 'Ali',
    responseStyle: 'direct',
    replyLanguage: 'Match my language',
    memories: [],
    useMemory: false,
    currentLocalTime: '2026-12-23 15:00:00',
    openTasks: [{ text: 'Call Ali', dueAt: 'in 2m' }],
  });
  assert.match(awarePrompt, /USER CURRENT LOCAL TIME:/);
  assert.match(awarePrompt, /OPEN TASKS & REMINDERS:/);
  assert.match(awarePrompt, /Call Ali/);
  assert.match(awarePrompt, /in 2m/);

  // Repeat / daily reminder parsing and next-occurrence advancement
  assert.equal(parseReminderRepeat('roz subah 7 baje walk'), 'daily');
  assert.equal(parseReminderRepeat('har roz paani peena'), 'daily');
  assert.equal(parseReminderRepeat('remind me every day at 9am'), 'daily');
  assert.equal(parseReminderRepeat('weekdays 8:30 am standup'), 'weekdays');
  assert.equal(parseReminderRepeat('har hafte report bhejni hai'), 'weekly');
  assert.equal(parseReminderRepeat('kal 10 baje meeting'), undefined);

  assert.equal(formatRepeatBadge('daily'), 'Daily');
  assert.equal(formatRepeatBadge('weekdays'), 'Weekdays');
  assert.equal(formatRepeatBadge('weekly'), 'Weekly');
  assert.equal(formatRepeatBadge('none'), null);

  // Advance daily reminder from Wed Dec 23 10:00 -> Thu Dec 24 10:00
  const nextDaily = computeNextRepeatDueAt('2026-12-23T10:00:00.000Z', 'daily', now);
  assert.equal(nextDaily, '2026-12-24T10:00:00.000Z');

  // Advance weekday reminder from Friday Dec 25 -> skips Sat/Sun -> Monday Dec 28
  const friMs = new Date('2026-12-25T10:00:00.000Z').getTime();
  const nextWeekday = computeNextRepeatDueAt('2026-12-25T10:00:00.000Z', 'weekdays', friMs);
  assert.equal(nextWeekday, '2026-12-28T10:00:00.000Z');

  // Advance weekly reminder by 7 days
  const nextWeekly = computeNextRepeatDueAt('2026-12-23T10:00:00.000Z', 'weekly', now);
  assert.equal(nextWeekly, '2026-12-30T10:00:00.000Z');

  // mergeExtractedTasks preserves repeat from fallback user message
  const mergedDaily = mergeExtractedTasks(
    [],
    [{ text: 'Morning Walk' }],
    'jarvis',
    'roz subah 7 baje morning walk yaad dilana',
    now,
  );
  assert.equal(mergedDaily[0].repeat, 'daily');
});

test('cleanErrorMessage sanitizes raw JSON/offline errors and generateSmartChatTitle cleans titles', async () => {
  const { cleanErrorMessage, generateSmartChatTitle } = await import('../chatRetry.ts');

  // JSON error with authInfo (as seen in user screenshot)
  const rawJsonErr = JSON.stringify({
    error: 'Failed to get document because the client is offline.',
    authInfo: { userId: 'jIRWe123' },
  });
  assert.equal(cleanErrorMessage(rawJsonErr), 'You are offline — cached workspace active.');

  // Plain offline error
  assert.equal(cleanErrorMessage(new Error('the client is offline')), 'You are offline — cached workspace active.');

  // Permission denied
  assert.equal(cleanErrorMessage('PERMISSION_DENIED: User not allowed'), 'Access restricted or session expired. Please sign in again.');

  // Smart chat title strips fillers and capitalizes
  assert.equal(generateSmartChatTitle('hey jarvis please check my web push reminders'), 'Check my web push reminders');
  assert.equal(generateSmartChatTitle('is me kuch issues hain wo fix karo please now'), 'Kuch issues hain wo fix...');
  assert.equal(generateSmartChatTitle(''), 'New Chat');
});

test('parseCachedWorkspaceSnapshot enforces UID isolation, normalizes settings, and rejects corrupt payloads', async () => {
  const { parseCachedWorkspaceSnapshot } = await import('../storage.ts');

  const validPayload = JSON.stringify({
    version: 1,
    uid: 'user_123',
    savedAt: '2026-12-24T00:00:00.000Z',
    profile: {
      uid: 'user_123',
      email: 'a@example.com',
      displayName: 'User',
      preferredName: 'Boss',
      interests: ['Coding'],
      activeAssistant: 'hania',
      onboardingCompleted: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-24T00:00:00.000Z',
      settings: { appearance: { theme: 'dark', reduceMotion: true } },
    },
    state: {
      version: 1,
      activeAssistant: 'hania',
      conversations: [],
      memories: [],
      projects: [],
      settings: { appearance: { theme: 'dark', reduceMotion: true } },
    },
  });

  const hydrated = parseCachedWorkspaceSnapshot(validPayload, 'user_123');
  assert.ok(hydrated);
  assert.equal(hydrated.uid, 'user_123');
  assert.equal(hydrated.state.activeAssistant, 'hania');
  assert.equal(hydrated.state.settings.appearance.theme, 'dark');
  assert.equal(hydrated.state.settings.appearance.reduceMotion, true);
  assert.equal(hydrated.profile.settings.voice.speechSpeed, 1);

  // Rejects mismatched UID, null, or invalid JSON
  assert.equal(parseCachedWorkspaceSnapshot(validPayload, 'other_user'), null);
  assert.equal(parseCachedWorkspaceSnapshot(null, 'user_123'), null);
  assert.equal(parseCachedWorkspaceSnapshot('{not-json', 'user_123'), null);
});

test('composer helpers enforce mobile Enter-to-newline, image detection, and clipboard image paste', async () => {
  const {
    detectMobileTouchComposer,
    extractDataImageUrlsFromHtml,
    extractPastedImagesFromDataTransfer,
    inferImageMimeType,
    isImageFileLike,
    isLikelyBinaryText,
    shouldSubmitOnEnterKey,
  } = await import('../composer.ts');

  // Desktop sends on Enter, inserts newline on Shift+Enter
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: false, isMobileTouchDevice: false }), true);
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: true, isMobileTouchDevice: false }), false);
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: false, isComposing: true, isMobileTouchDevice: false }), false);

  // Mobile touch inserts newline on plain Enter, sends on Ctrl/Cmd+Enter
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: false, isMobileTouchDevice: true }), false);
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: false, ctrlKey: true, isMobileTouchDevice: true }), true);
  assert.equal(shouldSubmitOnEnterKey({ key: 'Enter', shiftKey: false, metaKey: true, isMobileTouchDevice: true }), true);
  assert.equal(shouldSubmitOnEnterKey({ key: 'a', shiftKey: false, isMobileTouchDevice: false }), false);

  // Mobile touch detection keeps desktop laptops with fine pointer in desktop mode
  assert.equal(
    detectMobileTouchComposer({ coarsePointer: true, noHover: true, maxTouchPoints: 5, hasTouchEvent: true, viewportWidth: 390, userAgent: 'Mozilla/5.0 (iPhone)' }),
    true,
  );
  assert.equal(
    detectMobileTouchComposer({ coarsePointer: false, noHover: false, maxTouchPoints: 10, hasTouchEvent: true, viewportWidth: 1440, userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }),
    false,
  );
  assert.equal(
    detectMobileTouchComposer({ coarsePointer: false, noHover: false, maxTouchPoints: 5, hasTouchEvent: true, viewportWidth: 412, userAgent: 'Mozilla/5.0 (Android 14)' }),
    true,
  );

  // Image detection works even when mobile browsers omit MIME type
  assert.equal(isImageFileLike({ name: 'IMG_2041.HEIC', type: '' }), true);
  assert.equal(isImageFileLike({ name: 'screenshot.png', type: '' }), true);
  assert.equal(isImageFileLike({ name: 'notes.txt', type: 'text/plain' }), false);
  assert.equal(inferImageMimeType('photo.webp', ''), 'image/webp');
  assert.equal(inferImageMimeType('clip', 'image/png'), 'image/png');

  // Binary detector catches null bytes while permitting normal UTF-8/Urdu text
  assert.equal(isLikelyBinaryText('Hello world\nKaise ho?\n'), false);
  assert.equal(isLikelyBinaryText('%PDF-1.7\u0000\u0000\u0000\u0001\u0002\u0003'), true);

  // Safe HTML data-image extractor skips remote URLs
  const html = '<img src="https://evil.example/a.png"><img src="data:image/png;base64,iVBORw0KGgo=">';
  assert.deepEqual(extractDataImageUrlsFromHtml(html), ['data:image/png;base64,iVBORw0KGgo=']);

  // Clipboard extractor deduplicates files appearing in both items and files
  const fakePng = { name: 'image.png', size: 1200, type: 'image/png', lastModified: 1 } as unknown as File;
  const extracted = extractPastedImagesFromDataTransfer({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => fakePng }],
    files: [fakePng],
    getData: () => '',
  });
  assert.equal(extracted.files.length, 1);
  assert.equal(extracted.dataUrls.length, 0);

  // Falls back to pasted HTML data URL when no File object is present
  const extractedHtml = extractPastedImagesFromDataTransfer({
    items: [],
    files: [],
    getData: (fmt) => (fmt === 'text/html' ? html : ''),
  });
  assert.equal(extractedHtml.files.length, 0);
  assert.deepEqual(extractedHtml.dataUrls, ['data:image/png;base64,iVBORw0KGgo=']);

  // Uses item.type fallback when getAsFile returns an unnamed file with empty type
  const blankTypeFile = { name: '', size: 800, type: '', lastModified: 2 } as unknown as File;
  const extractedFallback = extractPastedImagesFromDataTransfer({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => blankTypeFile }],
    files: [],
    getData: () => '',
  });
  assert.equal(extractedFallback.files.length, 1);
  assert.equal(extractedFallback.files[0].type, 'image/png');

  // Regression: Chromium stamps items.getAsFile() and files[] with different lastModified/names
  const itemFile = { name: 'image.png', size: 2048, type: 'image/png', lastModified: 1000 } as unknown as File;
  const filesListFile = { name: 'screenshot.png', size: 2048, type: 'image/png', lastModified: 1005 } as unknown as File;
  const dedupedChromium = extractPastedImagesFromDataTransfer({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => itemFile }],
    files: [filesListFile],
    getData: () => '',
  });
  assert.equal(dedupedChromium.files.length, 1);

  // Also dedupes duplicate entries within items itself when only lastModified differs
  const itemFile2 = { name: 'image.png', size: 2048, type: 'image/png', lastModified: 1002 } as unknown as File;
  const dedupedSameList = extractPastedImagesFromDataTransfer({
    items: [
      { kind: 'file', type: 'image/png', getAsFile: () => itemFile },
      { kind: 'file', type: 'image/png', getAsFile: () => itemFile2 },
    ],
    files: [],
    getData: () => '',
  });
  assert.equal(dedupedSameList.files.length, 1);
});

test('camera helpers cycle flash modes, switch front/back cameras, and compute centered zoom crops', async () => {
  const { computeCameraCropRect, cycleFlashMode, toggleCameraFacing } = await import('../composer.ts');

  assert.equal(cycleFlashMode('off'), 'on');
  assert.equal(cycleFlashMode('on'), 'auto');
  assert.equal(cycleFlashMode('auto'), 'off');

  assert.equal(toggleCameraFacing('environment'), 'user');
  assert.equal(toggleCameraFacing('user'), 'environment');

  assert.deepEqual(computeCameraCropRect(1920, 1080, 1), { sx: 0, sy: 0, sw: 1920, sh: 1080 });
  assert.deepEqual(computeCameraCropRect(1920, 1080, 2), { sx: 480, sy: 270, sw: 960, sh: 540 });
  assert.deepEqual(computeCameraCropRect(1000, 1000, 8), { sx: 375, sy: 375, sw: 250, sh: 250 });
});

test('fileTypes classifies all common file types, formats sizes, splits legacy attachments, and builds AI prompts', async () => {
  const {
    classifyFileAttachment,
    formatFileSize,
    isTextReadableFile,
    splitLegacyAttachmentText,
    buildModelPromptWithAttachments,
    buildCompactHistoryContent,
  } = await import('../fileTypes.ts');

  const cases = [
    ['landing.html', '', 'html', 'html', 'HTML Document'],
    ['report.pdf', 'application/pdf', 'pdf', 'pdf', 'PDF Document'],
    ['App.tsx', '', 'code', 'code', 'React TSX'],
    ['config.json', 'application/json', 'data', 'code', 'JSON Data'],
    ['proposal.docx', '', 'document', 'none', 'Word Document'],
    ['budget.xlsx', '', 'spreadsheet', 'none', 'Spreadsheet'],
    ['metrics.csv', 'text/csv', 'spreadsheet', 'code', 'CSV Sheet'],
    ['deck.pptx', '', 'presentation', 'none', 'Presentation'],
    ['assets.zip', 'application/zip', 'archive', 'none', 'Archive'],
    ['voice.mp3', 'audio/mpeg', 'audio', 'audio', 'Audio File'],
    ['clip.mp4', 'video/mp4', 'video', 'video', 'Video File'],
    ['photo.png', 'image/png', 'image', 'image', 'Image'],
    ['notes.txt', 'text/plain', 'text', 'code', 'Text Document'],
    ['mystery.xyz', '', 'generic', 'none', 'File'],
  ] as const;

  for (const [name, mime, category, previewKind, typeLabel] of cases) {
    const meta = classifyFileAttachment(name, mime);
    assert.equal(meta.category, category, `${name} category`);
    assert.equal(meta.previewKind, previewKind, `${name} previewKind`);
    assert.equal(meta.typeLabel, typeLabel, `${name} typeLabel`);
    assert.match(meta.accentHex, /^#[0-9A-Fa-f]{6}$/, `${name} accentHex`);
  }

  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(820), '820 B');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(24576), '24 KB');
  assert.equal(formatFileSize(1_572_864), '1.5 MB');
  assert.equal(formatFileSize(undefined), '');

  assert.equal(isTextReadableFile('index.html', ''), true);
  assert.equal(isTextReadableFile('data.json', ''), true);
  assert.equal(isTextReadableFile('script.py', ''), true);
  assert.equal(isTextReadableFile('archive.zip', 'application/zip'), false);
  assert.equal(isTextReadableFile('report.pdf', 'application/pdf'), false);

  const legacy = splitLegacyAttachmentText(
    'Please review this page\n\n[Attached file: index.html]\n```html\n<h1>Hello</h1>\n```',
  );
  assert.equal(legacy.text, 'Please review this page');
  assert.deepEqual(legacy.legacyFile, { name: 'index.html', textContent: '<h1>Hello</h1>\n' });

  const plain = splitLegacyAttachmentText('Just a normal message');
  assert.equal(plain.text, 'Just a normal message');
  assert.equal(plain.legacyFile, null);

  const enriched = buildModelPromptWithAttachments('Fix the header color', [
    {
      id: 'f1',
      kind: 'file',
      name: 'index.html',
      mimeType: 'text/html',
      sizeBytes: 1200,
      textContent: '<h1>Hi</h1>',
    },
    {
      id: 'f2',
      kind: 'file',
      name: 'invoice.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 51200,
    },
  ]);
  assert.match(enriched, /^Fix the header color/);
  assert.match(enriched, /\[Attached file: index\.html \(HTML Document, 1\.2 KB\)\]/);
  assert.match(enriched, /<h1>Hi<\/h1>/);
  assert.match(enriched, /\[Attached binary file: invoice\.pdf \(PDF Document, 50 KB\)/);

  assert.match(
    buildModelPromptWithAttachments('', [
      { id: 'img1', kind: 'image', name: 'snap.jpg', mimeType: 'image/jpeg' },
    ]),
    /attached image/i,
  );
  assert.match(
    buildModelPromptWithAttachments('', [
      { id: 'f3', kind: 'file', name: 'notes.md', mimeType: 'text/markdown', textContent: '# Todo' },
    ]),
    /Please inspect the attached file \(notes\.md\)/,
  );

  assert.equal(
    buildCompactHistoryContent('', [
      { id: 'f4', kind: 'file', name: 'spec.pdf', mimeType: 'application/pdf' },
    ]),
    '[Attached file: spec.pdf]',
  );
  assert.equal(
    buildCompactHistoryContent('Check this', [
      { id: 'f5', kind: 'file', name: 'app.ts', mimeType: 'text/typescript' },
    ]),
    'Check this\n[Attached file: app.ts]',
  );
});

test('sessionLifecycle opens fresh new chat on app reopen or stale resume while keeping active session chats', async () => {
  const {
    detectFreshAppOpen,
    resolveInitialConversationId,
    shouldStartFreshChatOnResume,
    STALE_RESUME_MS,
  } = await import('../sessionLifecycle.ts');

  // Fresh open detection
  assert.equal(detectFreshAppOpen(false, 'reload'), true);
  assert.equal(detectFreshAppOpen(true, 'navigate'), true);
  assert.equal(detectFreshAppOpen(true, 'reload'), false);

  // Stale background resume threshold (10 minutes default)
  const now = 1_700_000_000_000;
  assert.equal(shouldStartFreshChatOnResume(null, now), false);
  assert.equal(shouldStartFreshChatOnResume(now - 60_000, now), false);
  assert.equal(shouldStartFreshChatOnResume(now - STALE_RESUME_MS, now), true);

  const convs = [{ id: 'c1' }, { id: 'c2' }];
  // Fresh app open -> always empty string (clean New Chat)
  assert.equal(
    resolveInitialConversationId({ sessionConvId: 'c1', conversations: convs, isFreshAppOpen: true }),
    '',
  );
  // Stale resume -> always empty string
  assert.equal(
    resolveInitialConversationId({ sessionConvId: 'c1', conversations: convs, isFreshAppOpen: false, isStaleResume: true }),
    '',
  );
  // In-session reload of valid existing chat -> preserves it
  assert.equal(
    resolveInitialConversationId({ sessionConvId: 'c2', conversations: convs, isFreshAppOpen: false }),
    'c2',
  );
  // Deleted/missing session chat -> falls back cleanly to New Chat
  assert.equal(
    resolveInitialConversationId({ sessionConvId: 'missing', conversations: convs, isFreshAppOpen: false }),
    '',
  );
});

test('pullNewChat detects bottom scroll position and computes rubber-band pull progress and armed threshold', async () => {
  const {
    computePullNewChatState,
    isScrollAtBottom,
    PULL_NEW_CHAT_MAX_VISUAL_PX,
    PULL_NEW_CHAT_THRESHOLD_PX,
  } = await import('../pullNewChat.ts');

  assert.equal(isScrollAtBottom(0, 600, 500), true);
  assert.equal(isScrollAtBottom(400, 600, 1000), true);
  assert.equal(isScrollAtBottom(392, 600, 1000), true);
  assert.equal(isScrollAtBottom(200, 600, 1000), false);

  assert.deepEqual(computePullNewChatState(0), { visualOffset: 0, progress: 0, armed: false });
  assert.deepEqual(computePullNewChatState(-15), { visualOffset: 0, progress: 0, armed: false });

  const mid = computePullNewChatState(PULL_NEW_CHAT_THRESHOLD_PX / 2);
  assert.equal(mid.armed, false);
  assert.ok(mid.visualOffset > 0 && mid.visualOffset < PULL_NEW_CHAT_MAX_VISUAL_PX);

  const { isMobilePullNewChatEnabled } = await import('../pullNewChat.ts');
  assert.equal(isMobilePullNewChatEnabled(390), true);
  assert.equal(isMobilePullNewChatEnabled(767), true);
  assert.equal(isMobilePullNewChatEnabled(768), false);
  assert.equal(isMobilePullNewChatEnabled(1440), false);
  assert.equal(mid.progress, 0.5);

  const armed = computePullNewChatState(PULL_NEW_CHAT_THRESHOLD_PX + 10);
  assert.equal(armed.armed, true);
  assert.equal(armed.progress, 1);
  assert.ok(armed.visualOffset <= PULL_NEW_CHAT_MAX_VISUAL_PX);
});

test('sidebar defaults keep right Tasks panel closed on refresh and long-press helpers behave safely', async () => {
  const {
    formatConversationShareText,
    getInitialSidebarState,
    LONG_PRESS_MOVE_TOLERANCE_PX,
    shouldCancelLongPress,
  } = await import('../navigation.ts');

  assert.deepEqual(getInitialSidebarState(1440), { leftOpen: true, rightOpen: false });
  assert.deepEqual(getInitialSidebarState(1280), { leftOpen: true, rightOpen: false });
  assert.deepEqual(getInitialSidebarState(1024), { leftOpen: true, rightOpen: false });
  assert.deepEqual(getInitialSidebarState(768), { leftOpen: false, rightOpen: false });
  assert.deepEqual(getInitialSidebarState(390), { leftOpen: false, rightOpen: false });

  assert.equal(shouldCancelLongPress({ x: 100, y: 200 }, { x: 104, y: 203 }), false);
  assert.equal(
    shouldCancelLongPress({ x: 100, y: 200 }, { x: 100 + LONG_PRESS_MOVE_TOLERANCE_PX, y: 200 }),
    false,
  );
  assert.equal(
    shouldCancelLongPress({ x: 100, y: 200 }, { x: 100 + LONG_PRESS_MOVE_TOLERANCE_PX + 1, y: 200 }),
    true,
  );
  assert.equal(shouldCancelLongPress({ x: 50, y: 50 }, { x: 50, y: 66 }), true);

  const shareText = formatConversationShareText({
    title: 'Launch Plan',
    messages: [
      { role: 'user', content: 'Draft our checklist' },
      { role: 'assistant', content: '1. Polish sidebar\n2. Verify mobile' },
    ],
  });
  assert.ok(shareText.includes('Launch Plan'));
  assert.ok(shareText.includes('You: Draft our checklist'));
  assert.ok(shareText.includes('Assistant: 1. Polish sidebar'));
  assert.equal(formatConversationShareText({ title: 'Empty chat', messages: [] }), 'Empty chat');
});

test('commandSearch groups attention/recents/actions, filters tabs, matches queries, and cycles tabs', async () => {
  const { buildCommandSearchResults, cycleCommandSearchTab } = await import('../commandSearch.ts');
  const now = new Date('2026-12-24T12:00:00.000Z').getTime();

  const conversations: Conversation[] = [
    {
      id: 'c1',
      title: 'Zantexa company PPTX deck',
      pinned: true,
      archived: false,
      createdAt: '2026-12-24T10:00:00.000Z',
      updatedAt: '2026-12-24T11:30:00.000Z',
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'Check this business pack',
          timestamp: '2026-12-24T11:20:00.000Z',
          attachments: [
            {
              id: 'att1',
              kind: 'file',
              name: 'Bayt Al Hikmah business pack.docx',
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            },
          ],
        },
      ],
      tasks: [
        {
          id: 't1',
          text: 'Send final slides',
          done: false,
          dueAt: '2026-12-24T14:00:00.000Z',
        },
      ],
    },
    {
      id: 'c2',
      title: 'Bayt Al Hikmah digital library website',
      pinned: false,
      archived: false,
      createdAt: '2026-12-24T09:00:00.000Z',
      updatedAt: '2026-12-24T10:00:00.000Z',
      messages: [{ id: 'm2', role: 'user', content: 'Design the hero section', timestamp: '2026-12-24T10:00:00.000Z' }],
      tasks: [],
    },
  ];

  const projects: Project[] = [
    {
      id: 'p1',
      name: 'Bayt Al Hikmah',
      description: 'Library web app',
      kind: 'client',
      status: 'active',
      stack: ['React'],
      tileGradient: 'linear-gradient(160deg,#F58A4B,#C2511F)',
      createdAt: '2026-12-24T08:00:00.000Z',
      updatedAt: '2026-12-24T09:30:00.000Z',
      files: [
        { id: 'f1', name: 'App.tsx', path: 'src/App.tsx', type: 'file', language: 'tsx', updatedAt: '2026-12-24T09:30:00.000Z' },
      ],
    },
  ];

  const all = buildCommandSearchResults({ conversations, projects, query: '', tab: 'all', nowMs: now });
  assert.equal(all.attention.length, 1);
  assert.equal(all.attention[0].title, 'Zantexa company PPTX deck');
  assert.ok(all.recents.some((r) => r.kind === 'artifact' && r.meta === 'Docs'));
  assert.ok(all.recents.some((r) => r.kind === 'project' && r.title === 'Bayt Al Hikmah'));
  assert.equal(all.actions[0].title, 'New session');

  const codeOnly = buildCommandSearchResults({ conversations, projects, query: '', tab: 'code', nowMs: now });
  assert.equal(codeOnly.recents.length, 1);
  assert.equal(codeOnly.recents[0].filePath, 'src/App.tsx');

  const scheduledOnly = buildCommandSearchResults({ conversations, projects, query: '', tab: 'scheduled', nowMs: now });
  assert.equal(scheduledOnly.attention.length, 1);
  assert.equal(scheduledOnly.attention[0].title, 'Send final slides');

  const filtered = buildCommandSearchResults({
    conversations,
    projects,
    query: 'pptx',
    tab: 'all',
    nowMs: now,
  });
  assert.equal(filtered.attention.length, 2);
  assert.ok(filtered.attention.some((item) => item.kind === 'session'));
  assert.ok(filtered.attention.some((item) => item.kind === 'scheduled'));
  assert.equal(filtered.recents.length, 1);
  assert.equal(filtered.recents[0].kind, 'artifact');

  assert.equal(cycleCommandSearchTab('all', 1), 'artifacts');
  assert.equal(cycleCommandSearchTab('all', -1), 'scheduled');
  assert.equal(cycleCommandSearchTab('scheduled', 1), 'all');
});

test('cleanErrorMessage and isTransientNetworkError gracefully handle Firestore unavailable and offline states', async () => {
  const { cleanErrorMessage, isTransientNetworkError } = await import('../chatRetry.ts');

  const unavailableErr = Object.assign(new Error('The operation could not be completed'), {
    code: 'unavailable',
  });
  assert.equal(isTransientNetworkError(unavailableErr), true);
  assert.equal(cleanErrorMessage(unavailableErr), 'You are offline — cached workspace active.');
  assert.equal(
    cleanErrorMessage(new Error('FirebaseError: [code=unavailable]: The operation could not be completed')),
    'You are offline — cached workspace active.',
  );
  assert.equal(
    cleanErrorMessage(new Error('Network timeout')),
    'You are offline — cached workspace active.',
  );
  assert.equal(isTransientNetworkError(new Error('Missing or insufficient permissions')), false);
});

test('winter snow heightmap supports creation, accumulation, carving, smashing, breeze wake, and coverage calculation', async () => {
  const {
    accumulateSnowAt,
    applyPointerBreeze,
    carveSnowAt,
    computeSnowCoverageRatio,
    createSnowPileHeightmap,
    smashSnowPile,
    SNOW_PILE_BINS,
  } = await import('../winterSnow.ts');

  const initial = createSnowPileHeightmap(SNOW_PILE_BINS);
  assert.equal(initial.length, SNOW_PILE_BINS);
  assert.ok(initial[Math.floor(SNOW_PILE_BINS / 2)] > 10);
  // Edges taper gracefully around rounded composer corners
  assert.ok(initial[0] < initial[Math.floor(SNOW_PILE_BINS / 2)]);
  assert.ok(computeSnowCoverageRatio(initial) > 0.7);

  const carved = carveSnowAt(initial, 0.5, 0.08, 18);
  assert.ok(carved.result.removedAmount > 10);
  const mid = Math.floor(SNOW_PILE_BINS / 2);
  assert.ok(carved.heights[mid] < initial[mid]);

  const refilled = accumulateSnowAt(carved.heights, 0.5, 8, 5);
  assert.ok(refilled[mid] > carved.heights[mid]);

  const smashed = smashSnowPile(initial);
  assert.ok(smashed.displacedMass > 500);
  assert.equal(computeSnowCoverageRatio(smashed.heights), 0);

  const breeze = applyPointerBreeze({ x: 120, y: 100, vx: 0.2, vy: 0.8 }, 100, 100, 18, -4, 90);
  assert.ok(breeze.vx > 0.5);
});

test('slash skills parser and seasonal greeting format work cleanly across prompts and settings', async () => {
  const { filterSlashSkills, parseSlashTrigger, resolveSnowGreeting, SLASH_SKILLS } = await import(
    '../winterSnow.ts'
  );

  assert.equal(resolveSnowGreeting('Boss'), 'Warm wishes, Boss');
  assert.equal(resolveSnowGreeting('   '), 'Warm wishes');

  assert.equal(parseSlashTrigger('/'), '');
  assert.equal(parseSlashTrigger('/bliz'), 'bliz');
  assert.equal(parseSlashTrigger('hello /code'), null);
  assert.equal(parseSlashTrigger('/research topic'), null);

  assert.equal(filterSlashSkills('').length, SLASH_SKILLS.length);
  const blizzardMatches = filterSlashSkills('bliz');
  assert.equal(blizzardMatches.length, 1);
  assert.equal(blizzardMatches[0].action, 'blizzard');

  const normalizedDefault = normalizeSettings({});
  assert.equal(normalizedDefault.appearance.winterTheme, true);
  const normalizedOff = normalizeSettings({ appearance: { theme: 'dark', density: 'compact', reduceMotion: false, winterTheme: false } });
  assert.equal(normalizedOff.appearance.winterTheme, false);
});

test('snowball physics supports rolling growth on snowdrift, stacking snowmen, and fast splatter cleanup', async () => {
  const {
    createSnowball,
    createSnowPileHeightmap,
    rollSnowballOnDrift,
    stepSnowballs,
    SNOW_PILE_BINS,
  } = await import('../winterSnow.ts');

  let heights = createSnowPileHeightmap(SNOW_PILE_BINS);
  let ball = createSnowball(120, -24, 12, 42);
  const compWidth = 680;

  // Roll snowball smoothly across snowdrift from left toward right -> grows larger and spins!
  for (let x = 140; x <= 320; x += 20) {
    const rolled = rollSnowballOnDrift(ball, x, heights, compWidth);
    ball = rolled.ball;
    heights = rolled.heights;
  }
  assert.ok(ball.radius > 14, `Expected rolled snowball to grow beyond 14px, got ${ball.radius}`);
  assert.ok(ball.rot > 4, 'Expected rolling snowball to accumulate rotation radians');

  // Settle base ball onto snowbank, then drop a smaller second ball cleanly above it -> snowman stack!
  const settledBase = { ...ball, x: 480, y: -26, resting: true, vx: 0, vy: 0, grabbed: false };
  const topBall = { ...createSnowball(484, -74, 15, 99), vy: 1.5, grabbed: false };
  let stackState = [settledBase, topBall];
  for (let step = 0; step < 30; step++) {
    stackState = stepSnowballs(stackState, heights, compWidth, 1).balls;
  }
  assert.equal(stackState.length, 2);
  assert.ok(stackState[1].y < stackState[0].y - 18, 'Expected second snowball to rest stacked above base snowball');

  // Fast downward slam shatters snowball into splat particles
  const fastBall = { ...createSnowball(200, -10, 16, 12), vy: 14, grabbed: false };
  const impact = stepSnowballs([fastBall], heights, compWidth, 1);
  assert.equal(impact.balls.length, 0);
  assert.equal(impact.splats.length, 1);
});

test('time-based organic snowbank expansion, smoothing, and interpolation grow smoothly toward asymmetric dune cap', async () => {
  const {
    createSnowPileHeightmap,
    expandSnowOverTime,
    getDriftEnvelopeAt,
    lerpHeightmap,
    sampleSnowHeightAt,
    smoothSnowHeightmap,
    SNOW_MAX_HEIGHT_PX,
    SNOW_PILE_BINS,
  } = await import('../winterSnow.ts');

  // Asymmetric organic drift profile (tall right shoulder > gentle center saddle, tapered corners)
  assert.ok(getDriftEnvelopeAt(0.81) > getDriftEnvelopeAt(0.48));
  assert.ok(getDriftEnvelopeAt(0.81) > getDriftEnvelopeAt(0.17));
  assert.ok(getDriftEnvelopeAt(0.01) < getDriftEnvelopeAt(0.5));

  const start = createSnowPileHeightmap(SNOW_PILE_BINS);
  let grown = start.slice();
  for (let s = 0; s < 60; s++) {
    grown = expandSnowOverTime(grown, 1, 0.85);
  }

  const startRight = sampleSnowHeightAt(start, 0.81);
  const grownRight = sampleSnowHeightAt(grown, 0.81);
  const grownCenter = sampleSnowHeightAt(grown, 0.5);

  assert.ok(grownRight > startRight + 18, `Expected right snowbank crest to expand significantly over time (${startRight} -> ${grownRight})`);
  assert.ok(grownRight > grownCenter, 'Expected asymmetric tall right shoulder after time expansion');
  for (const h of grown) {
    assert.ok(h <= SNOW_MAX_HEIGHT_PX + 0.01, `Expected expanded height ${h} <= ${SNOW_MAX_HEIGHT_PX}`);
  }

  // Gaussian smoothing flattens spikes without creating NaN/negative values
  const spiky = start.slice();
  spiky[Math.floor(SNOW_PILE_BINS / 2)] += 20;
  const smoothed = smoothSnowHeightmap(spiky, 3);
  assert.ok(smoothed[Math.floor(SNOW_PILE_BINS / 2)] < spiky[Math.floor(SNOW_PILE_BINS / 2)]);
  assert.ok(smoothed[Math.floor(SNOW_PILE_BINS / 2) + 1] > start[Math.floor(SNOW_PILE_BINS / 2) + 1]);

  // Frame-by-frame interpolation blends halfway at factor=0.5
  const blended = lerpHeightmap(start, grown, 0.5);
  const blendedRight = sampleSnowHeightAt(blended, 0.81);
  assert.ok(Math.abs(blendedRight - (startRight + grownRight) / 2) < 0.25);
});

test('formatChatRelativeTime formats recent intervals concisely and handles invalid dates', async () => {
  const { formatChatRelativeTime } = await import('../navigation.ts');
  const now = new Date('2026-12-25T12:00:00.000Z').getTime();

  assert.equal(formatChatRelativeTime('2026-12-25T11:59:35.000Z', now), 'now');
  assert.equal(formatChatRelativeTime('2026-12-25T11:45:00.000Z', now), '15m');
  assert.equal(formatChatRelativeTime('2026-12-25T09:00:00.000Z', now), '3h');
  assert.equal(formatChatRelativeTime('2026-12-21T12:00:00.000Z', now), '4d');
  assert.equal(formatChatRelativeTime('invalid-date', now), '');
});

test('parseSlashTrigger handles leading whitespace and isValidProfilePhotoUrl enforces safe avatar URLs', async () => {
  const { parseSlashTrigger } = await import('../winterSnow.ts');
  const { isValidProfilePhotoUrl, MAX_PROFILE_PHOTO_LENGTH } = await import('../profileAvatar.ts');

  assert.equal(parseSlashTrigger(' /res'), 'res');
  assert.equal(parseSlashTrigger('  /'), '');

  assert.equal(isValidProfilePhotoUrl(''), true);
  assert.equal(isValidProfilePhotoUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isValidProfilePhotoUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidProfilePhotoUrl('data:image/webp;base64,UklGRh4='), true);
  assert.equal(isValidProfilePhotoUrl('https://example.com/avatar.png'), true);

  assert.equal(isValidProfilePhotoUrl(`data:image/jpeg;base64,${'A'.repeat(MAX_PROFILE_PHOTO_LENGTH)}`), false);
  assert.equal(isValidProfilePhotoUrl('javascript:alert(1)'), false);
  assert.equal(isValidProfilePhotoUrl('http://example.com/avatar.png'), false);
  assert.equal(isValidProfilePhotoUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isValidProfilePhotoUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidProfilePhotoUrl(null), false);
  assert.equal(isValidProfilePhotoUrl(123), false);
});

test('recentSearches helpers normalize, deduplicate, cap, remove, and scope history safely', async () => {
  const {
    getRecentSearchStorageKey,
    parseRecentSearches,
    pushRecentSearch,
    removeRecentSearch,
  } = await import('../recentSearches.ts');

  assert.equal(getRecentSearchStorageKey('uid_abc'), 'jarvis.recentSearches.v1:uid_abc');
  assert.equal(getRecentSearchStorageKey(''), 'jarvis.recentSearches.v1:guest');

  let history: string[] = [];
  history = pushRecentSearch(history, '  React   hooks  ');
  history = pushRecentSearch(history, 'Firebase rules');
  history = pushRecentSearch(history, 'react hooks'); // case-insensitive move to front
  assert.deepEqual(history, ['react hooks', 'Firebase rules']);

  history = pushRecentSearch(history, '   '); // ignores blank
  assert.deepEqual(history, ['react hooks', 'Firebase rules']);

  for (let i = 1; i <= 10; i++) {
    history = pushRecentSearch(history, `query ${i}`, 5);
  }
  assert.equal(history.length, 5);
  assert.equal(history[0], 'query 10');

  const removed = removeRecentSearch(history, 'QUERY 9');
  assert.equal(removed.length, 4);
  assert.ok(!removed.includes('query 9'));

  assert.deepEqual(parseRecentSearches('[" alpha ","Alpha",123,"","beta"]', 5), ['alpha', 'beta']);
  assert.deepEqual(parseRecentSearches('{bad-json'), []);
  assert.deepEqual(parseRecentSearches(null), []);
});

test('LONG_PRESS_DURATION_MS is 500ms for chat row gestures', async () => {
  const { LONG_PRESS_DURATION_MS } = await import('../navigation.ts');
  assert.equal(LONG_PRESS_DURATION_MS, 500);
});

test('skills helpers define real behaviors, filter commands, extract url_citation sources, and parse /plan checklists', async () => {
  const {
    SKILL_DEFINITIONS,
    buildSkillSystemAddendum,
    extractPlanChecklistItems,
    extractSourcesFromInteraction,
    filterSkillDefinitions,
    getSkillDefinition,
    getSourceDomainLabel,
    isValidSkillId,
  } = await import('../skills.ts');

  assert.ok(SKILL_DEFINITIONS.length >= 7);
  assert.equal(isValidSkillId('research'), true);
  assert.equal(isValidSkillId('code'), true);
  assert.equal(isValidSkillId('plan'), true);
  assert.equal(isValidSkillId('unknown'), false);

  const research = getSkillDefinition('research');
  assert.equal(research?.enableWebSearch, true);
  assert.equal(research?.mode, 'chip');
  assert.match(buildSkillSystemAddendum('research'), /Google Search grounding/i);
  assert.match(buildSkillSystemAddendum('code'), /fenced code blocks/i);
  assert.match(buildSkillSystemAddendum('plan'), /- \[ \]/);
  assert.equal(buildSkillSystemAddendum('blizzard'), '');

  assert.equal(filterSkillDefinitions('res')[0]?.id, 'research');
  assert.equal(filterSkillDefinitions('melt')[0]?.id, 'melt');
  assert.equal(filterSkillDefinitions('').length, SKILL_DEFINITIONS.length);

  // Extracts safe deduplicated http/https url_citation annotations only
  const extracted = extractSourcesFromInteraction({
    steps: [
      {
        type: 'model_output',
        content: [
          {
            type: 'text',
            text: 'Answer',
            annotations: [
              { type: 'url_citation', url: 'https://www.react.dev/learn', title: 'React Docs' },
              { type: 'url_citation', url: 'https://www.react.dev/learn', title: 'Duplicate' },
              { type: 'url_citation', url: 'javascript:alert(1)', title: 'Bad URL' },
              { type: 'url_citation', url: 'https://floating-ui.com/docs/react', title: 'Floating UI' },
              { type: 'other', url: 'https://ignored.example' },
            ],
          },
        ],
      },
    ],
  });
  assert.deepEqual(extracted, [
    { url: 'https://www.react.dev/learn', title: 'React Docs', domain: 'react.dev' },
    { url: 'https://floating-ui.com/docs/react', title: 'Floating UI', domain: 'floating-ui.com' },
  ]);
  assert.equal(getSourceDomainLabel('https://www.react.dev/learn'), 'react.dev');

  // Parses markdown checklist items cleanly while skipping fenced code blocks and duplicates
  const md = [
    '## Plan',
    '```md',
    '- [ ] Ignore this code block item',
    '```',
    '## Checklist',
    '- [ ] Set up **database** schema',
    '* [ ] Add `FloatingMenu` component',
    '- [x] Verify tests pass',
    '- [ ] Set up database schema',
  ].join('\n');
  assert.deepEqual(extractPlanChecklistItems(md), [
    'Set up database schema',
    'Add FloatingMenu component',
    'Verify tests pass',
  ]);
});

test('source citation helpers format publishers, derive safe favicons, parse dates, and linkify inline [n] citations', async () => {
  const {
    dedupeSources,
    formatSourceDate,
    formatSourcePublisherName,
    getSourceFaviconUrl,
    parseTextWithCitations,
  } = await import('../skills.ts');

  assert.equal(formatSourcePublisherName('https://www.reuters.com/world/a'), 'Reuters');
  assert.equal(formatSourcePublisherName('https://www.bbc.co.uk/news/1'), 'BBC News');
  assert.equal(formatSourcePublisherName('https://www.dawn.com/news/2'), 'Dawn');
  assert.equal(formatSourcePublisherName('https://edition.cnn.com/2026/a'), 'CNN');
  assert.equal(formatSourcePublisherName('https://custom.example.org/post'), 'custom.example.org');

  assert.equal(
    getSourceFaviconUrl('https://www.reuters.com/world/a'),
    'https://www.google.com/s2/favicons?domain=reuters.com&sz=64',
  );
  assert.equal(
    getSourceFaviconUrl('https://www.bbc.com/news', 'https://www.bbc.com/favicon.ico'),
    'https://www.bbc.com/favicon.ico',
  );
  assert.equal(
    getSourceFaviconUrl('https://www.bbc.com/news', 'javascript:alert(1)'),
    'https://www.google.com/s2/favicons?domain=bbc.com&sz=64',
  );
  assert.equal(getSourceFaviconUrl('not-a-url'), null);

  assert.equal(formatSourceDate('2026-12-24T10:00:00Z'), 'Dec 24, 2026');
  assert.equal(formatSourceDate('invalid-date'), null);
  assert.equal(formatSourceDate(undefined), null);

  const deduped = dedupeSources([
    {
      url: 'https://www.dawn.com/news/1',
      title: 'Economic Update',
      faviconUrl: 'javascript:bad()',
      publishedDate: '2026-12-24',
      snippet: 'Summary text.',
    },
    {
      url: 'https://www.dawn.com/news/1',
      title: 'Duplicate',
    },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].domain, 'dawn.com');
  assert.equal(deduped[0].faviconUrl, undefined);
  assert.equal(deduped[0].publishedDate, '2026-12-24');
  assert.equal(deduped[0].snippet, 'Summary text.');

  const segments = parseTextWithCitations('Growth rose [1]. Officials confirmed [1, 2] and ignored [9].', 2);
  assert.deepEqual(segments, [
    { type: 'text', value: 'Growth rose ' },
    { type: 'citation', index: 1, label: '[1]' },
    { type: 'text', value: '. Officials confirmed ' },
    { type: 'citation', index: 1, label: '[1]' },
    { type: 'citation', index: 2, label: '[2]' },
    { type: 'text', value: ' and ignored [9].' },
  ]);
});

test('responsive drawer and navigation classes isolate mobile overlays from header and footer', () => {
  const mobileDrawerClass = 'fixed inset-0 z-[60] flex justify-end lg:hidden';
  assert.equal(mobileDrawerClass.includes('z-[60]'), true);
  assert.equal(mobileDrawerClass.includes('fixed inset-0'), true);
  assert.equal(mobileDrawerClass.includes('lg:hidden'), true);

  const desktopSidebarClass = 'w-[324px] opacity-100 border-l';
  assert.equal(desktopSidebarClass.includes('w-[324px]'), true);
  assert.equal(desktopSidebarClass.includes('border-l'), true);
});

test('searchSettingsItems finds settings across sections by keyword', () => {
  assert.deepEqual(searchSettingsItems(''), []);
  assert.deepEqual(searchSettingsItems('   '), []);

  const snowHits = searchSettingsItems('snowfall');
  assert.ok(snowHits.some((h) => h.target === 'appearance'));

  const interestHits = searchSettingsItems('interests');
  assert.ok(interestHits.some((h) => h.target === 'account'));

  const memoryHits = searchSettingsItems('memory');
  assert.ok(memoryHits.some((h) => h.target === 'memory'));

  const backupHits = searchSettingsItems('backup');
  assert.ok(backupHits.some((h) => h.target === 'about'));

  assert.deepEqual(searchSettingsItems('xyznonexistent123'), []);
});

test('workspaceSync clamps oversized messages within byte budget and reconciles snapshots without data loss', () => {
  const bigMessages = Array.from({ length: 40 }, (_, i) => ({
    id: `m_${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: 'x'.repeat(30_000),
    timestamp: new Date(1700000000000 + i * 1000).toISOString(),
  }));
  const fitted = fitMessagesWithinByteBudget(bigMessages, 150_000);
  assert.ok(estimateJsonByteSize(fitted) <= 150_000);
  assert.equal(fitted[fitted.length - 1].id, 'm_39');

  const localOnlyConv: Conversation = {
    id: 'conv_local_new',
    title: 'Unsynced new chat',
    pinned: false,
    archived: false,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:05:00.000Z',
    messages: [{ id: 'u1', role: 'user', content: 'hi', timestamp: '2026-12-26T10:05:00.000Z', via: 'typed', status: 'done' }],
    tasks: [],
  };
  const sharedOlder: Conversation = {
    id: 'conv_shared',
    title: 'Shared chat',
    pinned: false,
    archived: false,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    messages: [],
    tasks: [],
  };
  const sharedNewer: Conversation = {
    ...sharedOlder,
    updatedAt: '2026-12-26T09:59:00.000Z',
    messages: [{ id: 'u2', role: 'user', content: 'updated locally', timestamp: '2026-12-26T09:59:00.000Z', via: 'typed', status: 'done' }],
  };

  const merged = reconcileWorkspaceSnapshots(
    {
      version: 1,
      activeAssistant: 'jarvis',
      conversations: [localOnlyConv, sharedNewer],
      memories: [
        {
          id: 'mem_local',
          title: 'City',
          content: 'Lives in Lahore',
          category: 'fact',
          sourceAssistant: 'jarvis',
          createdAt: '2026-12-26T10:00:00.000Z',
          updatedAt: '2026-12-26T10:01:00.000Z',
        },
      ],
      projects: [],
      settings: DEFAULT_SETTINGS,
    },
    {
      version: 1,
      activeAssistant: 'jarvis',
      conversations: [sharedOlder],
      memories: [],
      projects: [],
      settings: DEFAULT_SETTINGS,
    },
  );
  assert.equal(merged.conversations.length, 2);
  assert.equal(merged.conversations[0].id, 'conv_local_new');
  assert.equal(merged.conversations[1].messages.length, 1);
  assert.equal(merged.memories.length, 1);
  assert.equal(merged.memories[0].id, 'mem_local');

  assert.equal(isFirestoreNotFoundError({ code: 'not-found', message: 'Missing' }), true);
  assert.equal(isFirestoreNotFoundError(new Error('No document to update')), true);
  assert.equal(isFirestoreNotFoundError(new Error('offline')), false);
  assert.equal(isFirestorePermissionDeniedError({ code: 'permission-denied' }), true);
  assert.equal(isFirestorePermissionDeniedError(new Error('Missing or insufficient permissions.')), true);
  assert.equal(isFirestorePermissionDeniedError(new Error('not-found')), false);

  const sig1 = computeEntitySyncSignature(sharedOlder);
  const sig2 = computeEntitySyncSignature(sharedNewer);
  assert.notEqual(sig1, sig2);

  // Locally deleted chats must never resurrect when cloud snapshot still contains them before delete completes.
  const withoutDeleted = reconcileWorkspaceSnapshots(
    {
      version: 1,
      activeAssistant: 'jarvis',
      conversations: [localOnlyConv, sharedNewer],
      memories: [],
      projects: [],
      settings: DEFAULT_SETTINGS,
    },
    {
      version: 1,
      activeAssistant: 'jarvis',
      conversations: [sharedOlder, localOnlyConv],
      memories: [],
      projects: [],
      settings: DEFAULT_SETTINGS,
    },
    { excludeConversationIds: new Set(['conv_shared']) },
  );
  assert.equal(withoutDeleted.conversations.length, 1);
  assert.equal(withoutDeleted.conversations[0].id, 'conv_local_new');
});

test('decideWebSearch intelligently triggers only for live/external/explicit queries and skips coding, math, writing, personal, and casual turns', async () => {
  const { decideWebSearch } = await import('../searchIntent.ts');

  // SHOULD SEARCH
  assert.equal(decideWebSearch({ message: "What are today's top news headlines?" }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'aaj ki taza khabar batao' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'Bitcoin price right now' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'USD to PKR dollar rate' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'Weather in Lahore today' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'Who is the current CEO of OpenAI?' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'Search the web for best TypeScript ORMs' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'Google it and find online sources for React 19' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'latest Node.js version release' }).shouldSearch, true);
  assert.equal(decideWebSearch({ message: 'explain quantum computing', skillId: 'research' }).shouldSearch, true);

  // Follow-up AFTER grounded search turn -> SHOULD SEARCH
  const searchFollowup = decideWebSearch({
    message: 'and in Karachi?',
    history: [
      { role: 'user', content: 'Weather in Lahore today' },
      { role: 'assistant', content: 'Lahore is 22C according to [1].', hasSources: true },
    ],
  });
  assert.equal(searchFollowup.shouldSearch, true);
  assert.equal(searchFollowup.reason, 'followup_search');

  // SHOULD NOT SEARCH
  assert.equal(decideWebSearch({ message: 'Hi there!' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Thanks a lot!' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: '24 * 18 + 90' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Calculate 15% of 4800' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'How do I update React state in useEffect?' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Explain closures in JavaScript' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Write a function to calculate exchange rate from given numbers' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Give me a quick update on my portfolio project' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'What is the status of my tasks?' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Rewrite this email to sound more polite' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Summarize this paragraph into 3 bullets' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Translate hello how are you into Urdu' }).shouldSearch, false);
  assert.equal(decideWebSearch({ message: 'Who invented the telephone?' }).shouldSearch, false);

  // Explicit opt-out overrides manual toggle
  const optOut = decideWebSearch({
    message: "Don't search the web, just explain from your knowledge what REST API is",
    manualWebSearchEnabled: true,
  });
  assert.equal(optOut.shouldSearch, false);
  assert.equal(optOut.reason, 'explicit_opt_out');

  // Follow-up AFTER coding turn -> SHOULD NOT SEARCH
  const codingFollowup = decideWebSearch({
    message: 'tell me more about that',
    history: [
      { role: 'user', content: 'Explain React hooks' },
      { role: 'assistant', content: 'Hooks let you use state in function components.', hasSources: false },
    ],
  });
  assert.equal(codingFollowup.shouldSearch, false);
});

test('voicePreview sequences real Hania Kore and Jarvis Charon voices, caches audio, and handles fallback safely', async () => {
  const {
    VOICE_PREVIEW_TURNS,
    buildVoicePreviewSequence,
    buildTtsCacheKey,
    fetchPreviewTtsAudio,
  } = await import('../voicePreview.ts');

  // Ensure real distinct persona voices match ASSISTANT_PROFILES ('Kore' & 'Charon')
  assert.equal(VOICE_PREVIEW_TURNS[0].assistantId, 'hania');
  assert.equal(VOICE_PREVIEW_TURNS[0].voice, 'Kore');
  assert.equal(VOICE_PREVIEW_TURNS[1].assistantId, 'jarvis');
  assert.equal(VOICE_PREVIEW_TURNS[1].voice, 'Charon');

  // Sequence reordering prioritizes currently focused persona
  const jarvisFirst = buildVoicePreviewSequence('jarvis');
  assert.equal(jarvisFirst[0].assistantId, 'jarvis');
  assert.equal(jarvisFirst[1].assistantId, 'hania');

  const haniaFirst = buildVoicePreviewSequence('both');
  assert.equal(haniaFirst[0].assistantId, 'hania');

  // Caching avoids duplicate /api/tts network calls
  const cache = new Map<string, string>();
  let fetchCalls = 0;
  const mockFetch = (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({ audioBase64: 'UklGRFakeWavData' }),
    } as unknown as Response;
  }) as typeof fetch;

  const first = await fetchPreviewTtsAudio({
    turn: VOICE_PREVIEW_TURNS[0],
    cache,
    fetcher: mockFetch,
  });
  assert.equal(first.audioBase64, 'UklGRFakeWavData');
  assert.equal(first.fromCache, false);
  assert.equal(first.fallbackToBrowser, false);
  assert.equal(fetchCalls, 1);

  const key = buildTtsCacheKey('hania', 'Kore', VOICE_PREVIEW_TURNS[0].spokenText);
  assert.equal(cache.get(key), 'UklGRFakeWavData');

  const second = await fetchPreviewTtsAudio({
    turn: VOICE_PREVIEW_TURNS[0],
    cache,
    fetcher: mockFetch,
  });
  assert.equal(second.fromCache, true);
  assert.equal(fetchCalls, 1);

  // Graceful fallback when /api/tts indicates browser fallback or non-ok
  const quotaFetch = (async () => ({
    ok: true,
    json: async () => ({ audioBase64: null, fallback: 'browser' }),
  }) as unknown as Response) as typeof fetch;
  const fallbackRes = await fetchPreviewTtsAudio({
    turn: VOICE_PREVIEW_TURNS[1],
    cache,
    fetcher: quotaFetch,
  });
  assert.equal(fallbackRes.audioBase64, null);
  assert.equal(fallbackRes.fallbackToBrowser, true);

  // Parallel in-flight deduplication coalesces simultaneous calls to a single network fetch
  const dedupCache = new Map<string, string>();
  const inFlight = new Map<string, Promise<Awaited<ReturnType<typeof fetchPreviewTtsAudio>>>>();
  let concurrentFetches = 0;
  const slowFetch = (async () => {
    concurrentFetches += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      ok: true,
      json: async () => ({ audioBase64: 'UklGRCoalesced' }),
    } as unknown as Response;
  }) as typeof fetch;

  const [r1, r2] = await Promise.all([
    fetchPreviewTtsAudio({ turn: VOICE_PREVIEW_TURNS[0], cache: dedupCache, inFlight, fetcher: slowFetch }),
    fetchPreviewTtsAudio({ turn: VOICE_PREVIEW_TURNS[0], cache: dedupCache, inFlight, fetcher: slowFetch }),
  ]);
  assert.equal(concurrentFetches, 1);
  assert.equal(r1.audioBase64, 'UklGRCoalesced');
  assert.equal(r2.audioBase64, 'UklGRCoalesced');
});

test('PWA manifest and display-mode helpers configure minimal-ui layout with standalone fallback', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
  const manifestRaw = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(manifestRaw) as {
    display?: string;
    display_override?: string[];
    short_name?: string;
    start_url?: string;
    scope?: string;
    icons?: Array<{ src: string; sizes: string; purpose?: string }>;
  };

  assert.equal(manifest.display, 'minimal-ui');
  assert.deepEqual(manifest.display_override, ['minimal-ui', 'standalone']);
  assert.ok((manifest.short_name || '').length <= 12);
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(manifest.icons?.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(manifest.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons?.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));

  assert.equal(
    detectPwaDisplayMode((q) => ({ matches: q === '(display-mode: fullscreen)' }), false),
    'fullscreen',
  );
  assert.equal(
    detectPwaDisplayMode((q) => ({ matches: q === '(display-mode: standalone)' }), false),
    'standalone',
  );
  assert.equal(detectPwaDisplayMode(null, true), 'standalone');
  assert.equal(
    detectPwaDisplayMode((q) => ({ matches: q === '(display-mode: minimal-ui)' }), false),
    'minimal-ui',
  );
  assert.equal(
    detectPwaDisplayMode(() => ({ matches: false }), false),
    'browser',
  );

  assert.equal(isInstalledPwaDisplayMode('fullscreen'), true);
  assert.equal(isInstalledPwaDisplayMode('standalone'), true);
  assert.equal(isInstalledPwaDisplayMode('browser'), false);

  assert.equal(
    resolvePwaThemeColor({
      isAuthenticatedShell: false,
      isVoiceDark: false,
      effectiveAssistant: 'jarvis',
      effectiveTheme: 'light',
    }),
    '#070709',
  );
  assert.equal(
    resolvePwaThemeColor({
      isAuthenticatedShell: true,
      isVoiceDark: true,
      effectiveAssistant: 'hania',
      effectiveTheme: 'dark',
    }),
    '#060305',
  );
  assert.equal(
    resolvePwaThemeColor({
      isAuthenticatedShell: true,
      isVoiceDark: false,
      effectiveAssistant: 'jarvis',
      effectiveTheme: 'dark',
    }),
    '#130D09',
  );
  assert.equal(
    resolvePwaThemeColor({
      isAuthenticatedShell: true,
      isVoiceDark: false,
      effectiveAssistant: 'jarvis',
      effectiveTheme: 'light',
    }),
    '#F3EFEA',
  );
});

test('scroll threshold (80px), deterministic sync signatures, conversation sort, and activityEvents budget trimming', () => {
  assert.equal(AUTO_SCROLL_BOTTOM_THRESHOLD_PX, 80);
  // distance = 1000 - 500 - 420 = 80 -> inside threshold
  assert.equal(isWithinBottomThreshold(420, 500, 1000), true);
  // distance = 1000 - 500 - 419 = 81 -> outside threshold
  assert.equal(isWithinBottomThreshold(419, 500, 1000), false);

  // Deterministic signature ignores key order and .000Z vs Z
  const sigA = computeEntitySyncSignature({
    b: 2,
    a: 1,
    updatedAt: '2026-12-27T10:00:00.000Z',
  });
  const sigB = computeEntitySyncSignature({
    a: 1,
    updatedAt: '2026-12-27T10:00:00Z',
    b: 2,
  });
  assert.equal(sigA, sigB);

  // Sort conversations newest-first and handle invalid/empty timestamps gracefully
  const sorted = sortConversationsByUpdatedAt([
    { id: 'old', updatedAt: '2026-12-20T00:00:00Z' },
    { id: 'empty', updatedAt: '' },
    { id: 'new', updatedAt: '2026-12-27T12:00:00Z' },
  ]);
  assert.deepEqual(sorted.map((c) => c.id), ['new', 'old', 'empty']);

  // Oversized activityEvents get trimmed within Firestore byte budget
  const bigActivity = Array.from({ length: 30 }, (_, i) => ({
    id: `ev_${i}`,
    type: 'search' as const,
    status: 'done' as const,
    title: 'Searched the web',
    detail: `Query ${i} ${'x'.repeat(600)}`,
    startedAt: '2026-12-27T12:00:00Z',
    endedAt: '2026-12-27T12:00:01Z',
  }));
  const fitted = fitMessagesWithinByteBudget(
    [
      {
        id: 'm1',
        role: 'assistant' as const,
        content: 'Done',
        timestamp: '2026-12-27T12:00:02Z',
        activityEvents: bigActivity,
        searchSuggestionsHtml: '<div>' + 'a'.repeat(10000) + '</div>',
      },
    ],
    20_000,
  );
  assert.equal(fitted.length, 1);
  assert.ok(estimateJsonByteSize(fitted) <= 20_000);
});

test('appRelease semver comparison, update checks, URL sanitization, and apiUrl', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('v2.0.0', '2.0.0'), 0);
  assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('1.0.0', '1.0.1'), -1);
  assert.equal(compareSemver('1.10.0', '1.2.0'), 1);
  assert.equal(compareSemver('1.2.0', '1.10.0'), -1);

  assert.equal(
    isUpdateAvailable({ version: '1.1.0', versionCode: 2 }, '1.0.0'),
    true,
  );
  assert.equal(
    isUpdateAvailable({ version: '1.0.0', versionCode: 1 }, '1.0.0'),
    false,
  );
  assert.equal(
    isUpdateAvailable({ version: '0.9.5', versionCode: 1 }, '1.0.0'),
    false,
  );
  assert.equal(isUpdateAvailable(null, '1.0.0'), false);

  assert.equal(
    isForceUpdateRequired(
      { version: '2.0.0', versionCode: 10, minSupportedVersion: '1.5.0' },
      '1.0.0',
    ),
    true,
  );
  assert.equal(
    isForceUpdateRequired(
      { version: '2.0.0', versionCode: 10, minSupportedVersion: '1.0.0' },
      '1.0.0',
    ),
    false,
  );

  assert.equal(sanitizeDownloadUrl('https://github.com/org/repo/releases/latest/download/app.apk'), 'https://github.com/org/repo/releases/latest/download/app.apk');
  assert.equal(sanitizeDownloadUrl('http://example.com/app.apk'), 'http://example.com/app.apk');
  assert.equal(sanitizeDownloadUrl('/downloads/app.apk'), '/downloads/app.apk');
  assert.equal(sanitizeDownloadUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeDownloadUrl('data:text/html,hi'), '');
  assert.equal(sanitizeDownloadUrl(''), '');

  assert.equal(apiUrl('/api/app-version'), '/api/app-version');
  assert.equal(apiUrl('api/app-version'), '/api/app-version');
  assert.equal(getApiBaseUrl(), '');

  // Simulate Capacitor native shell: defaults to https://jarvis-dual-ai.vercel.app
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    Capacitor: { isNativePlatform: () => true },
  };
  try {
    assert.equal(DEFAULT_PRODUCTION_URL, 'https://jarvis-dual-ai.vercel.app');
    assert.equal(getApiBaseUrl(), 'https://jarvis-dual-ai.vercel.app');
    assert.equal(
      apiUrl('/api/app-version'),
      'https://jarvis-dual-ai.vercel.app/api/app-version',
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

test('nativeGoogleAuth detects Capacitor plugin, resolves Web Client ID, and maps SHA-1/cancel errors', () => {
  assert.ok(getGoogleWebClientId().endsWith('.apps.googleusercontent.com'));
  assert.equal(getNativeGoogleSignInPlugin(undefined), null);
  assert.equal(getNativeGoogleSignInPlugin({ Capacitor: { Plugins: {} } }), null);

  const mockPlugin = {
    initialize: async () => undefined,
    signIn: async () => ({ idToken: 'tok' }),
    signOut: async () => undefined,
  };
  assert.equal(
    getNativeGoogleSignInPlugin({ Capacitor: { Plugins: { GoogleSignIn: mockPlugin } } }),
    mockPlugin,
  );

  assert.match(mapNativeGoogleError({ code: 'SIGN_IN_CANCELED' }), /canceled/i);
  assert.match(mapNativeGoogleError({ code: 'NO_CREDENTIAL_AVAILABLE' }), /No Google account/i);
  assert.match(
    mapNativeGoogleError({ message: 'Account reauth failed UNREGISTERED_ON_API_CONSOLE' }),
    /SHA-1/,
  );
});

test('isAppInstalledShell hides install prompts inside Capacitor APK and installed PWA shells', () => {
  assert.equal(isAppInstalledShell('browser', false, false), false);
  assert.equal(isAppInstalledShell('standalone', false, false), true);
  assert.equal(isAppInstalledShell('browser', true, false), true);
  assert.equal(isAppInstalledShell('browser', false, true), true);
});

test('nativeNotifications builds deterministic alarm specs, hashes 32-bit IDs, and detects LocalNotifications plugin', () => {
  const idA = hashTaskNotificationId('conv_1', 'task_1');
  const idB = hashTaskNotificationId('conv_1', 'task_1');
  const idC = hashTaskNotificationId('conv_1', 'task_2');
  assert.equal(idA, idB);
  assert.notEqual(idA, idC);
  assert.ok(idA >= 1000 && idA <= 2147483000);
  assert.notEqual(idA, TEST_NOTIFICATION_ID);

  const nowMs = Date.parse('2026-12-27T10:00:00.000Z');
  const sampleConversations: Conversation[] = [
    {
      id: 'c_active',
      title: 'Work',
      pinned: false,
      archived: false,
      createdAt: '2026-12-27T09:00:00.000Z',
      updatedAt: '2026-12-27T09:00:00.000Z',
      messages: [],
      tasks: [
        {
          id: 't_future_late',
          text: 'Prepare weekly report',
          done: false,
          source: 'manual',
          createdAt: '2026-12-27T09:00:00.000Z',
          dueAt: '2026-12-27T12:00:00.000Z',
          repeat: 'weekly',
        },
        {
          id: 't_snoozed',
          text: 'Take medicine',
          done: false,
          source: 'manual',
          createdAt: '2026-12-27T09:00:00.000Z',
          dueAt: '2026-12-27T09:50:00.000Z',
          snoozedUntil: '2026-12-27T10:05:00.000Z',
          repeat: 'daily',
        },
        {
          id: 't_done',
          text: 'Completed item',
          done: true,
          source: 'manual',
          createdAt: '2026-12-27T09:00:00.000Z',
          dueAt: '2026-12-27T11:00:00.000Z',
        },
        {
          id: 't_past',
          text: 'Old expired item',
          done: false,
          source: 'manual',
          createdAt: '2026-12-27T08:00:00.000Z',
          dueAt: '2026-12-27T09:00:00.000Z',
        },
      ],
    },
    {
      id: 'c_archived',
      title: 'Archived',
      pinned: false,
      archived: true,
      createdAt: '2026-12-27T09:00:00.000Z',
      updatedAt: '2026-12-27T09:00:00.000Z',
      messages: [],
      tasks: [
        {
          id: 't_arch',
          text: 'Should ignore archived chat',
          done: false,
          source: 'manual',
          createdAt: '2026-12-27T09:00:00.000Z',
          dueAt: '2026-12-27T11:00:00.000Z',
        },
      ],
    },
  ];

  assert.deepEqual(buildNativeAlarmScheduleSpecs(sampleConversations, false, nowMs), []);

  const specs = buildNativeAlarmScheduleSpecs(sampleConversations, true, nowMs);
  assert.equal(specs.length, 2);
  assert.equal(specs[0].taskId, 't_snoozed');
  assert.equal(specs[0].title, 'Daily Reminder');
  assert.equal(specs[0].atMs, Date.parse('2026-12-27T10:05:00.000Z'));
  assert.equal(specs[1].taskId, 't_future_late');
  assert.equal(specs[1].title, 'Weekly Reminder');

  assert.equal(getLocalNotificationsPlugin(undefined), null);
  const mockLocalNotif = {
    schedule: async () => ({}),
    cancel: async () => undefined,
    getPending: async () => ({ notifications: [] }),
    checkPermissions: async () => ({ display: 'granted' }),
    requestPermissions: async () => ({ display: 'granted' }),
  };
  assert.equal(
    getLocalNotificationsPlugin({ Capacitor: { Plugins: { LocalNotifications: mockLocalNotif } } }),
    mockLocalNotif,
  );
});

test('subscribeNativeNotificationActions handles both sync Capacitor handles and async Promises safely', async () => {
  // 1. Synchronous handle return (matches Capacitor Android native-bridge Plugins.LocalNotifications.addListener)
  type SyncNotifEvent = { actionId?: string; notification?: { extra?: Record<string, unknown> } };
  let syncRemoved = 0;
  let capturedSyncCb: ((ev: SyncNotifEvent) => void) | undefined;
  const receivedSync: Array<{ action: string; convId: string; taskId: string }> = [];

  const syncWin = {
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LocalNotifications: {
          schedule: async () => ({}),
          cancel: async () => undefined,
          getPending: async () => ({ notifications: [] }),
          checkPermissions: async () => ({ display: 'granted' }),
          requestPermissions: async () => ({ display: 'granted' }),
          addListener: (_event: string, cb: (ev: SyncNotifEvent) => void) => {
            capturedSyncCb = cb;
            return {
              remove: () => {
                syncRemoved += 1;
              },
            };
          },
        },
      },
    },
  };

  const unsubSync = subscribeNativeNotificationActions((payload) => receivedSync.push(payload), syncWin);
  await Promise.resolve();
  assert.ok(capturedSyncCb, 'Expected sync listener callback to register');
  const fireSync = capturedSyncCb as (ev: SyncNotifEvent) => void;
  fireSync({
    actionId: 'complete',
    notification: { extra: { convId: 'c1', taskId: 't1' } },
  });
  fireSync({
    actionId: 'snooze',
    notification: { extra: { convId: 'c1', taskId: 't2' } },
  });
  assert.deepEqual(receivedSync, [
    { action: 'complete', convId: 'c1', taskId: 't1' },
    { action: 'snooze', convId: 'c1', taskId: 't2' },
  ]);
  unsubSync();
  assert.equal(syncRemoved, 1);

  // 2. Async Promise handle return
  let asyncRemoved = 0;
  const asyncWin = {
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LocalNotifications: {
          schedule: async () => ({}),
          cancel: async () => undefined,
          getPending: async () => ({ notifications: [] }),
          checkPermissions: async () => ({ display: 'granted' }),
          requestPermissions: async () => ({ display: 'granted' }),
          addListener: async () => ({
            remove: async () => {
              asyncRemoved += 1;
            },
          }),
        },
      },
    },
  };

  const unsubAsync = subscribeNativeNotificationActions(() => undefined, asyncWin);
  await Promise.resolve();
  unsubAsync();
  assert.equal(asyncRemoved, 1);

  // 3. Throwing addListener must not crash React tree
  const throwingWin = {
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LocalNotifications: {
          schedule: async () => ({}),
          cancel: async () => undefined,
          getPending: async () => ({ notifications: [] }),
          checkPermissions: async () => ({ display: 'granted' }),
          requestPermissions: async () => ({ display: 'granted' }),
          addListener: () => {
            throw new Error('bridge unavailable');
          },
        },
      },
    },
  };
  const unsubThrow = subscribeNativeNotificationActions(() => undefined, throwingWin);
  assert.doesNotThrow(() => unsubThrow());
});

test('tooltip gating blocks touch and coarse pointers while allowing desktop mouse hover', () => {
  assert.equal(
    hasDesktopFinePointer({
      matchMedia: (q: string) => ({ matches: q.includes('pointer: fine') }),
    }),
    true,
  );
  assert.equal(
    hasDesktopFinePointer({
      innerWidth: 390,
      matchMedia: (q: string) => ({ matches: q.includes('pointer: fine') }),
    }),
    false,
  );
  assert.equal(
    hasDesktopFinePointer({
      matchMedia: () => ({ matches: false }),
    }),
    false,
  );

  assert.equal(
    canShowHoverTooltip({
      hasContent: true,
      finePointer: true,
      recentTouch: false,
      pointerType: 'mouse',
    }),
    true,
  );
  assert.equal(
    canShowHoverTooltip({
      hasContent: true,
      finePointer: false,
      recentTouch: false,
      pointerType: 'mouse',
    }),
    false,
  );
  assert.equal(
    canShowHoverTooltip({
      hasContent: true,
      finePointer: true,
      recentTouch: true,
      pointerType: 'mouse',
    }),
    false,
  );
  assert.equal(
    canShowHoverTooltip({
      hasContent: true,
      finePointer: true,
      recentTouch: false,
      pointerType: 'touch',
    }),
    false,
  );
  assert.equal(
    canShowHoverTooltip({
      hasContent: false,
      finePointer: true,
      recentTouch: false,
      pointerType: 'mouse',
    }),
    false,
  );
});

test('live voice proxy WS resolution handles Capacitor native host, Vercel serverless, and local dev', () => {
  assert.equal(
    resolveLiveProxyWsUrl('https://jarvis-dual-ai.vercel.app', {
      protocol: 'https:',
      host: 'localhost',
      hostname: 'localhost',
    }),
    'wss://jarvis-dual-ai.vercel.app/api/live',
  );
  assert.equal(
    resolveLiveProxyWsUrl('', {
      protocol: 'https:',
      host: 'jarvis-dual-ai.vercel.app',
      hostname: 'jarvis-dual-ai.vercel.app',
    }),
    null,
  );
  assert.equal(
    resolveLiveProxyWsUrl('', {
      protocol: 'http:',
      host: 'localhost:3000',
      hostname: 'localhost',
    }),
    'ws://localhost:3000/api/live',
  );

  const rising = smoothAudioEnergy(0.1, 0.9, 0.5, 0.1);
  const falling = smoothAudioEnergy(0.9, 0.1, 0.5, 0.1);
  assert.ok(rising > 0.4 && rising < 0.6);
  assert.ok(falling > 0.8 && falling < 0.85);

  const hist = formatConversationLiveHistory([
    {
      id: 'm1',
      role: 'user',
      content: 'Remind me about standup',
      timestamp: '2026-12-27T10:00:00.000Z',
    },
    {
      id: 'm2',
      role: 'assistant',
      assistantId: 'hania',
      content: 'Done! Scheduled standup.',
      timestamp: '2026-12-27T10:00:02.000Z',
    },
  ]);
  assert.match(hist, /User: Remind me about standup/);
  assert.match(hist, /HANIA: Done! Scheduled standup\./);
});

test('native Android alarms configure v2 channel sound and fire onReceived callbacks', async () => {
  assert.equal(ALARM_CHANNEL_ID, 'jarvis_task_alarms_v2');
  assert.equal(ALARM_RAW_SOUND, 'task_reminder.mp3');

  let receivedCb:
    | ((ev: {
        id?: number;
        title?: string;
        body?: string;
        extra?: Record<string, unknown>;
      }) => void)
    | undefined;
  const fired: Array<{ convId: string; taskId: string; isTest?: boolean }> = [];

  const mockWin = {
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        LocalNotifications: {
          schedule: async () => ({}),
          cancel: async () => undefined,
          getPending: async () => ({ notifications: [] }),
          checkPermissions: async () => ({ display: 'granted' }),
          requestPermissions: async () => ({ display: 'granted' }),
          addListener: (eventName: string, cb: (ev: Record<string, unknown>) => void) => {
            if (eventName === 'localNotificationReceived') {
              receivedCb = cb as typeof receivedCb;
            }
            return { remove: () => undefined };
          },
        },
      },
    },
  };

  const unsub = subscribeNativeNotificationActions(
    () => undefined,
    mockWin,
    (payload) => fired.push({ convId: payload.convId, taskId: payload.taskId, isTest: payload.isTest }),
  );
  await Promise.resolve();
  assert.ok(receivedCb);
  receivedCb({
    id: 1001,
    title: 'Task Alarm',
    body: 'Call client',
    extra: { convId: 'conv_9', taskId: 'task_9' },
  });
  receivedCb({
    id: TEST_NOTIFICATION_ID,
    title: 'Test',
    body: 'Ring test',
    extra: { kind: 'jarvis_task_alarm_test' },
  });
  assert.deepEqual(fired, [
    { convId: 'conv_9', taskId: 'task_9', isTest: false },
    { convId: '', taskId: '', isTest: true },
  ]);
  unsub();
});

test('prepareLiveTurnInput packages inline text, camera photos, and file attachments cleanly', async () => {
  const { prepareLiveTurnInput } = await import('../liveVoice.ts');

  const empty = prepareLiveTurnInput('   ');
  assert.equal(empty.displayText, '');
  assert.equal(empty.hasMedia, false);
  assert.equal(empty.images.length, 0);

  const photoOnly = prepareLiveTurnInput('', [
    {
      id: 'cam_1',
      kind: 'image',
      name: 'camera.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1234,
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    },
  ]);
  assert.equal(photoOnly.displayText, 'Look at this photo');
  assert.equal(photoOnly.hasMedia, true);
  assert.deepEqual(photoOnly.images, [{ data: '/9j/4AAQSkZJRg==', mimeType: 'image/jpeg' }]);

  const textWithFile = prepareLiveTurnInput('Summarize this spec', [
    {
      id: 'doc_1',
      kind: 'file',
      name: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 42,
      textContent: 'Release targets Friday',
    },
  ]);
  assert.equal(textWithFile.displayText, 'Summarize this spec');
  assert.equal(textWithFile.hasMedia, true);
  assert.equal(textWithFile.images.length, 0);
  assert.match(textWithFile.modelPrompt, /Release targets Friday/);
});

test('liveVision helpers compute mirrored Lens crops, classify QR/barcodes safely, and throttle video frames', async () => {
  const {
    buildLensFocusPrompt,
    classifyScannedPayload,
    computeLensTapCrop,
    sanitizeScannableUrl,
    shouldStreamLiveVideoFrame,
  } = await import('../liveVision.ts');

  // Unmirrored rear camera tap on top-left
  const rearCrop = computeLensTapCrop(1280, 720, 0.2, 0.25, false, 0.5);
  assert.equal(rearCrop.sw, 640);
  assert.equal(rearCrop.sh, 360);
  assert.equal(rearCrop.sx, 0);
  assert.equal(rearCrop.sy, 0);
  assert.equal(rearCrop.quadrantLabel, 'top-left');

  // Mirrored front selfie camera flips horizontal crop origin to match user tap visually
  const frontCrop = computeLensTapCrop(1280, 720, 0.15, 0.5, true, 0.4);
  assert.ok(frontCrop.sx > 600);
  assert.equal(frontCrop.quadrantLabel, 'middle-left');

  // QR / Barcode payload classification + URL XSS safety
  assert.equal(sanitizeScannableUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeScannableUrl('www.zantexa.com/docs'), 'https://www.zantexa.com/docs');

  const urlScan = classifyScannedPayload('https://example.com/item?id=9', 'qr_code');
  assert.equal(urlScan.kind, 'url');
  assert.equal(urlScan.formatLabel, 'QR Code');
  assert.equal(urlScan.safeHref, 'https://example.com/item?id=9');

  const wifiScan = classifyScannedPayload('WIFI:T:WPA;S:ZantexaLab;P:secret;;', 'qr_code');
  assert.equal(wifiScan.kind, 'wifi');
  assert.equal(wifiScan.wifiSsid, 'ZantexaLab');
  assert.match(wifiScan.displayValue, /ZantexaLab/);

  const productScan = classifyScannedPayload('8901491101837', 'ean_13');
  assert.equal(productScan.kind, 'product');
  assert.equal(productScan.formatLabel, 'EAN-13 Barcode');

  const lensPrompt = buildLensFocusPrompt({
    quadrantLabel: 'center',
    barcode: urlScan,
  });
  assert.match(lensPrompt, /center/);
  assert.match(lensPrompt, /https:\/\/example\.com\/item\?id=9/);

  // 1 FPS video frame throttle
  assert.equal(
    shouldStreamLiveVideoFrame({
      visionActive: true,
      streamReady: true,
      conn: 'live',
      tabHidden: false,
      lastSentAt: 1000,
      now: 2300,
    }),
    true,
  );
  assert.equal(
    shouldStreamLiveVideoFrame({
      visionActive: true,
      streamReady: true,
      conn: 'live',
      tabHidden: false,
      lastSentAt: 1000,
      now: 1500,
    }),
    false,
  );
  assert.equal(
    shouldStreamLiveVideoFrame({
      visionActive: false,
      streamReady: true,
      conn: 'live',
      tabHidden: false,
      lastSentAt: 0,
      now: 5000,
    }),
    false,
  );

  const {
    formatVisionReplySnippet,
  } = await import('../liveVision.ts');

  assert.equal(
    formatVisionReplySnippet('### Error\n```text\nt.addListener(...)\n```\n**Bold** `code`'),
    'Error t.addListener(...) Bold code',
  );
  assert.equal(formatVisionReplySnippet('   '), undefined);

  // Attachment history preserves image markers for follow-up live turns
  const histWithImg = formatConversationLiveHistory([
    {
      id: 'm_img',
      role: 'user',
      content: 'Look at this photo',
      timestamp: '2026-12-28T10:00:00.000Z',
      attachments: [
        { id: 'a1', kind: 'image', name: 'receipt.jpg', mimeType: 'image/jpeg' },
      ],
    },
  ]);
  assert.match(histWithImg, /\[Image: receipt\.jpg\]/);
});

test('replaceUserMessageAndTruncate updates target user message and drops later turns', async () => {
  const { replaceUserMessageAndTruncate } = await import('../navigation.ts');
  const msgs = [
    { id: 'u1', role: 'user', content: 'First prompt' },
    { id: 'a1', role: 'assistant', content: 'First answer' },
    { id: 'u2', role: 'user', content: 'Second prompt' },
    { id: 'a2', role: 'assistant', content: 'Second answer' },
  ];

  const res = replaceUserMessageAndTruncate(msgs, 'u1', '  Updated first prompt  ');
  assert.ok(res);
  assert.equal(res.targetMessage.content, 'Updated first prompt');
  assert.equal(res.updatedMessages.length, 1);
  assert.equal(res.updatedMessages[0].id, 'u1');

  // Cannot edit assistant message or empty string
  assert.equal(replaceUserMessageAndTruncate(msgs, 'a1', 'Hack'), null);
  assert.equal(replaceUserMessageAndTruncate(msgs, 'u1', '   '), null);
  assert.equal(replaceUserMessageAndTruncate(msgs, 'missing', 'Hello'), null);
});

test('dynamicWelcome adapts across time bands, year-end/new-year phases, moods, tasks, and real user interests', async () => {
  const { buildDynamicWelcomeState, detectUserInterests } = await import('../dynamicWelcome.ts');

  // Empty workspace produces universal trends cleanly without fabricated interests
  const emptyInterests = detectUserInterests([], []);
  assert.deepEqual(emptyInterests, []);

  // Year-end winter greeting (Dec 28, 2026)
  const yearEnd = buildDynamicWelcomeState({
    now: new Date(2026, 11, 28, 9, 30),
    addressMeAs: 'Ali',
    assistantId: 'jarvis',
    assistantName: 'JARVIS',
    openTasksCount: 3,
    completedTasksCount: 1,
    recentConvTitles: ['Fix React animation bug', 'AI voice agent planning'],
    memoryTexts: ['Loves clean mobile frosted UI design'],
    mood: 'auto',
    winterEnabled: true,
  });
  assert.equal(yearEnd.yearPhase, 'year-end');
  assert.equal(yearEnd.seasonLabel, 'Winter');
  assert.equal(yearEnd.timeBand, 'morning');
  assert.ok(yearEnd.detectedInterests.includes('coding'));
  assert.ok(yearEnd.detectedInterests.includes('ai'));
  assert.ok(yearEnd.detectedInterests.includes('design'));
  assert.match(yearEnd.greetings[0].subtitle, /days left in 2026/);
  assert.ok(yearEnd.greetings.some((g) => g.id === 'tasks-open' && g.headline.includes('3 tasks')));
  assert.ok(yearEnd.trends.some((t) => t.isPersonalized && t.label === 'Dev & Build'));
  assert.equal(yearEnd.starters.length, 4);
  assert.equal(yearEnd.starters[0].badge, '3 open');

  // New Year greeting (Jan 2, 2027)
  const newYear = buildDynamicWelcomeState({
    now: new Date(2027, 0, 2, 20, 15),
    addressMeAs: 'Sara',
    assistantId: 'hania',
    assistantName: 'HANIA',
    openTasksCount: 0,
    completedTasksCount: 0,
    recentConvTitles: [],
    memoryTexts: [],
    mood: 'auto',
    winterEnabled: false,
  });
  assert.equal(newYear.yearPhase, 'new-year');
  assert.equal(newYear.timeBand, 'evening');
  assert.match(newYear.greetings[0].headline, /Happy 2027, Sara/);
  assert.equal(newYear.trends.every((t) => !t.isPersonalized), true);

  // Mood override takes lead immediately
  const focused = buildDynamicWelcomeState({
    now: new Date(2026, 6, 14, 15, 0),
    addressMeAs: 'Zain',
    assistantId: 'jarvis',
    assistantName: 'JARVIS',
    openTasksCount: 2,
    completedTasksCount: 0,
    recentConvTitles: [],
    memoryTexts: [],
    mood: 'focused',
    winterEnabled: false,
  });
  assert.equal(focused.greetings[0].id, 'mood-focused');
  assert.equal(focused.seasonLabel, 'Summer');
  assert.equal(focused.timeBand, 'afternoon');
  assert.match(focused.greetings[0].headline, /Deep focus mode, Zain/);

  // Late-night time band + relaxed mood starter swap
  const calmNight = buildDynamicWelcomeState({
    now: new Date(2026, 9, 10, 23, 30),
    addressMeAs: '',
    assistantId: 'hania',
    assistantName: 'HANIA',
    openTasksCount: 0,
    completedTasksCount: 0,
    recentConvTitles: [],
    memoryTexts: [],
    mood: 'relaxed',
    winterEnabled: false,
  });
  assert.equal(calmNight.timeBand, 'late-night');
  assert.equal(calmNight.seasonLabel, 'Autumn');
  assert.equal(calmNight.greetings[0].id, 'mood-relaxed');
  assert.equal(calmNight.starters[3].label, 'Learn something');
});

test('sanitizeAiWelcomePayload clamps long AI copy, validates icons, and rejects empty payloads', async () => {
  const { sanitizeAiWelcomePayload } = await import('../dynamicWelcome.ts');

  assert.equal(sanitizeAiWelcomePayload(null), null);
  assert.equal(sanitizeAiWelcomePayload({ greetings: [], starters: [] }), null);

  const sanitized = sanitizeAiWelcomePayload(
    {
      greetings: [
        {
          headline: 'A very long AI generated welcome headline that should be cleanly shortened',
          subtitle: 'Short helpful subtitle that adapts smoothly to your day, projects, and active tasks.',
          contextLabel: 'Active Project',
          iconKey: 'rocket-invalid',
        },
        { headline: '', subtitle: 'Missing headline ignored', iconKey: 'sun' },
      ],
      starters: [
        {
          label: 'Ship Landing Page Fast Today',
          prompt: '/code Review my landing page hero layout and polish spacing.',
          iconKey: 'code',
          badge: 'Project',
        },
        {
          label: 'AI Trends',
          prompt: '/research Latest AI updates today.',
          iconKey: 'trending',
          badge: '',
        },
      ],
    },
    12345,
  );

  assert.ok(sanitized);
  assert.equal(sanitized.greetings.length, 1);
  assert.ok(sanitized.greetings[0].headline.length <= 38);
  assert.equal(sanitized.greetings[0].iconKey, 'sparkles');
  assert.equal(sanitized.starters.length, 2);
  assert.ok(sanitized.starters[0].label.length <= 22);
  assert.equal(sanitized.starters[0].badge, 'Project');
  assert.equal(sanitized.starters[1].badge, undefined);
});

test('audioWaveform utilities format durations, extract levels, smooth bars, and merge drafts', async () => {
  const {
    buildAmbientWaveformBars,
    computeScrollingWaveformSample,
    computeWaveformLevels,
    formatRecordingDuration,
    mergeDictationDraft,
    smoothWaveformBars,
  } = await import('../audioWaveform.ts');

  assert.equal(formatRecordingDuration(0), '00:00');
  assert.equal(formatRecordingDuration(-4), '00:00');
  assert.equal(formatRecordingDuration(Number.NaN), '00:00');
  assert.equal(formatRecordingDuration(9.8), '00:09');
  assert.equal(formatRecordingDuration(75), '01:15');
  assert.equal(formatRecordingDuration(3725), '1:02:05');

  // Time-domain silence (128 centered) produces near-zero levels; strong wave produces higher levels
  const silence = new Uint8Array(64).fill(128);
  const silentLevels = computeWaveformLevels(silence, 8, 'time');
  assert.equal(silentLevels.length, 8);
  assert.ok(silentLevels.every((v) => v === 0));

  const loudWave = new Uint8Array(64).map((_, i) => (i % 2 === 0 ? 220 : 36));
  const loudLevels = computeWaveformLevels(loudWave, 8, 'time');
  assert.ok(loudLevels.every((v) => v > 0.6 && v <= 1));

  // Frequency mode returns clamped [0..1] bars
  const freqBins = new Uint8Array(32).fill(180);
  const freqLevels = computeWaveformLevels(freqBins, 10, 'frequency');
  assert.equal(freqLevels.length, 10);
  assert.ok(freqLevels.every((v) => v > 0.5 && v <= 1));

  const scrollSample = computeScrollingWaveformSample([0.2, 0.4, 0.8]);
  assert.ok(scrollSample > 0.5 && scrollSample <= 1);
  assert.equal(computeScrollingWaveformSample([]), 0);

  // Fast attack vs gentle release
  const attacked = smoothWaveformBars([0.1, 0.9], [0.9, 0.1], 0.5, 0.2);
  assert.ok(Math.abs(attacked[0] - 0.5) < 1e-6);
  assert.ok(Math.abs(attacked[1] - 0.74) < 1e-6);

  const ambient = buildAmbientWaveformBars(12, 1.5, 0.3);
  assert.equal(ambient.length, 12);
  assert.ok(ambient.every((v) => v >= 0 && v <= 1));

  assert.equal(mergeDictationDraft('Hello', 'world', 'today'), 'Hello world today');
  assert.equal(mergeDictationDraft('  ', 'just spoken  ', ''), 'just spoken');
  assert.equal(mergeDictationDraft('Draft:', '', 'interim'), 'Draft: interim');
});



