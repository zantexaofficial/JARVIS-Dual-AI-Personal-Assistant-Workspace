import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  AudioLines,
  Bell,
  BookOpen,
  Brain,
  Calendar,
  Camera,
  Check,
  CheckSquare,
  Code2,
  Coffee,
  Compass,
  Copy,
  Download,
  Eye,
  Flame,
  Folder,
  Globe,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  Mic,
  MicOff,
  Moon,
  PanelRightClose,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Snowflake,
  Sparkles,
  Square,
  Sun,
  Sunrise,
  Sunset,
  Target,
  Trash2,
  TrendingUp,
  Video,
  Volume2,
  Wand2,
  WifiOff,
  Wind,
  X,
} from 'lucide-react';
import { ActivityTimeline } from './ActivityTimeline.tsx';
import { ChatOrbAvatar } from './JarvisLogo.tsx';
import type {
  AppSettings,
  AssistantId,
  ChatAttachment,
  ChatMessage,
  Conversation,
  MemoryItem,
  MessageSource,
  Project,
  TaskRepeat,
} from '../types.ts';
import { formatReminderLabel, formatRepeatBadge, toDatetimeLocalValue } from '../utils/sounds.ts';
import { apiUrl } from '../utils/appRelease.ts';
import {
  ASSISTANT_PROFILES,
  formatAssistantLabel,
  getVoiceForAssistant,
  resolveAssistantDisplayName,
} from '../utils/assistant.ts';
import {
  buildAttachedFileAttachment,
  collectSharedFilesAcrossChats,
  collectTasksAcrossChats,
  computeAiSkillUsage,
  computeWorkspaceStats,
  resolveLinkedProject,
} from '../utils/workspaceIntelligence.ts';
import {
  buildImageAttachmentFromDataUrl,
  detectMobileTouchComposer,
  extractPastedImagesFromDataTransfer,
  inferImageMimeType,
  isImageFileLike,
  isLikelyBinaryText,
  MAX_CHAT_IMAGES,
  MAX_IMAGE_FILE_BYTES,
  MAX_RAW_IMAGE_FALLBACK_BYTES,
  shouldSubmitOnEnterKey,
} from '../utils/composer.ts';
import {
  classifyFileAttachment,
  formatFileSize,
  isTextReadableFile,
  MAX_CHAT_FILES,
  MAX_GENERIC_FILE_BYTES,
  MAX_INLINE_DATAURL_BYTES,
  splitLegacyAttachmentText,
} from '../utils/fileTypes.ts';
import {
  computePullNewChatState,
  isMobilePullNewChatEnabled,
  isScrollAtBottom,
  PULL_NEW_CHAT_THRESHOLD_PX,
} from '../utils/pullNewChat.ts';
import {
  AUTO_SCROLL_BOTTOM_THRESHOLD_PX,
  isWithinBottomThreshold,
  LONG_PRESS_DURATION_MS,
  shouldCancelLongPress,
} from '../utils/navigation.ts';
import {
  uploadDataUrlToCloudStorage,
  uploadFileToCloudStorage,
} from '../utils/cloudStorage.ts';
import { AuraOrb } from './AuraOrb.tsx';
import { CameraModal } from './CameraModal.tsx';
import {
  ChatFileCard,
  ChatImageTile,
  ComposerFileCard,
  FilePreviewModal,
  FileTypeBadge,
  type PreviewModalTarget,
} from './FileAttachmentCard.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import {
  CompactSourcesIndicator,
  MobileSourcesBottomSheet,
  SourcesList,
} from './SourcesSection.tsx';
import { ConfirmModal } from './ConfirmModal.tsx';
import { FloatingMenu, type FloatingMenuItem } from './FloatingMenu.tsx';
import { resolveEffectiveTheme } from '../utils/settings.ts';
import { parseSlashTrigger } from '../utils/winterSnow.ts';
import {
  dedupeSources,
  extractPlanChecklistItems,
  filterSkillDefinitions,
  getSkillDefinition,
  type SkillDefinition,
  type SkillId,
} from '../utils/skills.ts';
import {
  buildDynamicWelcomeState,
  sanitizeAiWelcomePayload,
  type DynamicGreetingSlide,
  type DynamicStarterCard,
  type WelcomeIconKey,
} from '../utils/dynamicWelcome.ts';
import type { DrawerDragTargets } from '../utils/navigation.ts';
import { WinterSnowOverlay, type WinterSnowHandle } from './WinterSnowOverlay.tsx';
import { HologramCanvas } from './HologramCanvas.tsx';
import { GeminiAuroraWave } from './GeminiAuroraWave.tsx';
import { Tooltip } from './Tooltip.tsx';
import { LiveVisionStage } from './LiveVisionStage.tsx';
import { VoiceWaveformBar, useRecordingTimer } from './VoiceWaveformBar.tsx';
import { mergeDictationDraft } from '../utils/audioWaveform.ts';
import { useLiveVoiceSession } from '../utils/useLiveVoiceSession.ts';

interface HomeViewProps {
  conversations: Conversation[];
  activeConversationId: string;
  activeAssistant: AssistantId;
  memories: MemoryItem[];
  projects: Project[];
  settings: AppSettings;
  rightOpen: boolean;
  isStreaming: boolean;
  analyzingWorkspace?: boolean;
  errorBanner: string | null;
  onDismissError: () => void;
  onSelectConversation: (id: string) => void;
  onClearConversation: (id: string) => void;
  onExportConversation: (id: string) => void;
  onToggleTask: (convId: string, taskId: string) => void;
  onAddTask: (convId: string, text: string) => void;
  onAddTasksBatch?: (convId: string, texts: string[]) => void;
  onUpdateTaskReminder?: (
    convId: string,
    taskId: string,
    dueAt: string | undefined,
    repeat?: TaskRepeat,
  ) => void;
  onDeleteTask: (convId: string, taskId: string) => void;
  onExtractWorkspaceIntel: (convId: string) => void;
  onLinkProject: (convId: string, projectId: string | undefined) => void;
  onAddMemory: (content: string, category: MemoryItem['category']) => void;
  onDeleteMemory: (id: string) => void;
  onSendMessage: (
    text: string,
    via?: 'typed' | 'voice',
    attachments?: ChatAttachment[],
    skillId?: string,
  ) => void;
  onEditMessage?: (msgId: string, newText: string) => void;
  onStopGeneration: () => void;
  onRegenerateLast: () => void;
  onRetryWithFallback: (failedMsgId?: string) => void;
  onUpdateAiSetting: <K extends keyof AppSettings['ai']>(key: K, value: AppSettings['ai'][K]) => void;
  onUpdateVoiceSetting: <K extends keyof AppSettings['voice']>(
    key: K,
    value: AppSettings['voice'][K],
  ) => void;
  onOpenLiveVoice: () => void;
  onAppendLiveMessage?: (
    role: 'user' | 'assistant',
    text: string,
    via: 'voice' | 'typed',
    attachments?: ChatAttachment[],
  ) => void;
  onOpenProjectInIde: (projectId: string) => void;
  onCloseRightPanel: () => void;
  onOpenRightPanel?: () => void;
  onInputActiveChange?: (active: boolean) => void;
  onNewConversation?: () => void;
  liveDockPortalEl?: HTMLDivElement | null;
  onInChatLiveChange?: (active: boolean) => void;
  rightDragTargetsRef?: React.MutableRefObject<DrawerDragTargets>;
}

type RightTab = 'ctx' | 'tasks' | 'sources' | 'skills' | 'files' | 'memory';

function renderWelcomeIcon(key: WelcomeIconKey, size = 14) {
  switch (key) {
    case 'sunrise':
      return <Sunrise size={size} aria-hidden="true" />;
    case 'sun':
      return <Sun size={size} aria-hidden="true" />;
    case 'sunset':
      return <Sunset size={size} aria-hidden="true" />;
    case 'moon':
      return <Moon size={size} aria-hidden="true" />;
    case 'calendar':
      return <Calendar size={size} aria-hidden="true" />;
    case 'flame':
      return <Flame size={size} aria-hidden="true" />;
    case 'code':
      return <Code2 size={size} aria-hidden="true" />;
    case 'compass':
      return <Compass size={size} aria-hidden="true" />;
    case 'target':
      return <Target size={size} aria-hidden="true" />;
    case 'lightbulb':
      return <Lightbulb size={size} aria-hidden="true" />;
    case 'coffee':
      return <Coffee size={size} aria-hidden="true" />;
    case 'snowflake':
      return <Snowflake size={size} aria-hidden="true" />;
    case 'trending':
      return <TrendingUp size={size} aria-hidden="true" />;
    case 'brain':
      return <Brain size={size} aria-hidden="true" />;
    case 'check-square':
      return <CheckSquare size={size} aria-hidden="true" />;
    case 'sparkles':
    default:
      return <Sparkles size={size} aria-hidden="true" />;
  }
}

type SlashCategoryFilter = 'all' | 'tool' | 'workflow' | 'seasonal';

const SLASH_CATEGORY_TABS: Array<{ id: SlashCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'tool', label: 'Tools' },
  { id: 'workflow', label: 'Workflow' },
  { id: 'seasonal', label: 'Winter' },
];

function attachmentToPreview(att: ChatAttachment, subtitle?: string): PreviewModalTarget {
  return {
    name: att.name,
    kind: att.kind,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    dataUrl: att.dataUrl,
    textContent: att.textContent,
    subtitle,
  };
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve('');
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsDataURL(file);
  });
}

async function compressImageFile(file: File, maxDim = 1024): Promise<ChatAttachment | null> {
  if (file.size > MAX_IMAGE_FILE_BYTES) return null;
  const fallbackMime = inferImageMimeType(file.name || 'image.jpg', file.type);
  const safeName = file.name && file.name.trim() ? file.name.trim() : `Photo-${Date.now().toString(36)}.jpg`;

  const tryCanvasFromUrl = (srcUrl: string): Promise<ChatAttachment | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          const naturalW = img.naturalWidth || img.width || 0;
          const naturalH = img.naturalHeight || img.height || 0;
          if (!naturalW || !naturalH) return resolve(null);
          const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
          const w = Math.max(1, Math.round(naturalW * scale));
          const h = Math.max(1, Math.round(naturalH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          // Fill white background so transparent PNG/WebP/SVG images never turn black in JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          if (!dataUrl || !dataUrl.startsWith('data:image/')) return resolve(null);
          resolve({
            id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'image',
            name: safeName,
            mimeType: 'image/jpeg',
            sizeBytes: file.size || Math.round((dataUrl.length * 3) / 4),
            dataUrl,
          });
        } catch {
          resolve(null);
        }
      };
      img.src = srcUrl;
    });

  // Try object URL first (low memory on mobile cameras), fall back to Data URL
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const compressed = await tryCanvasFromUrl(objectUrl);
      if (compressed) return compressed;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (!rawDataUrl) return null;
  const fromDataUrl = await tryCanvasFromUrl(rawDataUrl);
  if (fromDataUrl) return fromDataUrl;

  // Fallback for formats canvas cannot decode (only if reasonably sized)
  if (file.size <= MAX_RAW_IMAGE_FALLBACK_BYTES) {
    const normalizedUrl = rawDataUrl.startsWith('data:image/')
      ? rawDataUrl
      : rawDataUrl.replace(/^data:[^;]*;/i, `data:${fallbackMime};`);
    return buildImageAttachmentFromDataUrl(normalizedUrl, safeName, fallbackMime);
  }
  return null;
}

async function compressDataUrlImage(
  rawDataUrl: string,
  name?: string,
  maxDim = 1024,
): Promise<ChatAttachment | null> {
  if (!rawDataUrl || !rawDataUrl.startsWith('data:image/')) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(buildImageAttachmentFromDataUrl(rawDataUrl, name));
    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width || 0;
        const naturalH = img.naturalHeight || img.height || 0;
        if (!naturalW || !naturalH) return resolve(buildImageAttachmentFromDataUrl(rawDataUrl, name));
        const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
        const w = Math.max(1, Math.round(naturalW * scale));
        const h = Math.max(1, Math.round(naturalH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(buildImageAttachmentFromDataUrl(rawDataUrl, name));
        // Prevent transparent pixels from turning black when converting to JPEG
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
        const built = buildImageAttachmentFromDataUrl(compressedUrl, name, 'image/jpeg');
        resolve(
          built
            ? { ...built, sizeBytes: Math.round((compressedUrl.length * 3) / 4) }
            : null,
        );
      } catch {
        resolve(buildImageAttachmentFromDataUrl(rawDataUrl, name));
      }
    };
    img.src = rawDataUrl;
  });
}

interface SpeechRecognitionAlternativeItem {
  transcript?: string;
}

