import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  MessageSquare,
  PanelRight,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Tooltip } from './components/Tooltip.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import type {
  AppSettings,
  AssistantId,
  ChatAttachment,
  Conversation,
  MemoryItem,
  Project,
  ProjectKind,
  ProjectStatus,
  ScreenId,
} from './types.ts';
import { INITIAL_STATE } from './data/seedData.ts';
import {
  buildExportSnapshot,
  clearPersistedState,
  loadPersistedState,
  parseImportSnapshot,
  savePersistedState,
  type PersistedState,
} from './utils/storage.ts';
import { resolveEffectiveTheme } from './utils/settings.ts';
import {
  addMemoryItem,
  deriveConversationTitle,
  extractMemoryCandidateFromMessage,
  filterConversationsByQuery,
} from './utils/memory.ts';
import {
  deriveTurnSkills,
  mergeExtractedMemories,
  mergeExtractedTasks,
} from './utils/workspaceIntelligence.ts';
import { deleteNodeFromProject, upsertFileInProject, createFolderNode } from './utils/projects.ts';
import {
  ASSISTANT_PROFILES,
  formatAssistantLabel,
  getVoiceForAssistant,
  resolveAllowedAssistant,
  resolveAssistantDisplayName,
} from './utils/assistant.ts';
import { resolveHorizontalSwipeAction, shouldHideMobileFooter } from './utils/navigation.ts';
import { PrimarySidebar, MobileFooterNav } from './components/PrimarySidebar.tsx';
import { HomeView } from './components/HomeView.tsx';
import { ProjectsHubView } from './components/ProjectsHubView.tsx';
import { IdeView } from './components/IdeView.tsx';
import { LiveVoiceView } from './components/LiveVoiceView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { BrandView } from './components/BrandView.tsx';

function createEmptyConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New conversation',
    pinned: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
    messages: [],
    tasks: [],
  };
}

