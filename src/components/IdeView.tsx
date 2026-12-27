import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Play,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AssistantId,
  IdeAssistAction,
  IdeChatEntry,
  MemoryItem,
  Project,
} from '../types.ts';
import {
  ASSISTANT_PROFILES,
  formatAssistantLabel,
  resolveAssistantDisplayName,
} from '../utils/assistant.ts';
import {
  buildProjectPreviewHtml,
  buildSortedTreeRows,
  getBaseName,
  normalizeRelativePath,
} from '../utils/projects.ts';
import {
  computeLineDiffStats,
  detectLanguage,
  getFileIconColor,
  tokenizeLine,
  type SyntaxToken,
} from '../utils/syntax.ts';
import { AuraOrb } from './AuraOrb.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { ConfirmModal } from './ConfirmModal.tsx';
import { apiUrl } from '../utils/appRelease.ts';

interface IdeViewProps {
  project: Project | null;
  projects: Project[];
  activeAssistant: AssistantId;
  memories: MemoryItem[];
  settings: AppSettings;
  leftOpen: boolean;
  rightOpen: boolean;
  onSelectProject: (projectId: string) => void;
  onSaveFile: (projectId: string, path: string, content: string) => void;
  onCreateFile: (projectId: string, path: string, content?: string) => void;
  onCreateFolder: (projectId: string, path: string) => void;
  onDeleteNode: (projectId: string, path: string) => void;
  onOpenProjectsHub: () => void;
  onCloseRightPanel: () => void;
  onSwitchAssistant: (id: AssistantId) => void;
}

interface ConsoleEntry {
  id: string;
  level: 'log' | 'warn' | 'error' | 'info';
  text: string;
  time: string;
}

function tokenVar(kind: SyntaxToken['kind']): string {
  switch (kind) {
    case 'comment':
      return 'var(--syn-comment)';
    case 'string':
      return 'var(--syn-string)';
    case 'keyword':
      return 'var(--syn-keyword)';
    case 'number':
      return 'var(--syn-number)';
    case 'fn':
      return 'var(--syn-fn)';
    case 'type':
      return 'var(--syn-type)';
    case 'tag':
      return 'var(--syn-tag)';
    default:
      return 'var(--syn-plain)';
  }
}