interface SpeechRecognitionResultItem {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeItem;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: {
    resultIndex?: number;
    results: ArrayLike<SpeechRecognitionResultItem>;
  }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function OfflineToastNotice() {
  const [offlineDismissed, setOfflineDismissed] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setOfflineDismissed(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setOfflineDismissed(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (isOnline || offlineDismissed) return;
    const timer = window.setTimeout(() => {
      setOfflineDismissed(true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [isOnline, offlineDismissed]);

  if (isOnline || offlineDismissed) return null;

  return (
    <div className="w-full max-w-[720px] shrink-0 px-3 pb-2 sm:px-6 fade-up">
      <div
        role="status"
        data-testid="composer-offline-notice"
        className="flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-[12px] backdrop-blur-md"
        style={{
          backgroundColor: 'var(--bg-card-solid)',
          borderColor: 'var(--border-card)',
          color: 'var(--text-primary)',
          boxShadow: 'var(--shadow-bubble)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'var(--status-warn-bg)', color: 'var(--status-warn)' }}
            aria-hidden="true"
          >
            <WifiOff size={13} />
          </span>
          <span className="truncate font-semibold">Offline mode — cached workspace active</span>
        </div>
        <button
          type="button"
          onClick={() => setOfflineDismissed(true)}
          aria-label="Dismiss offline notice"
          className="jv-hover jv-focus shrink-0 rounded-full border-0 bg-transparent p-1 opacity-60 transition-opacity hover:opacity-100"
          style={{ color: 'var(--text-muted)' }}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

export const HomeView: React.FC<HomeViewProps> = ({
  conversations,
  activeConversationId,
  activeAssistant,
  memories,
  projects,
  settings,
  rightOpen,
  isStreaming,
  analyzingWorkspace = false,
  errorBanner,
  onDismissError,
  onSelectConversation,
  onClearConversation,
  onExportConversation,
  onToggleTask,
  onAddTask,
  onAddTasksBatch,
  onUpdateTaskReminder,
  onDeleteTask,
  onExtractWorkspaceIntel,
  onLinkProject,
  onAddMemory,
  onDeleteMemory,
  onSendMessage,
  onEditMessage,
  onStopGeneration,
  onRegenerateLast,
  onRetryWithFallback,
  onUpdateAiSetting,
  onUpdateVoiceSetting,
  onOpenLiveVoice,
  onAppendLiveMessage,
  onOpenProjectInIde,
  onCloseRightPanel,
  onOpenRightPanel,
  onInputActiveChange,
  onNewConversation,
  liveDockPortalEl,
  onInChatLiveChange,
  rightDragTargetsRef,
}) => {
  const [draft, setDraft] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<ChatAttachment[]>([]);
  const [attachedImages, setAttachedImages] = useState<ChatAttachment[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const [isMobileTouch, setIsMobileTouch] = useState<boolean>(() => detectMobileTouchComposer());
  const [cameraOpen, setCameraOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>('tasks');
  const [taskScope, setTaskScope] = useState<'all' | 'chat'>('all');
  const [newTaskText, setNewTaskText] = useState('');
  const [editingReminderKey, setEditingReminderKey] = useState<string | null>(null);
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryItem['category']>('fact');
  const [previewFile, setPreviewFile] = useState<PreviewModalTarget | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const [dictationInterim, setDictationInterim] = useState('');
  const [confirmClearConvId, setConfirmClearConvId] = useState<string | null>(null);
  const [activeSkillId, setActiveSkillId] = useState<SkillId | null>(null);
  const [savedChecklistMsgIds, setSavedChecklistMsgIds] = useState<Record<string, boolean>>({});
  const [highlightedCitation, setHighlightedCitation] = useState<{
    msgId: string;
    index: number;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [mobileSourcesSheet, setMobileSourcesSheet] = useState<{
    open: boolean;
    sources: MessageSource[];
    messageId?: string;
    highlightedIndex?: number | null;
  }>({ open: false, sources: [] });
  const [selectedSourcesMsgId, setSelectedSourcesMsgId] = useState<string | null>(null);
  const [editingUserMsgId, setEditingUserMsgId] = useState<string | null>(null);
  const [editingUserDraft, setEditingUserDraft] = useState('');
  const [holdingUserMsgId, setHoldingUserMsgId] = useState<string | null>(null);
  const [userActionSheet, setUserActionSheet] = useState<{
    id: string;
    text: string;
  } | null>(null);
  const userLongPressTimerRef = useRef<number | null>(null);
  const userLongPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const photoInputId = useId();
  const cameraInputId = useId();
  const fileInputId = useId();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevConvIdRef = useRef<string>('');
  const prevMsgCountRef = useRef<number>(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement | null>(null);
  const [plusBtnEl, setPlusBtnEl] = useState<HTMLButtonElement | null>(null);
  const [livePlusBtnEl, setLivePlusBtnEl] = useState<HTMLButtonElement | null>(null);
  const liveInlineInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [textareaEl, setTextareaEl] = useState<HTMLTextAreaElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const [composerEl, setComposerEl] = useState<HTMLDivElement | null>(null);
  const [isNarrowSheet, setIsNarrowSheet] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );
  const [isLgScreen, setIsLgScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  );
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mqLg = window.matchMedia('(min-width: 1024px)');
    const onChangeLg = (ev: MediaQueryListEvent) => setIsLgScreen(ev.matches);
    setIsLgScreen(mqLg.matches);
    mqLg.addEventListener?.('change', onChangeLg);

    const mqDesktop = window.matchMedia('(min-width: 768px)');
    const onChangeDesktop = (ev: MediaQueryListEvent) => setIsDesktopViewport(ev.matches);
    setIsDesktopViewport(mqDesktop.matches);
    mqDesktop.addEventListener?.('change', onChangeDesktop);

    const mqNarrow = window.matchMedia('(max-width: 639px)');
    const onChangeNarrow = (ev: MediaQueryListEvent) => setIsNarrowSheet(ev.matches);
    setIsNarrowSheet(mqNarrow.matches);
    mqNarrow.addEventListener?.('change', onChangeNarrow);

    return () => {
      mqLg.removeEventListener?.('change', onChangeLg);
      mqDesktop.removeEventListener?.('change', onChangeDesktop);
      mqNarrow.removeEventListener?.('change', onChangeNarrow);
    };
  }, []);

  useEffect(() => {
    if (!rightOpen || isLgScreen) return;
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
  }, [rightOpen, isLgScreen, onCloseRightPanel]);
  const blurTimerRef = useRef<number | null>(null);
  const menuCloseTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const lastPasteRef = useRef<{ sig: string; at: number } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const dictationAudioCtxRef = useRef<AudioContext | null>(null);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationAnalyserRef = useRef<AnalyserNode | null>(null);
  const dictationBaseDraftRef = useRef<string>('');
  const dictationFinalRef = useRef<string>('');
  const dictationInterimRef = useRef<string>('');
  const dictationStopIntentRef = useRef<'commit' | 'cancel' | null>(null);
  const dictationActiveRef = useRef(false);
  const dictationTimer = useRecordingTimer(dictating);
  const rightTouchRef = useRef<{ x: number; y: number; active: boolean; lastDx: number } | null>(null);
  const rightDrawerRef = useRef<HTMLElement | null>(null);
  const rightBackdropRef = useRef<HTMLDivElement | null>(null);
  const setRightAsideNode = (el: HTMLElement | null) => {
    rightDrawerRef.current = el;
    if (rightDragTargetsRef) rightDragTargetsRef.current.aside = el;
  };
  const setRightBackdropNode = (el: HTMLDivElement | null) => {
    rightBackdropRef.current = el;
    if (rightDragTargetsRef) rightDragTargetsRef.current.backdrop = el;
  };
  const stageMainRef = useRef<HTMLElement>(null);
  const snowHandleRef = useRef<WinterSnowHandle>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const pullTouchStartYRef = useRef<number | null>(null);
  const pullArmedHapticRef = useRef(false);
  const [rawPullPx, setRawPullPx] = useState(0);
  const [isPullDragging, setIsPullDragging] = useState(false);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches === true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => setSystemPrefersDark(ev.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const effectiveDark = resolveEffectiveTheme(settings.appearance.theme, systemPrefersDark) === 'dark';
  const winterEnabled = settings.appearance.winterTheme !== false;

  const [inChatLiveOpen, setInChatLiveOpen] = useState(false);
  const [inChatVisionOpen, setInChatVisionOpen] = useState(false);
  const [liveTypeOpen, setLiveTypeOpen] = useState(false);
  const [liveTypeDraft, setLiveTypeDraft] = useState('');
  const [welcomeSlideIdx, setWelcomeSlideIdx] = useState(0);
  const [starterPageIdx, setStarterPageIdx] = useState(0);
  const [welcomeClockMs, setWelcomeClockMs] = useState(() => Date.now());
  const [aiGreetings, setAiGreetings] = useState<DynamicGreetingSlide[]>([]);
  const [aiStarters, setAiStarters] = useState<DynamicStarterCard[]>([]);
  const [welcomeRefreshNonce, setWelcomeRefreshNonce] = useState(0);
  const seenHeadlinesRef = useRef<string[]>([]);
  const welcomeFetchingRef = useRef(false);
  const lastWelcomeFetchAtRef = useRef(0);
  const [slashCategory, setSlashCategory] = useState<SlashCategoryFilter>('all');

  const activeConv = activeConversationId
    ? conversations.find((c) => c.id === activeConversationId)
    : undefined;
  const profile = ASSISTANT_PROFILES[activeAssistant];
  const activeDisplayName = resolveAssistantDisplayName(activeAssistant, settings);
  const activeDisplayLabel = formatAssistantLabel(activeAssistant, settings);
  const jarvisLabel = formatAssistantLabel('jarvis', settings);
  const haniaLabel = formatAssistantLabel('hania', settings);
  const bothAccess = settings.ai.assistantAccess === 'both';
  const hasMessages = (activeConv?.messages.length ?? 0) > 0;
  const hasDraft = draft.trim().length > 0;
  const hasReady = hasDraft || attachedImages.length > 0 || attachedFiles.length > 0;
  const inputActive = composerFocused || hasDraft || dictating || plusMenuOpen || inChatLiveOpen;

  // Keep clock fresh every minute so day/time/year-end greetings stay live
  useEffect(() => {
    const id = window.setInterval(() => setWelcomeClockMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const welcomeTaskSummary = useMemo(() => {
    const allTasks = collectTasksAcrossChats(conversations);
    const openTexts: string[] = [];
    let open = 0;
    let done = 0;
    for (const item of allTasks) {
      if (item.task.done) done += 1;
      else {
        open += 1;
        if (openTexts.length < 8 && item.task.text?.trim()) {
          openTexts.push(item.task.text.trim());
        }
      }
    }
    return { open, done, openTexts };
  }, [conversations]);

  const recentConvTitles = useMemo(
    () =>
      conversations
        .slice(0, 12)
        .map((c) => c.title || '')
        .filter((t) => t.trim().length > 0),
    [conversations],
  );

  const recentProjectNames = useMemo(
    () =>
      projects
        .slice(0, 6)
        .map((p) => (p.description?.trim() ? `${p.name} — ${p.description.trim().slice(0, 48)}` : p.name))
        .filter((t) => t.trim().length > 0),
    [projects],
  );

  const memoryTexts = useMemo(
    () => memories.slice(0, 20).map((m) => m.content || '').filter(Boolean),
    [memories],
  );

  const welcomeState = useMemo(
    () =>
      buildDynamicWelcomeState({
        now: new Date(welcomeClockMs),
        addressMeAs: settings.general.addressMeAs,
        assistantId: activeAssistant,
        assistantName: activeDisplayName,
        openTasksCount: welcomeTaskSummary.open,
        completedTasksCount: welcomeTaskSummary.done,
        recentConvTitles,
        recentProjects: recentProjectNames,
        memoryTexts,
        mood: 'auto',
        winterEnabled,
      }),
    [
      welcomeClockMs,
      settings.general.addressMeAs,
      activeAssistant,
      activeDisplayName,
      welcomeTaskSummary.open,
      welcomeTaskSummary.done,
      recentConvTitles,
      recentProjectNames,
      memoryTexts,
      winterEnabled,
    ],
  );

  // Merge AI-generated living greetings & quick cards seamlessly with instant smart fallbacks
  const liveGreetings = aiGreetings.length > 0 ? aiGreetings : welcomeState.greetings;
  const safeWelcomeSlideIdx =
    liveGreetings.length > 0 ? welcomeSlideIdx % liveGreetings.length : 0;
  const activeGreeting = liveGreetings[safeWelcomeSlideIdx] ?? welcomeState.greetings[0];

  const liveStartersPool = aiStarters.length >= 4 ? aiStarters : welcomeState.starters;
  const starterPageCount = Math.max(1, Math.ceil(liveStartersPool.length / 4));
  const safeStarterPage = starterPageIdx % starterPageCount;
  const visibleStarters = liveStartersPool.slice(safeStarterPage * 4, safeStarterPage * 4 + 4);
  const activeStarters =
    visibleStarters.length === 4 ? visibleStarters : liveStartersPool.slice(0, 4);

  const welcomeContextSignature = useMemo(
    () =>
      [
        activeAssistant,
        settings.general.addressMeAs.trim(),
        winterEnabled ? 'w' : 'n',
        welcomeState.timeBand,
        welcomeState.yearPhase,
        welcomeTaskSummary.open,
        welcomeTaskSummary.done,
        recentProjectNames.slice(0, 3).join('|'),
        recentConvTitles.slice(0, 3).join('|'),
      ].join('::'),
    [
      activeAssistant,
      settings.general.addressMeAs,
      winterEnabled,
      welcomeState.timeBand,
      welcomeState.yearPhase,
      welcomeTaskSummary.open,
      welcomeTaskSummary.done,
      recentProjectNames,
      recentConvTitles,
    ],
  );

  // Automatically fetch fresh endless AI greetings & dynamic quick cards in the background
  useEffect(() => {
    if (hasMessages || inChatLiveOpen) return;
    const nowMs = Date.now();
    // Respect short cooldown on automatic re-fetches unless explicitly cycling past end of batch
    if (
      welcomeRefreshNonce === 0 &&
      aiGreetings.length > 0 &&
      nowMs - lastWelcomeFetchAtRef.current < 120_000
    ) {
      return;
    }
    if (welcomeFetchingRef.current) return;

    let cancelled = false;
    welcomeFetchingRef.current = true;
    lastWelcomeFetchAtRef.current = nowMs;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(apiUrl('/api/workspace/welcome'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            assistantId: activeAssistant,
            jarvisName: settings.ai.jarvisName,
            haniaName: settings.ai.haniaName,
            addressMeAs: settings.general.addressMeAs,
            localTime: new Date().toLocaleString('en-US', {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }),
            season: welcomeState.seasonLabel,
            yearPhase: welcomeState.yearPhase,
            winterEnabled,
            openTasks: welcomeTaskSummary.openTexts,
            completedTasksCount: welcomeTaskSummary.done,
            projects: recentProjectNames,
            recentChats: recentConvTitles.slice(0, 8),
            memories: memoryTexts.slice(0, 10),
            excludeHeadlines: seenHeadlinesRef.current.slice(-14),
          }),
        });
        if (!res.ok || cancelled) return;
        const json = (await res.json()) as unknown;
        const sanitized = sanitizeAiWelcomePayload(json, Date.now());
        if (!sanitized || cancelled) return;
        if (sanitized.greetings.length > 0) {
          seenHeadlinesRef.current = [
            ...seenHeadlinesRef.current,
            ...sanitized.greetings.map((g) => g.headline),
          ].slice(-18);
          setAiGreetings(sanitized.greetings);
          setWelcomeSlideIdx(0);
        }
        if (sanitized.starters.length >= 4) {
          setAiStarters(sanitized.starters);
          setStarterPageIdx(0);
        }
      } catch {
        // Silent fallback keeps instant local dynamic welcome smooth
      } finally {
        welcomeFetchingRef.current = false;
      }
    }, welcomeRefreshNonce === 0 ? 350 : 50);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
      welcomeFetchingRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMessages, inChatLiveOpen, welcomeContextSignature, welcomeRefreshNonce]);

  // Automatically rotate greetings smoothly (no buttons needed) and request a fresh AI batch at end
  useEffect(() => {
    if (
      hasMessages ||
      inChatLiveOpen ||
      hasDraft ||
      dictating ||
      isStreaming ||
      composerFocused ||
      liveGreetings.length <= 1
    ) {
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (reduced) return;
    const timer = window.setInterval(() => {
      setWelcomeSlideIdx((i) => {
        const next = (i + 1) % liveGreetings.length;
        if (next === 0 && aiGreetings.length > 0) {
          setWelcomeRefreshNonce((n) => n + 1);
        }
        return next;
      });
    }, 9_500);
    return () => window.clearInterval(timer);
  }, [
    hasMessages,
    inChatLiveOpen,
    hasDraft,
    dictating,
    isStreaming,
    composerFocused,
    liveGreetings.length,
    aiGreetings.length,
  ]);

  // Automatically cycle the 4 quick action cards seamlessly across AI-generated batches
  useEffect(() => {
    if (
      hasMessages ||
      inChatLiveOpen ||
      hasDraft ||
      dictating ||
      isStreaming ||
      composerFocused ||
      starterPageCount <= 1
    ) {
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    if (reduced) return;
    const timer = window.setInterval(() => {
      setStarterPageIdx((p) => (p + 1) % starterPageCount);
    }, 34_000);
    return () => window.clearInterval(timer);
  }, [
    hasMessages,
    inChatLiveOpen,
    hasDraft,
    dictating,
    isStreaming,
    composerFocused,
    starterPageCount,
  ]);

  const inChatLive = useLiveVoiceSession({
    activeAssistant,
    memories,
    sharedMessages: activeConv?.messages ?? [],
    settings,
    onAppendMessage: (role, text, via, attachments) => {
      if (onAppendLiveMessage) {
        onAppendLiveMessage(role, text, via, attachments);
      } else if (role === 'user') {
        onSendMessage(text, via, attachments);
      }
    },
  });
  const liveSessionTimer = useRecordingTimer(inChatLiveOpen && inChatLive.conn === 'live');
  const liveMicLevelRef = useRef(inChatLive.micLevel);
  liveMicLevelRef.current = inChatLive.micLevel;

  const latestLiveReplySnippet = useMemo(() => {
    const msgs = activeConv?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      if (msgs[i].role === 'assistant' && msgs[i].content?.trim()) {
        return msgs[i].content.trim();
      }
    }
    return undefined;
  }, [activeConv?.messages]);

  const setInChatLiveVisionActive = inChatLive.setVisionActive;

  useEffect(() => {
    setInChatLiveVisionActive(inChatLiveOpen && inChatVisionOpen);
  }, [inChatLiveOpen, inChatVisionOpen, setInChatLiveVisionActive]);

  const startInChatLive = () => {
    setPlusMenuOpen(false);
    setLiveTypeOpen(false);
    setLiveTypeDraft('');
    setInChatVisionOpen(false);
    setInChatLiveOpen(true);
    void inChatLive.start();
  };

  const endInChatLive = () => {
    inChatLive.end();
    setInChatLiveOpen(false);
    setInChatVisionOpen(false);
    setLiveTypeOpen(false);
    setLiveTypeDraft('');
  };

  useEffect(() => {
    onInChatLiveChange?.(inChatLiveOpen);
    return () => {
      onInChatLiveChange?.(false);
    };
  }, [inChatLiveOpen, onInChatLiveChange]);

  const submitLiveTypedMessage = (overrideText?: string) => {
    const clean = (overrideText ?? liveTypeDraft).trim();
    const pendingMedia = [...attachedImages, ...attachedFiles];
    if (!clean && pendingMedia.length === 0) return;
    setLiveTypeDraft('');
    setLiveTypeOpen(false);
    setAttachedImages([]);
    setAttachedFiles([]);
    setAttachmentNotice(null);
    void inChatLive.sendText(clean, pendingMedia);
  };

  const activeSkill = getSkillDefinition(activeSkillId);
  const slashQuery = parseSlashTrigger(draft);
  const allMatchedSlashSkills = useMemo(
    () => (slashQuery !== null ? filterSkillDefinitions(slashQuery) : []),
    [slashQuery],
  );
  const matchedSlashSkills = useMemo(() => {
    if (slashCategory === 'all') return allMatchedSlashSkills;
    return allMatchedSlashSkills.filter((skill) => skill.category === slashCategory);
  }, [allMatchedSlashSkills, slashCategory]);
  const slashMenuOpen =
    slashQuery !== null && !slashDismissed && (allMatchedSlashSkills.length > 0 || isNarrowSheet);

  useEffect(() => {
    setSlashDismissed(false);
    setSlashIndex(0);
    if (slashQuery && slashQuery.trim().length > 0) {
      setSlashCategory('all');
    }
  }, [slashQuery]);

  const lastSlashApplyAtRef = useRef(0);

  const applySlashSkill = (skill: SkillDefinition) => {
    if (skill.comingSoon) return;
    const now = Date.now();
    if (now - lastSlashApplyAtRef.current < 160) return;
    lastSlashApplyAtRef.current = now;
    if (skill.mode === 'instant') {
      setDraft('');
      setSlashDismissed(true);
      if (skill.id === 'blizzard') {
        snowHandleRef.current?.triggerBlizzard();
      } else if (skill.id === 'melt') {
        snowHandleRef.current?.triggerSmash();
      }
      return;
    }
    if (skill.enableWebSearch) {
      onUpdateAiSetting('webSearchEnabled', true);
    } else if (skill.enableCodeFormatting) {
      onUpdateAiSetting('codeRunnerEnabled', true);
    }
    setActiveSkillId(skill.id);
    setDraft('');
    setSlashDismissed(true);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const pullState = computePullNewChatState(rawPullPx);

  const mobilePullAllowed =
    !isDesktopViewport &&
    typeof window !== 'undefined' &&
    isMobilePullNewChatEnabled(window.innerWidth);

  const resetPullGesture = () => {
    pullTouchStartYRef.current = null;
    pullArmedHapticRef.current = false;
    setIsPullDragging(false);
    setRawPullPx(0);
  };

  useEffect(() => {
    if (isDesktopViewport && (rawPullPx > 0 || isPullDragging)) {
      pullTouchStartYRef.current = null;
      pullArmedHapticRef.current = false;
      setIsPullDragging(false);
      setRawPullPx(0);
    }
  }, [isDesktopViewport, rawPullPx, isPullDragging]);

  const triggerPullNewChat = () => {
    resetPullGesture();
    if (!onNewConversation) return;
    setDraft('');
    setAttachedImages([]);
    setAttachedFiles([]);
    setAttachmentNotice(null);
    setPlusMenuOpen(false);
    onNewConversation();
  };

  const updatePullAmount = (nextRaw: number) => {
    const clamped = Math.max(0, Math.min(180, nextRaw));
    setRawPullPx(clamped);
    const armedNow = clamped >= PULL_NEW_CHAT_THRESHOLD_PX;
    if (armedNow && !pullArmedHapticRef.current) {
      pullArmedHapticRef.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Ignore unsupported vibration
      }
    } else if (!armedNow) {
      pullArmedHapticRef.current = false;
    }
  };

  const handleChatTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!mobilePullAllowed || !hasMessages || isStreaming || !onNewConversation) return;
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    if (isScrollAtBottom(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight, 12)) {
      pullTouchStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      pullTouchStartYRef.current = null;
    }
  };

  const handleChatTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!mobilePullAllowed || pullTouchStartYRef.current === null || !hasMessages || isStreaming || !onNewConversation) {
      return;
    }
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    const currentY = e.touches[0]?.clientY ?? pullTouchStartYRef.current;
    const upwardPull = pullTouchStartYRef.current - currentY;
    if (upwardPull > 4 && isScrollAtBottom(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight, 14)) {
      setIsPullDragging(true);
      updatePullAmount(upwardPull);
    } else if (upwardPull <= 0 && rawPullPx > 0) {
      setRawPullPx(0);
      setIsPullDragging(false);
      pullArmedHapticRef.current = false;
    }
  };

  const handleChatTouchEnd = () => {
    if (pullTouchStartYRef.current === null && rawPullPx === 0) return;
    const shouldTrigger = mobilePullAllowed && rawPullPx >= PULL_NEW_CHAT_THRESHOLD_PX;
    if (shouldTrigger) {
      triggerPullNewChat();
    } else {
      resetPullGesture();
    }
  };

  // ONE scroll controller: track whether user is within 80px of bottom via passive listener
  useEffect(() => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    const syncBottomState = () => {
      const near = isWithinBottomThreshold(
        scroller.scrollTop,
        scroller.clientHeight,
        scroller.scrollHeight,
        AUTO_SCROLL_BOTTOM_THRESHOLD_PX,
      );
      isNearBottomRef.current = near;
      const hasOverflow = scroller.scrollHeight - scroller.clientHeight > AUTO_SCROLL_BOTTOM_THRESHOLD_PX;
      setShowScrollBottom(hasOverflow && !near);
    };
    syncBottomState();
    scroller.addEventListener('scroll', syncBottomState, { passive: true });
    window.addEventListener('resize', syncBottomState, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', syncBottomState);
      window.removeEventListener('resize', syncBottomState);
    };
  }, [hasMessages, activeConv?.id]);

  // Auto-scroll instantaneously (no smooth-scroll jitter per chunk) ONLY when within 80px of bottom or switching/sending
  const activeMessagesLen = activeConv?.messages.length ?? 0;
  const lastMsgContentLen =
    activeMessagesLen > 0
      ? (activeConv?.messages[activeMessagesLen - 1]?.content?.length ?? 0) +
        (activeConv?.messages[activeMessagesLen - 1]?.activityEvents?.length ?? 0) * 16
      : 0;
  const lastMsgRole =
    activeMessagesLen > 0 ? activeConv?.messages[activeMessagesLen - 1]?.role : undefined;

  useEffect(() => {
    const scroller = chatScrollRef.current;
    const currConvId = activeConv?.id ?? '';
    const switchedConv = currConvId !== prevConvIdRef.current;
    const userSentNew = activeMessagesLen > prevMsgCountRef.current && lastMsgRole === 'user';
    prevConvIdRef.current = currConvId;
    prevMsgCountRef.current = activeMessagesLen;

    if (!hasMessages || !scroller) {
      isNearBottomRef.current = true;
      setShowScrollBottom(false);
      return;
    }

    if (switchedConv || userSentNew || isNearBottomRef.current) {
      // Snap via scrollTop without smooth animation to eliminate chunk-by-chunk oscillation
      const raf = window.requestAnimationFrame(() => {
        if (!chatScrollRef.current) return;
        chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        isNearBottomRef.current = true;
        setShowScrollBottom(false);
      });
      return () => window.cancelAnimationFrame(raf);
    }

    const near = isWithinBottomThreshold(
      scroller.scrollTop,
      scroller.clientHeight,
      scroller.scrollHeight,
      AUTO_SCROLL_BOTTOM_THRESHOLD_PX,
    );
    setShowScrollBottom(!near);
  }, [activeConv?.id, activeMessagesLen, lastMsgContentLen, lastMsgRole, hasMessages]);

  const handleScrollToBottom = () => {
    const scroller = chatScrollRef.current;
    if (!scroller) return;
    isNearBottomRef.current = true;
    setShowScrollBottom(false);
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  };

  useEffect(() => {
    resetPullGesture();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversationId]);

  useEffect(() => {
    onInputActiveChange?.(inputActive);
  }, [inputActive, onInputActiveChange]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const minH = hasMessages ? 26 : 44;
    if (!draft) {
      el.style.height = `${minH}px`;
      el.style.overflowY = 'hidden';
      return;
    }
    el.style.height = `${minH}px`;
    const nextHeight = Math.min(el.scrollHeight, 180);
    el.style.height = `${Math.max(nextHeight, minH)}px`;
    el.style.overflowY = el.scrollHeight > 180 ? 'auto' : 'hidden';
  }, [draft, hasMessages]);

  useEffect(() => {
    const updateTouchMode = () => setIsMobileTouch(detectMobileTouchComposer());
    updateTouchMode();
    window.addEventListener('resize', updateTouchMode);
    const mq = window.matchMedia?.('(pointer: coarse)');
    mq?.addEventListener?.('change', updateTouchMode);
    const sheetMq = window.matchMedia?.('(max-width: 639px)');
    const updateNarrowSheet = () => setIsNarrowSheet(Boolean(sheetMq?.matches));
    updateNarrowSheet();
    sheetMq?.addEventListener?.('change', updateNarrowSheet);
    return () => {
      window.removeEventListener('resize', updateTouchMode);
      mq?.removeEventListener?.('change', updateTouchMode);
      sheetMq?.removeEventListener?.('change', updateNarrowSheet);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
      if (menuCloseTimerRef.current !== null) window.clearTimeout(menuCloseTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      recognitionRef.current?.stop();
      audioRef.current?.pause();
      onInputActiveChange?.(false);
    };
  }, [onInputActiveChange]);
  // Note: Outside click, Escape, and mutual exclusion for plusMenuOpen are handled
  // directly by FloatingMenu (rendered in FloatingPortal under document.body).

  const handleComposerFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    if (blurTimerRef.current !== null) {
      window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
      setComposerFocused(true);
    }
  };

  const handleComposerBlurCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (nextTarget && composerRef.current?.contains(nextTarget)) {
      return;
    }
    if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
    blurTimerRef.current = window.setTimeout(() => {
      if (!composerRef.current?.contains(document.activeElement)) {
        setComposerFocused(false);
      }
    }, 120);
  };

  const linkedProject = useMemo(
    () => resolveLinkedProject(activeConv, projects),
    [projects, activeConv],
  );

  const workspaceStats = useMemo(
    () => computeWorkspaceStats(conversations, activeConv, memories),
    [conversations, activeConv, memories],
  );

  const crossChatTasks = useMemo(
    () => collectTasksAcrossChats(conversations),
    [conversations],
  );

  const sharedFiles = useMemo(
    () => collectSharedFilesAcrossChats(conversations),
    [conversations],
  );

  const skillUsage = useMemo(
    () => computeAiSkillUsage(conversations),
    [conversations],
  );

  const handleSubmit = (overrideText?: string, via: 'typed' | 'voice' = 'typed') => {
    const base = (overrideText ?? draft).trim();
    const imagesToSend = overrideText ? [] : attachedImages;
    const filesToSend = overrideText ? [] : attachedFiles;
    const skillToSend = overrideText ? undefined : (activeSkillId ?? undefined);
    if ((!base && imagesToSend.length === 0 && filesToSend.length === 0) || isStreaming) return;
    const outgoingAttachments = [...imagesToSend, ...filesToSend];
    // Keep visible user message text strictly separate from attached files (ChatGPT-style)
    onSendMessage(
      base,
      via,
      outgoingAttachments.length > 0 ? outgoingAttachments : undefined,
      skillToSend,
    );
    if (!overrideText) {
      setDraft('');
      setActiveSkillId(null);
      setAttachedFiles([]);
      setAttachedImages([]);
      setPlusMenuOpen(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  };

  const showAttachmentNotice = (msg: string) => {
    setAttachmentNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setAttachmentNotice(null);
    }, 4200);
  };

  const scheduleClosePlusMenu = () => {
    if (menuCloseTimerRef.current !== null) window.clearTimeout(menuCloseTimerRef.current);
    menuCloseTimerRef.current = window.setTimeout(() => {
      setPlusMenuOpen(false);
    }, 140);
  };

  const processImageFiles = async (incomingFiles: File[]) => {
    if (incomingFiles.length === 0) return;
    const availableSlots = Math.max(0, MAX_CHAT_IMAGES - attachedImages.length);
    if (availableSlots === 0) {
      showAttachmentNotice(`Up to ${MAX_CHAT_IMAGES} images can be attached at once.`);
      return;
    }
    const batch = incomingFiles.slice(0, availableSlots);
    const oversized = batch.filter((f) => f.size > MAX_IMAGE_FILE_BYTES);
    const processed = await Promise.all(batch.map((f) => compressImageFile(f)));
    const valid = processed.filter((item): item is ChatAttachment => item !== null);
    if (valid.length > 0) {
      setAttachmentNotice(null);
      setAttachedImages((prev) => [...prev, ...valid].slice(0, MAX_CHAT_IMAGES));
      if (incomingFiles.length > availableSlots) {
        showAttachmentNotice(`Only the first ${availableSlots} image(s) were added (max ${MAX_CHAT_IMAGES}).`);
      }
      // Upload images in background to cloud storage for CDN delivery
      for (const item of valid) {
        if (item.dataUrl) {
          uploadDataUrlToCloudStorage(item.dataUrl, item.name, {
            mimeType: item.mimeType,
            id: item.id,
          })
            .then((cloudAtt) => {
              if (cloudAtt.url) {
                setAttachedImages((current) =>
                  current.map((img) => (img.id === item.id ? { ...img, ...cloudAtt } : img)),
                );
              }
            })
            .catch(() => {});
        }
      }
    } else if (oversized.length > 0) {
      showAttachmentNotice('Image is too large. Please pick an image under 12 MB.');
    } else {
      showAttachmentNotice('Could not read that image format. Try PNG, JPG, or WebP.');
    }
  };

  const closePlusMenuNow = () => {
    if (menuCloseTimerRef.current !== null) {
      window.clearTimeout(menuCloseTimerRef.current);
      menuCloseTimerRef.current = null;
    }
    setPlusMenuOpen(false);
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const incoming = Array.from(input.files ?? []);
    closePlusMenuNow();
    if (incoming.length === 0) return;

    try {
      const imageBatch: File[] = [];
      const docBatch: File[] = [];
      for (const file of incoming) {
        if (isImageFileLike({ name: file.name, type: file.type })) {
          imageBatch.push(file);
        } else {
          docBatch.push(file);
        }
      }

      if (imageBatch.length > 0) {
        await processImageFiles(imageBatch);
      }

      if (docBatch.length === 0) return;

      const availableSlots = Math.max(0, MAX_CHAT_FILES - attachedFiles.length);
      if (availableSlots === 0) {
        showAttachmentNotice(`Up to ${MAX_CHAT_FILES} files can be attached at once.`);
        return;
      }

      const toProcess = docBatch.slice(0, availableSlots);
      const added: ChatAttachment[] = [];
      let skippedLarge = false;

      for (const file of toProcess) {
        if (file.size > MAX_GENERIC_FILE_BYTES) {
          skippedLarge = true;
          continue;
        }
        const meta = classifyFileAttachment(file.name, file.type);
        const safeMime = file.type || (meta.category === 'html' ? 'text/html' : meta.category === 'pdf' ? 'application/pdf' : 'application/octet-stream');

        let textContent = '';
        if (meta.isTextReadable || isTextReadableFile(file.name, file.type)) {
          const readText = await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onerror = () => resolve(null);
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.readAsText(file);
          });
          if (readText !== null && !isLikelyBinaryText(readText)) {
            textContent = readText;
          }
        }

        let dataUrl: string | undefined;
        if (
          !textContent &&
          file.size <= MAX_INLINE_DATAURL_BYTES &&
          (meta.previewKind === 'pdf' || meta.previewKind === 'audio' || meta.previewKind === 'video')
        ) {
          const readUrl = await readFileAsDataUrl(file);
          if (readUrl) dataUrl = readUrl;
        }

        added.push(
          buildAttachedFileAttachment(file.name || 'file', textContent, {
            mimeType: safeMime,
            sizeBytes: file.size,
            dataUrl,
          }),
        );
      }

      if (added.length > 0) {
        setAttachmentNotice(null);
        setAttachedFiles((prev) => [...prev, ...added].slice(0, MAX_CHAT_FILES));
        if (docBatch.length > availableSlots) {
          showAttachmentNotice(`Added first ${availableSlots} file(s) (max ${MAX_CHAT_FILES}).`);
        } else if (skippedLarge) {
          showAttachmentNotice('Some files exceeded 10 MB and were skipped.');
        }

        // Upload documents and files in background to cloud storage
        for (let i = 0; i < added.length; i++) {
          const rawFile = toProcess[i];
          const item = added[i];
          if (rawFile && item) {
            uploadFileToCloudStorage(rawFile, {
              textContent: item.textContent,
              id: item.id,
            })
              .then((cloudAtt) => {
                if (cloudAtt.url) {
                  setAttachedFiles((current) =>
                    current.map((f) => (f.id === item.id ? { ...f, ...cloudAtt } : f)),
                  );
                }
              })
              .catch(() => {});
          }
        }
      } else if (skippedLarge) {
        showAttachmentNotice('File is too large. Please attach files under 10 MB.');
      }
    } finally {
      input.value = '';
    }
  };

  const handleImageAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files ?? []);
    closePlusMenuNow();
    try {
      if (files.length === 0) return;
      setCameraOpen(false);
      await processImageFiles(files);
    } finally {
      input.value = '';
    }
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const { files, dataUrls } = extractPastedImagesFromDataTransfer(e.clipboardData);
    if (files.length === 0 && dataUrls.length === 0) return;