export default function App() {
  const [store, setStore] = useState<PersistedState>(() => loadPersistedState(INITIAL_STATE));
  const [screen, setScreen] = useState<ScreenId>(() => {
    const loaded = loadPersistedState(INITIAL_STATE);
    return loaded.settings.general.startupScreen || 'home';
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string>(
    () => loadPersistedState(INITIAL_STATE).conversations[0]?.id || '',
  );
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => loadPersistedState(INITIAL_STATE).projects[0]?.id || '',
  );
  const [leftOpen, setLeftOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [rightOpen, setRightOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false,
  );
  const [isStreaming, setIsStreaming] = useState(false);
  const [analyzingWorkspace, setAnalyzingWorkspace] = useState(false);
  const [composerInputActive, setComposerInputActive] = useState(false);
  const [virtualKeyboardOpen, setVirtualKeyboardOpen] = useState(false);
  const [liveTranscriptOpen, setLiveTranscriptOpen] = useState(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );

  const abortRef = useRef<AbortController | null>(null);
  const storeRef = useRef(store);
  storeRef.current = store;
  const swipeStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  // Persist to localStorage on every state update
  useEffect(() => {
    savePersistedState(store);
  }, [store]);

  // Listen to OS color-scheme preference
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Collapse floating sidebars automatically when switching to tablet/mobile viewports
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 1024) {
        setLeftOpen(false);
        setRightOpen(false);
      } else if (window.innerWidth < 1200) {
        setRightOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Detect mobile virtual keyboard via visualViewport so footer stays hidden even before blur/focus transitions
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const updateKeyboard = () => {
      setVirtualKeyboardOpen(window.innerWidth < 768 && vv.height < window.innerHeight * 0.78);
    };
    vv.addEventListener('resize', updateKeyboard);
    return () => vv.removeEventListener('resize', updateKeyboard);
  }, []);

  const effectiveTheme = resolveEffectiveTheme(store.settings.appearance.theme, systemPrefersDark);

  // Sync dark theme & reduce-motion classes on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', effectiveTheme === 'dark');
    root.classList.toggle('reduce-motion', store.settings.appearance.reduceMotion);
  }, [effectiveTheme, store.settings.appearance.reduceMotion]);

  // Global keyboard shortcuts matching reference Settings screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (e.altKey) setRightOpen((v) => !v);
        else setLeftOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && screen === 'home') {
        e.preventDefault();
        const conv = createEmptyConversation();
        setStore((prev) => ({ ...prev, conversations: [conv, ...prev.conversations] }));
        setActiveConversationId(conv.id);
      } else if (e.key === 'Escape' && quickSearchOpen) {
        setQuickSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, quickSearchOpen]);

  const effectiveAssistant = resolveAllowedAssistant(
    store.activeAssistant,
    store.settings.ai.assistantAccess,
  );
  const assistantNames = {
    jarvisName: store.settings.ai.jarvisName,
    haniaName: store.settings.ai.haniaName,
  };

  const activeConv =
    store.conversations.find((c) => c.id === activeConversationId) ?? store.conversations[0];
  const activeProject =
    store.projects.find((p) => p.id === activeProjectId) ?? store.projects[0] ?? null;

  const analyzeWorkspaceTurn = useCallback(
    async (
      convId: string,
      payload: {
        userMessage?: string;
        assistantReply?: string;
        transcript?: string;
        assistantId: AssistantId;
        captureTasks?: boolean;
        captureMemory?: boolean;
      },
    ) => {
      const snap = storeRef.current;
      const conv = snap.conversations.find((c) => c.id === convId);
      const captureMemory =
        payload.captureMemory !== false && snap.settings.ai.memoryEnabled;
      const captureTasks = payload.captureTasks !== false;
      if (!captureMemory && !captureTasks) return;

      setAnalyzingWorkspace(true);
      try {
        const resp = await fetch('/api/workspace/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userMessage: payload.userMessage ?? '',
            assistantReply: payload.assistantReply ?? '',
            transcript: payload.transcript ?? '',
            assistantId: payload.assistantId,
            jarvisName: snap.settings.ai.jarvisName,
            haniaName: snap.settings.ai.haniaName,
            captureMemory,
            captureTasks,
            existingTasks: (conv?.tasks ?? []).map((t) => t.text),
            existingMemories: snap.memories.map((m) => m.content),
          }),
        });
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          tasks?: Array<{ text: string; meta?: string }>;
          memories?: Array<{ content: string; category: MemoryItem['category'] }>;
        };
        const extractedTasks = Array.isArray(data.tasks) ? data.tasks : [];
        const extractedMemories = Array.isArray(data.memories) ? data.memories : [];
        if (extractedTasks.length === 0 && extractedMemories.length === 0) return;

        setStore((prev) => ({
          ...prev,
          conversations:
            extractedTasks.length > 0
              ? prev.conversations.map((c) =>
                  c.id === convId
                    ? {
                        ...c,
                        tasks: mergeExtractedTasks(c.tasks, extractedTasks, payload.assistantId),
                        updatedAt: new Date().toISOString(),
                      }
                    : c,
                )
              : prev.conversations,
          memories:
            captureMemory && extractedMemories.length > 0
              ? mergeExtractedMemories(prev.memories, extractedMemories, payload.assistantId)
              : prev.memories,
        }));
      } catch {
        // Silent fallback if offline or API not configured
      } finally {
        setAnalyzingWorkspace(false);
      }
    },
    [],
  );

  const streamAssistantReply = useCallback(
    async (
      convId: string,
      promptText: string,
      assistantId: AssistantId,
      via: 'typed' | 'voice',
      attachments?: ChatAttachment[],
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const snapshot = storeRef.current;
      const targetConv = snapshot.conversations.find((c) => c.id === convId);
      const history = (targetConv?.messages ?? [])
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
        .slice(-18)
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          assistantId: m.assistantId,
          content: m.content,
        }));

      const images = (attachments ?? [])
        .filter((a) => a.kind === 'image' && typeof a.dataUrl === 'string')
        .slice(0, 4)
        .map((a) => {
          const commaIdx = a.dataUrl!.indexOf(',');
          const rawData = commaIdx >= 0 ? a.dataUrl!.slice(commaIdx + 1) : a.dataUrl!;
          return { data: rawData, mimeType: a.mimeType || 'image/jpeg' };
        })
        .filter((img) => img.data.length > 0);

      const assistantMsgId = `msg_${Date.now().toString(36)}_a`;
      const now = new Date().toISOString();

      setStore((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === convId
            ? {
                ...c,
                updatedAt: now,
                messages: [
                  ...c.messages,
                  {
                    id: assistantMsgId,
                    role: 'assistant',
                    assistantId,
                    content: '',
                    timestamp: now,
                    via,
                    status: 'streaming',
                  },
                ],
              }
            : c,
        ),
      }));

      setIsStreaming(true);
      setErrorBanner(null);
      let accumulated = '';

      try {
        const resp = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: promptText,
            assistantId,
            assistantAccess: snapshot.settings.ai.assistantAccess,
            jarvisName: snapshot.settings.ai.jarvisName,
            haniaName: snapshot.settings.ai.haniaName,
            addressMeAs: snapshot.settings.general.addressMeAs,
            responseStyle: snapshot.settings.ai.responseStyle,
            replyLanguage: snapshot.settings.ai.replyLanguage,
            memories: snapshot.settings.ai.useMemoryInReplies ? snapshot.memories : [],
            useMemory: snapshot.settings.ai.useMemoryInReplies,
            webSearchEnabled: snapshot.settings.ai.webSearchEnabled,
            images,
            history,
          }),
        });

        if (!resp.ok || !resp.body) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Request failed (${resp.status}).`);
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processEventBlock = (rawEv: string) => {
          const line = rawEv.split('\n').find((l) => l.startsWith('data:'));
          if (!line) return;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) return;
          let payload: { type: string; text?: string; error?: string };
          try {
            payload = JSON.parse(jsonStr);
          } catch {
            return;
          }
          if (payload.type === 'delta' && payload.text) {
            accumulated += payload.text;
            const snap = accumulated;
            setStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, content: snap } : m,
                      ),
                    }
                  : c,
              ),
            }));
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'AI service returned an error.');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';
          for (const rawEv of events) {
            processEventBlock(rawEv);
          }
        }
        if (buffer.trim()) {
          processEventBlock(buffer);
        }

        if (!accumulated.trim()) {
          throw new Error('No response was returned by the AI service.');
        }

        const turnSkills = deriveTurnSkills({
          settings: snapshot.settings,
          hasImages: images.length > 0,
          via,
          memoryCount: snapshot.memories.length,
          responseContent: accumulated,
        });

        setStore((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, content: accumulated, status: 'done', skillsUsed: turnSkills }
                      : m,
                  ),
                }
              : c,
          ),
        }));

        // Background AI extraction of automatic follow-up tasks & useful real-time long-term memory
        if (accumulated.trim()) {
          void analyzeWorkspaceTurn(convId, {
            userMessage: promptText,
            assistantReply: accumulated,
            assistantId,
          });
        }

        // Optional automatic voice output on Home replies
        if (snapshot.settings.voice.voiceOutputEnabled && accumulated.trim()) {
          const voice = getVoiceForAssistant(assistantId, snapshot.settings);
          fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: accumulated, assistantId, voice }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { audioBase64?: string } | null) => {
              if (data?.audioBase64) {
                const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
                audio.volume = snapshot.settings.voice.volume;
                audio.playbackRate = snapshot.settings.voice.speechSpeed;
                audio.play().catch(() => {});
              }
            })
            .catch(() => {});
        }
      } catch (err) {
        if (controller.signal.aborted) {
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, status: 'stopped' } : m,
                    ),
                  }
                : c,
            ),
          }));
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to reach assistant.';
          setErrorBanner(msg);
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId ? { ...m, status: 'error', error: msg } : m,
                    ),
                  }
                : c,
            ),
          }));
        }
      } finally {
        setIsStreaming(false);
        abortRef.current = null;
      }
    },
    [analyzeWorkspaceTurn],
  );

  const handleSendMessage = (
    text: string,
    via: 'typed' | 'voice' = 'typed',
    attachments?: ChatAttachment[],
  ) => {
    const trimmed = text.trim();
    const validAttachments = attachments && attachments.length > 0 ? attachments : undefined;
    if (!trimmed && !validAttachments) return;
    const promptForModel = trimmed || 'Describe or help with the attached image.';

    let targetConvId = activeConv?.id;
    const now = new Date().toISOString();
    const turnSkills = deriveTurnSkills({
      settings: store.settings,
      hasImages: (validAttachments ?? []).some((a) => a.kind === 'image'),
      via,
      memoryCount: store.memories.length,
    });
    const userMsg = {
      id: `msg_${Date.now().toString(36)}_u`,
      role: 'user' as const,
      content: trimmed,
      timestamp: now,
      via,
      status: 'done' as const,
      attachments: validAttachments,
      skillsUsed: turnSkills,
    };

    const memCandidate =
      store.settings.ai.memoryEnabled && trimmed
        ? extractMemoryCandidateFromMessage(trimmed)
        : null;

    if (!targetConvId) {
      const created = createEmptyConversation();
      created.title = deriveConversationTitle(
        trimmed || validAttachments?.[0]?.name || 'Photo message',
      );
      created.messages = [userMsg];
      targetConvId = created.id;
      setStore((prev) => ({
        ...prev,
        conversations: [created, ...prev.conversations],
        memories: memCandidate
          ? addMemoryItem(
              prev.memories,
              memCandidate,
              'fact',
              resolveAllowedAssistant(prev.activeAssistant, prev.settings.ai.assistantAccess),
            )
          : prev.memories,
      }));
      setActiveConversationId(created.id);
    } else {
      setStore((prev) => ({
        ...prev,
        memories: memCandidate
          ? addMemoryItem(
              prev.memories,
              memCandidate,
              'fact',
              resolveAllowedAssistant(prev.activeAssistant, prev.settings.ai.assistantAccess),
            )
          : prev.memories,
        conversations: prev.conversations.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                title:
                  c.messages.length === 0
                    ? deriveConversationTitle(
                        trimmed || validAttachments?.[0]?.name || 'Photo message',
                      )
                    : c.title,
                updatedAt: now,
                messages: [...c.messages, userMsg],
              }
            : c,
        ),
      }));
    }

    setTimeout(() => {
      const snap = storeRef.current;
      streamAssistantReply(
        targetConvId!,
        promptForModel,
        resolveAllowedAssistant(snap.activeAssistant, snap.settings.ai.assistantAccess),
        via,
        validAttachments,
      );
    }, 0);
  };

  const handleRegenerateLast = () => {
    if (!activeConv || isStreaming) return;
    const lastUser = [...activeConv.messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    // Remove trailing assistant message(s) after that last user message
    const lastUserIdx = activeConv.messages.map((m) => m.id).lastIndexOf(lastUser.id);
    const trimmedMsgs = activeConv.messages.slice(0, lastUserIdx + 1);
    setStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === activeConv.id ? { ...c, messages: trimmedMsgs } : c,
      ),
    }));
    setTimeout(() => {
      const snap = storeRef.current;
      streamAssistantReply(
        activeConv.id,
        lastUser.content || 'Describe or help with the attached image.',
        resolveAllowedAssistant(snap.activeAssistant, snap.settings.ai.assistantAccess),
        'typed',
        lastUser.attachments,
      );
    }, 0);
  };

  const handleExportConversation = (convId: string) => {
    const conv = store.conversations.find((c) => c.id === convId);
    if (!conv) return;
    const blob = new Blob([JSON.stringify(conv, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'chat'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAllData = () => {
    const snapshot = buildExportSnapshot(store);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateProject = (input: {
    name: string;
    description: string;
    kind: ProjectKind;
    status: ProjectStatus;
    stack: string[];
    template: 'web' | 'python' | 'blank';
  }) => {
    const now = new Date().toISOString();
    const id = `proj_${Date.now().toString(36)}`;
    const gradients = [
      'linear-gradient(160deg,#F58A4B,#C2511F)',
      'linear-gradient(160deg,#F2A5A0,#D9694F)',
      'linear-gradient(160deg,#E9A25A,#B4481A)',
      'linear-gradient(160deg,#FFC48F,#E0762E)',
    ];
    let project: Project = {
      id,
      name: input.name,
      description: input.description,
      kind: input.kind,
      status: input.status,
      stack: input.stack.length > 0 ? input.stack : [input.template.toUpperCase()],
      tileGradient: gradients[store.projects.length % gradients.length],
      createdAt: now,
      updatedAt: now,
      files: [],
    };
    if (input.template === 'web') {
      project = upsertFileInProject(
        project,
        'index.html',
        `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>${input.name}</title>\n  <link rel="stylesheet" href="styles.css" />\n</head>\n<body>\n  <main class="card">\n    <h1>${input.name}</h1>\n    <p>${input.description}</p>\n    <button id="btn">Click me</button>\n  </main>\n  <script src="app.js"></script>\n</body>\n</html>`,
        false,
      );
      project = upsertFileInProject(
        project,
        'styles.css',
        `body { font-family: system-ui, sans-serif; background: #F7ECDF; color: #2A1F17; display: grid; place-items: center; min-height: 100vh; margin: 0; }\n.card { background: #fff; border: 1px solid #EBD3BC; border-radius: 20px; padding: 28px; max-width: 400px; text-align: center; }\nbutton { background: #C2511F; color: #fff; border: 0; padding: 10px 20px; border-radius: 10px; font-weight: 700; cursor: pointer; }`,
        false,
      );
      project = upsertFileInProject(
        project,
        'app.js',
        `document.getElementById('btn').addEventListener('click', () => console.log('Button clicked in ${input.name}!'));`,
        false,
      );
      project.lastFile = 'index.html';
    } else if (input.template === 'python') {
      project = upsertFileInProject(
        project,
        'main.py',
        `def main():\n    print("Hello from ${input.name}")\n\nif __name__ == "__main__":\n    main()\n`,
        false,
      );
      project.lastFile = 'main.py';
    } else {
      project = upsertFileInProject(
        project,
        'README.md',
        `# ${input.name}\n\n${input.description}\n`,
        false,
      );
      project.lastFile = 'README.md';
    }

    setStore((prev) => ({ ...prev, projects: [project, ...prev.projects] }));
  };

  const isVoiceDark = screen === 'live-voice' && effectiveTheme === 'dark';
  const showRightToggle = screen === 'home' || screen === 'ide';

  const handleToggleTheme = () => {
    setStore((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        appearance: {
          ...prev.settings.appearance,
          theme: effectiveTheme === 'dark' ? 'light' : 'dark',
        },
      },
    }));
  };

  const handleNewConversation = () => {
    const conv = createEmptyConversation();
    setStore((prev) => ({ ...prev, conversations: [conv, ...prev.conversations] }));
    setActiveConversationId(conv.id);
  };

  const handleSelectScreen = (next: ScreenId) => {
    if (next === 'settings') {
      setSettingsOpen(true);
      setComposerInputActive(false);
      return;
    }
    setSettingsOpen(false);
    if (next !== 'home') setComposerInputActive(false);
    if (next !== 'live-voice') setLiveTranscriptOpen(false);
    setScreen(next);
  };

  const hideMobileFooter = shouldHideMobileFooter({
    screen,
    settingsOpen,
    isInputFocused: composerInputActive,
    draftText: '',
    isDictating: false,
    isKeyboardOpen: virtualKeyboardOpen,
  });

  const activeConvHasMessages = (activeConv?.messages.length ?? 0) > 0;
  const desktopHeaderTitle =
    screen === 'home' && activeConvHasMessages
      ? activeConv?.title || ''
      : screen === 'ide'
        ? activeProject?.name || ''
        : '';
  const hasRightCapsuleAction = showRightToggle || screen === 'live-voice';
  const quickSearchResults = filterConversationsByQuery(store.conversations, quickSearchQuery);

  const isDarkUi = effectiveTheme === 'dark';
  const topButtonBg = isVoiceDark
    ? 'rgba(255,255,255,0.09)'
    : isDarkUi
      ? '#241810'
      : 'var(--bg-card-solid)';
  const topButtonShadow = isVoiceDark
    ? '0 2px 10px rgba(0,0,0,0.35)'
    : isDarkUi
      ? '0 2px 10px rgba(0,0,0,0.36), inset 0 1px 0 rgba(255,255,255,0.05)'
      : '0 1px 4px rgba(42,31,23,0.08), 0 0 0 1px rgba(42,31,23,0.05)';

  const switchAssistant = (id: AssistantId) => {
    setStore((prev) => ({
      ...prev,
      activeAssistant: resolveAllowedAssistant(id, prev.settings.ai.assistantAccess),
    }));
  };

  const renderAssistantSwitch = () => {
    const access = store.settings.ai.assistantAccess;
    if (access !== 'both') {
      const p = ASSISTANT_PROFILES[effectiveAssistant];
      const label = formatAssistantLabel(effectiveAssistant, store.settings);
      return (
        <div
          className="flex h-[42px] shrink-0 items-center rounded-full p-1 md:h-9"
          style={{
            backgroundColor: topButtonBg,
            boxShadow: topButtonShadow,
          }}
        >
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={`Active assistant ${label}. Open AI preferences`}
            title={`${label} (single-assistant mode — click to configure)`}
            className="jv-press jv-focus flex h-full items-center gap-2 rounded-full border-0 px-3.5 text-[12.5px] font-semibold whitespace-nowrap transition-all"
            style={{
              backgroundColor: p.accentHex,
              color: '#FFFFFF',
              boxShadow: 'var(--shadow-cta)',
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-white/90" aria-hidden="true" />
            <span>{label}</span>
          </button>
        </div>
      );
    }

    return (
      <div
        role="group"
        aria-label="Switch assistant"
        className="flex h-[42px] shrink-0 items-center gap-0.5 rounded-full p-1 md:h-9"
        style={{
          backgroundColor: topButtonBg,
          boxShadow: topButtonShadow,
        }}
      >
        {(['jarvis', 'hania'] as AssistantId[]).map((id) => {
          const on = effectiveAssistant === id;
          const p = ASSISTANT_PROFILES[id];
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => switchAssistant(id)}
              className="jv-press jv-focus h-full rounded-full border-0 px-3.5 text-[12.5px] font-semibold whitespace-nowrap transition-all"
              style={{
                backgroundColor: on ? p.accentHex : 'transparent',
                color: on ? '#FFFFFF' : isVoiceDark ? '#C9B29A' : 'var(--text-secondary)',
                boxShadow: on ? 'var(--shadow-cta)' : 'none',
              }}
            >
              {formatAssistantLabel(id, store.settings)}
            </button>
          );
        })}
      </div>
    );
  };

  const handleRootTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || settingsOpen || quickSearchOpen) {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    const isInteractiveChild = Boolean(
      target?.closest('input, textarea, select, pre, code, [data-testid="hologram-canvas"]'),
    );
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY, ignore: isInteractiveChild };
  };

  const handleRootTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.ignore || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const hasRightPanel = showRightToggle || screen === 'live-voice';
    const currentRightOpen = screen === 'live-voice' ? liveTranscriptOpen : rightOpen;
    const action = resolveHorizontalSwipeAction({
      startX: start.x,
      deltaX: t.clientX - start.x,
      deltaY: t.clientY - start.y,
      viewportWidth: window.innerWidth,
      leftOpen,
      rightOpen: currentRightOpen,
      hasRightPanel,
    });
    if (action === 'open-left') setLeftOpen(true);
    else if (action === 'close-left') setLeftOpen(false);
    else if (action === 'open-right') {
      if (screen === 'live-voice') setLiveTranscriptOpen(true);
      else setRightOpen(true);
    } else if (action === 'close-right') {
      if (screen === 'live-voice') setLiveTranscriptOpen(false);
      else setRightOpen(false);
    }
  };

  return (
    <div
      onTouchStart={handleRootTouchStart}
      onTouchEnd={handleRootTouchEnd}
      className={`flex h-full w-full overflow-hidden ${
        effectiveAssistant === 'hania' ? 'assistant-hania' : ''
      }`}
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Unified Primary Desktop Sidebar & Mobile Slide-Over Drawer */}
      <PrimarySidebar
        open={leftOpen}
        screen={screen}
        settingsOpen={settingsOpen}
        activeAssistant={effectiveAssistant}
        assistantNames={assistantNames}
        effectiveTheme={effectiveTheme}
        userName={store.settings.general.addressMeAs}
        conversations={store.conversations}
        projects={store.projects}
        activeConversationId={activeConv?.id || ''}
        memoryCount={store.memories.length}
        onSelectScreen={handleSelectScreen}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleTheme={handleToggleTheme}
        onExportAllData={handleExportAllData}
        onCloseSidebar={() => setLeftOpen(false)}
        onSelectConversation={setActiveConversationId}
        onOpenProject={(projectId) => {
          setActiveProjectId(projectId);
          setScreen('ide');
        }}
        onNewConversation={handleNewConversation}
        onRenameConversation={(id, title) =>
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) => (c.id === id ? { ...c, title } : c)),
          }))
        }
        onTogglePinConversation={(id) =>
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === id ? { ...c, pinned: !c.pinned } : c,
            ),
          }))
        }
        onDuplicateConversation={(id) => {
          const orig = store.conversations.find((c) => c.id === id);
          if (!orig) return;
          const copy: Conversation = {
            ...orig,
            id: `conv_${Date.now().toString(36)}`,
            title: `${orig.title} (Copy)`,
            pinned: false,
            updatedAt: new Date().toISOString(),
          };
          setStore((prev) => ({ ...prev, conversations: [copy, ...prev.conversations] }));
          setActiveConversationId(copy.id);
        }}
        onClearConversation={(id) =>
          setStore((prev) => ({
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === id ? { ...c, messages: [], updatedAt: new Date().toISOString() } : c,
            ),
          }))
        }
        onDeleteConversation={(id) => {
          setStore((prev) => {
            const rest = prev.conversations.filter((c) => c.id !== id);
            const next = rest.length > 0 ? rest : [createEmptyConversation()];
            if (activeConversationId === id) setActiveConversationId(next[0].id);
            return { ...prev, conversations: next };
          });
        }}
        onExportConversation={handleExportConversation}
      />

      {/* Right Workspace Column (Outer Canvas Backdrop + Claude-Style Top Bar + Seamless Rounded Sheet) */}
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        style={{
          backgroundColor: isVoiceDark
            ? effectiveAssistant === 'hania'
              ? '#060305'
              : '#030202'
            : 'var(--bg-canvas)',
        }}
      >
        {/* Claude-Style Realistic Top Navigation Bar */}
        <header
          className="grid h-[58px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3.5 md:h-[52px] md:px-4"
          style={{
            backgroundColor: 'transparent',
            color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
          }}
        >
          {/* Left slot: circular 2-line sidebar button + back + active title */}
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip content="Open sidebar (Ctrl+B)" side="bottom">
              <button
                type="button"
                onClick={() => setLeftOpen(true)}
                aria-label="Open sidebar"
                title="Open sidebar (Ctrl+B)"
                className={`jv-press jv-focus flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border-0 transition-all md:h-9 md:w-9 ${
                  leftOpen ? 'lg:hidden' : ''
                }`}
                style={{
                  backgroundColor: topButtonBg,
                  color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                  boxShadow: topButtonShadow,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <line
                    x1="4.5"
                    y1="7.5"
                    x2="15.5"
                    y2="7.5"
                    stroke="currentColor"
                    strokeWidth="1.85"
                    strokeLinecap="round"
                  />
                  <line
                    x1="4.5"
                    y1="12.5"
                    x2="11"
                    y2="12.5"
                    stroke="currentColor"
                    strokeWidth="1.85"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </Tooltip>

            {screen === 'brand' && (
              <button
                type="button"
                onClick={() => setScreen('home')}
                className="jv-press jv-focus flex h-[42px] shrink-0 items-center gap-1.5 rounded-full border-0 px-3.5 text-[13px] font-semibold transition-all md:h-9"
                style={{
                  backgroundColor: topButtonBg,
                  color: 'var(--text-secondary)',
                  boxShadow: topButtonShadow,
                }}
              >
                <ArrowLeft size={15} />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            {desktopHeaderTitle && (
              <span
                className="hidden max-w-[240px] truncate px-1 text-[13px] font-semibold lg:block"
                style={{ color: 'var(--text-secondary)' }}
              >
                {desktopHeaderTitle}
              </span>
            )}
          </div>

          {/* Center slot: Jarvis / Hania switcher (always preserved) */}
          <div className="flex justify-center">{renderAssistantSwitch()}</div>

          {/* Right slot: Claude-style realistic split-capsule (Search chats + Panel/Transcript) + PWA Install */}
          <div className="flex items-center justify-end gap-2">
            <PWAInstallButton />
            <div className="flex items-center gap-[2px]">
              <Tooltip content="Search chats (Ctrl+K)" side="bottom">
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearchQuery('');
                    setQuickSearchOpen(true);
                  }}
                  aria-label="Search chats"
                  title="Search chats (Ctrl+K)"
                  className={`jv-press jv-focus flex h-[42px] w-[44px] items-center justify-center border-0 transition-all md:h-9 md:w-10 ${
                    hasRightCapsuleAction ? 'rounded-l-full rounded-r-[8px]' : 'rounded-full'
                  }`}
                  style={{
                    backgroundColor: topButtonBg,
                    color: isVoiceDark ? '#FFE9D2' : 'var(--text-primary)',
                    boxShadow: topButtonShadow,
                  }}
                >
                  <Search size={18} strokeWidth={1.9} />
                </button>
              </Tooltip>

              {showRightToggle && (
                <Tooltip content={rightOpen ? 'Hide panel (Ctrl+Alt+B)' : 'Show panel (Ctrl+Alt+B)'} side="bottom">
                  <button
                    type="button"
                    onClick={() => setRightOpen((v) => !v)}
                    aria-label={rightOpen ? 'Close panel' : 'Open panel'}
                    aria-pressed={rightOpen}
                    title={rightOpen ? 'Hide panel (Ctrl+Alt+B)' : 'Show panel (Ctrl+Alt+B)'}
                    className="jv-press jv-focus flex h-[42px] w-[44px] items-center justify-center rounded-r-full rounded-l-[8px] border-0 transition-all md:h-9 md:w-10"
                    style={{
                      backgroundColor: rightOpen ? 'var(--bg-active)' : topButtonBg,
                      color: rightOpen ? 'var(--accent-strong)' : 'var(--text-primary)',
                      boxShadow: topButtonShadow,
                    }}
                  >
                    <PanelRight size={18} strokeWidth={1.9} />
                  </button>
                </Tooltip>
              )}

              {screen === 'live-voice' && (
                <Tooltip content={liveTranscriptOpen ? 'Close transcript' : 'Open transcript'} side="bottom">
                  <button
                    type="button"
                    onClick={() => setLiveTranscriptOpen((v) => !v)}
                    aria-label={liveTranscriptOpen ? 'Close transcript' : 'Open transcript'}
                    aria-pressed={liveTranscriptOpen}
                    title="Transcript"
                    className="jv-press jv-focus flex h-[42px] w-[44px] items-center justify-center rounded-r-full rounded-l-[8px] border-0 transition-all md:h-9 md:w-10"
                    style={{
                      backgroundColor: liveTranscriptOpen ? 'rgba(255,194,77,0.22)' : topButtonBg,
                      color: liveTranscriptOpen ? '#FFC24D' : '#FFE9D2',
                      boxShadow: topButtonShadow,
                    }}
                  >
                    <MessageSquare size={17} strokeWidth={1.9} />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
        </header>

        {/* Seamless Rounded Claude-Style Workspace Sheet (runs smoothly to bottom with zero footer separation) */}
        <div
          className={`flex min-h-0 flex-1 overflow-hidden rounded-t-[28px] border-0 md:mx-2.5 md:mb-2.5 md:rounded-[24px] md:border ${
            !isVoiceDark && screen === 'home' ? 'aura-sheet-bg' : ''
          }`}
          style={{
            backgroundColor: isVoiceDark
              ? effectiveAssistant === 'hania'
                ? '#060305'
                : '#030202'
              : screen === 'home'
                ? undefined
                : 'var(--bg-editor)',
            borderColor: isVoiceDark ? '#24180D' : 'var(--border-soft)',
            boxShadow: isVoiceDark
              ? '0 8px 32px rgba(0,0,0,0.65)'
              : '0 -1px 16px rgba(42,31,23,0.04)',
          }}
        >
          {screen === 'home' && (
            <HomeView
              conversations={store.conversations}
              activeConversationId={activeConv?.id || ''}
              activeAssistant={effectiveAssistant}
              memories={store.memories}
              projects={store.projects}
              settings={store.settings}
              rightOpen={rightOpen}
              isStreaming={isStreaming}
              analyzingWorkspace={analyzingWorkspace}
              errorBanner={errorBanner}
              onDismissError={() => setErrorBanner(null)}
              onSelectConversation={(id) => setActiveConversationId(id)}
              onClearConversation={(id) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === id ? { ...c, messages: [], updatedAt: new Date().toISOString() } : c,
                  ),
                }))
              }
              onExportConversation={handleExportConversation}
              onToggleTask={(convId, taskId) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          tasks: c.tasks.map((t) =>
                            t.id === taskId ? { ...t, done: !t.done } : t,
                          ),
                        }
                      : c,
                  ),
                }))
              }
              onAddTask={(convId, text) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? {
                          ...c,
                          tasks: [
                            ...c.tasks,
                            {
                              id: `t_${Date.now()}`,
                              text,
                              done: false,
                              source: 'manual',
                              createdAt: new Date().toISOString(),
                            },
                          ],
                        }
                      : c,
                  ),
                }))
              }
              onDeleteTask={(convId, taskId) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId
                      ? { ...c, tasks: c.tasks.filter((t) => t.id !== taskId) }
                      : c,
                  ),
                }))
              }
              onExtractWorkspaceIntel={(convId) => {
                const conv = storeRef.current.conversations.find((c) => c.id === convId);
                if (!conv || conv.messages.length === 0) return;
                const transcript = conv.messages
                  .slice(-10)
                  .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
                  .join('\n');
                void analyzeWorkspaceTurn(convId, {
                  transcript,
                  assistantId: resolveAllowedAssistant(
                    storeRef.current.activeAssistant,
                    storeRef.current.settings.ai.assistantAccess,
                  ),
                  captureTasks: true,
                  captureMemory: storeRef.current.settings.ai.memoryEnabled,
                });
              }}
              onLinkProject={(convId, projectId) =>
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === convId ? { ...c, projectId } : c,
                  ),
                }))
              }
              onAddMemory={(content, category) =>
                setStore((prev) => ({
                  ...prev,
                  memories: addMemoryItem(
                    prev.memories,
                    content,
                    category,
                    resolveAllowedAssistant(prev.activeAssistant, prev.settings.ai.assistantAccess),
                  ),
                }))
              }
              onDeleteMemory={(id) =>
                setStore((prev) => ({
                  ...prev,
                  memories: prev.memories.filter((m) => m.id !== id),
                }))
              }
              onSendMessage={handleSendMessage}
              onStopGeneration={() => abortRef.current?.abort()}
              onRegenerateLast={handleRegenerateLast}
              onUpdateAiSetting={(key, value) =>
                setStore((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, ai: { ...prev.settings.ai, [key]: value } },
                }))
              }
              onUpdateVoiceSetting={(key, value) =>
                setStore((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, voice: { ...prev.settings.voice, [key]: value } },
                }))
              }
              onOpenLiveVoice={() => setScreen('live-voice')}
              onOpenProjectInIde={(projectId) => {
                setActiveProjectId(projectId);
                setScreen('ide');
              }}
              onCloseRightPanel={() => setRightOpen(false)}
              onInputActiveChange={setComposerInputActive}
            />
          )}

          {screen === 'projects' && (
            <ProjectsHubView
              projects={store.projects}
              activeAssistant={effectiveAssistant}
              assistantDisplayName={resolveAssistantDisplayName(effectiveAssistant, store.settings)}
              onOpenProject={(id) => {
                setActiveProjectId(id);
                setScreen('ide');
              }}
              onCreateProject={handleCreateProject}
              onUpdateProject={(id, patch) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p,
                  ),
                }))
              }
              onDeleteProject={(id) =>
                setStore((prev) => {
                  const rest = prev.projects.filter((p) => p.id !== id);
                  if (activeProjectId === id) setActiveProjectId(rest[0]?.id || '');
                  return { ...prev, projects: rest };
                })
              }
            />
          )}

          {screen === 'ide' && (
            <IdeView
              project={activeProject}
              projects={store.projects}
              activeAssistant={effectiveAssistant}
              memories={store.memories}
              settings={store.settings}
              leftOpen={leftOpen}
              rightOpen={rightOpen}
              onSelectProject={setActiveProjectId}
              onSaveFile={(projectId, path, content) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? upsertFileInProject(p, path, content, true) : p,
                  ),
                }))
              }
              onCreateFile={(projectId, path, content = '') =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? upsertFileInProject(p, path, content, true) : p,
                  ),
                }))
              }
              onCreateFolder={(projectId, path) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) => {
                    if (p.id !== projectId) return p;
                    const node = createFolderNode(path);
                    if (p.files.some((f) => f.path === node.path)) return p;
                    return { ...p, files: [...p.files, node], updatedAt: new Date().toISOString() };
                  }),
                }))
              }
              onDeleteNode={(projectId, path) =>
                setStore((prev) => ({
                  ...prev,
                  projects: prev.projects.map((p) =>
                    p.id === projectId ? deleteNodeFromProject(p, path) : p,
                  ),
                }))
              }
              onOpenProjectsHub={() => setScreen('projects')}
              onCloseRightPanel={() => setRightOpen(false)}
              onSwitchAssistant={switchAssistant}
            />
          )}

          {screen === 'live-voice' && (
            <LiveVoiceView
              activeAssistant={effectiveAssistant}
              effectiveTheme={effectiveTheme}
              memories={store.memories}
              sharedMessages={activeConv?.messages ?? []}
              settings={store.settings}
              chatOpen={liveTranscriptOpen}
              onChatOpenChange={setLiveTranscriptOpen}
              onInputActiveChange={setComposerInputActive}
              onSwitchAssistant={switchAssistant}
              onAppendSharedMessage={(role, text, via) => {
                const targetId = activeConv?.id;
                if (!targetId) return;
                const now = new Date().toISOString();
                const voiceSkills = deriveTurnSkills({
                  settings: storeRef.current.settings,
                  hasImages: false,
                  via,
                  memoryCount: storeRef.current.memories.length,
                  responseContent: text,
                });
                setStore((prev) => ({
                  ...prev,
                  conversations: prev.conversations.map((c) =>
                    c.id === targetId
                      ? {
                          ...c,
                          updatedAt: now,
                          messages: [
                            ...c.messages,
                            {
                              id: `lv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                              role,
                              assistantId:
                                role === 'assistant'
                                  ? resolveAllowedAssistant(
                                      prev.activeAssistant,
                                      prev.settings.ai.assistantAccess,
                                    )
                                  : undefined,
                              content: text,
                              timestamp: now,
                              via,
                              status: 'done',
                              skillsUsed: voiceSkills,
                            },
                          ],
                        }
                      : c,
                  ),
                }));
                if (role === 'assistant' && text.trim()) {
                  const convSnap = storeRef.current.conversations.find((c) => c.id === targetId);
                  const lastUser = [...(convSnap?.messages ?? [])]
                    .reverse()
                    .find((m) => m.role === 'user');
                  void analyzeWorkspaceTurn(targetId, {
                    userMessage: lastUser?.content ?? '',
                    assistantReply: text,
                    assistantId: resolveAllowedAssistant(
                      storeRef.current.activeAssistant,
                      storeRef.current.settings.ai.assistantAccess,
                    ),
                  });
                }
              }}
            />
          )}

          {screen === 'brand' && (
            <BrandView
              activeAssistant={effectiveAssistant}
              assistantAccess={store.settings.ai.assistantAccess}
              assistantNames={assistantNames}
              onSelectAssistant={switchAssistant}
            />
          )}
        </div>
      </div>

      {/* Seamless Claude-Style Icons-Only Mobile Footer */}
      <MobileFooterNav
        screen={screen}
        settingsOpen={settingsOpen}
        activeAssistant={effectiveAssistant}
        effectiveTheme={effectiveTheme}
        hidden={hideMobileFooter}
        onSelectScreen={handleSelectScreen}
        onOpenSettings={() => {
          setComposerInputActive(false);
          setSettingsOpen(true);
        }}
      />

      {/* Centered Claude AI-style Settings Modal */}
      {settingsOpen && (
        <SettingsView
          settings={store.settings}
          memories={store.memories}
          onSaveSettings={(next: AppSettings) =>
            setStore((prev) => ({
              ...prev,
              settings: next,
              activeAssistant: resolveAllowedAssistant(prev.activeAssistant, next.ai.assistantAccess),
            }))
          }
          onAddMemory={(content, category) =>
            setStore((prev) => ({
              ...prev,
              memories: addMemoryItem(
                prev.memories,
                content,
                category,
                resolveAllowedAssistant(prev.activeAssistant, prev.settings.ai.assistantAccess),
              ),
            }))
          }
          onDeleteMemory={(id) =>
            setStore((prev) => ({
              ...prev,
              memories: prev.memories.filter((m) => m.id !== id),
            }))
          }
          onClearMemories={() => setStore((prev) => ({ ...prev, memories: [] }))}
          onClearAllHistory={() => {
            const fresh = createEmptyConversation();
            setStore((prev) => ({ ...prev, conversations: [fresh] }));
            setActiveConversationId(fresh.id);
          }}
          onExportAllData={handleExportAllData}
          onImportAllData={(jsonText) => {
            const parsed = parseImportSnapshot(jsonText);
            if (!parsed) return false;
            setStore(parsed);
            setActiveConversationId(parsed.conversations[0]?.id || '');
            setActiveProjectId(parsed.projects[0]?.id || '');
            return true;
          }}
          onResetAllData={() => {
            clearPersistedState();
            setStore(INITIAL_STATE);
            setActiveConversationId(INITIAL_STATE.conversations[0].id);
            setActiveProjectId(INITIAL_STATE.projects[0].id);
          }}
          onOpenBrand={() => setScreen('brand')}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {/* Quick Search Chats Modal */}
      {quickSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search chats"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-16 sm:pt-24"
          onClick={() => setQuickSearchOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="fade-up w-full max-w-md overflow-hidden rounded-2xl border"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-menu)',
              color: 'var(--text-primary)',
            }}
          >
            <div
              className="flex items-center gap-2.5 border-b px-3.5 py-2.5"
              style={{ borderColor: 'var(--border-soft)' }}
            >
              <Search size={16} style={{ color: 'var(--text-muted)' }} />
              <input
                autoFocus
                aria-label="Search conversations"
                placeholder="Search chats by title or message…"
                value={quickSearchQuery}
                onChange={(e) => setQuickSearchQuery(e.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                aria-label="Close search"
                className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="max-h-[320px] overflow-y-auto p-1.5">
              <button
                type="button"
                onClick={() => {
                  handleNewConversation();
                  handleSelectScreen('home');
                  setQuickSearchOpen(false);
                }}
                className="jv-hover jv-focus mb-1 flex h-10 w-full items-center gap-2.5 rounded-xl border-0 bg-transparent px-3 text-left text-[13.5px] font-semibold"
                style={{ color: 'var(--accent-strong)' }}
              >
                <Plus size={15} />
                <span>Start a new chat</span>
              </button>

              {quickSearchResults.map((conv) => {
                const isSelected = conv.id === activeConv?.id && screen === 'home';
                const lastLine = conv.messages[conv.messages.length - 1]?.content ?? '';
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setActiveConversationId(conv.id);
                      handleSelectScreen('home');
                      setQuickSearchOpen(false);
                    }}
                    className="jv-hover jv-focus flex w-full items-center gap-2.5 rounded-xl border-0 px-3 py-2 text-left transition-colors"
                    style={{
                      backgroundColor: isSelected ? 'var(--bg-active-soft)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <MessageSquare
                      size={15}
                      className="shrink-0"
                      style={{ color: isSelected ? 'var(--accent-strong)' : 'var(--text-faint)' }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold">{conv.title}</span>
                      {lastLine && (
                        <span
                          className="block truncate text-[11.5px]"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          {lastLine}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}

              {quickSearchResults.length === 0 && (
                <div
                  className="px-3 py-6 text-center text-[13px] font-medium"
                  style={{ color: 'var(--text-faint)' }}
                >
                  No matching conversations
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