export const IdeView: React.FC<IdeViewProps> = ({
  project,
  projects,
  activeAssistant,
  memories,
  settings,
  leftOpen,
  rightOpen,
  onSelectProject,
  onSaveFile,
  onCreateFile,
  onCreateFolder,
  onDeleteNode,
  onOpenProjectsHub,
  onCloseRightPanel,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    src: true,
    'src/components': true,
    'src/lib': true,
  });
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [centerMode, setCenterMode] = useState<'code' | 'preview'>('code');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [bottomOpen, setBottomOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<'console' | 'problems' | 'output'>('console');
  const [consoleLogs, setConsoleLogs] = useState<ConsoleEntry[]>([
    {
      id: 'init',
      level: 'info',
      text: 'Project workspace ready. Press Run to preview HTML/CSS/JS projects.',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // Create file/folder inline state
  const [creatingKind, setCreatingKind] = useState<'file' | 'folder' | null>(null);
  const [newNodePath, setNewNodePath] = useState('');
  const [deletePath, setDeletePath] = useState<string | null>(null);

  // Cursor info
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [selectionText, setSelectionText] = useState('');

  // AI coding assistant panel
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiEntries, setAiEntries] = useState<IdeChatEntry[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const lastFailedIdeRef = useRef<{ action: IdeAssistAction; prompt: string } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const aiEndRef = useRef<HTMLDivElement>(null);

  const [isXlScreen, setIsXlScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = (ev: MediaQueryListEvent) => setIsXlScreen(ev.matches);
    setIsXlScreen(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (!rightOpen || isXlScreen) return;
    const origOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRightPanel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = origOverflow;
    };
  }, [rightOpen, isXlScreen, onCloseRightPanel]);

  const profile = ASSISTANT_PROFILES[activeAssistant];
  const assistantDisplayName = resolveAssistantDisplayName(activeAssistant, settings);
  const assistantDisplayLabel = formatAssistantLabel(activeAssistant, settings);

  // Reset active tabs when switching projects
  useEffect(() => {
    if (!project) return;
    const files = project.files.filter((f) => f.type === 'file');
    const preferred =
      project.lastFile && files.some((f) => f.path === project.lastFile)
        ? project.lastFile
        : files[0]?.path || '';
    const initialTabs = preferred
      ? [preferred, ...files.filter((f) => f.path !== preferred).slice(0, 2).map((f) => f.path)]
      : [];
    setOpenTabs(initialTabs);
    setActivePath(preferred);
    setDrafts({});
    setCenterMode('code');
    setAiEntries([]);
    setAiError(null);
  }, [project?.id]);

  // Listen for sandboxed iframe console messages
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.source !== 'jarvis-preview') return;
      const level = (
        ev.data.level === 'error' || ev.data.level === 'warn' ? ev.data.level : 'log'
      ) as ConsoleEntry['level'];
      setConsoleLogs((prev) => [
        ...prev.slice(-80),
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          level,
          text: String(ev.data.text ?? ''),
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    aiEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiEntries.length, aiBusy]);

  const treeRows = useMemo(
    () => (project ? buildSortedTreeRows(project.files, expanded) : []),
    [project, expanded],
  );

  const activeFile = project?.files.find((f) => f.type === 'file' && f.path === activePath);
  const currentContent = activeFile
    ? drafts[activeFile.path] !== undefined
      ? drafts[activeFile.path]
      : (activeFile.content ?? '')
    : '';
  const isDirty = activeFile
    ? drafts[activeFile.path] !== undefined && drafts[activeFile.path] !== (activeFile.content ?? '')
    : false;
  const activeLang = activeFile ? detectLanguage(activeFile.name) : 'Plain text';
  const codeLines = useMemo(() => currentContent.split('\n'), [currentContent]);

  // Basic real problem detection (JSON syntax check)
  const problems = useMemo(() => {
    if (!project) return [];
    const found: Array<{ file: string; message: string }> = [];
    for (const f of project.files) {
      if (f.type !== 'file') continue;
      if (f.name.toLowerCase().endsWith('.json')) {
        const text = drafts[f.path] !== undefined ? drafts[f.path] : (f.content ?? '');
        try {
          JSON.parse(text);
        } catch (err) {
          found.push({
            file: f.path,
            message: err instanceof Error ? err.message : 'Invalid JSON syntax',
          });
        }
      }
    }
    return found;
  }, [project, drafts]);

  const previewHtml = useMemo(() => {
    if (!project) return null;
    const withDrafts: Project = {
      ...project,
      files: project.files.map((f) =>
        f.type === 'file' && drafts[f.path] !== undefined
          ? { ...f, content: drafts[f.path] }
          : f,
      ),
    };
    return buildProjectPreviewHtml(withDrafts);
  }, [project, drafts, previewNonce]);

  const handleSaveCurrent = () => {
    if (!project || !activeFile) return;
    onSaveFile(project.id, activeFile.path, currentContent);
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[activeFile.path];
      return next;
    });
    setConsoleLogs((prev) => [
      ...prev.slice(-80),
      {
        id: `save_${Date.now()}`,
        level: 'info',
        text: `Saved ${activeFile.path}`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const handleRunPreview = () => {
    if (!project) return;
    if (isDirty) handleSaveCurrent();
    if (!previewHtml) {
      setBottomOpen(true);
      setBottomTab('console');
      setConsoleLogs((prev) => [
        ...prev.slice(-80),
        {
          id: `run_${Date.now()}`,
          level: 'warn',
          text: 'No HTML entry file found for live preview. Create an index.html file to run a web preview.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return;
    }
    setCenterMode('preview');
    setPreviewNonce((n) => n + 1);
    setBottomOpen(true);
    setBottomTab('console');
    setConsoleLogs((prev) => [
      ...prev.slice(-80),
      {
        id: `run_${Date.now()}`,
        level: 'info',
        text: `Running live preview for ${project.name}…`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const handleOpenFile = (path: string) => {
    setActivePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path]));
    setCenterMode('code');
  };

  const handleCloseTab = (path: string) => {
    setOpenTabs((prev) => {
      const rest = prev.filter((p) => p !== path);
      if (activePath === path) setActivePath(rest[0] || '');
      return rest;
    });
  };

  const handleCreateNodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !creatingKind) return;
    const norm = normalizeRelativePath(newNodePath);
    if (!norm) {
      setCreatingKind(null);
      return;
    }
    if (creatingKind === 'folder') {
      onCreateFolder(project.id, norm);
      setExpanded((prev) => ({ ...prev, [norm]: true }));
    } else {
      const starter = norm.endsWith('.html')
        ? `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>${getBaseName(norm)}</title>\n</head>\n<body>\n  <h1>Hello from ${project.name}</h1>\n</body>\n</html>\n`
        : norm.endsWith('.json')
          ? '{\n  \n}\n'
          : '';
      onCreateFile(project.id, norm, starter);
      const parts = norm.split('/');
      if (parts.length > 1) {
        const nextExp: Record<string, boolean> = {};
        for (let i = 1; i < parts.length; i++) {
          nextExp[parts.slice(0, i).join('/')] = true;
        }
        setExpanded((prev) => ({ ...prev, ...nextExp }));
      }
      handleOpenFile(norm);
    }
    setNewNodePath('');
    setCreatingKind(null);
  };

  const updateCursorStats = (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? start;
    const before = el.value.slice(0, start);
    const lines = before.split('\n');
    setCursor({ line: lines.length, col: lines[lines.length - 1].length + 1 });
    setSelectionText(end > start ? el.value.slice(start, end) : '');
  };

  const handleRunAssist = async (
    action: IdeAssistAction,
    customPrompt?: string,
    preferFallback = false,
  ) => {
    if (!project || aiBusy) return;
    const prompt = (customPrompt ?? aiPrompt).trim();
    if (!prompt && action === 'chat') return;

    const displayPrompt =
      prompt ||
      (action === 'explain'
        ? selectionText
          ? 'Explain the selected code.'
          : `Explain ${activeFile?.name || 'this file'}.`
        : action === 'debug'
          ? `Debug and fix issues in ${activeFile?.name || 'this file'}.`
          : action === 'refactor'
            ? `Refactor ${activeFile?.name || 'this file'} for clarity.`
            : action === 'suggest'
              ? `Suggest improvements for ${activeFile?.name || 'this file'}.`
              : `Generate code for ${activeFile?.name || project.name}.`);

    if (!preferFallback) {
      setAiEntries((prev) => [
        ...prev,
        {
          id: `u_${Date.now()}`,
          role: 'user',
          content: displayPrompt,
          timestamp: new Date().toISOString(),
          action,
        },
      ]);
      if (!customPrompt) setAiPrompt('');
    }
    setAiBusy(true);
    setAiError(null);
    lastFailedIdeRef.current = null;

    try {
      const resp = await fetch(apiUrl('/api/ide/assist'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: displayPrompt,
          action,
          assistantId: activeAssistant,
          projectName: project.name,
          projectFiles: project.files.filter((f) => f.type === 'file').map((f) => f.path),
          activeFilePath: activeFile?.path || '',
          activeFileContent: currentContent,
          selectedCode: selectionText,
          addressMeAs: settings.general.addressMeAs,
          memories: settings.ai.useMemoryInReplies ? memories : [],
          useMemory: settings.ai.useMemoryInReplies,
          jarvisName: settings.ai.jarvisName,
          haniaName: settings.ai.haniaName,
          assistantAccess: settings.ai.assistantAccess,
          preferFallback,
        }),
      });
      const data = (await resp.json()) as {
        reply?: string;
        proposedCode?: string | null;
        summary?: string;
        error?: string;
      };
      if (!resp.ok || data.error) {
        throw new Error(data.error || 'AI coding assistant failed.');
      }

      const diff =
        data.proposedCode && activeFile
          ? (() => {
              const stats = computeLineDiffStats(currentContent, data.proposedCode);
              return {
                id: `diff_${Date.now()}`,
                filePath: activeFile.path,
                summary: data.summary || `Updated ${activeFile.name}`,
                originalContent: currentContent,
                proposedContent: data.proposedCode,
                additions: stats.additions,
                deletions: stats.deletions,
                status: 'pending' as const,
              };
            })()
          : undefined;

      setAiEntries((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          assistantId: activeAssistant,
          content: data.reply || 'Done.',
          timestamp: new Date().toISOString(),
          action,
          steps: [
            `Inspected ${project.name} (${project.files.filter((f) => f.type === 'file').length} files)`,
            activeFile ? `Analyzed ${activeFile.path}` : 'Reviewed project structure',
            diff ? `Prepared edit for ${activeFile?.name}` : 'Composed guidance',
          ],
          diff,
        },
      ]);
    } catch (err) {
      lastFailedIdeRef.current = { action, prompt: displayPrompt };
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI coding assistant.');
    } finally {
      setAiBusy(false);
    }
  };

  const applyDiff = (entryId: string) => {
    if (!project) return;
    const entry = aiEntries.find((e) => e.id === entryId);
    if (!entry?.diff) return;
    onSaveFile(project.id, entry.diff.filePath, entry.diff.proposedContent);
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[entry.diff!.filePath];
      return next;
    });
    setAiEntries((prev) =>
      prev.map((e) =>
        e.id === entryId && e.diff ? { ...e, diff: { ...e.diff, status: 'applied' } } : e,
      ),
    );
  };

  const rejectDiff = (entryId: string) => {
    setAiEntries((prev) =>
      prev.map((e) =>
        e.id === entryId && e.diff ? { ...e, diff: { ...e.diff, status: 'rejected' } } : e,
      ),
    );
  };

  if (!project) {
    return (
      <main className="aura-stage-bg flex flex-1 flex-col items-center justify-center p-6 text-center">
        <h1 className="text-[24px] font-extrabold">No project selected</h1>
        <p className="mt-2 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
          Open or create a project in Projects Hub to launch the IDE.
        </p>
        <button
          type="button"
          onClick={onOpenProjectsHub}
          className="jv-focus mt-4 h-10 rounded-xl border-0 px-5 text-[13.5px] font-extrabold text-white"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          Open Projects Hub
        </button>
      </main>
    );
  }

  const modifiedCount = project.files.filter((f) => f.modified || drafts[f.path] !== undefined).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-14 md:pb-0">
      {/* Main 3-column IDE workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* EXPLORER */}
        {leftOpen && (
          <aside
            aria-label="Explorer"
            className="hidden w-[250px] shrink-0 flex-col border-r md:flex"
            style={{
              backgroundColor: 'var(--bg-sidebar)',
              borderColor: 'var(--border-main)',
            }}
          >
            <div className="flex items-center justify-between px-3 pt-3 pb-1.5">
              <span
                className="text-[11px] font-extrabold tracking-[0.1em]"
                style={{ color: 'var(--text-faint)' }}
              >
                EXPLORER
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="New file"
                  title="New file"
                  onClick={() => {
                    setCreatingKind('file');
                    setNewNodePath('');
                  }}
                  className="jv-hover jv-focus flex h-6 w-6 items-center justify-center rounded-md border-0 bg-transparent"
                  style={{ color: 'var(--text-icon)' }}
                >
                  <FilePlus size={14} />
                </button>
                <button
                  type="button"
                  aria-label="New folder"
                  title="New folder"
                  onClick={() => {
                    setCreatingKind('folder');
                    setNewNodePath('');
                  }}
                  className="jv-hover jv-focus flex h-6 w-6 items-center justify-center rounded-md border-0 bg-transparent"
                  style={{ color: 'var(--text-icon)' }}
                >
                  <FolderPlus size={14} />
                </button>
              </div>
            </div>

            {/* Project switcher dropdown */}
            <div className="px-2.5 pb-1.5">
              <select
                aria-label="Switch project"
                value={project.id}
                onChange={(e) => onSelectProject(e.target.value)}
                className="jv-focus h-8 w-full rounded-lg border px-2 text-[12px] font-extrabold uppercase tracking-wide outline-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-main)',
                  color: 'var(--text-primary)',
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {creatingKind && (
              <form onSubmit={handleCreateNodeSubmit} className="px-2.5 pb-2">
                <input
                  autoFocus
                  value={newNodePath}
                  onChange={(e) => setNewNodePath(e.target.value)}
                  onBlur={() => {
                    if (!newNodePath.trim()) setCreatingKind(null);
                  }}
                  placeholder={creatingKind === 'file' ? 'src/hello.js' : 'src/utils'}
                  className="jv-focus h-7 w-full rounded-md border px-2 font-mono text-[12px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--accent)',
                    color: 'var(--text-primary)',
                  }}
                />
              </form>
            )}

            <div role="tree" aria-label="Project files" className="min-h-0 flex-1 overflow-y-auto py-1">
              {treeRows.map(({ node, depth }) => {
                const isFolder = node.type === 'folder';
                const isOpen = !!expanded[node.path];
                const isActive = !isFolder && activePath === node.path;
                const isNodeDirty = drafts[node.path] !== undefined;

                return (
                  <div
                    key={node.id}
                    className={`group flex h-[27px] cursor-pointer items-center gap-1.5 pr-2 text-[13px] ${
                      isActive ? 'font-bold' : 'jv-hover font-medium'
                    }`}
                    style={{
                      paddingLeft: 10 + depth * 14,
                      backgroundColor: isActive ? 'var(--bg-active)' : undefined,
                      color: 'var(--text-primary)',
                    }}
                    onClick={() => {
                      if (isFolder) {
                        setExpanded((prev) => ({ ...prev, [node.path]: !prev[node.path] }));
                      } else {
                        handleOpenFile(node.path);
                      }
                    }}
                  >
                    {isFolder ? (
                      <>
                        {isOpen ? (
                          <ChevronDown size={13} style={{ color: 'var(--text-faint)' }} />
                        ) : (
                          <ChevronRight size={13} style={{ color: 'var(--text-faint)' }} />
                        )}
                        <Folder
                          size={14}
                          className="shrink-0"
                          style={{ color: 'var(--accent)', fill: '#F2C9A0' }}
                        />
                      </>
                    ) : (
                      <>
                        <span className="w-[13px] shrink-0" />
                        <FileText
                          size={14}
                          className="shrink-0"
                          style={{ color: getFileIconColor(node.name) }}
                        />
                      </>
                    )}
                    <span className="min-w-0 flex-1 truncate">{node.name}</span>
                    {(node.modified || isNodeDirty) && (
                      <span
                        className="text-[10.5px] font-extrabold"
                        style={{ color: 'var(--status-ok-text)' }}
                      >
                        M
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletePath(node.path);
                      }}
                      className="rounded border-0 bg-transparent p-0.5 opacity-0 group-hover:opacity-100"
                      style={{ color: 'var(--status-danger)' }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div
              className="flex items-center justify-between border-t px-3 py-2 text-[11.5px] font-bold"
              style={{
                borderColor: 'var(--border-main)',
                color: 'var(--text-muted)',
              }}
            >
              <span>main</span>
              <span style={{ color: 'var(--status-ok-text)' }}>{modifiedCount} changed</span>
            </div>
          </aside>
        )}

        {/* CENTER EDITOR / PREVIEW */}
        <section
          aria-label="Editor"
          className="flex min-w-0 flex-1 flex-col"
          style={{ backgroundColor: 'var(--bg-editor)' }}
        >
          {/* Tabs + Action bar */}
          <div
            className="flex h-9 shrink-0 items-center justify-between border-b"
            style={{
              backgroundColor: 'var(--bg-activity)',
              borderColor: 'var(--border-main)',
            }}
          >
            <div role="tablist" aria-label="Open files" className="flex h-full min-w-0 overflow-x-auto">
              {openTabs.map((path) => {
                const name = getBaseName(path);
                const on = activePath === path && centerMode === 'code';
                const tabDirty = drafts[path] !== undefined;
                return (
                  <div
                    key={path}
                    className="flex h-full shrink-0 items-center border-r border-t-2"
                    style={{
                      backgroundColor: on ? 'var(--bg-editor)' : 'transparent',
                      borderTopColor: on ? 'var(--accent)' : 'transparent',
                      borderRightColor: 'var(--border-main)',
                    }}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => {
                        setActivePath(path);
                        setCenterMode('code');
                      }}
                      className="jv-focus-inset flex h-full items-center gap-1.5 border-0 bg-transparent pr-1 pl-3 text-[12.5px] font-bold"
                      style={{ color: on ? 'var(--text-primary)' : 'var(--text-muted)' }}
                    >
                      <FileText size={13} style={{ color: getFileIconColor(name) }} />
                      {name}
                      {tabDirty && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Close ${name}`}
                      onClick={() => handleCloseTab(path)}
                      className="jv-hover jv-focus mr-1.5 flex h-5 w-5 items-center justify-center rounded border-0 bg-transparent"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center gap-1 px-2">
              <button
                type="button"
                onClick={handleSaveCurrent}
                disabled={!isDirty}
                title="Save file (Ctrl+S)"
                className="jv-hover jv-focus flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-bold"
                style={{
                  borderColor: 'var(--border-input)',
                  backgroundColor: 'var(--bg-card-solid)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Save size={12} /> Save
              </button>
              <button
                type="button"
                onClick={() => setCenterMode(centerMode === 'preview' ? 'code' : 'preview')}
                className="jv-hover jv-focus flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-bold"
                style={{
                  borderColor: 'var(--border-input)',
                  backgroundColor:
                    centerMode === 'preview' ? 'var(--bg-active)' : 'var(--bg-card-solid)',
                  color:
                    centerMode === 'preview' ? 'var(--accent-strong)' : 'var(--text-secondary)',
                }}
              >
                {centerMode === 'preview' ? <Code2 size={12} /> : <Eye size={12} />}
                {centerMode === 'preview' ? 'Code' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={handleRunPreview}
                className="jv-focus flex h-7 items-center gap-1 rounded-md border-0 px-2.5 text-[11.5px] font-extrabold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Play size={11} fill="currentColor" /> Run
              </button>
            </div>
          </div>

          {/* Breadcrumb */}
          <div
            className="flex h-7 shrink-0 items-center justify-between border-b px-4 text-[12px] font-semibold"
            style={{
              borderColor: 'var(--border-soft)',
              color: 'var(--text-muted)',
            }}
          >
            <span className="truncate">
              {centerMode === 'preview'
                ? `${project.name} › Live Preview`
                : activeFile
                  ? `${project.name} › ${activeFile.path.replace(/\//g, ' › ')}`
                  : 'No file open'}
            </span>
            {isDirty && (
              <span
                className="rounded-full px-2 py-0.5 text-[10.5px] font-extrabold"
                style={{
                  backgroundColor: 'var(--bg-active-soft)',
                  color: 'var(--accent-strong)',
                }}
              >
                Unsaved changes
              </span>
            )}
          </div>

          {/* Editor or Preview Surface */}
          <div className="relative min-h-0 flex-1 overflow-hidden">
            {centerMode === 'preview' ? (
              previewHtml ? (
                <iframe
                  key={previewNonce}
                  title="Project live preview"
                  sandbox="allow-scripts"
                  srcDoc={previewHtml}
                  className="h-full w-full border-0 bg-white"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                  <p className="text-[14px] font-bold">No HTML preview file found</p>
                  <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    Add an <code className="font-mono">index.html</code> file to preview this
                    project live.
                  </p>
                </div>
              )
            ) : activeFile ? (
              <div className="relative flex h-full w-full overflow-hidden font-mono text-[13px] leading-[22px]">
                {/* Line numbers */}
                <div
                  ref={gutterRef}
                  aria-hidden="true"
                  className="w-12 shrink-0 overflow-hidden py-3 pr-3 text-right select-none"
                  style={{ color: 'var(--text-faint)' }}
                >
                  {codeLines.map((_, idx) => (
                    <div key={idx} className="h-[22px]">
                      {idx + 1}
                    </div>
                  ))}
                </div>

                {/* Overlaid syntax-highlighted pre + real editable textarea */}
                <div className="relative min-w-0 flex-1 overflow-hidden">
                  <pre
                    ref={highlightRef}
                    aria-hidden="true"
                    className="pointer-events-none m-0 h-full w-full overflow-hidden px-2 py-3 whitespace-pre"
                  >
                    {codeLines.map((line, i) => (
                      <div key={i} className="h-[22px]">
                        {tokenizeLine(line, activeLang).map((tok, j) => (
                          <span
                            key={j}
                            style={{
                              color: tokenVar(tok.kind),
                              fontStyle: tok.kind === 'comment' ? 'italic' : 'normal',
                            }}
                          >
                            {tok.text}
                          </span>
                        ))}
                      </div>
                    ))}
                  </pre>

                  <textarea
                    ref={textareaRef}
                    aria-label={`Edit ${activeFile.path}`}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="off"
                    autoCorrect="off"
                    value={currentContent}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((prev) => ({ ...prev, [activeFile.path]: val }));
                      updateCursorStats(e.target);
                    }}
                    onClick={(e) => updateCursorStats(e.currentTarget)}
                    onKeyUp={(e) => updateCursorStats(e.currentTarget)}
                    onSelect={(e) => updateCursorStats(e.currentTarget)}
                    onScroll={(e) => {
                      const t = e.currentTarget;
                      if (highlightRef.current) {
                        highlightRef.current.scrollTop = t.scrollTop;
                        highlightRef.current.scrollLeft = t.scrollLeft;
                      }
                      if (gutterRef.current) {
                        gutterRef.current.scrollTop = t.scrollTop;
                      }
                    }}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                        e.preventDefault();
                        handleSaveCurrent();
                      } else if (e.key === 'Tab') {
                        e.preventDefault();
                        const el = e.currentTarget;
                        const start = el.selectionStart;
                        const end = el.selectionEnd;
                        const next = `${el.value.slice(0, start)}  ${el.value.slice(end)}`;
                        setDrafts((prev) => ({ ...prev, [activeFile.path]: next }));
                        requestAnimationFrame(() => {
                          el.selectionStart = el.selectionEnd = start + 2;
                        });
                      }
                    }}
                    className="absolute inset-0 m-0 h-full w-full resize-none overflow-auto border-0 bg-transparent px-2 py-3 font-mono text-[13px] leading-[22px] whitespace-pre text-transparent outline-none"
                    style={{ caretColor: 'var(--text-primary)' }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center p-6 text-center">
                <p className="text-[14px] font-bold">Select a file from Explorer</p>
              </div>
            )}
          </div>

          {/* Bottom Panel: Console / Problems / Output */}
          {bottomOpen && (
            <div
              className="flex h-[160px] shrink-0 flex-col border-t"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--border-main)',
              }}
            >
              <div className="flex h-8 shrink-0 items-center justify-between px-3">
                <div role="tablist" className="flex gap-1">
                  {(
                    [
                      ['console', 'CONSOLE'],
                      ['problems', `PROBLEMS (${problems.length})`],
                      ['output', 'OUTPUT'],
                    ] as const
                  ).map(([id, label]) => {
                    const on = bottomTab === id;
                    return (
                      <button
                        key={id}
                        role="tab"
                        aria-selected={on}
                        type="button"
                        onClick={() => setBottomTab(id)}
                        className="jv-focus h-7 border-0 border-b-2 bg-transparent px-2.5 text-[11px] font-extrabold tracking-[0.06em]"
                        style={{
                          borderBottomColor: on ? 'var(--accent)' : 'transparent',
                          color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConsoleLogs([])}
                    className="jv-hover jv-focus rounded border-0 bg-transparent px-2 py-0.5 text-[11px] font-bold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    aria-label="Close panel"
                    onClick={() => setBottomOpen(false)}
                    className="jv-hover jv-focus flex h-6 w-6 items-center justify-center rounded border-0 bg-transparent"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-1.5 font-mono text-[12px] leading-5">
                {bottomTab === 'console' && (
                  <div className="space-y-0.5">
                    {consoleLogs.length === 0 ? (
                      <div style={{ color: 'var(--text-faint)' }}>Console cleared.</div>
                    ) : (
                      consoleLogs.map((log) => (
                        <div
                          key={log.id}
                          style={{
                            color:
                              log.level === 'error'
                                ? 'var(--status-danger)'
                                : log.level === 'warn'
                                  ? 'var(--status-warn)'
                                  : log.level === 'info'
                                    ? 'var(--status-ok-text)'
                                    : 'var(--text-primary)',
                          }}
                        >
                          <span className="mr-2 opacity-55">[{log.time}]</span>
                          {log.text}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {bottomTab === 'problems' &&
                  (problems.length === 0 ? (
                    <div
                      className="flex h-full items-center gap-2 font-sans text-[13px] font-bold"
                      style={{ color: 'var(--status-ok-text)' }}
                    >
                      No syntax problems detected in workspace JSON files.
                    </div>
                  ) : (
                    problems.map((p, idx) => (
                      <div key={idx} style={{ color: 'var(--status-danger)' }}>
                        {p.file}: {p.message}
                      </div>
                    ))
                  ))}

                {bottomTab === 'output' && (
                  <div style={{ color: 'var(--text-muted)' }}>
                    <div>[workspace] opened {project.name}</div>
                    <div>[workspace] {project.files.filter((f) => f.type === 'file').length} files indexed</div>
                    <div style={{ color: 'var(--status-ok-text)' }}>
                      [{assistantDisplayLabel}] ready for code assistance
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* RIGHT AI CODING ASSISTANT */}
        {rightOpen && (() => {
          const asideContent = (
            <aside
              aria-label="AI coding assistant"
              className={
                isXlScreen
                  ? "aura-panel-glow flex shrink-0 flex-col overflow-hidden static z-auto my-2 mr-2 w-[350px] rounded-[22px] border"
                  : "aura-panel-glow relative z-10 flex h-[100dvh] w-[min(360px,92vw)] shrink-0 flex-col overflow-hidden rounded-l-[28px] border-l shadow-2xl jv-drawer-slide-in"
              }
              style={{
                borderColor: 'var(--border-main)',
                backgroundColor: 'var(--bg-editor)',
                paddingTop: isXlScreen ? undefined : 'max(0.75rem, env(safe-area-inset-top))',
                paddingBottom: isXlScreen ? undefined : 'max(0.75rem, env(safe-area-inset-bottom))',
              }}
            >
            <div className="flex h-12 shrink-0 items-center justify-between px-4">
              <div className="flex items-center gap-2.5">
                <AuraOrb
                  assistant={activeAssistant}
                  state={aiBusy ? 'thinking' : 'idle'}
                  size="sm"
                />
                <div>
                  <div className="text-[13.5px] leading-none font-bold">{assistantDisplayName}</div>
                  <div
                    className="mt-0.5 text-[11px] font-medium"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Code assistant
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseRightPanel}
                aria-label="Close AI coding assistant"
                className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent xl:hidden"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick AI actions */}
            <div className="flex flex-wrap gap-1 px-3.5 pb-2">
              {(
                [
                  ['generate', 'Generate'],
                  ['explain', 'Explain'],
                  ['debug', 'Debug'],
                  ['refactor', 'Refactor'],
                  ['suggest', 'Suggest'],
                ] as Array<[IdeAssistAction, string]>
              ).map(([act, label]) => (
                <button
                  key={act}
                  type="button"
                  disabled={aiBusy}
                  onClick={() => handleRunAssist(act)}
                  className="jv-hover jv-focus h-6.5 rounded-full border px-2 text-[11px] font-bold"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Messages / Diff cards */}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 pb-3">
              {aiEntries.length === 0 && (
                <div
                  className="rounded-2xl border p-4 text-[13px] leading-relaxed font-medium"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <div className="mb-1 flex items-center gap-1.5 font-extrabold" style={{ color: 'var(--text-primary)' }}>
                    <Sparkles size={14} style={{ color: 'var(--accent)' }} /> Project-aware coding help
                  </div>
                  Select code in <span className="font-mono text-[12px]">{activeFile?.name || 'your file'}</span> or pick a quick action above to explain, debug, refactor, or generate edits you can apply directly.
                </div>
              )}

              {aiEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`space-y-2 ${
                    entry.role === 'user' ? 'jv-msg-enter-user' : 'jv-msg-enter-assistant'
                  }`}
                >
                  {entry.role === 'user' ? (
                    <div
                      className="ml-auto max-w-[88%] rounded-[16px_16px_4px_16px] px-3.5 py-2.5 text-[13px] leading-snug font-semibold"
                      style={{ backgroundColor: 'var(--bg-active)' }}
                    >
                      {entry.content}
                    </div>
                  ) : (
                    <>
                      {entry.steps && (
                        <div
                          className="space-y-1 rounded-xl border p-2.5 text-[11.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            borderColor: 'var(--border-card)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          {entry.steps.map((st, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: 'var(--status-ok)' }}
                              />
                              <span>{st}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="text-[13px]">
                        <MarkdownRenderer content={entry.content} />
                      </div>
                      {entry.diff && (
                        <div
                          className="overflow-hidden rounded-[14px] border"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-card)',
                          }}
                        >
                          <div className="flex items-center justify-between px-3 py-2">
                            <span className="font-mono text-[12px] font-bold">
                              {getBaseName(entry.diff.filePath)}
                            </span>
                            <span className="text-[11.5px] font-extrabold">
                              <span style={{ color: 'var(--status-ok-text)' }}>
                                +{entry.diff.additions}
                              </span>{' '}
                              <span style={{ color: 'var(--status-danger)' }}>
                                −{entry.diff.deletions}
                              </span>
                            </span>
                          </div>
                          <div
                            className="flex items-center gap-2 border-t px-3 py-2"
                            style={{ borderColor: 'var(--border-soft)' }}
                          >
                            {entry.diff.status === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => applyDiff(entry.id)}
                                  className="jv-focus h-7 rounded-lg border-0 px-3 text-[12px] font-extrabold text-white"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                >
                                  Apply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => rejectDiff(entry.id)}
                                  className="jv-hover jv-focus h-7 rounded-lg border px-3 text-[12px] font-bold"
                                  style={{
                                    borderColor: 'var(--border-input)',
                                    backgroundColor: 'var(--bg-card-solid)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span
                                className="text-[12px] font-extrabold"
                                style={{
                                  color:
                                    entry.diff.status === 'applied'
                                      ? 'var(--status-ok-text)'
                                      : 'var(--status-danger)',
                                }}
                              >
                                {entry.diff.status === 'applied'
                                  ? `Applied to ${getBaseName(entry.diff.filePath)}`
                                  : 'Rejected'}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}

              {aiBusy && (
                <div
                  className="flex items-center gap-2 text-[12.5px] font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span
                    className="pulse-soft h-2 w-2 rounded-full"
                    style={{ backgroundColor: profile.accentHex }}
                  />
                  {assistantDisplayName} is analyzing your code…
                </div>
              )}

              {aiError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[12px]"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 leading-snug">
                    <AlertCircle
                      size={13.5}
                      className="shrink-0"
                      style={{ color: 'var(--status-danger)' }}
                    />
                    <span>{aiError}</span>
                  </span>
                  {lastFailedIdeRef.current && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onClick={() => {
                        const failed = lastFailedIdeRef.current;
                        if (failed) void handleRunAssist(failed.action, failed.prompt, true);
                      }}
                      className="jv-hover jv-focus inline-flex h-6.5 shrink-0 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium whitespace-nowrap"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-main)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <RefreshCw size={11} />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}
              <div ref={aiEndRef} />
            </div>

            {/* IDE AI Composer */}
            <div className="shrink-0 p-3 pt-1">
              <div className="mb-1.5 flex items-center gap-1.5 px-1">
                {activeFile && (
                  <span
                    className="inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-bold"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <FileText size={11} style={{ color: getFileIconColor(activeFile.name) }} />
                    {activeFile.name}
                  </span>
                )}
                {selectionText && (
                  <span
                    className="inline-flex h-6 items-center rounded-full px-2 text-[11px] font-bold"
                    style={{
                      backgroundColor: 'var(--bg-active-soft)',
                      color: 'var(--accent-strong)',
                    }}
                  >
                    Selection attached
                  </span>
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleRunAssist('chat');
                }}
                className="rounded-[18px] border-[1.5px] px-3 pt-2.5 pb-2"
                style={{
                  backgroundColor: 'var(--bg-composer)',
                  borderColor: 'var(--border-composer)',
                  boxShadow: 'var(--shadow-composer)',
                }}
              >
                <textarea
                  rows={2}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleRunAssist('chat');
                    }
                  }}
                  placeholder={`Ask ${assistantDisplayLabel} to edit, explain, or debug...`}
                  className="w-full resize-none border-0 bg-transparent text-[13px] leading-snug outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={() => handleRunAssist('generate')}
                    className="jv-focus h-6 rounded-full border px-2.5 text-[11px] font-extrabold"
                    style={{
                      backgroundColor: 'var(--bg-active-soft)',
                      borderColor: 'var(--border-card)',
                      color: 'var(--accent-strong)',
                    }}
                  >
                    Propose edit
                  </button>
                  <button
                    type="submit"
                    disabled={aiBusy || !aiPrompt.trim()}
                    aria-label="Send to coding assistant"
                    className="jv-focus flex h-8 w-8 items-center justify-center rounded-full border-0 text-white"
                    style={{ backgroundColor: profile.accentHex }}
                  >
                    <Send size={14} />
                  </button>
                </div>
              </form>
            </div>
          </aside>
        );

        if (isXlScreen) return asideContent;
        if (typeof document === 'undefined') return null;

        return createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="AI coding assistant drawer"
            className="fixed inset-0 z-[60] flex justify-end xl:hidden"
          >
            <div
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-300 ease-out jv-backdrop-fade-in"
              onClick={onCloseRightPanel}
              aria-hidden="true"
            />
            {asideContent}
          </div>,
          document.body,
        );
      })()}
      </div>

      {/* Terracotta Status Bar matching Screen 2 reference */}
      <footer
        className="flex h-6 shrink-0 items-center justify-between px-3 text-[11.5px] font-bold text-white"
        style={{ backgroundColor: '#B4481A' }}
      >
        <div className="flex items-center gap-4">
          <span>main</span>
          <span>{problems.length} errors</span>
          <button
            type="button"
            onClick={() => setBottomOpen((v) => !v)}
            className="border-0 bg-transparent p-0 text-[11.5px] font-bold text-white underline-offset-2 hover:underline"
          >
            {bottomOpen ? 'Hide console' : 'Show console'}
          </button>
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden sm:inline">
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span className="hidden sm:inline">Spaces: 2</span>
          <span className="hidden md:inline">UTF-8</span>
          <span>{activeLang}</span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#7CE0AE]" />
            {assistantDisplayName} ready
          </span>
        </div>
      </footer>

      <ConfirmModal
        open={deletePath !== null}
        title="Delete item?"
        description={
          deletePath
            ? `"${deletePath}" will be permanently removed from ${project.name}.`
            : ''
        }
        confirmLabel="Delete"
        onCancel={() => setDeletePath(null)}
        onConfirm={() => {
          if (deletePath) {
            onDeleteNode(project.id, deletePath);
            setOpenTabs((prev) => prev.filter((p) => p !== deletePath && !p.startsWith(`${deletePath}/`)));
            if (activePath === deletePath || activePath.startsWith(`${deletePath}/`)) {
              setActivePath('');
            }
          }
          setDeletePath(null);
        }}
      />
    </div>
  );
};