    const plainText = e.clipboardData?.getData?.('text/plain') || '';
    const hasMeaningfulText = plainText.trim().length > 0 && !plainText.trim().startsWith('data:image/');
    if (!hasMeaningfulText) {
      e.preventDefault();
    }
    e.stopPropagation();

    const sig =
      files.length > 0
        ? `f:${files.map((f) => `${f.size}:${f.type}`).join(',')}`
        : `u:${dataUrls.map((u) => `${u.length}:${u.slice(0, 48)}`).join(',')}`;
    const now = Date.now();
    if (lastPasteRef.current && lastPasteRef.current.sig === sig && now - lastPasteRef.current.at < 400) {
      return;
    }
    lastPasteRef.current = { sig, at: now };

    if (files.length > 0) {
      void processImageFiles(files);
      return;
    }

    if (dataUrls.length > 0) {
      const availableSlots = Math.max(0, MAX_CHAT_IMAGES - attachedImages.length);
      if (availableSlots === 0) {
        showAttachmentNotice(`Up to ${MAX_CHAT_IMAGES} images can be attached at once.`);
        return;
      }
      void Promise.all(
        dataUrls.slice(0, availableSlots).map((url, idx) => compressDataUrlImage(url, `Pasted-image-${idx + 1}.png`)),
      ).then((items) => {
        const valid = items.filter((item): item is ChatAttachment => item !== null);
        if (valid.length > 0) {
          setAttachmentNotice(null);
          setAttachedImages((prev) => [...prev, ...valid].slice(0, MAX_CHAT_IMAGES));
        } else {
          showAttachmentNotice('Could not paste that image. Try copying it again.');
        }
      });
    }
  };

  const handleOpenCamera = () => {
    closePlusMenuNow();
    setCameraOpen(true);
  };

  const handleCameraCaptured = (captured: ChatAttachment) => {
    setAttachmentNotice(null);
    setAttachedImages((prev) => [...prev, captured].slice(0, MAX_CHAT_IMAGES));
  };

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const clearUserLongPress = () => {
    if (userLongPressTimerRef.current !== null) {
      window.clearTimeout(userLongPressTimerRef.current);
      userLongPressTimerRef.current = null;
    }
    userLongPressStartRef.current = null;
    setHoldingUserMsgId(null);
  };

  const handleCopyRawText = async (id: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const startEditingUserMsg = (id: string, text: string) => {
    setUserActionSheet(null);
    setEditingUserMsgId(id);
    setEditingUserDraft(text);
    window.requestAnimationFrame(() => {
      const el = editTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const commitEditingUserMsg = () => {
    if (!editingUserMsgId || !onEditMessage) return;
    const trimmed = editingUserDraft.trim();
    if (!trimmed) return;
    const targetId = editingUserMsgId;
    setEditingUserMsgId(null);
    setEditingUserDraft('');
    onEditMessage(targetId, trimmed);
  };

  const handleSpeak = async (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
      setSpeakingId(null);
      return;
    }

    const msgAssistant = msg.assistantId ?? activeAssistant;
    const voice = getVoiceForAssistant(msgAssistant, settings);
    setSpeakingId(msg.id);

    setTtsNotice(null);
    try {
      const resp = await fetch(apiUrl('/api/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: msg.content,
          assistantId: msgAssistant,
          voice,
        }),
      });
      if (!resp.ok) throw new Error(`Voice service returned ${resp.status}`);
      const data = (await resp.json()) as { audioBase64?: string; error?: string };
      if (!data.audioBase64) throw new Error(data.error || 'Voice audio unavailable');
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      audio.volume = settings.voice.volume;
      audio.playbackRate = settings.voice.speechSpeed;
      audioRef.current?.pause();
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => {
        setSpeakingId(null);
        setTtsNotice('Audio playback failed. Please try Speak again.');
      };
      await audio.play();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Voice playback unavailable';
      // Fallback to local SpeechSynthesis if Gemini TTS is unavailable, and notify clearly
      if ('speechSynthesis' in window) {
        setTtsNotice(`Cloud voice unavailable (${errText}). Using device voice.`);
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(msg.content.replace(/[`#*]/g, ''));
        utter.rate = settings.voice.speechSpeed;
        utter.volume = settings.voice.volume;
        utter.onend = () => setSpeakingId(null);
        utter.onerror = () => {
          setSpeakingId(null);
          setTtsNotice('Device voice playback failed.');
        };
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingId(null);
        setTtsNotice(`Voice playback failed: ${errText}`);
      }
    }
  };

  const releaseDictationAudio = () => {
    if (dictationStreamRef.current) {
      dictationStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      dictationStreamRef.current = null;
    }
    dictationAnalyserRef.current = null;
    if (dictationAudioCtxRef.current) {
      const ctx = dictationAudioCtxRef.current;
      dictationAudioCtxRef.current = null;
      ctx.close().catch(() => {});
    }
  };

  const finishDictation = (intent: 'commit' | 'cancel') => {
    if (!dictationActiveRef.current && !recognitionRef.current && !dictationStreamRef.current) {
      setDictating(false);
      setDictationInterim('');
      return;
    }
    dictationStopIntentRef.current = intent;
    dictationActiveRef.current = false;

    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {}
    }

    releaseDictationAudio();

    if (intent === 'cancel') {
      setDraft(dictationBaseDraftRef.current);
    } else {
      const merged = mergeDictationDraft(
        dictationBaseDraftRef.current,
        dictationFinalRef.current,
        dictationInterimRef.current,
      );
      setDraft(merged);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    }

    dictationFinalRef.current = '';
    dictationInterimRef.current = '';
    dictationStopIntentRef.current = null;
    setDictationInterim('');
    setDictating(false);
  };

  useEffect(() => {
    return () => {
      dictationActiveRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {}
      recognitionRef.current = null;
      releaseDictationAudio();
    };
  }, []);

  const toggleDictation = () => {
    if (dictating) {
      finishDictation('commit');
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      onOpenLiveVoice();
      return;
    }

    dictationBaseDraftRef.current = draft;
    dictationFinalRef.current = '';
    dictationInterimRef.current = '';
    dictationStopIntentRef.current = null;
    dictationActiveRef.current = true;
    setDictationInterim('');
    setDictating(true);

    // Attach real Web Audio analyser so the live waveform responds to mic amplitude
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          if (!dictationActiveRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          dictationStreamRef.current = stream;
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (!AudioCtx) return;
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          dictationAudioCtxRef.current = ctx;
          dictationAnalyserRef.current = analyser;
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
        })
        .catch(() => {
          // Gracefully continue with SpeechRecognition + subtle ambient wave if mic stream is blocked
        });
    }

    try {
      const rec = new SR();
      rec.lang = settings.voice.listeningLanguage === 'Urdu' ? 'ur-PK' : 'en-US';
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = (ev) => {
        if (!dictationActiveRef.current) return;
        let finalText = dictationFinalRef.current;
        let interimText = '';
        const startIdx = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
        for (let i = startIdx; i < ev.results.length; i += 1) {
          const res = ev.results[i];
          const text = res?.[0]?.transcript?.trim() ?? '';
          if (!text) continue;
          if (res?.isFinal) {
            finalText = finalText ? `${finalText} ${text}` : text;
          } else {
            interimText = interimText ? `${interimText} ${text}` : text;
          }
        }
        dictationFinalRef.current = finalText;
        dictationInterimRef.current = interimText;
        setDictationInterim(interimText);
        setDraft(mergeDictationDraft(dictationBaseDraftRef.current, finalText, interimText));
      };
      rec.onerror = (ev) => {
        if (!dictationActiveRef.current) return;
        const code = ev?.error;
        if (code === 'no-speech' || code === 'aborted') return;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setAttachmentNotice('Microphone permission denied. Allow mic access to use dictation.');
          finishDictation('cancel');
        }
      };
      rec.onend = () => {
        if (!dictationActiveRef.current || dictationStopIntentRef.current !== null) return;
        finishDictation('commit');
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      finishDictation('cancel');
    }
  };

  const displayedTasks = useMemo(
    () =>
      taskScope === 'all'
        ? crossChatTasks
        : (activeConv?.tasks ?? []).map((task) => ({
            conversationId: activeConv?.id ?? '',
            conversationTitle: activeConv?.title ?? 'Current chat',
            task,
          })),
    [taskScope, crossChatTasks, activeConv],
  );
  const doneCount = displayedTasks.filter((t) => t.task.done).length;

  const chatAllSources = useMemo(() => {
    const msgs = activeConv?.messages ?? [];
    const all: MessageSource[] = [];
    for (const m of msgs) {
      if (Array.isArray(m.sources)) all.push(...m.sources);
    }
    return dedupeSources(all);
  }, [activeConv?.messages]);

  const activeSourcesForSidebar = useMemo(() => {
    if (selectedSourcesMsgId) {
      const target = activeConv?.messages.find((m) => m.id === selectedSourcesMsgId);
      if (target?.sources && target.sources.length > 0) return target.sources;
    }
    const msgsWithSources = (activeConv?.messages ?? []).filter(
      (m) => m.sources && m.sources.length > 0,
    );
    const latest = msgsWithSources[msgsWithSources.length - 1];
    return latest?.sources && latest.sources.length > 0 ? latest.sources : chatAllSources;
  }, [selectedSourcesMsgId, activeConv?.messages, chatAllSources]);

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {/* MAIN AURA STAGE */}
      <main
        ref={stageMainRef}
        className="relative flex min-w-0 flex-1 flex-col items-center overflow-hidden bg-transparent"
      >
        {/* Interactive Winter Snowfall + Composer Snowdrift + Rolling Snowballs */}
        {winterEnabled && !inChatLiveOpen && (
          <WinterSnowOverlay
            enabled={winterEnabled && !inChatLiveOpen}
            isDark={effectiveDark}
            reduceMotion={settings.appearance.reduceMotion}
            composerRef={composerRef}
            stageRef={stageMainRef}
            snowHandleRef={snowHandleRef}
          />
        )}

        {/* Google Gemini-style Bottom Liquid Aurora Wave (active during in-chat Live Voice) */}
        <GeminiAuroraWave
          assistant={activeAssistant}
          active={inChatLiveOpen}
          state={inChatLive.orbState}
          micLevel={inChatLive.micLevel}
          muted={inChatLive.muted}
          reduceMotion={settings.appearance.reduceMotion}
          inputAnalyserRef={inChatLive.inputAnalyserRef}
          outputAnalyserRef={inChatLive.outputAnalyserRef}
          isDark={effectiveDark}
        />

        {/* Google Lens-Style Live Vision Theater (inside mobile curve / Pro studio view on desktop) */}
        <LiveVisionStage
          open={inChatLiveOpen && inChatVisionOpen}
          assistant={activeAssistant}
          assistantName={activeDisplayName}
          accentHex={profile.accentHex}
          orbState={inChatLive.orbState}
          conn={inChatLive.conn}
          muted={inChatLive.muted}
          interimTranscript={inChatLive.interimTranscript}
          latestReplySnippet={latestLiveReplySnippet}
          isDesktopViewport={isDesktopViewport}
          photoInputId={photoInputId}
          onClose={() => setInChatVisionOpen(false)}
          onStreamVideoFrame={inChatLive.sendVideoFrame}
          onSyncBarcodeContext={inChatLive.syncBarcodeContext}
          onLensInspect={(opts) => void inChatLive.sendLensInspect(opts)}
        />

        {/* Compact Top 3D Orb Dock during Active Chat Live Voice */}
        {inChatLiveOpen && hasMessages && !inChatVisionOpen && (
          <div
            data-testid="home-live-compact-dock"
            className="jv-home-orb-stage relative z-[16] w-full max-w-[720px] shrink-0 px-3 pt-1.5 sm:px-6"
          >
            <div
              className="flex items-center gap-2.5 rounded-2xl border px-2.5 py-1 backdrop-blur-xl"
              style={{
                background: 'var(--bg-composer)',
                borderColor:
                  activeAssistant === 'hania'
                    ? 'rgba(236, 72, 153, 0.34)'
                    : 'rgba(245, 158, 11, 0.34)',
                boxShadow:
                  activeAssistant === 'hania'
                    ? '0 6px 20px rgba(236, 72, 153, 0.14)'
                    : '0 6px 20px rgba(245, 158, 11, 0.14)',
              }}
            >
              <div className="flex shrink-0 items-center justify-center">
                <HologramCanvas
                  assistant={activeAssistant}
                  assistantLabel={activeDisplayName}
                  state={inChatLive.orbState}
                  micLevel={inChatLive.micLevel}
                  muted={inChatLive.muted}
                  inputAnalyserRef={inChatLive.inputAnalyserRef}
                  outputAnalyserRef={inChatLive.outputAnalyserRef}
                  pulseNonce={inChatLive.holoPulseNonce}
                  variant="home-compact"
                  testId="home-live-orb"
                  onClick={inChatLive.pulseOrb}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full animate-pulse"
                    style={{ backgroundColor: profile.accentHex }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-[12.5px] font-bold" style={{ color: 'var(--text-primary)' }}>
                    {activeDisplayName} Live
                  </span>
                  <span
                    className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tracking-wider uppercase"
                    style={{
                      backgroundColor:
                        activeAssistant === 'hania'
                          ? 'rgba(236, 72, 153, 0.14)'
                          : 'rgba(245, 158, 11, 0.14)',
                      color: profile.accentStrongHex,
                    }}
                  >
                    {inChatLive.conn === 'connecting'
                      ? 'Connecting'
                      : inChatLive.conn === 'error'
                        ? 'Mic unavailable'
                        : inChatLive.muted
                          ? 'Mic muted'
                          : inChatLive.orbState}
                  </span>
                </div>
                <p
                  className="mt-0.5 truncate text-[11.5px] leading-snug"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {inChatLive.interimTranscript
                    ? `“${inChatLive.interimTranscript}”`
                    : inChatLive.conn === 'error'
                      ? `Microphone unavailable — tap Retry or “Ask ${activeDisplayName}” below.`
                      : inChatLive.orbState === 'speaking'
                        ? `${activeDisplayName} is speaking…`
                        : inChatLive.orbState === 'thinking'
                          ? `${activeDisplayName} is thinking…`
                          : inChatLive.muted
                            ? `Microphone muted — tap Mic or “Ask ${activeDisplayName}” below.`
                            : 'Listening hands-free in this chat…'}
                </p>
              </div>
            </div>
          </div>
        )}

        <div
          ref={chatScrollRef}
          onTouchStart={handleChatTouchStart}
          onTouchMove={handleChatTouchMove}
          onTouchEnd={handleChatTouchEnd}
          onTouchCancel={resetPullGesture}
          className={`relative z-[12] min-h-0 w-full flex-col items-center overscroll-y-contain px-4 sm:px-6 ${
            inChatLiveOpen && inChatVisionOpen ? 'hidden' : 'flex'
          } ${
            !hasMessages
              ? 'flex-1 overflow-y-auto md:mt-auto md:shrink md:overflow-y-auto'
              : 'flex-1 overflow-y-auto'
          }`}
          style={{ overflowAnchor: 'auto' }}
        >
          <div
            className={`flex w-full max-w-[720px] flex-1 flex-col pt-2 md:pt-2 ${
              !hasMessages
                ? winterEnabled
                  ? 'pb-4 jv-welcome-gap-winter'
                  : 'pb-4 jv-welcome-gap'
                : 'pb-4'
            }`}
            style={{
              transform: pullState.visualOffset > 0 ? `translate3d(0, ${-pullState.visualOffset * 0.55}px, 0)` : undefined,
              transition: isPullDragging ? 'none' : 'transform 320ms cubic-bezier(0.22, 1.15, 0.36, 1)',
            }}
          >
            {!hasMessages ? (
              /* Clean Editorial Welcome Stage — morphs to 3D Jarvis/Hania Orbit during In-Chat Live Voice */
              inChatLiveOpen ? (
                <div
                  data-testid="home-live-welcome-stage"
                  className="jv-home-orb-stage flex flex-1 flex-col items-center justify-center py-1 text-center md:flex-none md:py-1"
                >
                  <HologramCanvas
                    assistant={activeAssistant}
                    assistantLabel={activeDisplayName}
                    state={inChatLive.orbState}
                    micLevel={inChatLive.micLevel}
                    muted={inChatLive.muted}
                    inputAnalyserRef={inChatLive.inputAnalyserRef}
                    outputAnalyserRef={inChatLive.outputAnalyserRef}
                    pulseNonce={inChatLive.holoPulseNonce}
                    variant="home-stage"
                    testId="home-live-orb"
                    onClick={inChatLive.pulseOrb}
                  />
                  <div
                    className="mt-0.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold tracking-[0.1em] uppercase"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor:
                        activeAssistant === 'hania'
                          ? 'rgba(236, 72, 153, 0.34)'
                          : 'rgba(245, 158, 11, 0.34)',
                      color: profile.accentStrongHex,
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full animate-pulse"
                      style={{ backgroundColor: profile.accentHex }}
                      aria-hidden="true"
                    />
                    <span>
                      {activeDisplayName} ·{' '}
                      {inChatLive.conn === 'connecting'
                        ? 'Connecting'
                        : inChatLive.conn === 'error'
                          ? 'Mic unavailable'
                          : inChatLive.muted
                            ? 'Mic muted'
                            : inChatLive.orbState}
                    </span>
                  </div>
                  <p
                    className="mt-1.5 line-clamp-2 max-w-[380px] px-4 text-[13px] leading-snug"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {inChatLive.interimTranscript
                      ? `“${inChatLive.interimTranscript}”`
                      : inChatLive.conn === 'error'
                        ? `Microphone unavailable — tap Retry or “Ask ${activeDisplayName}” below.`
                        : inChatLive.orbState === 'speaking'
                          ? `${activeDisplayName} is responding live…`
                          : inChatLive.orbState === 'thinking'
                            ? `${activeDisplayName} is processing your request…`
                            : inChatLive.muted
                              ? `Mic muted — unmute or tap “Ask ${activeDisplayName}” below to type.`
                              : `Speak naturally — ${activeDisplayName} is listening in this chat.`}
                  </p>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center py-1 md:flex-none md:py-0">
                  {(!winterEnabled || dictating || isStreaming) && (
                    <div
                      className={
                        winterEnabled
                          ? 'flex shrink-0 items-center justify-center'
                          : 'jv-welcome-orb-slot flex shrink-0 items-center justify-center'
                      }
                    >
                      <AuraOrb
                        assistant={activeAssistant}
                        state={dictating ? 'listening' : isStreaming ? 'thinking' : 'idle'}
                        size={winterEnabled ? 'sm' : 'md'}
                      />
                    </div>
                  )}

                  {/* Living Dynamic AI Welcome — ultra-clean, concise, zero clutter */}
                  <div className="flex w-full min-w-0 max-w-full flex-col items-center px-2">
                    <div className="mb-2 flex items-center gap-2">
                      <Tooltip content="Next live greeting" side="top">
                        <button
                          type="button"
                          data-testid="welcome-context-pill"
                          onClick={() => {
                            const next = (safeWelcomeSlideIdx + 1) % liveGreetings.length;
                            setWelcomeSlideIdx(next);
                            if (next === 0) setWelcomeRefreshNonce((n) => n + 1);
                          }}
                          className="jv-frosted-pill jv-press jv-focus inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wide transition-all hover:brightness-[1.04] active:scale-[0.97] cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <span style={{ color: profile.accentStrongHex }} className="inline-flex">
                            {renderWelcomeIcon(activeGreeting.iconKey, 12.5)}
                          </span>
                          <span className="max-w-[220px] truncate">{activeGreeting.contextLabel}</span>
                          {liveGreetings.length > 1 && (
                            <span
                              className="ml-0.5 flex items-center gap-0.5"
                              aria-hidden="true"
                            >
                              {liveGreetings.slice(0, 6).map((g, gi) => (
                                <span
                                  key={g.id}
                                  className="h-1 rounded-full transition-all duration-300"
                                  style={{
                                    width: gi === safeWelcomeSlideIdx % 6 ? '10px' : '4px',
                                    backgroundColor:
                                      gi === safeWelcomeSlideIdx % 6
                                        ? profile.accentHex
                                        : 'var(--text-faint)',
                                    opacity: gi === safeWelcomeSlideIdx % 6 ? 1 : 0.4,
                                  }}
                                />
                              ))}
                            </span>
                          )}
                        </button>
                      </Tooltip>
                    </div>

                    {winterEnabled && (
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 28 28"
                        fill="none"
                        aria-hidden="true"
                        className="mb-1.5 shrink-0 md:h-7 md:w-7"
                      >
                        {Array.from({ length: 12 }).map((_, rayIdx) => (
                          <rect
                            key={rayIdx}
                            x="13"
                            y="2"
                            width="2"
                            height="8.5"
                            rx="1"
                            fill={profile.accentHex}
                            transform={`rotate(${rayIdx * 30} 14 14)`}
                          />
                        ))}
                      </svg>
                    )}

                    <div
                      key={activeGreeting.id}
                      className="jv-welcome-swap flex flex-col items-center"
                    >
                      <h1
                        data-testid={winterEnabled ? 'desktop-winter-greeting' : 'dynamic-welcome-headline'}
                        className="font-serif-display jv-welcome-title text-center text-[27px] leading-[1.14] font-medium tracking-[-0.02em] sm:text-[32px] lg:text-[38px]"
                      >
                        {activeGreeting.headline}
                      </h1>
                      <p
                        className="mt-1.5 max-w-[460px] text-center text-[13px] leading-relaxed font-normal sm:text-[14px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {activeGreeting.subtitle}
                      </p>
                    </div>
                  </div>

                  {/* Mobile AI-generated dynamic quick action cards (concise, auto-rotating) */}
                  <div className="mt-4 grid w-full max-w-[640px] grid-cols-2 gap-2 md:hidden">
                    {activeStarters.map((item, idx) => (
                      <button
                        key={`${item.id}-${safeStarterPage}`}
                        type="button"
                        data-testid="welcome-starter-card"
                        onClick={() => handleSubmit(item.prompt)}
                        className="jv-card-lift jv-welcome-swap jv-focus flex flex-col items-start gap-2 rounded-[18px] border px-3.5 py-2.5 text-left"
                        style={{
                          animationDelay: `${idx * 45}ms`,
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border-card)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border"
                            style={{
                              background: 'linear-gradient(135deg, var(--bg-active-soft), var(--bg-subtle))',
                              borderColor: 'var(--border-soft)',
                              color: profile.accentStrongHex,
                            }}
                          >
                            {renderWelcomeIcon(item.iconKey, 13.5)}
                          </span>
                          {item.badge && (
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold"
                              style={{
                                backgroundColor: 'var(--bg-active-soft)',
                                color: profile.accentStrongHex,
                              }}
                            >
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <span className="w-full truncate text-[12.5px] leading-snug font-semibold">
                          {item.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : (
              /* Open Editorial Conversation Stream */
              <div className="flex flex-1 flex-col gap-6 pt-2 pb-2">
                {(() => {
                  const msgs = activeConv?.messages ?? [];
                  let lastAssistantIdx = -1;
                  for (let i = msgs.length - 1; i >= 0; i--) {
                    if (msgs[i].role === 'assistant') {
                      lastAssistantIdx = i;
                      break;
                    }
                  }
                  return msgs.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  const msgAssistantId = msg.assistantId ?? 'jarvis';
                  const msgProfile = ASSISTANT_PROFILES[msgAssistantId];
                  const msgDisplayName = resolveAssistantDisplayName(msgAssistantId, settings);
                  const isLastAssistant = !isUser && idx === lastAssistantIdx;

                  if (isUser) {
                    const parsed = splitLegacyAttachmentText(msg.content || '');
                    const allAtts = msg.attachments ?? [];
                    const msgImages = allAtts.filter((a) => a.kind === 'image');
                    const msgFiles = allAtts.filter((a) => a.kind === 'file');
                    if (
                      parsed.legacyFile &&
                      !msgFiles.some((f) => f.name.trim() === parsed.legacyFile!.name.trim())
                    ) {
                      msgFiles.push({
                        id: `legacy_${msg.id}`,
                        kind: 'file',
                        name: parsed.legacyFile.name,
                        mimeType: classifyFileAttachment(parsed.legacyFile.name).category === 'html' ? 'text/html' : 'text/plain',
                        textContent: parsed.legacyFile.textContent,
                      });
                    }
                    const displayText = parsed.text.trim();
                    return (
                      <div key={msg.id} className="jv-msg-enter-user flex flex-col items-end gap-2">
                        {/* Images shown cleanly outside & above the text bubble (ChatGPT-style) */}
                        {msgImages.length > 0 && (
                          <div
                            className={
                              msgImages.length === 1
                                ? 'flex w-full max-w-[84%] justify-end sm:max-w-[74%]'
                                : 'grid max-w-[288px] grid-cols-2 gap-1.5'
                            }
                          >
                            {msgImages.map((img) => (
                              <ChatImageTile
                                key={img.id}
                                image={img}
                                single={msgImages.length === 1}
                                onPreview={() =>
                                  setPreviewFile(attachmentToPreview(img, activeConv?.title || 'Chat'))
                                }
                              />
                            ))}
                          </div>
                        )}

                        {/* Attached files shown cleanly outside & above the text bubble */}
                        {msgFiles.length > 0 && (
                          <div className="flex w-full max-w-[84%] flex-col items-end gap-1.5 sm:max-w-[74%]">
                            {msgFiles.map((file) => (
                              <ChatFileCard
                                key={file.id}
                                file={file}
                                onPreview={() =>
                                  setPreviewFile(attachmentToPreview(file, activeConv?.title || 'Chat'))
                                }
                              />
                            ))}
                          </div>
                        )}

                        {/* User prompt text sits in its own clean bubble with desktop hover + mobile hold Copy/Edit */}
                        {displayText &&
                          (editingUserMsgId === msg.id ? (
                            <div
                              data-testid="user-message-editor"
                              className="jv-frosted-card-active w-full max-w-[92%] rounded-[22px] border p-3 sm:max-w-[78%]"
                            >
                              <textarea
                                ref={editTextareaRef}
                                value={editingUserDraft}
                                onChange={(e) => setEditingUserDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditingUserMsgId(null);
                                    setEditingUserDraft('');
                                  } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                    e.preventDefault();
                                    commitEditingUserMsg();
                                  }
                                }}
                                rows={Math.min(6, Math.max(2, editingUserDraft.split('\n').length))}
                                aria-label="Edit message"
                                className="w-full resize-none border-0 bg-transparent text-[14.5px] leading-[1.55] outline-none"
                                style={{ color: 'var(--text-primary)' }}
                              />
                              <div className="mt-2 flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserMsgId(null);
                                    setEditingUserDraft('');
                                  }}
                                  className="jv-frosted-pill jv-press min-h-[34px] rounded-full border px-3.5 text-[12px] font-semibold"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={commitEditingUserMsg}
                                  disabled={!editingUserDraft.trim() || isStreaming}
                                  data-testid="user-message-edit-save"
                                  className="jv-press min-h-[34px] rounded-full border-0 px-4 text-[12px] font-semibold text-white transition-opacity disabled:opacity-45"
                                  style={{ backgroundColor: profile.accentHex }}
                                >
                                  Save &amp; resend
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              data-testid="user-message-row"
                              className="group/user flex w-full items-end justify-end gap-2"
                            >
                              {/* Desktop hover / focus-within Copy & Edit buttons */}
                              <div
                                data-testid="user-message-desktop-actions"
                                className="hidden shrink-0 items-center gap-1.5 opacity-0 transition-all duration-150 pointer-events-none md:flex group-hover/user:opacity-100 group-hover/user:pointer-events-auto group-focus-within/user:opacity-100 group-focus-within/user:pointer-events-auto"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleCopyRawText(msg.id, displayText)}
                                  aria-label={copiedId === msg.id ? 'Copied message' : 'Copy message'}
                                  title={copiedId === msg.id ? 'Copied' : 'Copy'}
                                  data-testid="user-msg-copy-btn"
                                  className="jv-frosted-pill jv-press jv-focus flex h-8 w-8 items-center justify-center rounded-full border transition-transform hover:scale-105"
                                  style={{
                                    color:
                                      copiedId === msg.id
                                        ? 'var(--status-ok-text, #2f9e6b)'
                                        : 'var(--text-secondary)',
                                  }}
                                >
                                  {copiedId === msg.id ? <Check size={13.5} /> : <Copy size={13.5} />}
                                </button>
                                {onEditMessage && !isStreaming && (
                                  <button
                                    type="button"
                                    onClick={() => startEditingUserMsg(msg.id, displayText)}
                                    aria-label="Edit message"
                                    title="Edit"
                                    data-testid="user-msg-edit-btn"
                                    className="jv-frosted-pill jv-press jv-focus flex h-8 w-8 items-center justify-center rounded-full border transition-transform hover:scale-105"
                                    style={{ color: 'var(--text-secondary)' }}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                )}
                              </div>

                              {/* User prompt bubble — supports mobile long-press (hold) for frosted Copy/Edit sheet */}
                              <div
                                data-testid="user-message-bubble"
                                onTouchStart={(e) => {
                                  const t = e.touches[0];
                                  if (!t) return;
                                  clearUserLongPress();
                                  userLongPressStartRef.current = { x: t.clientX, y: t.clientY };
                                  setHoldingUserMsgId(msg.id);
                                  userLongPressTimerRef.current = window.setTimeout(() => {
                                    userLongPressTimerRef.current = null;
                                    userLongPressStartRef.current = null;
                                    setHoldingUserMsgId(null);
                                    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                                      try {
                                        navigator.vibrate(14);
                                      } catch {
                                        // Ignore unsupported haptics
                                      }
                                    }
                                    setUserActionSheet({ id: msg.id, text: displayText });
                                  }, LONG_PRESS_DURATION_MS);
                                }}
                                onTouchMove={(e) => {
                                  const start = userLongPressStartRef.current;
                                  const t = e.touches[0];
                                  if (!start || !t) return;
                                  if (shouldCancelLongPress(start, { x: t.clientX, y: t.clientY })) {
                                    clearUserLongPress();
                                  }
                                }}
                                onTouchEnd={clearUserLongPress}
                                onTouchCancel={clearUserLongPress}
                                onContextMenu={(e) => {
                                  if (isMobileTouch || isNarrowSheet) {
                                    e.preventDefault();
                                    clearUserLongPress();
                                    setUserActionSheet({ id: msg.id, text: displayText });
                                  }
                                }}
                                className={`jv-user-bubble-touch max-w-[84%] rounded-[20px] rounded-br-md border px-4 py-2.5 transition-transform duration-150 sm:max-w-[74%] ${
                                  holdingUserMsgId === msg.id ? 'scale-[0.97]' : ''
                                }`}
                                style={{
                                  backgroundColor: 'var(--bg-active)',
                                  borderColor: 'var(--border-card)',
                                  color: 'var(--text-primary)',
                                  boxShadow: 'var(--shadow-bubble)',
                                }}
                              >
                                <p className="m-0 whitespace-pre-wrap text-[15px] leading-[1.58] font-normal">
                                  {displayText}
                                </p>
                              </div>
                            </div>
                          ))}
                      </div>
                    );
                  }

                  return (
                    <article key={msg.id} className="jv-msg-enter-assistant group flex flex-col">
                      <div className="mb-1.5 flex items-center gap-2">
                        <ChatOrbAvatar
                          assistant={msgAssistantId}
                          mode={
                            msg.status === 'streaming'
                              ? msg.via === 'voice'
                                ? 'pulse'
                                : 'orbit'
                              : isLastAssistant
                                ? 'breathe'
                                : 'static'
                          }
                          size={28}
                        />
                        <span
                          className="text-[13px] font-bold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {msgDisplayName}
                        </span>
                        {msg.via === 'voice' && (
                          <span
                            className="text-[11.5px] font-medium"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            Voice
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 pl-9" style={{ color: 'var(--text-primary)' }}>
                        {(msg.activityEvents && msg.activityEvents.length > 0) ||
                        (msg.status === 'streaming' && !msg.content) ? (
                          <ActivityTimeline
                            events={msg.activityEvents || []}
                            isStreaming={msg.status === 'streaming'}
                            searchSuggestionsHtml={msg.searchSuggestionsHtml}
                            isMobile={isNarrowSheet}
                          />
                        ) : null}

                        {msg.status === 'streaming' && !msg.content ? (
                          !(msg.activityEvents && msg.activityEvents.length > 0) ? (
                            <div
                              className="flex items-center gap-2 py-1.5 text-[14px] font-medium"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {msg.searching ? (
                                <>
                                  <Globe
                                    size={14}
                                    className="shrink-0 animate-spin"
                                    style={{ color: msgProfile.accentHex }}
                                    aria-hidden="true"
                                  />
                                  <span>Searching the web…</span>
                                </>
                              ) : (
                                <>
                                  <span className="flex items-center gap-1" aria-hidden="true">
                                    {[0, 150, 300].map((delay) => (
                                      <span
                                        key={delay}
                                        className="dot-bounce h-1.5 w-1.5 rounded-full"
                                        style={{
                                          backgroundColor: msgProfile.accentHex,
                                          animationDelay: `${delay}ms`,
                                        }}
                                      />
                                    ))}
                                  </span>
                                  <span>Thinking…</span>
                                </>
                              )}
                            </div>
                          ) : null
                        ) : (
                          <MarkdownRenderer
                            content={msg.content}
                            sources={msg.sources}
                            onCitationClick={(sourceNumber) => {
                              if (isNarrowSheet) {
                                setMobileSourcesSheet({
                                  open: true,
                                  sources: msg.sources || [],
                                  messageId: msg.id,
                                  highlightedIndex: sourceNumber,
                                });
                              } else {
                                setSelectedSourcesMsgId(msg.id);
                                setRightTab('sources');
                                onOpenRightPanel?.();
                                setHighlightedCitation({ msgId: msg.id, index: sourceNumber });
                                if (highlightTimerRef.current !== null) {
                                  window.clearTimeout(highlightTimerRef.current);
                                }
                                highlightTimerRef.current = window.setTimeout(() => {
                                  setHighlightedCitation(null);
                                }, 3500);
                              }
                            }}
                          />
                        )}

                        {/* Saveable Checklist Card for /plan or checkbox-bearing responses */}
                        {msg.status !== 'streaming' &&
                          msg.content &&
                          onAddTasksBatch &&
                          activeConv &&
                          (() => {
                            const checklistItems = extractPlanChecklistItems(msg.content);
                            if (checklistItems.length === 0) return null;
                            const isSaved = Boolean(savedChecklistMsgIds[msg.id]);
                            return (
                              <div
                                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-soft)',
                                }}
                              >
                                <span
                                  className="flex items-center gap-1.5 text-[12px] font-medium"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  <Calendar size={13} style={{ color: msgProfile.accentStrongHex }} />
                                  <span>
                                    {checklistItems.length} checklist{' '}
                                    {checklistItems.length === 1 ? 'step' : 'steps'} detected
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  disabled={isSaved}
                                  onClick={() => {
                                    onAddTasksBatch(activeConv.id, checklistItems);
                                    setSavedChecklistMsgIds((prev) => ({
                                      ...prev,
                                      [msg.id]: true,
                                    }));
                                  }}
                                  className="jv-press jv-focus inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition-colors disabled:opacity-65"
                                  style={{
                                    backgroundColor: isSaved
                                      ? 'var(--bg-active-soft)'
                                      : 'var(--bg-card-solid)',
                                    borderColor: 'var(--border-card)',
                                    color: isSaved
                                      ? 'var(--status-ok-text)'
                                      : 'var(--text-primary)',
                                  }}
                                >
                                  <Check size={12} />
                                  <span>{isSaved ? 'Saved to tasks' : 'Save checklist'}</span>
                                </button>
                              </div>
                            );
                          })()}

                        {msg.status === 'error' && msg.error && (
                          <div
                            role="alert"
                            className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]"
                          >
                            <span
                              className="inline-flex min-w-0 items-center gap-1.5 leading-snug"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <AlertCircle
                                size={14}
                                className="shrink-0"
                                style={{ color: 'var(--status-danger)' }}
                              />
                              <span>{msg.error}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onRetryWithFallback(msg.id)}
                              disabled={isStreaming}
                              data-testid="retry-with-fallback-inline"
                              className="jv-hover jv-focus inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-main)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <RefreshCw size={12} />
                              <span>Retry</span>
                            </button>
                          </div>
                        )}

                        {msg.status === 'stopped' && (
                          <div
                            className="mt-2 text-[12px] font-medium italic"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            Response stopped.
                          </div>
                        )}

                        {(msg.content || (msg.sources && msg.sources.length > 0)) && (
                          <div className="mt-2 flex flex-wrap items-center gap-1 opacity-85 transition-opacity sm:opacity-70 sm:group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg)}
                              aria-label={copiedId === msg.id ? 'Copied' : 'Copy response'}
                              className="jv-hover jv-focus flex min-h-[44px] items-center gap-1.5 rounded-lg border-0 bg-transparent px-2.5 text-[12px] font-medium transition-colors md:h-7 md:min-h-0 md:px-2"
                              style={{
                                color:
                                  copiedId === msg.id
                                    ? 'var(--status-ok-text)'
                                    : 'var(--text-muted)',
                              }}
                            >
                              {copiedId === msg.id ? <Check size={13} /> : <Copy size={13} />}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSpeak(msg)}
                              aria-label={speakingId === msg.id ? 'Stop speaking' : 'Read aloud'}
                              className="jv-hover jv-focus flex min-h-[44px] items-center gap-1.5 rounded-lg border-0 bg-transparent px-2.5 text-[12px] font-medium transition-colors md:h-7 md:min-h-0 md:px-2"
                              style={{
                                color:
                                  speakingId === msg.id
                                    ? msgProfile.accentStrongHex
                                    : 'var(--text-muted)',
                              }}
                            >
                              <Volume2 size={13} />
                              <span>{speakingId === msg.id ? 'Stop' : 'Speak'}</span>
                            </button>
                            {isLastAssistant && !isStreaming && (
                              <button
                                type="button"
                                onClick={onRegenerateLast}
                                aria-label="Regenerate response"
                                className="jv-hover jv-focus flex min-h-[44px] items-center gap-1.5 rounded-lg border-0 bg-transparent px-2.5 text-[12px] font-medium transition-colors md:h-7 md:min-h-0 md:px-2"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <RefreshCw size={13} />
                                <span>Retry</span>
                              </button>
                            )}

                            {/* Compact Sources Indicator in chat response toolbar */}
                            {((msg.sources && msg.sources.length > 0) ||
                              (msg.status === 'streaming' &&
                                (msg.activeSkillId === 'research' || settings.ai.webSearchEnabled))) && (
                              <CompactSourcesIndicator
                                sources={msg.sources}
                                loading={
                                  msg.status === 'streaming' &&
                                  (!msg.sources || msg.sources.length === 0)
                                }
                                onClick={() => {
                                  if (isNarrowSheet) {
                                    setMobileSourcesSheet({
                                      open: true,
                                      sources: msg.sources || [],
                                      messageId: msg.id,
                                      highlightedIndex: null,
                                    });
                                  } else {
                                    setSelectedSourcesMsgId(msg.id);
                                    setRightTab('sources');
                                    onOpenRightPanel?.();
                                  }
                                }}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                });
                })()}
                <div ref={messagesEndRef} className="h-px w-full shrink-0" />
              </div>
            )}
          </div>

          {/* Mobile-only Slide-Up for New Chat Indicator */}
          {mobilePullAllowed && hasMessages && onNewConversation && (pullState.visualOffset > 2 || rawPullPx > 0) && (
            <div
              data-testid="pull-new-chat-indicator"
              className="pointer-events-none sticky bottom-3 z-20 flex justify-center pb-1"
              style={{
                opacity: Math.min(1, pullState.progress * 1.45),
                transform: `translate3d(0, ${Math.max(0, 18 - pullState.visualOffset * 0.25)}px, 0) scale(${0.88 + pullState.progress * 0.14})`,
                transition: isPullDragging
                  ? 'opacity 80ms ease'
                  : 'opacity 220ms ease, transform 280ms cubic-bezier(0.22, 1.15, 0.36, 1)',
              }}
            >
              <div
                className={`liquid-island-glass flex items-center gap-2.5 rounded-full px-3.5 py-2 ${
                  pullState.armed ? 'jv-pull-armed' : ''
                }`}
              >
                <span className="relative flex h-6 w-6 items-center justify-center">
                  <svg className="h-6 w-6 -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
                    <circle
                      cx="12"
                      cy="12"
                      r="9.5"
                      fill="none"
                      stroke="currentColor"
                      strokeOpacity="0.16"
                      strokeWidth="2.2"
                    />
                    <circle
                      cx="12"
                      cy="12"
                      r="9.5"
                      fill="none"
                      stroke={profile.accentHex}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 9.5}
                      strokeDashoffset={2 * Math.PI * 9.5 * (1 - pullState.progress)}
                    />
                  </svg>
                  <span
                    className="absolute inset-0 flex items-center justify-center transition-transform duration-200"
                    style={{
                      color: pullState.armed ? profile.accentHex : 'var(--text-primary)',
                    }}
                  >
                    {pullState.armed ? (
                      <Plus size={12} strokeWidth={2.7} />
                    ) : (
                      <ArrowUp size={12} strokeWidth={2.4} />
                    )}
                  </span>
                </span>
                <span
                  className="text-[12.5px] font-semibold tracking-[-0.01em]"
                  style={{
                    color: pullState.armed ? profile.accentStrongHex : 'var(--text-primary)',
                  }}
                >
                  {pullState.armed ? 'Release for new chat' : 'Slide up for new chat'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Floating Scroll to Bottom button (appears only when user scrolls > 80px above bottom) */}
        {hasMessages && showScrollBottom && !(inChatLiveOpen && inChatVisionOpen) && (
          <div className="pointer-events-none relative z-[26] flex w-full max-w-[720px] shrink-0 justify-center">
            <button
              type="button"
              onClick={handleScrollToBottom}
              data-testid="scroll-to-bottom-btn"
              aria-label="Scroll to bottom"
              className="pointer-events-auto jv-focus absolute bottom-2 flex h-11 w-11 items-center justify-center rounded-full border shadow-md transition-transform active:scale-95"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
                boxShadow: 'var(--shadow-card)',
              }}
            >
              <ArrowDown size={18} strokeWidth={2.2} />
            </button>
          </div>
        )}

        {/* TTS voice fallback notice */}
        {ttsNotice && (
          <div className="w-full max-w-[720px] shrink-0 px-4 pb-2 sm:px-6">
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px]"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="truncate">{ttsNotice}</span>
              <button
                type="button"
                onClick={() => setTtsNotice(null)}
                aria-label="Dismiss voice notice"
                className="jv-hover jv-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent"
                style={{ color: 'var(--text-faint)' }}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Error notice (only shown when no inline failed turn already displays it) */}
        {errorBanner && !activeConv?.messages.some((m) => m.status === 'error' && m.error) && (
          <div className="w-full max-w-[720px] shrink-0 px-4 pb-2 sm:px-6">
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12.5px]"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="inline-flex min-w-0 flex-1 items-center gap-2 leading-snug">
                <AlertCircle
                  size={14}
                  className="shrink-0"
                  style={{ color: 'var(--status-danger)' }}
                />
                <span className="truncate">{errorBanner}</span>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRetryWithFallback()}
                  disabled={isStreaming}
                  data-testid="retry-with-fallback-banner"
                  className="jv-hover jv-focus inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-main)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RefreshCw size={12} />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Dismiss error"
                  className="jv-hover jv-focus shrink-0 rounded-lg border-0 bg-transparent p-1.5"
                  style={{ color: 'var(--text-faint)' }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Professional auto-hiding Offline Toast notice right above composer */}
        <OfflineToastNotice />

        {/* Floating Chat Composer — mobile teleports Live Capsule below bottom curve; desktop floats over waves */}
        <div
          className={`relative z-[30] w-full max-w-[720px] shrink-0 transition-[padding] duration-200 ease-out ${
            inChatLiveOpen && liveDockPortalEl && !isDesktopViewport
              ? 'h-0 overflow-visible px-0 pb-0'
              : `px-3 sm:px-6 ${inputActive ? 'pb-3 md:pb-4' : 'pb-3.5 md:pb-5'} ${!hasMessages && !inChatLiveOpen ? 'jv-welcome-composer-wrap' : ''}`
          }`}
        >
          {/* Shared visually hidden native file inputs so both standard composer and Live capsule Attach/Camera work reliably */}
          <input
            id={photoInputId}
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImageAttach}
            className="sr-only"
            tabIndex={-1}
          />
          <input
            id={cameraInputId}
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleImageAttach}
            className="sr-only"
            tabIndex={-1}
          />
          <input
            id={fileInputId}
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFileAttach}
            className="sr-only"
            tabIndex={-1}
          />

          {/* Shared @floating-ui/react + Attach Menu (anchored to Live capsule '+' or normal composer '+') */}
          <FloatingMenu
            menuId="composer-plus-menu"
            open={plusMenuOpen}
            onClose={() => setPlusMenuOpen(false)}
            anchorEl={inChatLiveOpen ? livePlusBtnEl : plusBtnEl}
            returnFocusEl={inChatLiveOpen ? livePlusBtnEl : plusBtnEl}
            placement="top-start"
            width={290}
            maxHeight={420}
            ariaLabel="More chat options"
            sheetTitle="Add to chat"
            sheetSubtitle="Photos, files & assistant tools"
            testId="composer-plus-menu"
            items={
              [
                {
                  id: 'upload-photos',
                  label: 'Upload photos',
                  description: 'PNG, JPG, WebP, or paste',
                  icon: <ImageIcon size={16} />,
                  htmlFor: photoInputId,
                  onSelect: scheduleClosePlusMenu,
                },
                {
                  id: 'take-photo',
                  label: 'Take photo',
                  description: 'Full-screen camera',
                  icon: <Camera size={16} />,
                  onSelect: handleOpenCamera,
                },
                {
                  id: 'attach-file',
                  label: 'Attach file',
                  description: 'PDF, HTML, code, docs, ZIP, or media',
                  icon: <Paperclip size={16} />,
                  htmlFor: fileInputId,
                  onSelect: scheduleClosePlusMenu,
                },
                {
                  id: 'web-search',
                  label: 'Web search',
                  description: 'Live Google Search grounding',
                  icon: <Globe size={16} />,
                  role: 'switch',
                  checked: settings.ai.webSearchEnabled,
                  dividerBefore: true,
                  onSelect: () =>
                    onUpdateAiSetting('webSearchEnabled', !settings.ai.webSearchEnabled),
                },
                {
                  id: 'shared-memory',
                  label: 'Shared memory',
                  description: bothAccess
                    ? `Across ${jarvisLabel} & ${haniaLabel}`
                    : `Remembered by ${activeDisplayLabel}`,
                  icon: <Sparkles size={16} />,
                  role: 'switch',
                  checked: settings.ai.useMemoryInReplies,
                  onSelect: () =>
                    onUpdateAiSetting('useMemoryInReplies', !settings.ai.useMemoryInReplies),
                },
                {
                  id: 'code-formatting',
                  label: 'Code formatting',
                  description: 'Syntax-highlighted blocks with copy',
                  icon: <Code2 size={16} />,
                  role: 'switch',
                  checked: settings.ai.codeRunnerEnabled,
                  onSelect: () =>
                    onUpdateAiSetting('codeRunnerEnabled', !settings.ai.codeRunnerEnabled),
                },
              ] satisfies FloatingMenuItem[]
            }
          />

          {inChatLiveOpen ? (
            (() => {
              const liveDockContent = (
                <div className="mx-auto flex w-full max-w-[580px] flex-col items-center gap-2">
                  {/* Compact attachment previews above Live capsule */}
                  {(attachedImages.length > 0 || attachedFiles.length > 0) && (
                    <div
                      data-testid="inchat-live-attachments"
                      className="flex w-full flex-wrap items-center justify-center gap-2 rounded-2xl border px-3 py-1.5 backdrop-blur-xl"
                      style={{
                        background: 'var(--bg-composer)',
                        borderColor: 'var(--border-composer)',
                        color: 'var(--text-primary)',
                        boxShadow: 'var(--shadow-card)',
                      }}
                    >
                      {attachedImages.map((img) => (
                        <div key={img.id} className="group relative">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(attachmentToPreview(img, 'Ready to share live'))}
                            aria-label={`Preview ${img.name}`}
                            className="jv-focus block overflow-hidden rounded-xl border p-0"
                            style={{ borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-subtle)' }}
                          >
                            <img src={img.dataUrl} alt={img.name} className="h-10 w-10 object-cover" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))
                            }
                            aria-label={`Remove ${img.name}`}
                            className="jv-press jv-focus absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border text-white"
                            style={{
                              backgroundColor: 'var(--text-primary)',
                              borderColor: 'var(--bg-card-solid)',
                            }}
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ))}

                      {attachedFiles.map((file) => (
                        <div
                          key={file.id}
                          className="inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[12px]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-card)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <Paperclip size={12} className="opacity-75" />
                          <span className="max-w-[140px] truncate font-medium">{file.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedFiles((prev) => prev.filter((item) => item.id !== file.id))
                            }
                            aria-label={`Remove ${file.name}`}
                            className="rounded-full p-0.5 opacity-75 hover:opacity-100"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        data-testid="inchat-live-send-media-btn"
                        onClick={() => submitLiveTypedMessage()}
                        aria-label={`Send attachments to ${activeDisplayName}`}
                        className="jv-press jv-focus ml-1 inline-flex h-8 items-center gap-1.5 rounded-full border-0 px-3 text-[12px] font-semibold text-white"
                        style={{ backgroundColor: profile.accentHex }}
                      >
                        <ArrowUp size={13} strokeWidth={2.4} />
                        <span>Ask now</span>
                      </button>
                    </div>
                  )}

                  {/* Slim unobtrusive notice above pill if mic unavailable */}
                  {inChatLive.errorMsg && (
                    <div
                      role="alert"
                      className="flex w-full items-center justify-between gap-2 rounded-full border px-3 py-1 text-[11px] backdrop-blur-xl"
                      style={{
                        backgroundColor: 'var(--status-danger-bg)',
                        borderColor: 'var(--status-danger-border)',
                        color: 'var(--status-danger)',
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{inChatLive.errorMsg}</span>
                      <button
                        type="button"
                        onClick={() => void inChatLive.start()}
                        className="jv-press jv-focus shrink-0 rounded-full border-0 px-2.5 py-0.5 text-[11px] font-semibold text-white"
                        style={{ backgroundColor: profile.accentHex }}
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {/* Frosted Chromatic Glass Live Capsule (sits outside below curved bottom edge) */}
                  <div
                    data-testid="inchat-live-composer"
                    className="jv-gemini-pill flex w-full items-center gap-1 px-2 py-1.5 sm:px-2.5 sm:py-1.5"
                    style={
                      {
                        '--pill-energy': String(
                          Math.min(
                            1,
                            Math.max(
                              0.18,
                              inChatLive.micLevel +
                                (inChatLive.orbState === 'speaking'
                                  ? 0.58
                                  : inChatLive.orbState === 'thinking'
                                    ? 0.34
                                    : 0.14),
                            ),
                          ),
                        ),
                      } as React.CSSProperties
                    }
                  >
                    {/* 1. Attach (+) */}
                    <Tooltip content="Attach photos or files" side="top">
                      <button
                        ref={setLivePlusBtnEl}
                        type="button"
                        data-testid="inchat-live-attach-btn"
                        onClick={() => {
                          if (menuCloseTimerRef.current !== null) {
                            window.clearTimeout(menuCloseTimerRef.current);
                            menuCloseTimerRef.current = null;
                          }
                          setPlusMenuOpen((v) => !v);
                        }}
                        aria-expanded={plusMenuOpen}
                        aria-haspopup="menu"
                        aria-label="Attach photos or files"
                        className="jv-gemini-pill-btn jv-focus relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 bg-transparent sm:h-11 sm:w-11"
                      >
                        <Plus
                          size={20}
                          strokeWidth={1.9}
                          className={`transition-transform duration-200 ${plusMenuOpen ? 'rotate-45' : ''}`}
                        />
                      </button>
                    </Tooltip>

                    {/* 2. Live Video Vision (Google Lens Viewfinder) */}
                    <Tooltip
                      content={inChatVisionOpen ? 'Close live vision' : 'Live vision camera'}
                      side="top"
                    >
                      <button
                        type="button"
                        data-testid="inchat-live-camera-btn"
                        onClick={() => {
                          setPlusMenuOpen(false);
                          setInChatVisionOpen((prev) => !prev);
                        }}
                        aria-label={inChatVisionOpen ? 'Close live vision' : 'Open live vision camera'}
                        aria-pressed={inChatVisionOpen}
                        className="jv-gemini-pill-btn jv-focus relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 sm:h-11 sm:w-11"
                        style={{
                          backgroundColor: inChatVisionOpen ? profile.accentHex : 'transparent',
                          color: inChatVisionOpen ? '#FFFFFF' : undefined,
                          boxShadow: inChatVisionOpen ? `0 4px 16px ${profile.accentHex}66` : undefined,
                        }}
                      >
                        <Video size={20} strokeWidth={1.85} />
                      </button>
                    </Tooltip>

                    {/* 3. Center Ask Jarvis / Hania Trigger <-> Inline Input */}
                    <div className="relative z-10 flex min-w-0 flex-1 items-center justify-center px-1">
                      {liveTypeOpen ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitLiveTypedMessage();
                          }}
                          className="flex w-full items-center gap-1.5"
                        >
                          <input
                            ref={liveInlineInputRef}
                            data-testid="inchat-live-inline-input"
                            type="text"
                            value={liveTypeDraft}
                            onChange={(e) => setLiveTypeDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                setLiveTypeOpen(false);
                              }
                            }}
                            onBlur={() => {
                              if (
                                !liveTypeDraft.trim() &&
                                attachedImages.length === 0 &&
                                attachedFiles.length === 0
                              ) {
                                window.setTimeout(() => setLiveTypeOpen(false), 120);
                              }
                            }}
                            placeholder={`Ask ${activeDisplayName}…`}
                            aria-label={`Ask ${activeDisplayName} during live call`}
                            autoFocus
                            className="jv-gemini-pill-input min-w-0 flex-1 border-0 bg-transparent px-1 text-center text-[15px] font-medium outline-none"
                          />
                          {(liveTypeDraft.trim() ||
                            attachedImages.length > 0 ||
                            attachedFiles.length > 0) && (
                            <button
                              type="submit"
                              data-testid="inchat-live-inline-send-btn"
                              aria-label="Send message in live call"
                              className="jv-press jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 text-white"
                              style={{ backgroundColor: profile.accentHex }}
                            >
                              <ArrowUp size={15} strokeWidth={2.4} />
                            </button>
                          )}
                        </form>
                      ) : (
                        <button
                          type="button"
                          data-testid="inchat-live-ask-btn"
                          onClick={() => {
                            setLiveTypeOpen(true);
                            window.requestAnimationFrame(() => liveInlineInputRef.current?.focus());
                          }}
                          aria-label={`Type prompt for ${activeDisplayName}`}
                          className="jv-focus flex h-10 w-full min-w-0 items-center justify-center rounded-full border-0 bg-transparent px-2 text-center transition-colors hover:bg-[var(--pill-hover)] sm:h-11"
                        >
                          <span className="flex min-w-0 items-center justify-center gap-2">
                            {inChatLive.conn === 'live' && !inChatLive.interimTranscript && (
                              <VoiceWaveformBar
                                active={inChatLive.conn === 'live'}
                                assistant={activeAssistant}
                                analyserRef={
                                  inChatLive.orbState === 'speaking'
                                    ? inChatLive.outputAnalyserRef
                                    : inChatLive.inputAnalyserRef
                                }
                                fallbackLevelRef={liveMicLevelRef}
                                muted={inChatLive.muted && inChatLive.orbState !== 'speaking'}
                                isDark={effectiveDark}
                                reduceMotion={settings.appearance.reduceMotion}
                                variant="pill"
                                className="h-[18px] w-[42px] shrink-0"
                                testId="inchat-live-waveform"
                              />
                            )}
                            <span
                              className="truncate text-[14px] font-medium tracking-[-0.01em] sm:text-[14.5px]"
                              style={{
                                color: inChatLive.interimTranscript
                                  ? 'var(--pill-ink)'
                                  : 'var(--pill-ink-muted)',
                              }}
                            >
                              {inChatLive.interimTranscript
                                ? `“${inChatLive.interimTranscript}”`
                                : inChatLive.orbState === 'speaking'
                                  ? `${activeDisplayName}`
                                  : inChatLive.orbState === 'thinking'
                                    ? 'Thinking…'
                                    : inChatLive.conn === 'connecting'
                                      ? 'Connecting…'
                                      : inChatLive.muted
                                        ? 'Muted'
                                        : `Ask ${activeDisplayName}`}
                            </span>
                            {inChatLive.conn === 'live' && (
                              <span
                                data-testid="inchat-live-timer"
                                className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                                style={{
                                  backgroundColor: effectiveDark
                                    ? 'rgba(255,255,255,0.10)'
                                    : 'rgba(42,31,23,0.07)',
                                  color: 'var(--pill-ink)',
                                }}
                              >
                                {liveSessionTimer.formatted}
                              </span>
                            )}
                          </span>
                        </button>
                      )}
                    </div>

                    {/* 4. Mic Mute / Unmute */}
                    <Tooltip content={inChatLive.muted ? 'Unmute microphone' : 'Mute microphone'} side="top">
                      <button
                        type="button"
                        data-testid="inchat-live-mute-btn"
                        onClick={inChatLive.toggleMute}
                        aria-label={inChatLive.muted ? 'Unmute microphone' : 'Mute microphone'}
                        aria-pressed={inChatLive.muted}
                        className="jv-gemini-pill-btn jv-focus relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full sm:h-11 sm:w-11"
                        style={{
                          backgroundColor: inChatLive.muted
                            ? effectiveDark
                              ? 'rgba(239, 68, 68, 0.26)'
                              : 'rgba(220, 38, 38, 0.14)'
                            : 'var(--pill-mic-bg)',
                          border: `1px solid ${
                            inChatLive.muted
                              ? effectiveDark
                                ? 'rgba(248, 113, 113, 0.42)'
                                : 'rgba(220, 38, 38, 0.34)'
                              : 'var(--pill-mic-border)'
                          }`,
                          color: inChatLive.muted
                            ? effectiveDark
                              ? '#FCA5A5'
                              : '#B91C1C'
                            : 'var(--pill-mic-ink)',
                        }}
                      >
                        {inChatLive.muted ? (
                          <MicOff size={19} strokeWidth={1.95} />
                        ) : (
                          <Mic size={19} strokeWidth={1.95} />
                        )}
                      </button>
                    </Tooltip>

                    {/* 5. End Call (X) */}
                    <Tooltip content="End live voice call" side="top">
                      <button
                        type="button"
                        data-testid="inchat-live-end-btn"
                        onClick={endInChatLive}
                        aria-label="End live voice call"
                        className="jv-gemini-pill-btn jv-focus relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 bg-transparent sm:h-11 sm:w-11"
                      >
                        <X size={20} strokeWidth={2} />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              );

              return !isDesktopViewport && liveDockPortalEl
                ? createPortal(liveDockContent, liveDockPortalEl)
                : liveDockContent;
            })()
          ) : (
            <div
              ref={(node) => {
                composerRef.current = node;
                setComposerEl(node);
              }}
              onFocusCapture={handleComposerFocusCapture}
              onBlurCapture={handleComposerBlurCapture}
              onPaste={handleComposerPaste}
              className="jv-composer jv-composer-morph-in relative rounded-[28px] border px-4 pt-3.5 pb-3 sm:px-4.5"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-7 top-0 h-px opacity-75"
                style={{
                  background:
                    activeAssistant === 'hania'
                      ? 'linear-gradient(90deg, transparent, rgba(240, 106, 152, 0.55), transparent)'
                      : 'linear-gradient(90deg, transparent, rgba(247, 138, 62, 0.55), transparent)',
                }}
              />

              {/* Attachment previews (Photos + Files) */}
              {(attachedImages.length > 0 || attachedFiles.length > 0) && (
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  {attachedImages.map((img) => (
                    <div key={img.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => setPreviewFile(attachmentToPreview(img, 'Ready to send'))}
                        aria-label={`Preview ${img.name}`}
                        className="jv-focus block overflow-hidden rounded-xl border bg-[var(--bg-subtle)] p-0"
                        style={{
                          borderColor: 'var(--border-card)',
                          boxShadow: 'var(--shadow-card)',
                        }}
                      >
                        <img
                          src={img.dataUrl}
                          alt={img.name}
                          className="h-14 w-14 bg-white object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachedImages((prev) => prev.filter((item) => item.id !== img.id))
                        }
                        aria-label={`Remove ${img.name}`}
                        className="jv-press jv-focus absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full border text-white"
                        style={{
                          backgroundColor: 'var(--text-primary)',
                          borderColor: 'var(--bg-card-solid)',
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}

                  {attachedFiles.map((file) => (
                    <ComposerFileCard
                      key={file.id}
                      file={file}
                      onPreview={() => setPreviewFile(attachmentToPreview(file, 'Ready to send'))}
                      onRemove={() =>
                        setAttachedFiles((prev) => prev.filter((item) => item.id !== file.id))
                      }
                    />
                  ))}
                </div>
              )}

              {attachmentNotice && (
                <div
                  role="status"
                  className="mb-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[12px]"
                  style={{
                    backgroundColor: 'var(--status-warn-bg)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--status-warn)',
                  }}
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{attachmentNotice}</span>
                  <button
                    type="button"
                    onClick={() => setAttachmentNotice(null)}
                    aria-label="Dismiss attachment notice"
                    className="shrink-0 rounded border-0 bg-transparent p-0.5 opacity-80 hover:opacity-100"
                    style={{ color: 'inherit' }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Reusable @floating-ui/react "/" Frosted Skills & Actions Menu (bottom sheet <640px) */}
              <FloatingMenu
                menuId="composer-slash-menu"
                open={slashMenuOpen}
                onClose={() => setSlashDismissed(true)}
                anchorEl={composerEl}
                returnFocusEl={textareaEl}
                placement={hasMessages ? 'top-start' : 'bottom-start'}
                width={396}
                maxHeight={455}
                frosted
                ariaLabel="Skills & Actions"
                sheetTitle="Skills & Actions"
                sheetSubtitle={
                  slashQuery
                    ? `Matching "/${slashQuery}" · ${matchedSlashSkills.length} found`
                    : `${matchedSlashSkills.length} commands ready to launch`
                }
                sheetHeaderExtra={
                  <div className="space-y-2">
                    <div className="jv-frosted-input flex items-center gap-2 rounded-full border px-3 py-2">
                      <Search size={15} className="shrink-0 opacity-60" />
                      <input
                        type="text"
                        inputMode="search"
                        enterKeyHint="search"
                        aria-label="Filter slash skills"
                        placeholder="Search commands (e.g. research, code, plan)…"
                        value={slashQuery ?? ''}
                        onChange={(e) => {
                          const next = e.target.value.replace(/^\/+/, '');
                          setSlashDismissed(false);
                          setSlashIndex(0);
                          setDraft(`/${next}`);
                        }}
                        className="w-full min-w-0 border-0 bg-transparent text-[14px] outline-none placeholder:opacity-55"
                        style={{ color: 'var(--text-primary)' }}
                      />
                      {slashQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setSlashIndex(0);
                            setDraft('/');
                          }}
                          aria-label="Clear skill filter"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                      {SLASH_CATEGORY_TABS.map((tab) => {
                        const active = slashCategory === tab.id;
                        const count =
                          tab.id === 'all'
                            ? allMatchedSlashSkills.length
                            : allMatchedSlashSkills.filter((s) => s.category === tab.id).length;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              setSlashCategory(tab.id);
                              setSlashIndex(0);
                            }}
                            className="jv-press shrink-0 rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-all active:scale-[0.96]"
                            style={{
                              backgroundColor: active ? profile.accentHex : 'var(--bg-subtle)',
                              borderColor: active ? profile.accentHex : 'var(--border-soft)',
                              color: active ? '#FFFFFF' : 'var(--text-secondary)',
                            }}
                          >
                            {tab.label} · {count}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                }
                emptyMessage={
                  slashQuery
                    ? `No commands match "/${slashQuery}"`
                    : `No ${slashCategory} commands available`
                }
                testId="slash-skills-menu"
                preserveExternalFocus
                activeIndex={slashIndex}
                onActiveIndexChange={setSlashIndex}
                header={
                  <div className="hidden border-b px-2 pt-1 pb-2 sm:block" style={{ borderColor: 'var(--border-soft)' }}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="flex h-6 w-6 items-center justify-center rounded-lg border"
                          style={{
                            backgroundColor: 'var(--bg-active-soft)',
                            borderColor: 'var(--border-composer)',
                            color: profile.accentStrongHex,
                          }}
                          aria-hidden="true"
                        >
                          <Sparkles size={12.5} />
                        </span>
                        <span className="text-[12.5px] font-bold" style={{ color: 'var(--text-primary)' }}>
                          Skills &amp; Actions
                        </span>
                      </div>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        {matchedSlashSkills.length} ready
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-1">
                      {SLASH_CATEGORY_TABS.map((tab) => {
                        const active = slashCategory === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSlashCategory(tab.id);
                              setSlashIndex(0);
                            }}
                            className="jv-press cursor-pointer rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-all"
                            style={{
                              backgroundColor: active ? profile.accentHex : 'transparent',
                              borderColor: active ? profile.accentHex : 'var(--border-soft)',
                              color: active ? '#FFFFFF' : 'var(--text-secondary)',
                            }}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                }
                sheetFooter={
                  <div
                    className="hidden items-center justify-between border-t px-2 pt-1.5 pb-0.5 text-[10.5px] font-medium sm:flex"
                    style={{ borderColor: 'var(--border-soft)', color: 'var(--text-faint)' }}
                  >
                    <span>↑↓ Navigate · ↵ Apply · Esc Close</span>
                    <span className="font-mono">/{slashQuery || ''}</span>
                  </div>
                }
                items={matchedSlashSkills.map((skill, idx) => {
                  const SkillIcon =
                    skill.command === 'research'
                      ? Globe
                      : skill.command === 'code'
                        ? Code2
                        : skill.command === 'plan'
                          ? Calendar
                          : skill.command === 'summarize'
                            ? BookOpen
                            : skill.command === 'brainstorm'
                              ? Lightbulb
                              : skill.command === 'blizzard'
                                ? Wind
                                : Snowflake;
                  const modeHint = skill.mode === 'instant' ? 'Instant' : '↵';
                  return {
                    id: skill.id,
                    label: `/${skill.command} — ${skill.label}`,
                    description: skill.description,
                    badge: skill.comingSoon ? 'Soon' : skill.badge,
                    shortcut: modeHint,
                    icon: <SkillIcon size={15} />,
                    role: 'option',
                    disabled: Boolean(skill.comingSoon),
                    active: idx === slashIndex,
                    onSelect: () => applySlashSkill(skill),
                  };
                })}
              />

              {/* Removable active skill chip inside composer */}
              {activeSkill && (
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span
                    data-testid="active-skill-chip"
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border pl-2.5 pr-1 text-[12px] font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-active-soft)',
                      borderColor: 'var(--border-composer)',
                      color: profile.accentStrongHex,
                    }}
                  >
                    <span className="font-mono">{activeSkill.chipLabel}</span>
                    <span className="hidden opacity-75 sm:inline">· {activeSkill.label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSkillId(null);
                        textareaRef.current?.focus();
                      }}
                      aria-label={`Remove ${activeSkill.label} skill`}
                      className="jv-press jv-focus flex h-6 w-6 items-center justify-center rounded-full border-0 bg-transparent opacity-75 hover:opacity-100 sm:h-5 sm:w-5"
                      style={{ color: 'inherit' }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                </div>
              )}

              {dictating ? (
                <div
                  data-testid="voice-dictation-bar"
                  role="region"
                  aria-label="Voice recording active"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      finishDictation('cancel');
                    }
                  }}
                  className="jv-voice-bar-in flex flex-col gap-2 py-0.5"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-2.5 w-2.5 shrink-0 items-center justify-center rounded-full"
                      aria-hidden="true"
                    >
                      <span
                        className="jv-rec-dot h-2 w-2 rounded-full"
                        style={{ backgroundColor: '#DC2626' }}
                      />
                    </span>

                    <div
                      className="flex min-w-0 flex-1 items-center rounded-full border px-3 py-1"
                      style={{
                        backgroundColor: effectiveDark
                          ? 'rgba(255,255,255,0.045)'
                          : 'rgba(42,31,23,0.035)',
                        borderColor: 'var(--border-soft)',
                      }}
                    >
                      <VoiceWaveformBar
                        active={dictating}
                        assistant={activeAssistant}
                        analyserRef={dictationAnalyserRef}
                        muted={false}
                        isDark={effectiveDark}
                        reduceMotion={settings.appearance.reduceMotion}
                        variant="composer"
                        className="h-7 w-full"
                        testId="voice-dictation-waveform"
                      />
                    </div>

                    <span
                      data-testid="voice-dictation-timer"
                      aria-live="off"
                      className="min-w-[46px] shrink-0 text-right font-mono text-[13px] font-semibold tabular-nums"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {dictationTimer.formatted}
                    </span>
                  </div>

                  <p
                    data-testid="voice-dictation-transcript"
                    className="min-h-[19px] truncate px-1 text-[13px] leading-snug"
                    style={{
                      color:
                        dictationInterim || draft.trim()
                          ? 'var(--text-secondary)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {dictationInterim
                      ? `“${dictationInterim}”`
                      : draft.trim()
                        ? draft
                        : `Listening in ${settings.voice.listeningLanguage === 'Urdu' ? 'Urdu' : 'English'}… speak naturally`}
                  </p>
                </div>
              ) : (
                <label className="block">
                  <span className="sr-only">Message {activeDisplayLabel}</span>
                  <textarea
                    ref={(node) => {
                      textareaRef.current = node;
                      setTextareaEl(node);
                    }}
                    value={draft}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (winterEnabled && val.length > draft.length) {
                        snowHandleRef.current?.triggerTypingTremor();
                      }
                      setDraft(val);
                    }}
                    enterKeyHint={isMobileTouch ? 'enter' : 'send'}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && draft.length === 0 && activeSkillId) {
                        e.preventDefault();
                        setActiveSkillId(null);
                        return;
                      }
                      if (slashMenuOpen) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          if (matchedSlashSkills.length > 0) {
                            setSlashIndex((i) => (i + 1) % matchedSlashSkills.length);
                          }
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          if (matchedSlashSkills.length > 0) {
                            setSlashIndex((i) => (i - 1 + matchedSlashSkills.length) % matchedSlashSkills.length);
                          }
                          return;
                        }
                        if (e.key === 'Enter' || e.key === 'Tab') {
                          const picked = matchedSlashSkills[slashIndex] ?? matchedSlashSkills[0];
                          if (picked && !picked.comingSoon) {
                            e.preventDefault();
                            applySlashSkill(picked);
                            return;
                          }
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setSlashDismissed(true);
                          return;
                        }
                      }
                      const submit = shouldSubmitOnEnterKey({
                        key: e.key,
                        shiftKey: e.shiftKey,
                        ctrlKey: e.ctrlKey,
                        metaKey: e.metaKey,
                        altKey: e.altKey,
                        isComposing: e.nativeEvent.isComposing,
                        isMobileTouchDevice: isMobileTouch,
                      });
                      if (submit) {
                        e.preventDefault();
                        handleSubmit();
                      } else if (e.key === 'Escape') {
                        setPlusMenuOpen(false);
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder={
                      activeSkill?.placeholder
                        ? activeSkill.placeholder
                        : !hasMessages
                          ? `Type / for skills, or reply to ${activeDisplayLabel}…`
                          : `Reply to ${activeDisplayLabel}…`
                    }
                    rows={1}
                    className="max-h-[180px] min-h-[26px] w-full resize-none overflow-y-auto border-0 bg-transparent text-[15px] leading-[1.5] outline-none placeholder:opacity-65"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </label>
              )}

              <div className="mt-2.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Tooltip content="Photos, camera, web search, and memory" side="top">
                    <button
                      ref={(node) => {
                        plusButtonRef.current = node;
                        setPlusBtnEl(node);
                      }}
                      type="button"
                      onClick={() => {
                        if (menuCloseTimerRef.current !== null) {
                          window.clearTimeout(menuCloseTimerRef.current);
                          menuCloseTimerRef.current = null;
                        }
                        setPlusMenuOpen((v) => !v);
                      }}
                      aria-expanded={plusMenuOpen}
                      aria-haspopup="menu"
                      aria-label="More options"
                      className="jv-press jv-focus relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all md:h-9 md:w-9"
                      style={{
                        backgroundColor: plusMenuOpen ? 'var(--bg-active)' : 'var(--bg-subtle)',
                        borderColor: plusMenuOpen ? 'var(--border-composer)' : 'var(--border-soft)',
                        color: plusMenuOpen ? 'var(--accent-strong)' : 'var(--text-secondary)',
                      }}
                    >
                      <Plus
                        size={17}
                        strokeWidth={2.2}
                        className={`transition-transform duration-200 ${plusMenuOpen ? 'rotate-45' : ''}`}
                      />
                    </button>
                  </Tooltip>

                  {settings.ai.webSearchEnabled && (
                    <Tooltip content="Web search active — click to turn off" side="top">
                      <button
                        type="button"
                        onClick={() => onUpdateAiSetting('webSearchEnabled', false)}
                        aria-label="Disable web search"
                        className="jv-press jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-all md:h-8 md:px-2.5"
                        style={{
                          backgroundColor: 'var(--bg-active-soft)',
                          borderColor: 'var(--border-composer)',
                          color: 'var(--accent-strong)',
                        }}
                      >
                        <Globe size={13} />
                        <span>Web</span>
                        <X size={12} className="opacity-70" />
                      </button>
                    </Tooltip>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {dictating ? (
                    <>
                      <Tooltip content="Cancel recording" side="top">
                        <button
                          type="button"
                          data-testid="voice-dictation-cancel"
                          onClick={() => finishDictation('cancel')}
                          aria-label="Cancel voice recording"
                          className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border transition-colors md:h-9 md:w-9"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-soft)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <X size={16} />
                        </button>
                      </Tooltip>
                      <Tooltip key="dictation-done-tip" content="Done recording" side="top">
                        <button
                          key="dictation-done-btn"
                          type="button"
                          data-testid="voice-dictation-done"
                          onClick={() => finishDictation('commit')}
                          aria-label="Done voice recording"
                          className="jv-press jv-focus flex h-10 items-center gap-1.5 rounded-full border-0 px-3.5 text-[12.5px] font-semibold text-white transition-all md:h-9"
                          style={{
                            background: `linear-gradient(135deg, ${profile.accentHex}, ${profile.accentStrongHex})`,
                            boxShadow: 'var(--shadow-cta)',
                          }}
                        >
                          <Check size={15} strokeWidth={2.5} />
                          <span>Done</span>
                        </button>
                      </Tooltip>
                    </>
                  ) : (
                    <>
                      <Tooltip content="Dictate message" side="top">
                        <button
                          type="button"
                          onClick={toggleDictation}
                          aria-label="Voice dictation"
                          className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border transition-colors md:h-9 md:w-9"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-soft)',
                            color: 'var(--text-icon)',
                          }}
                        >
                          <Mic size={16} />
                        </button>
                      </Tooltip>

                      {isStreaming ? (
                    <Tooltip content="Stop generation" side="top">
                      <button
                        type="button"
                        onClick={onStopGeneration}
                        aria-label="Stop generation"
                        className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border-0 text-white md:h-9 md:w-9"
                        style={{
                          backgroundColor: '#B3261E',
                          boxShadow: '0 4px 12px rgba(179,38,30,0.34)',
                        }}
                      >
                        <Square size={12} fill="currentColor" />
                      </button>
                    </Tooltip>
                  ) : hasReady ? (
                    <Tooltip content="Send message" side="top">
                      <button
                        type="button"
                        onClick={() => handleSubmit()}
                        aria-label="Send message"
                        className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border-0 transition-all md:h-9 md:w-9"
                        style={{
                          background: `linear-gradient(135deg, ${profile.accentHex}, ${profile.accentStrongHex})`,
                          color: '#FFFFFF',
                          boxShadow: 'var(--shadow-cta), inset 0 1px 0 rgba(255,255,255,0.28)',
                        }}
                      >
                        <ArrowUp size={17} strokeWidth={2.4} />
                      </button>
                    </Tooltip>
                  ) : (
                    <Tooltip content="Start in-chat live voice call" side="top">
                      <button
                        type="button"
                        data-testid="composer-live-voice-btn"
                        onClick={startInChatLive}
                        aria-label="Start live voice call"
                        className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border transition-all md:h-9 md:w-9"
                        style={{
                          background:
                            activeAssistant === 'hania'
                              ? 'linear-gradient(135deg, rgba(255, 116, 164, 0.92) 0%, rgba(192, 53, 104, 0.95) 100%)'
                              : 'linear-gradient(135deg, rgba(255, 166, 74, 0.92) 0%, rgba(200, 82, 29, 0.95) 100%)',
                          borderColor:
                            activeAssistant === 'hania'
                              ? 'rgba(255, 224, 238, 0.55)'
                              : 'rgba(255, 238, 200, 0.55)',
                          color: '#FFFFFF',
                          boxShadow:
                            activeAssistant === 'hania'
                              ? '0 4px 14px rgba(192, 53, 104, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.42)'
                              : '0 4px 14px rgba(200, 82, 29, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.42)',
                        }}
                      >
                        <AudioLines size={16} strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                  )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Desktop New-Chat AI-Generated Dynamic Quick Action Cards */}
        {!hasMessages && !inChatLiveOpen && (
          <div className="jv-welcome-cards-wrap relative z-[12] hidden w-full max-w-[740px] shrink-0 flex-col items-center px-6 md:mb-auto md:flex">
            <div className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-4">
              {activeStarters.map((item, idx) => (
                <button
                  key={`${item.id}-${safeStarterPage}`}
                  type="button"
                  data-testid="welcome-starter-card"
                  onClick={() => handleSubmit(item.prompt)}
                  className="jv-card-lift jv-welcome-card jv-welcome-swap jv-focus flex rounded-[18px] border text-left"
                  style={{
                    animationDelay: `${idx * 45}ms`,
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span
                    className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-xl border"
                    style={{
                      background: 'linear-gradient(135deg, var(--bg-active-soft), var(--bg-subtle))',
                      borderColor: 'var(--border-soft)',
                      color: profile.accentStrongHex,
                    }}
                  >
                    {renderWelcomeIcon(item.iconKey, 14)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] leading-snug font-semibold">
                      {item.label}
                    </span>
                    {item.badge && (
                      <span
                        className="mt-0.5 inline-block rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-active-soft)',
                          color: profile.accentStrongHex,
                        }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* ANIMATED CLAUDE-STYLE RIGHT WORKSPACE SIDEBAR (DESKTOP & MOBILE PORTAL) */}
      {(() => {
        const drawerContent = (
          <aside
            ref={setRightAsideNode}
            data-open={rightOpen}
            aria-label="Workspace panel"
            aria-hidden={!rightOpen}
            inert={!rightOpen ? true : undefined}
            onTouchStart={(e) => {
              if (isLgScreen || !rightOpen) return;
              const t = e.touches[0];
              if (t) rightTouchRef.current = { x: t.clientX, y: t.clientY, active: false, lastDx: 0 };
            }}
            onTouchMove={(e) => {
              const st = rightTouchRef.current;
              if (!st || isLgScreen || !rightOpen) return;
              const t = e.touches[0];
              if (!t) return;
              const dx = t.clientX - st.x;
              const dy = t.clientY - st.y;
              if (!st.active) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                if (Math.abs(dx) > Math.abs(dy) * 1.15 && dx > 0) {
                  st.active = true;
                  if (rightDrawerRef.current) {
                    rightDrawerRef.current.style.transition = 'none';
                    rightDrawerRef.current.style.visibility = 'visible';
                  }
                  if (rightBackdropRef.current) {
                    rightBackdropRef.current.style.transition = 'none';
                    rightBackdropRef.current.style.visibility = 'visible';
                  }
                } else {
                  rightTouchRef.current = null;
                  return;
                }
              }
              const clamped = Math.max(0, dx);
              st.lastDx = clamped;
              if (rightDrawerRef.current) {
                rightDrawerRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
              }
              if (rightBackdropRef.current) {
                const w = rightDrawerRef.current?.offsetWidth || 320;
                rightBackdropRef.current.style.opacity = String(Math.max(0, 1 - clamped / w));
              }
            }}
            onTouchEnd={() => {
              const st = rightTouchRef.current;
              rightTouchRef.current = null;
              if (!st || !st.active) return;
              const drawer = rightDrawerRef.current;
              const backdrop = rightBackdropRef.current;
              if (drawer) {
                drawer.style.transition = '';
                drawer.style.transform = '';
                drawer.style.visibility = '';
              }
              if (backdrop) {
                backdrop.style.transition = '';
                backdrop.style.opacity = '';
                backdrop.style.visibility = '';
              }
              if (st.lastDx > 52) {
                onCloseRightPanel();
              }
            }}
            onTouchCancel={() => {
              rightTouchRef.current = null;
              if (rightDrawerRef.current) {
                rightDrawerRef.current.style.transition = '';
                rightDrawerRef.current.style.transform = '';
                rightDrawerRef.current.style.visibility = '';
              }
              if (rightBackdropRef.current) {
                rightBackdropRef.current.style.transition = '';
                rightBackdropRef.current.style.opacity = '';
                rightBackdropRef.current.style.visibility = '';
              }
            }}
            className={
              isLgScreen
                ? `hidden lg:flex shrink-0 touch-pan-y flex-col overflow-hidden border-l transition-[width,opacity] duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none h-full ${
                    rightOpen
                      ? 'w-[324px] opacity-100 border-l'
                      : 'pointer-events-none w-0 border-0 opacity-0'
                  }`
                : `jv-slide-drawer relative z-10 flex h-[100dvh] w-[88vw] max-w-[344px] touch-pan-y flex-col overflow-hidden rounded-l-[28px] border-l shadow-2xl will-change-transform ${
                    rightOpen
                      ? 'visible translate-x-0 pointer-events-auto'
                      : 'invisible translate-x-full pointer-events-none'
                  }`
            }
            style={{
              backgroundColor: 'var(--bg-sidebar)',
              borderColor: 'var(--border-soft)',
              color: 'var(--text-primary)',
              paddingTop: isLgScreen ? undefined : 'max(0.75rem, env(safe-area-inset-top))',
              paddingBottom: isLgScreen ? undefined : 'max(0.75rem, env(safe-area-inset-bottom))',
            }}
          >
            <div className={`flex h-full min-h-0 flex-1 flex-col ${isLgScreen ? 'w-[324px] shrink-0' : 'w-full'}`}>
              {/* Claude-Matched Editorial Header */}
              <div className="flex shrink-0 items-center justify-between px-5 pt-3.5 pb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="font-serif-display text-[21px] leading-none font-medium tracking-[-0.02em]">
                    Workspace
                  </h2>
                  {analyzingWorkspace && (
                    <span
                      className="h-2 w-2 shrink-0 animate-pulse rounded-full"
                      style={{ backgroundColor: profile.accentHex }}
                      title="Analyzing conversation"
                    />
                  )}
                </div>
                <Tooltip content="Hide workspace panel (Ctrl+Alt+B)" side="left">
                  <button
                    type="button"
                    tabIndex={rightOpen ? 0 : -1}
                    onClick={onCloseRightPanel}
                    aria-label="Close details panel"
                    className="jv-hover jv-press jv-focus flex h-11 w-11 items-center justify-center rounded-full border-0 transition-colors hover:bg-black/5 dark:hover:bg-white/10 lg:h-8 lg:w-8"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <PanelRightClose size={17} className="hidden lg:block" />
                    <X size={20} className="lg:hidden" />
                  </button>
                </Tooltip>
              </div>

              {/* Claude-Matched Segmented Tab Strip */}
              <div
                role="tablist"
                aria-label="Workspace tabs"
                className="mx-4 mb-3 flex shrink-0 gap-0.5 rounded-xl p-1 overflow-x-auto no-scrollbar"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                boxShadow: 'inset 0 1px 2px rgba(42,31,23,0.04)',
              }}
            >
              {(
                [
                  ['ctx', 'Context'],
                  ['tasks', 'Tasks'],
                  [
                    'sources',
                    activeSourcesForSidebar.length > 0
                      ? `Sources (${activeSourcesForSidebar.length})`
                      : 'Sources',
                  ],
                  ['skills', 'Skills'],
                  ['files', 'Files'],
                  ['memory', 'Memory'],
                ] as Array<[RightTab, string]>
              ).map(([id, label]) => {
                const on = rightTab === id;
                return (
                  <button
                    key={id}
                    role="tab"
                    tabIndex={rightOpen ? 0 : -1}
                    aria-selected={on}
                    type="button"
                    onClick={() => setRightTab(id)}
                    className="jv-focus h-8 shrink-0 min-w-[max-content] flex-1 rounded-lg border-0 px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition-all"
                    style={{
                      backgroundColor: on ? 'var(--bg-card-solid)' : 'transparent',
                      color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                      boxShadow: on
                        ? '0 1px 3px rgba(42,31,23,0.08), 0 0 0 1px rgba(42,31,23,0.04)'
                        : 'none',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
              {/* CONTEXT TAB: Zero Mock Data */}
              {rightTab === 'ctx' && (
                <div className="fade-up space-y-4">
                  <div>
                    <div
                      className="mb-2 text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Cross-chat overview
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { label: 'Active chats', value: workspaceStats.activeConversations },
                        { label: 'Open tasks', value: workspaceStats.totalOpenTasks },
                        { label: 'Shared files', value: workspaceStats.totalSharedFiles },
                        { label: 'Saved memories', value: workspaceStats.totalMemories },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-xl border px-3 py-2.5"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-card)',
                            boxShadow: 'var(--shadow-bubble)',
                          }}
                        >
                          <div
                            className="text-[11px] font-medium"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            {metric.label}
                          </div>
                          <div className="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums">
                            {metric.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div
                      className="mb-2 text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Current conversation
                    </div>
                    <div
                      className="rounded-xl border p-3"
                      style={{
                        backgroundColor: 'var(--bg-card-solid)',
                        borderColor: 'var(--border-card)',
                        boxShadow: 'var(--shadow-bubble)',
                      }}
                    >
                      <div className="truncate text-[13.5px] font-semibold">
                        {activeConv ? activeConv.title : 'New chat'}
                      </div>
                      {!activeConv || workspaceStats.activeChatTurns === 0 ? (
                        <p
                          className="mt-1 text-[12px] leading-relaxed"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          {activeConv
                            ? 'No messages sent in this conversation yet. Context updates automatically as you chat.'
                            : 'Start chatting or manage all-chat tasks, skills, files, and memory right here.'}
                        </p>
                      ) : (
                        <div
                          className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span>{workspaceStats.activeChatUserTurns} prompts</span>
                          <span aria-hidden="true">·</span>
                          <span>{workspaceStats.activeChatAssistantTurns} replies</span>
                          {workspaceStats.activeChatVoiceTurns > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{workspaceStats.activeChatVoiceTurns} voice</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <div
                      className="mb-2 text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Linked project
                    </div>
                    {linkedProject ? (
                      <div
                        className="flex items-center gap-2 rounded-xl border p-2.5"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--border-card)',
                          boxShadow: 'var(--shadow-bubble)',
                        }}
                      >
                        <button
                          type="button"
                          tabIndex={rightOpen ? 0 : -1}
                          onClick={() => onOpenProjectInIde(linkedProject.id)}
                          className="jv-focus flex min-w-0 flex-1 items-center gap-2.5 border-0 bg-transparent p-0 text-left text-[13px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              color: profile.accentStrongHex,
                            }}
                          >
                            <Folder size={15} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{linkedProject.name}</span>
                            <span
                              className="block truncate text-[11px] font-normal"
                              style={{ color: 'var(--text-faint)' }}
                            >
                              Open in Project IDE
                            </span>
                          </span>
                        </button>
                        <Tooltip content="Unlink project" side="top">
                          <button
                            type="button"
                            tabIndex={rightOpen ? 0 : -1}
                            onClick={() => activeConv && onLinkProject(activeConv.id, undefined)}
                            aria-label="Unlink project"
                            className="jv-hover jv-focus flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            <X size={13} />
                          </button>
                        </Tooltip>
                      </div>
                    ) : (
                      <div
                        className="rounded-xl border border-dashed p-3"
                        style={{
                          borderColor: 'var(--border-dashed)',
                          backgroundColor: 'transparent',
                        }}
                      >
                        <div
                          className="text-[12px] font-medium"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          No project linked to this chat
                        </div>
                        {activeConv && projects.length > 0 && (
                          <div className="mt-2 flex items-center gap-2">
                            <Link2 size={13} style={{ color: 'var(--text-muted)' }} />
                            <select
                              tabIndex={rightOpen ? 0 : -1}
                              aria-label="Link project to conversation"
                              value=""
                              onChange={(e) => {
                                if (e.target.value && activeConv) {
                                  onLinkProject(activeConv.id, e.target.value);
                                }
                              }}
                              className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-[12px] font-medium outline-none"
                              style={{
                                backgroundColor: 'var(--bg-card-solid)',
                                borderColor: 'var(--border-card)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              <option value="">Link a project…</option>
                              {projects.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TASKS TAB: AI Automatic + Cross-Chat Tasks */}
              {rightTab === 'tasks' && (
                <div className="fade-up">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div
                      className="inline-flex rounded-lg p-0.5"
                      style={{ backgroundColor: 'var(--bg-subtle)' }}
                    >
                      {(
                        [
                          ['all', 'All chats'],
                          ['chat', 'This chat'],
                        ] as const
                      ).map(([scope, label]) => {
                        const on = taskScope === scope;
                        return (
                          <button
                            key={scope}
                            type="button"
                            tabIndex={rightOpen ? 0 : -1}
                            onClick={() => setTaskScope(scope)}
                            className="jv-focus rounded-md border-0 px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors"
                            style={{
                              backgroundColor: on ? 'var(--bg-card-solid)' : 'transparent',
                              color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    <Tooltip content="Extract actionable tasks with AI" side="top">
                      <button
                        type="button"
                        tabIndex={rightOpen ? 0 : -1}
                        disabled={analyzingWorkspace || !activeConv || activeConv.messages.length === 0}
                        onClick={() => activeConv && onExtractWorkspaceIntel(activeConv.id)}
                        className="jv-hover jv-press jv-focus flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold whitespace-nowrap disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--border-card)',
                          color: profile.accentStrongHex,
                        }}
                      >
                        <Wand2 size={12} className={analyzingWorkspace ? 'animate-spin' : ''} />
                        <span>{analyzingWorkspace ? 'Extracting…' : 'AI extract'}</span>
                      </button>
                    </Tooltip>
                  </div>

                  {displayedTasks.length > 0 && (
                    <div
                      className="mb-2 flex items-center justify-between text-[11.5px] font-medium"
                      style={{ color: 'var(--text-faint)' }}
                    >
                      <span>{taskScope === 'all' ? 'Tasks across chats' : 'Chat tasks'}</span>
                      <span className="tabular-nums">
                        {doneCount} of {displayedTasks.length} done
                      </span>
                    </div>
                  )}

                  <div className="space-y-2">
                    {displayedTasks.map(({ conversationId, conversationTitle, task }) => {
                      const taskKey = `${conversationId}:${task.id}`;
                      const reminderLabel = formatReminderLabel(task.snoozedUntil || task.dueAt);
                      const isEditingReminder = editingReminderKey === taskKey;
                      return (
                        <div
                          key={taskKey}
                          className="rounded-xl border p-2.5 transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-card)',
                            boxShadow: 'var(--shadow-bubble)',
                          }}
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              tabIndex={rightOpen ? 0 : -1}
                              checked={task.done}
                              onChange={() => onToggleTask(conversationId, task.id)}
                              aria-label={`Toggle task ${task.text}`}
                              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#C2511F]"
                            />
                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-[13px] leading-snug font-medium ${
                                  task.done ? 'line-through opacity-55' : ''
                                }`}
                              >
                                {task.text}
                              </div>
                              <div
                                className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-medium"
                                style={{ color: 'var(--text-faint)' }}
                              >
                                <span
                                  style={{
                                    color:
                                      task.source === 'ai'
                                        ? profile.accentStrongHex
                                        : 'var(--text-faint)',
                                  }}
                                >
                                  {task.meta || (task.source === 'ai' ? 'Auto AI' : 'Manual')}
                                </span>
                                {reminderLabel && !task.done && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className="inline-flex items-center gap-1"
                                      style={{
                                        color: task.reminded
                                          ? '#C2511F'
                                          : profile.accentStrongHex,
                                      }}
                                    >
                                      <Bell size={10} />
                                      {reminderLabel}
                                    </span>
                                  </>
                                )}
                                {formatRepeatBadge(task.repeat) && !task.done && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className="inline-flex items-center gap-1"
                                      style={{ color: profile.accentStrongHex }}
                                    >
                                      <Repeat size={10} />
                                      {formatRepeatBadge(task.repeat)}
                                    </span>
                                  </>
                                )}
                                {taskScope === 'all' && conversationId !== activeConv?.id && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <button
                                      type="button"
                                      tabIndex={rightOpen ? 0 : -1}
                                      onClick={() => onSelectConversation(conversationId)}
                                      className="jv-focus max-w-[140px] truncate border-0 bg-transparent p-0 text-left text-[11px] font-medium underline-offset-2 hover:underline"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {conversationTitle}
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            {onUpdateTaskReminder && !task.done && (
                              <Tooltip
                                content={reminderLabel ? `Reminder: ${reminderLabel}` : 'Set reminder'}
                                side="top"
                              >
                                <button
                                  type="button"
                                  tabIndex={rightOpen ? 0 : -1}
                                  aria-label="Set task reminder"
                                  onClick={() =>
                                    setEditingReminderKey(isEditingReminder ? null : taskKey)
                                  }
                                  className="jv-focus rounded border-0 bg-transparent p-1 opacity-65 hover:opacity-100"
                                  style={{
                                    color: reminderLabel
                                      ? profile.accentStrongHex
                                      : 'var(--text-faint)',
                                  }}
                                >
                                  <Bell size={13} />
                                </button>
                              </Tooltip>
                            )}
                            <button
                              type="button"
                              tabIndex={rightOpen ? 0 : -1}
                              aria-label="Delete task"
                              onClick={() => onDeleteTask(conversationId, task.id)}
                              className="jv-focus rounded border-0 bg-transparent p-1 opacity-55 hover:opacity-100"
                              style={{ color: 'var(--text-faint)' }}
                            >
                              <X size={13} />
                            </button>
                          </div>

                          {isEditingReminder && onUpdateTaskReminder && (
                            <div
                              className="mt-2 space-y-1.5 border-t pt-2"
                              style={{ borderColor: 'var(--border-soft)' }}
                            >
                              <div className="flex flex-wrap items-center gap-1">
                                {[
                                  {
                                    label: '+2m',
                                    getIso: () => new Date(Date.now() + 2 * 60_000).toISOString(),
                                  },
                                  {
                                    label: '+10m',
                                    getIso: () => new Date(Date.now() + 10 * 60_000).toISOString(),
                                  },
                                  {
                                    label: '+1h',
                                    getIso: () => new Date(Date.now() + 3_600_000).toISOString(),
                                  },
                                  {
                                    label: 'Tmrw 9am',
                                    getIso: () => {
                                      const d = new Date();
                                      d.setDate(d.getDate() + 1);
                                      d.setHours(9, 0, 0, 0);
                                      return d.toISOString();
                                    },
                                  },
                                ].map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => {
                                      onUpdateTaskReminder(conversationId, task.id, preset.getIso());
                                      setEditingReminderKey(null);
                                    }}
                                    className="rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-85"
                                    style={{
                                      borderColor: 'var(--border-card)',
                                      backgroundColor: 'var(--bg-editor)',
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-1">
                                {(
                                  [
                                    { value: 'none', label: 'Once' },
                                    { value: 'daily', label: 'Daily' },
                                    { value: 'weekdays', label: 'Wkdays' },
                                    { value: 'weekly', label: 'Weekly' },
                                  ] as Array<{ value: TaskRepeat; label: string }>
                                ).map((opt) => {
                                  const active = (task.repeat || 'none') === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      onClick={() => {
                                        onUpdateTaskReminder(
                                          conversationId,
                                          task.id,
                                          task.snoozedUntil || task.dueAt,
                                          opt.value,
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-90"
                                      style={{
                                        borderColor: active
                                          ? profile.accentStrongHex
                                          : 'var(--border-card)',
                                        backgroundColor: active
                                          ? profile.accentStrongHex
                                          : 'var(--bg-card-solid)',
                                        color: active ? '#fff' : 'var(--text-secondary)',
                                      }}
                                    >
                                      {opt.value !== 'none' && <Repeat size={9} />}
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="datetime-local"
                                  aria-label="Reminder date and time"
                                  defaultValue={toDatetimeLocalValue(task.snoozedUntil || task.dueAt)}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (!val) return;
                                    const parsed = new Date(val);
                                    if (!Number.isNaN(parsed.getTime())) {
                                      onUpdateTaskReminder(
                                        conversationId,
                                        task.id,
                                        parsed.toISOString(),
                                        task.repeat,
                                      );
                                    }
                                  }}
                                  className="h-8 min-w-0 flex-1 rounded-lg border px-2 text-[11.5px] outline-none"
                                  style={{
                                    borderColor: 'var(--border-card)',
                                    backgroundColor: 'var(--bg-editor)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                                {(task.dueAt || task.snoozedUntil) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdateTaskReminder(conversationId, task.id, undefined);
                                      setEditingReminderKey(null);
                                    }}
                                    className="h-8 rounded-lg border px-2 text-[11px] font-semibold"
                                    style={{
                                      borderColor: 'var(--border-card)',
                                      backgroundColor: 'var(--bg-card-solid)',
                                      color: 'var(--text-muted)',
                                    }}
                                  >
                                    Clear
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setEditingReminderKey(null)}
                                  className="h-8 rounded-lg border-0 px-2 text-[11px] font-semibold"
                                  style={{
                                    backgroundColor: profile.accentStrongHex,
                                    color: '#fff',
                                  }}
                                >
                                  Done
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {displayedTasks.length === 0 && (
                      <div
                        className="rounded-xl border border-dashed px-4 py-6 text-center"
                        style={{ borderColor: 'var(--border-dashed)' }}
                      >
                        <div className="text-[13px] font-semibold">No tasks yet</div>
                        <p
                          className="mt-1 text-[12px] leading-relaxed"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          Action items discussed with {activeDisplayLabel} are extracted automatically, or
                          add one below.
                        </p>
                      </div>
                    )}
                  </div>

                  <form
                    className="mt-3 flex h-10 items-center gap-2 rounded-xl border border-dashed px-3"
                    style={{ borderColor: 'var(--border-dashed)', color: 'var(--text-faint)' }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newTaskText.trim()) return;
                      onAddTask(activeConv?.id || '', newTaskText.trim());
                      setNewTaskText('');
                    }}
                  >
                    <Plus size={14} />
                    <input
                      tabIndex={rightOpen ? 0 : -1}
                      aria-label="Add task"
                      placeholder={activeConv ? 'Add a task to this chat…' : 'Add a task…'}
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </form>
                </div>
              )}

              {/* SOURCES TAB: Real Web Search Citations & References */}
              {rightTab === 'sources' && (
                <div className="fade-up space-y-3">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span
                      className="text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {selectedSourcesMsgId
                        ? 'Selected message citations'
                        : 'Web search citations'}
                    </span>
                    {selectedSourcesMsgId &&
                      chatAllSources.length > activeSourcesForSidebar.length && (
                        <button
                          type="button"
                          tabIndex={rightOpen ? 0 : -1}
                          onClick={() => setSelectedSourcesMsgId(null)}
                          className="jv-hover jv-focus rounded px-1.5 py-0.5 text-[11px] font-medium"
                          style={{ color: 'var(--accent-strong)' }}
                        >
                          Show all in chat
                        </button>
                      )}
                  </div>
                  <SourcesList
                    sources={activeSourcesForSidebar}
                    loading={isStreaming && activeSourcesForSidebar.length === 0}
                    highlightedIndex={highlightedCitation?.index ?? null}
                  />
                </div>
              )}

              {/* SKILLS TAB: Claude-Like Modular AI Skills Across All Chats */}
              {rightTab === 'skills' && (
                <div className="fade-up space-y-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span
                      className="text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      AI Skills across all chats
                    </span>
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: 'var(--text-faint)' }}
                    >
                      Live tools
                    </span>
                  </div>

                  {[
                    {
                      id: 'web-search',
                      name: 'Web Search Grounding',
                      desc: 'Live web answers via Google Search',
                      usage: `${skillUsage.webSearchCount} runs`,
                      icon: Globe,
                      on: settings.ai.webSearchEnabled,
                      toggle: () =>
                        onUpdateAiSetting('webSearchEnabled', !settings.ai.webSearchEnabled),
                    },
                    {
                      id: 'memory-engine',
                      name: 'Realtime Shared Memory',
                      desc: 'Learns useful facts for future chats',
                      usage: `${memories.length} saved · ${skillUsage.memoryCount} uses`,
                      icon: Brain,
                      on: settings.ai.memoryEnabled && settings.ai.useMemoryInReplies,
                      toggle: () => {
                        const next = !(settings.ai.memoryEnabled && settings.ai.useMemoryInReplies);
                        onUpdateAiSetting('memoryEnabled', next);
                        onUpdateAiSetting('useMemoryInReplies', next);
                      },
                    },
                    {
                      id: 'auto-tasks',
                      name: 'Auto Task Extraction',
                      desc: 'Turns commitments into tracked tasks',
                      usage: `${skillUsage.taskCount} AI tasks`,
                      icon: Wand2,
                      on: true,
                      readOnlyStatus: 'Always on',
                    },
                    {
                      id: 'voice-synth',
                      name: 'Voice & Live Hologram',
                      desc: 'Spoken replies & interactive voice HUD',
                      usage: `${skillUsage.voiceCount} voice turns`,
                      icon: Volume2,
                      on: settings.voice.voiceOutputEnabled,
                      toggle: () =>
                        onUpdateVoiceSetting('voiceOutputEnabled', !settings.voice.voiceOutputEnabled),
                    },
                    {
                      id: 'code-architect',
                      name: 'Code Architect',
                      desc: 'Structured syntax & IDE code blocks',
                      usage: `${skillUsage.codeCount} code replies`,
                      icon: Code2,
                      on: settings.ai.codeRunnerEnabled,
                      toggle: () =>
                        onUpdateAiSetting('codeRunnerEnabled', !settings.ai.codeRunnerEnabled),
                    },
                    {
                      id: 'vision-scan',
                      name: 'Vision & Camera',
                      desc: 'Understands photos & live camera shots',
                      usage: `${skillUsage.visionCount} images analyzed`,
                      icon: Eye,
                      on: true,
                      readOnlyStatus: 'Ready',
                    },
                  ].map((skill) => {
                    const SkillIcon = skill.icon;
                    return (
                      <div
                        key={skill.id}
                        className="flex items-start gap-3 rounded-xl border p-3 transition-colors"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--border-card)',
                          boxShadow: 'var(--shadow-bubble)',
                        }}
                      >
                        <span
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: skill.on ? 'var(--bg-active-soft)' : 'var(--bg-subtle)',
                            color: skill.on ? profile.accentStrongHex : 'var(--text-muted)',
                          }}
                        >
                          <SkillIcon size={15} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold">{skill.name}</span>
                            {skill.toggle ? (
                              <button
                                type="button"
                                tabIndex={rightOpen ? 0 : -1}
                                role="switch"
                                aria-checked={skill.on}
                                aria-label={skill.name}
                                onClick={skill.toggle}
                                className="jv-focus flex h-[20px] w-[36px] shrink-0 items-center rounded-full border-0 p-0.5 transition-colors"
                                style={{
                                  backgroundColor: skill.on
                                    ? 'var(--accent)'
                                    : 'var(--border-input)',
                                }}
                              >
                                <span
                                  className="h-4 w-4 rounded-full bg-white shadow transition-transform"
                                  style={{
                                    transform: skill.on ? 'translateX(16px)' : 'translateX(0)',
                                  }}
                                />
                              </button>
                            ) : (
                              <span
                                className="shrink-0 text-[11px] font-semibold"
                                style={{ color: profile.accentStrongHex }}
                              >
                                {skill.readOnlyStatus}
                              </span>
                            )}
                          </div>
                          <div
                            className="mt-0.5 text-[11.5px] leading-snug"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {skill.desc}
                          </div>
                          <div
                            className="mt-1 text-[11px] font-medium"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            {skill.usage}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* FILES TAB: Staged + Cross-Chat Shared Files */}
              {rightTab === 'files' && (
                <div className="fade-up space-y-4">
                  {(attachedFiles.length > 0 || attachedImages.length > 0) && (
                    <div>
                      <div
                        className="mb-2 text-[11.5px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Ready to send
                      </div>
                      <div className="space-y-1.5">
                        {attachedImages.map((img) => (
                          <div
                            key={img.id}
                            className="flex items-center gap-2.5 rounded-xl border p-2"
                            style={{
                              backgroundColor: 'var(--bg-card-solid)',
                              borderColor: 'var(--border-card)',
                            }}
                          >
                            <img
                              src={img.dataUrl}
                              alt={img.name}
                              className="h-10 w-10 shrink-0 rounded-lg bg-white object-cover"
                            />
                            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                              {img.name}
                            </span>
                            <span
                              className="text-[11px] font-medium"
                              style={{ color: profile.accentStrongHex }}
                            >
                              Staged
                            </span>
                          </div>
                        ))}
                        {attachedFiles.map((file) => (
                          <div
                            key={file.id}
                            className="flex items-center gap-2.5 rounded-xl border p-2"
                            style={{
                              backgroundColor: 'var(--bg-card-solid)',
                              borderColor: 'var(--border-card)',
                            }}
                          >
                            <FileTypeBadge name={file.name} mimeType={file.mimeType} size="sm" />
                            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                              {file.name}
                            </span>
                            <span
                              className="text-[11px] font-medium"
                              style={{ color: profile.accentStrongHex }}
                            >
                              {formatFileSize(file.sizeBytes) || 'Staged'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span
                        className="text-[11.5px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Shared across all chats
                      </span>
                      <span
                        className="text-[11px] font-medium tabular-nums"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        {sharedFiles.length} total
                      </span>
                    </div>

                    {sharedFiles.length > 0 ? (
                      <div className="space-y-2">
                        {sharedFiles.map((item) => (
                          <button
                            key={`${item.conversationId}:${item.id}`}
                            type="button"
                            tabIndex={rightOpen ? 0 : -1}
                            onClick={() =>
                              setPreviewFile({
                                name: item.name,
                                kind: item.kind,
                                mimeType: item.mimeType,
                                sizeBytes: item.sizeBytes,
                                dataUrl: item.dataUrl,
                                textContent: item.textContent,
                                subtitle: item.conversationTitle,
                                conversationId: item.conversationId,
                              })
                            }
                            className="jv-hover jv-focus flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition-colors"
                            style={{
                              backgroundColor: 'var(--bg-card-solid)',
                              borderColor: 'var(--border-card)',
                              color: 'var(--text-primary)',
                              boxShadow: 'var(--shadow-bubble)',
                            }}
                          >
                            {item.kind === 'image' && item.dataUrl ? (
                              <img
                                src={item.dataUrl}
                                alt={item.name}
                                className="h-10 w-10 shrink-0 rounded-lg border bg-white object-cover"
                                style={{ borderColor: 'var(--border-soft)' }}
                              />
                            ) : (
                              <FileTypeBadge name={item.name} mimeType={item.mimeType} size="md" />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12.5px] font-semibold">
                                {item.name}
                              </span>
                              <span
                                className="mt-0.5 block truncate text-[11px] font-medium"
                                style={{ color: 'var(--text-faint)' }}
                              >
                                {[
                                  formatFileSize(item.sizeBytes),
                                  item.conversationTitle,
                                  new Date(item.timestamp).toLocaleDateString(),
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </span>
                            <Eye size={14} style={{ color: 'var(--text-faint)' }} />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div
                        className="rounded-xl border border-dashed px-4 py-7 text-center"
                        style={{ borderColor: 'var(--border-dashed)' }}
                      >
                        <div className="text-[13px] font-semibold">No shared files yet</div>
                        <p
                          className="mt-1 text-[12px] leading-relaxed"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          Photos, camera shots, and code files shared in any chat appear here.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* MEMORY TAB: Realtime Selective Cross-Chat AI Memory + Session Controls */}
              {rightTab === 'memory' && (
                <div className="fade-up space-y-4">
                  <div
                    className="rounded-xl border p-3"
                    style={{
                      backgroundColor: 'var(--bg-card-solid)',
                      borderColor: 'var(--border-card)',
                      boxShadow: 'var(--shadow-bubble)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            analyzingWorkspace ? 'animate-ping' : ''
                          }`}
                          style={{
                            backgroundColor: settings.ai.memoryEnabled
                              ? '#22C55E'
                              : 'var(--text-faint)',
                          }}
                        />
                        <span className="text-[12.5px] font-semibold">
                          {settings.ai.memoryEnabled
                            ? 'Auto-saving useful memory'
                            : 'Realtime memory paused'}
                        </span>
                      </div>
                      <button
                        type="button"
                        tabIndex={rightOpen ? 0 : -1}
                        role="switch"
                        aria-checked={settings.ai.memoryEnabled}
                        aria-label="Toggle automatic memory"
                        onClick={() =>
                          onUpdateAiSetting('memoryEnabled', !settings.ai.memoryEnabled)
                        }
                        className="jv-focus flex h-[20px] w-[36px] shrink-0 items-center rounded-full border-0 p-0.5 transition-colors"
                        style={{
                          backgroundColor: settings.ai.memoryEnabled
                            ? 'var(--accent)'
                            : 'var(--border-input)',
                        }}
                      >
                        <span
                          className="h-4 w-4 rounded-full bg-white shadow transition-transform"
                          style={{
                            transform: settings.ai.memoryEnabled
                              ? 'translateX(16px)'
                              : 'translateX(0)',
                          }}
                        />
                      </button>
                    </div>
                    <p
                      className="mt-1 text-[11.5px] leading-snug"
                      style={{ color: 'var(--text-faint)' }}
                    >
                      Only durable preferences, projects, and facts are remembered across future
                      conversations with {bothAccess ? `${jarvisLabel} & ${haniaLabel}` : activeDisplayLabel}.
                    </p>
                  </div>

                  {/* Quick Add Memory */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newMemoryText.trim()) return;
                      onAddMemory(newMemoryText.trim(), newMemoryCategory);
                      setNewMemoryText('');
                    }}
                    className="space-y-2 rounded-xl border p-2.5"
                    style={{
                      backgroundColor: 'var(--bg-card-solid)',
                      borderColor: 'var(--border-card)',
                    }}
                  >
                    <input
                      tabIndex={rightOpen ? 0 : -1}
                      aria-label="Save new memory"
                      placeholder="Remember for future chats…"
                      value={newMemoryText}
                      onChange={(e) => setNewMemoryText(e.target.value)}
                      className="w-full border-0 bg-transparent text-[12.5px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                    <div className="flex items-center justify-between gap-2">
                      <select
                        tabIndex={rightOpen ? 0 : -1}
                        aria-label="Memory category"
                        value={newMemoryCategory}
                        onChange={(e) =>
                          setNewMemoryCategory(e.target.value as MemoryItem['category'])
                        }
                        className="rounded-lg border px-2 py-1 text-[11.5px] font-medium outline-none"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-soft)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <option value="fact">Fact</option>
                        <option value="preference">Preference</option>
                        <option value="project">Project</option>
                        <option value="workflow">Workflow</option>
                      </select>
                      <button
                        type="submit"
                        tabIndex={rightOpen ? 0 : -1}
                        disabled={!newMemoryText.trim()}
                        className="jv-press jv-focus h-7 rounded-lg border-0 px-3 text-[11.5px] font-semibold text-white disabled:opacity-45"
                        style={{ backgroundColor: profile.accentHex }}
                      >
                        Save
                      </button>
                    </div>
                  </form>

                  {/* Saved Cross-Chat Memories */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span
                        className="text-[11.5px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Saved memories
                      </span>
                      <span
                        className="text-[11px] font-medium tabular-nums"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        {memories.length} items
                      </span>
                    </div>

                    <div className="space-y-2">
                      {memories.map((m) => (
                        <div
                          key={m.id}
                          className="group flex items-start gap-2 rounded-xl border p-2.5"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-card)',
                            boxShadow: 'var(--shadow-bubble)',
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[10.5px] font-semibold uppercase tracking-wide"
                              style={{ color: profile.accentStrongHex }}
                            >
                              {m.category} · {formatAssistantLabel(m.sourceAssistant, settings)}
                            </div>
                            <div
                              className="mt-0.5 text-[12.5px] leading-snug font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {m.content}
                            </div>
                          </div>
                          <button
                            type="button"
                            tabIndex={rightOpen ? 0 : -1}
                            onClick={() => onDeleteMemory(m.id)}
                            aria-label="Delete memory"
                            className="jv-focus shrink-0 rounded border-0 bg-transparent p-1 opacity-50 transition-opacity hover:opacity-100"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}

                      {memories.length === 0 && (
                        <div
                          className="rounded-xl border border-dashed px-4 py-5 text-center text-[12px]"
                          style={{
                            borderColor: 'var(--border-dashed)',
                            color: 'var(--text-faint)',
                          }}
                        >
                          No memories saved yet. Important preferences and facts from your chats will
                          appear here automatically.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Session Details & Quick Actions */}
                  <div
                    className="border-t pt-3"
                    style={{ borderColor: 'var(--border-soft)' }}
                  >
                    <div
                      className="mb-2 text-[11.5px] font-semibold"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {activeConv ? `Current session · ${profile.name}` : `New session · ${profile.name}`}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!activeConv}
                        tabIndex={rightOpen ? 0 : -1}
                        onClick={() => activeConv && onExportConversation(activeConv.id)}
                        className="jv-hover jv-focus flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border text-[12px] font-semibold disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--border-input)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Download size={13} />
                        <span>Export</span>
                      </button>
                      <button
                        type="button"
                        disabled={!activeConv}
                        tabIndex={rightOpen ? 0 : -1}
                        onClick={() => activeConv && setConfirmClearConvId(activeConv.id)}
                        className="jv-hover jv-focus flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border text-[12px] font-semibold disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--status-danger-border)',
                          color: 'var(--status-danger)',
                        }}
                      >
                        <RefreshCw size={13} />
                        <span>Clear chat</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            </div>
          </aside>
        );

        if (isLgScreen) {
          return drawerContent;
        }

        if (typeof document === 'undefined') {
          return null;
        }

        return createPortal(
          <div
            role={rightOpen ? 'dialog' : undefined}
            aria-modal={rightOpen ? true : undefined}
            aria-label="Workspace drawer"
            aria-hidden={!rightOpen}
            className={`fixed inset-0 z-[60] flex justify-end lg:hidden ${
              rightOpen ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            {/* Animated Backdrop covering full viewport including header & footer */}
            <div
              ref={setRightBackdropNode}
              data-open={rightOpen}
              className={`jv-slide-backdrop fixed inset-0 bg-black/45 backdrop-blur-[2px] ${
                rightOpen
                  ? 'visible opacity-100 pointer-events-auto'
                  : 'invisible opacity-0 pointer-events-none'
              }`}
              onClick={onCloseRightPanel}
              aria-hidden="true"
            />
            {drawerContent}
          </div>,
          document.body,
        );
      })()}

      {/* Full-Screen Glass Camera Capture Experience */}
      <CameraModal
        open={cameraOpen}
        accentHex={profile.accentHex}
        photoInputId={photoInputId}
        cameraInputId={cameraInputId}
        attachedCount={attachedImages.length}
        lastAttachedThumb={attachedImages[attachedImages.length - 1]?.dataUrl}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCaptured}
      />

      {/* Unified Portal File / Image / HTML / PDF / Media Preview Modal */}
      <FilePreviewModal
        file={previewFile}
        accentHex={profile.accentHex}
        onClose={() => setPreviewFile(null)}
        onJumpToChat={onSelectConversation}
      />

      <ConfirmModal
        open={confirmClearConvId !== null}
        title="Clear conversation?"
        description="All messages in this conversation will be removed. Your shared long-term memory remains intact."
        confirmLabel="Clear"
        onCancel={() => setConfirmClearConvId(null)}
        onConfirm={() => {
          if (confirmClearConvId) onClearConversation(confirmClearConvId);
          setConfirmClearConvId(null);
        }}
      />

      {/* Mobile Sources Expandable Bottom Sheet (<640px) */}
      <MobileSourcesBottomSheet
        open={mobileSourcesSheet.open}
        onClose={() => setMobileSourcesSheet((prev) => ({ ...prev, open: false }))}
        sources={mobileSourcesSheet.sources}
        loading={isStreaming && mobileSourcesSheet.sources.length === 0}
        highlightedIndex={mobileSourcesSheet.highlightedIndex}
      />

      {/* Mobile Hold Frosted Glass Action Sheet for User Messages (Copy / Edit) */}
      {userActionSheet &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Message options"
            data-testid="user-message-action-sheet"
            className="fixed inset-0 z-[150] flex items-end justify-center bg-black/38 px-3 pt-10 pb-[calc(14px+env(safe-area-inset-bottom))] backdrop-blur-[6px] jv-backdrop-fade-in"
            onClick={() => setUserActionSheet(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="jv-frosted-sheet jv-action-sheet-up w-full max-w-[420px] overflow-hidden rounded-[26px] border p-3.5"
              style={{ color: 'var(--text-primary)' }}
            >
              <div
                className="mb-3 rounded-2xl border px-3.5 py-2.5 text-[13px] leading-snug line-clamp-3"
                style={{
                  borderColor: 'var(--border-soft)',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  color: 'var(--text-secondary)',
                }}
              >
                {userActionSheet.text}
              </div>

              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="user-sheet-copy-btn"
                  onClick={async () => {
                    await handleCopyRawText(userActionSheet.id, userActionSheet.text);
                    window.setTimeout(() => setUserActionSheet(null), 260);
                  }}
                  className="jv-frosted-card jv-press flex min-h-[48px] w-full items-center justify-between rounded-2xl border px-4 text-[14.5px] font-semibold transition-transform active:scale-[0.98]"
                  style={{
                    color:
                      copiedId === userActionSheet.id
                        ? 'var(--status-ok-text, #2f9e6b)'
                        : 'var(--text-primary)',
                  }}
                >
                  <span>{copiedId === userActionSheet.id ? 'Copied!' : 'Copy message'}</span>
                  {copiedId === userActionSheet.id ? <Check size={17} /> : <Copy size={17} />}
                </button>

                {onEditMessage && !isStreaming && (
                  <button
                    type="button"
                    data-testid="user-sheet-edit-btn"
                    onClick={() => startEditingUserMsg(userActionSheet.id, userActionSheet.text)}
                    className="jv-frosted-card jv-press flex min-h-[48px] w-full items-center justify-between rounded-2xl border px-4 text-[14.5px] font-semibold transition-transform active:scale-[0.98]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <span>Edit &amp; resend</span>
                    <Pencil size={16} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setUserActionSheet(null)}
                  className="jv-press mt-1 min-h-[44px] w-full rounded-2xl border-0 bg-transparent text-[13.5px] font-semibold transition-colors"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
