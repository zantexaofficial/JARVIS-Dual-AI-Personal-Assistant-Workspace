import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Bell,
  Bot,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Database,
  Download,
  Info,
  Keyboard,
  Loader2,
  LogOut,
  Mic,
  Palette,
  Play,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  User,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AssistantAccessMode,
  AssistantId,
  DensityMode,
  MemoryItem,
  MemoryScope,
  MemorySection,
  ResponseStyle,
  ThemeMode,
} from '../types.ts';
import {
  formatAssistantLabel,
  isAssistantEnabled,
  resolveAssistantDisplayName,
} from '../utils/assistant.ts';
import {
  formatMemoryUpdatedDate,
  isSafeDurableMemory,
  normalizeMemoryItem,
  type AddMemoryOptions,
} from '../utils/memory.ts';
import { apiUrl, isCapacitorNative } from '../utils/appRelease.ts';
import { requestNativeExactAlarmPermission } from '../utils/nativeNotifications.ts';
import {
  getBackgroundPushStatus,
  playAppSound,
  sendTestBackgroundNotification,
  SOUND_LIST,
  stopAppSound,
  subscribeToBackgroundPush,
  type AppSoundId,
  type PushStatusResult,
} from '../utils/sounds.ts';
import { countChangedSettingsFields, normalizeSettings } from '../utils/settings.ts';
import { filterSettingsCategories, searchSettingsItems, type SettingsCategoryConfig } from '../utils/navigation.ts';
import { compressAvatarFile } from '../utils/profileAvatar.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface SettingsViewProps {
  settings: AppSettings;
  memories: MemoryItem[];
  userAccount?: {
    uid?: string;
    email: string;
    displayName: string;
    photoURL?: string | null;
    interests: string[];
    providerLabel: string;
  };
  onUpdateProfilePhoto?: (photoDataUrl: string | null) => Promise<void> | void;
  onSignOut?: () => Promise<void> | void;
  onSaveSettings: (next: AppSettings) => void;
  onAddMemory: (content: string, category: MemoryItem['category'], options?: AddMemoryOptions) => void;
  onUpdateMemory?: (
    id: string,
    patch: Partial<Pick<MemoryItem, 'title' | 'content' | 'category' | 'scope' | 'ownerPersona' | 'section'>>,
  ) => void;
  onRunMemoryCommand?: (command: string) => Promise<{ ok: boolean; message: string }>;
  onDeleteMemory: (id: string) => void;
  onClearMemories: () => void;
  onClearAllHistory: () => void;
  onExportAllData: () => void;
  onImportAllData: (jsonText: string) => boolean;
  onResetAllData: () => void;
  onOpenBrand: () => void;
  onClose: () => void;
}

type SettingsTab = SettingsCategoryConfig['id'];
type MobileSettingsSubpage = 'account' | SettingsTab;

const MALE_VOICES = ['Charon', 'Puck', 'Fenrir', 'Orus', 'Enceladus'];
const FEMALE_VOICES = ['Kore', 'Zephyr', 'Aoede', 'Leda', 'Fola'];

const UserAvatar: React.FC<{
  photoURL?: string | null;
  name: string;
  size?: number;
}> = ({ photoURL, name, size = 44 }) => {
  const initial = (name.trim()[0] || 'U').toUpperCase();
  return (
    <div
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 font-bold"
      style={{
        width: size,
        height: size,
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--bg-card-solid)',
        color: 'var(--text-primary)',
        fontSize: Math.max(13, Math.round(size * 0.36)),
        boxShadow: '0 2px 10px rgba(42,31,23,0.12), 0 0 0 1px var(--border-main)',
      }}
    >
      {photoURL ? (
        <img
          src={photoURL}
          alt={name || 'Profile photo'}
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span aria-hidden="true">{initial}</span>
      )}
    </div>
  );
};

const MobilePillSwitch: React.FC<{
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className="jv-focus flex h-[31px] w-[51px] shrink-0 items-center rounded-full border-0 p-[3px] transition-colors duration-200"
    style={{
      backgroundColor: checked ? 'var(--accent)' : 'var(--border-input)',
      boxShadow: checked
        ? 'inset 0 1px 2px rgba(0,0,0,0.12)'
        : 'inset 0 1px 3px rgba(0,0,0,0.10)',
    }}
  >
    <span
      className="h-[25px] w-[25px] rounded-full bg-white transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        transform: checked ? 'translateX(20px)' : 'translateX(0)',
        boxShadow: '0 2px 5px rgba(0,0,0,0.20), 0 1px 1px rgba(0,0,0,0.10)',
      }}
    />
  </button>
);

const TAB_ICONS: Record<SettingsTab, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  general: SettingsIcon,
  appearance: Sun,
  assistant: Bot,
  voice: Mic,
  memory: Database,
  shortcuts: Keyboard,
  about: Info,
};

const ToggleRow: React.FC<{
  label: string;
  desc: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, desc, checked, onChange }) => (
  <div
    className="flex items-center justify-between gap-5 border-b py-4 last:border-b-0"
    style={{ borderColor: 'var(--border-soft)' }}
  >
    <div className="min-w-0">
      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        {label}
      </div>
      <div className="mt-0.5 text-[12.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
        {desc}
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="jv-focus flex h-[26px] w-[46px] shrink-0 items-center rounded-full border-0 p-[3px] transition-colors duration-200"
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--border-input)',
        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.12)',
      }}
    >
      <span
        className="h-5 w-5 rounded-full bg-white transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          transform: checked ? 'translateX(20px)' : 'translateX(0)',
          boxShadow: '0 1.5px 4px rgba(0,0,0,0.22), 0 0.5px 1px rgba(0,0,0,0.10)',
        }}
      />
    </button>
  </div>
);

const FieldRow: React.FC<{
  label: string;
  desc: string;
  children: React.ReactNode;
}> = ({ label, desc, children }) => (
  <div
    className="flex flex-col gap-2.5 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    style={{ borderColor: 'var(--border-soft)' }}
  >
    <div className="min-w-0">
      <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
        {label}
      </div>
      <div className="mt-0.5 text-[12.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
        {desc}
      </div>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  memories,
  userAccount,
  onUpdateProfilePhoto,
  onSignOut,
  onSaveSettings,
  onAddMemory,
  onUpdateMemory,
  onRunMemoryCommand,
  onDeleteMemory,
  onClearMemories,
  onClearAllHistory,
  onExportAllData,
  onImportAllData,
  onResetAllData,
  onOpenBrand,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement),
  );
  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);
  const [showAddMemForm, setShowAddMemForm] = useState(false);
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemText, setNewMemText] = useState('');
  const [newMemCat, setNewMemCat] = useState<MemoryItem['category']>('fact');
  const [newMemScope, setNewMemScope] = useState<MemoryScope>('shared');
  const [newMemPersona, setNewMemPersona] = useState<AssistantId>('jarvis');
  const [newMemSection, setNewMemSection] = useState<MemorySection>('you');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editMemDraft, setEditMemDraft] = useState<{
    title: string;
    content: string;
    category: MemoryItem['category'];
    scope: MemoryScope;
    ownerPersona: AssistantId;
    section: MemorySection;
  } | null>(null);
  const [memCommand, setMemCommand] = useState('');
  const [memCommandBusy, setMemCommandBusy] = useState(false);
  const [memCommandStatus, setMemCommandStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [testingVoice, setTestingVoice] = useState<AssistantId | null>(null);
  const [testingSound, setTestingSound] = useState<AppSoundId | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [pushStatus, setPushStatus] = useState<PushStatusResult | null>(null);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [mobileSubpage, setMobileSubpage] = useState<MobileSettingsSubpage | null>(null);
  const [copiedUid, setCopiedUid] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getBackgroundPushStatus().then((status) => {
      if (!active) return;
      setPushStatus(status);
      setNotifPerm(status.permission);
    });
    return () => {
      active = false;
    };
  }, []);
  const [confirmKind, setConfirmKind] = useState<'memories' | 'history' | 'reset' | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      stopAppSound();
    };
  }, []);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && confirmKind === null) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmKind, onClose]);

  const dirtyCount = useMemo(
    () => countChangedSettingsFields(settings, draft),
    [settings, draft],
  );

  const filteredCategories = useMemo(() => filterSettingsCategories(query), [query]);

  const jarvisLabel = formatAssistantLabel('jarvis', draft);
  const haniaLabel = formatAssistantLabel('hania', draft);
  const accessMode = draft.ai.assistantAccess;
  const bothAssistantsActive = accessMode === 'both';
  const activeOnlyLabel = accessMode === 'hania-only' ? haniaLabel : jarvisLabel;
  const assistantSummaryNames = bothAssistantsActive
    ? `${jarvisLabel} and ${haniaLabel}`
    : activeOnlyLabel;

  const normalizedMemories = useMemo(
    () => memories.map(normalizeMemoryItem),
    [memories],
  );
  const sharedYouMemories = useMemo(
    () => normalizedMemories.filter((m) => m.scope !== 'personal' && m.section !== 'area'),
    [normalizedMemories],
  );
  const sharedAreaMemories = useMemo(
    () => normalizedMemories.filter((m) => m.scope !== 'personal' && m.section === 'area'),
    [normalizedMemories],
  );
  const jarvisPersonalMemories = useMemo(
    () =>
      normalizedMemories.filter(
        (m) => m.scope === 'personal' && (m.ownerPersona ?? m.sourceAssistant) === 'jarvis',
      ),
    [normalizedMemories],
  );
  const haniaPersonalMemories = useMemo(
    () =>
      normalizedMemories.filter(
        (m) => m.scope === 'personal' && (m.ownerPersona ?? m.sourceAssistant) === 'hania',
      ),
    [normalizedMemories],
  );

  const startEditMemory = (m: MemoryItem) => {
    const nm = normalizeMemoryItem(m);
    if (editingMemId === nm.id) {
      setEditingMemId(null);
      setEditMemDraft(null);
      return;
    }
    setEditingMemId(nm.id);
    setEditMemDraft({
      title: nm.title || '',
      content: nm.content,
      category: nm.category,
      scope: nm.scope || 'shared',
      ownerPersona: nm.ownerPersona || nm.sourceAssistant,
      section: nm.section || 'you',
    });
  };

  const handleSaveMemoryEdit = (id: string) => {
    if (!editMemDraft) return;
    const cleanContent = editMemDraft.content.trim();
    if (!cleanContent || !isSafeDurableMemory(cleanContent)) {
      setMemCommandStatus({
        ok: false,
        message: 'Sensitive data (passwords, CNIC, cards, bank details) cannot be saved in memory.',
      });
      return;
    }
    onUpdateMemory?.(id, {
      title: editMemDraft.title.trim() || undefined,
      content: cleanContent,
      category: editMemDraft.category,
      scope: editMemDraft.scope,
      ownerPersona: editMemDraft.ownerPersona,
      section: editMemDraft.section,
    });
    setEditingMemId(null);
    setEditMemDraft(null);
    setMemCommandStatus({ ok: true, message: 'Memory updated.' });
  };

  const handleSubmitMemoryCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = memCommand.trim();
    if (!trimmed || memCommandBusy || !onRunMemoryCommand) return;
    setMemCommandBusy(true);
    setMemCommandStatus(null);
    try {
      const res = await onRunMemoryCommand(trimmed);
      setMemCommandStatus(res);
      if (res.ok) setMemCommand('');
    } catch {
      setMemCommandStatus({ ok: false, message: 'Could not update memory right now.' });
    } finally {
      setMemCommandBusy(false);
    }
  };

  const handleSave = () => {
    const normalized = normalizeSettings(draft);
    setDraft(normalized);
    onSaveSettings(normalized);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleDiscard = () => {
    setDraft(settings);
    setSavedNotice(false);
  };

  const testVoiceSample = async (id: AssistantId) => {
    setTestingVoice(id);
    const voice = id === 'jarvis' ? draft.voice.jarvisVoice : draft.voice.haniaVoice;
    const spokenName = resolveAssistantDisplayName(id, draft);
    const text =
      id === 'jarvis'
        ? `Hello ${draft.general.addressMeAs || 'there'}. I am ${spokenName}, ready to assist you.`
        : `Hi ${draft.general.addressMeAs || 'there'}! I am ${spokenName}, sharing your workspace and memory.`;
    try {
      const resp = await fetch(apiUrl('/api/tts'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, assistantId: id, voice }),
      });
      const data = (await resp.json()) as { audioBase64?: string };
      if (!resp.ok || !data.audioBase64) throw new Error('unavailable');
      const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
      audio.volume = draft.voice.volume;
      audio.playbackRate = draft.voice.speechSpeed;
      audio.onended = () => setTestingVoice(null);
      audio.onerror = () => setTestingVoice(null);
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(text);
        u.rate = draft.voice.speechSpeed;
        u.volume = draft.voice.volume;
        u.onend = () => setTestingVoice(null);
        u.onerror = () => setTestingVoice(null);
        window.speechSynthesis.speak(u);
      } else {
        setTestingVoice(null);
      }
    }
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-input)',
    borderColor: 'var(--border-input)',
    color: 'var(--text-primary)',
    boxShadow: '0 1px 2px rgba(42,31,23,0.04)',
  };

  const iosCardShadow = 'var(--shadow-card)';
  const iosChipShadow = '0 1px 2px rgba(42,31,23,0.05)';
  const activeCategoryMeta = filteredCategories.find((c) => c.id === tab);

  const mobileCardBg = 'var(--bg-card-solid)';
  const mobileSurfaceBg = 'var(--bg-canvas)';
  const mobileBorder = 'var(--border-soft)';
  const mobileDisplayName =
    userAccount?.displayName || draft.general.addressMeAs || userAccount?.email?.split('@')[0] || 'User';

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUpdateProfilePhoto) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const compressed = await compressAvatarFile(file);
      await onUpdateProfilePhoto(compressed);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not update profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!onUpdateProfilePhoto) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      await onUpdateProfilePhoto(null);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Could not remove profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleCopyAccountUid = async () => {
    if (!userAccount?.uid) return;
    try {
      await navigator.clipboard.writeText(userAccount.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {}
  };

  const renderBackupFileInput = () => (
    <input
      ref={fileInputRef}
      type="file"
      accept="application/json"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            const ok = onImportAllData(reader.result);
            setImportStatus(
              ok ? 'Workspace restored from backup.' : 'Invalid backup file.',
            );
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      }}
    />
  );

  const renderMobileMemorySection = (label: string, items: MemoryItem[]) => (
    <section key={label} className="space-y-2">
      <div className="flex items-center justify-between px-1.5">
        <span
          className="text-[12px] font-semibold tracking-[0.03em] uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          {label}
        </span>
        <span className="text-[11.5px] font-medium tabular-nums" style={{ color: 'var(--text-faint)' }}>
          {items.length}
        </span>
      </div>
      <div
        className="divide-y overflow-hidden rounded-[22px] border"
        style={{
          backgroundColor: mobileCardBg,
          borderColor: mobileBorder,
          boxShadow: iosCardShadow,
        }}
      >
        {items.map((m) => {
          const isEditing = editingMemId === m.id && editMemDraft !== null;
          return (
            <div key={m.id} style={{ borderColor: mobileBorder }}>
              <button
                type="button"
                onClick={() => startEditMemory(m)}
                aria-expanded={isEditing}
                className="jv-hover jv-focus flex w-full flex-col gap-0.5 border-0 bg-transparent px-4 py-3 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {m.title || 'Note'}
                  </span>
                  <span className="shrink-0 text-[11.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
                    {formatMemoryUpdatedDate(m.updatedAt)}
                  </span>
                </div>
                <span className="line-clamp-2 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {m.content}
                </span>
              </button>

              {isEditing && editMemDraft && (
                <div
                  className="space-y-2.5 border-t px-4 py-3"
                  style={{ borderColor: mobileBorder }}
                >
                  <input
                    aria-label="Edit memory title"
                    maxLength={60}
                    value={editMemDraft.title}
                    onChange={(e) => setEditMemDraft({ ...editMemDraft, title: e.target.value })}
                    placeholder="Title (e.g. Profile)"
                    className="jv-focus h-10 w-full rounded-xl border px-3 text-[13.5px] outline-none"
                    style={inputStyle}
                  />
                  <select
                    aria-label="Edit memory scope"
                    value={
                      editMemDraft.scope === 'personal'
                        ? `personal:${editMemDraft.ownerPersona}`
                        : 'shared'
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'shared') {
                        setEditMemDraft({ ...editMemDraft, scope: 'shared' });
                      } else if (v === 'personal:jarvis') {
                        setEditMemDraft({
                          ...editMemDraft,
                          scope: 'personal',
                          ownerPersona: 'jarvis',
                        });
                      } else {
                        setEditMemDraft({
                          ...editMemDraft,
                          scope: 'personal',
                          ownerPersona: 'hania',
                        });
                      }
                    }}
                    className="jv-focus h-10 w-full rounded-xl border px-3 text-[13.5px] outline-none"
                    style={inputStyle}
                  >
                    <option value="shared">Shared ({jarvisLabel} &amp; {haniaLabel})</option>
                    <option value="personal:jarvis">{jarvisLabel} personal</option>
                    <option value="personal:hania">{haniaLabel} personal</option>
                  </select>
                  <textarea
                    aria-label="Edit memory content"
                    rows={3}
                    maxLength={320}
                    value={editMemDraft.content}
                    onChange={(e) => setEditMemDraft({ ...editMemDraft, content: e.target.value })}
                    className="jv-focus w-full resize-none rounded-xl border px-3 py-2 text-[13.5px] leading-snug outline-none"
                    style={inputStyle}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Edit memory section"
                      value={editMemDraft.section}
                      onChange={(e) =>
                        setEditMemDraft({ ...editMemDraft, section: e.target.value as MemorySection })
                      }
                      className="jv-focus h-9 rounded-xl border px-2.5 text-[13px] outline-none"
                      style={inputStyle}
                    >
                      <option value="you">You</option>
                      <option value="area">Areas</option>
                    </select>
                    <select
                      aria-label="Edit memory category"
                      value={editMemDraft.category}
                      onChange={(e) =>
                        setEditMemDraft({
                          ...editMemDraft,
                          category: e.target.value as MemoryItem['category'],
                        })
                      }
                      className="jv-focus h-9 rounded-xl border px-2.5 text-[13px] outline-none"
                      style={inputStyle}
                    >
                      <option value="fact">Fact</option>
                      <option value="preference">Preference</option>
                      <option value="project">Project</option>
                      <option value="workflow">Workflow</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteMemory(m.id);
                        setEditingMemId(null);
                        setEditMemDraft(null);
                      }}
                      className="jv-focus flex h-9 items-center gap-1 rounded-xl border px-3 text-[13px] font-medium"
                      style={{
                        borderColor: 'var(--status-danger-border)',
                        backgroundColor: 'transparent',
                        color: 'var(--status-danger)',
                      }}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMemId(null);
                          setEditMemDraft(null);
                        }}
                        className="jv-focus h-9 rounded-xl border px-3 text-[13px] font-medium"
                        style={inputStyle}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveMemoryEdit(m.id)}
                        className="jv-focus h-9 rounded-xl border-0 px-3.5 text-[13px] font-semibold text-white"
                        style={{ backgroundColor: 'var(--accent)' }}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  const renderSoundRows = () => (
    <div
      className="divide-y overflow-hidden rounded-[20px] border"
      style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
    >
      {SOUND_LIST.map((sound) => {
        const isPlaying = testingSound === sound.id;
        return (
          <div
            key={sound.id}
            className="flex items-center justify-between gap-3 px-4 py-3"
            style={{ borderColor: mobileBorder }}
          >
            <div className="min-w-0">
              <div className="text-[14px] font-medium">{sound.label}</div>
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {sound.description}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isPlaying) {
                  stopAppSound(sound.id);
                  setTestingSound(null);
                  return;
                }
                setTestingSound(sound.id);
                playAppSound(sound.id, {
                  enabled: true,
                  volume: draft.general.soundVolume ?? 0.85,
                  loop: false,
                });
                window.setTimeout(() => {
                  setTestingSound((prev) => (prev === sound.id ? null : prev));
                }, sound.id === 'task_reminder' ? 6000 : 2800);
              }}
              aria-label={`${isPlaying ? 'Stop' : 'Preview'} ${sound.label}`}
              className="jv-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold"
              style={{
                borderColor: isPlaying ? 'var(--accent)' : mobileBorder,
                backgroundColor: isPlaying ? 'var(--bg-active)' : 'var(--bg-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {isPlaying ? <Square size={11} /> : <Play size={11} />}
              {isPlaying ? 'Stop' : 'Play'}
            </button>
          </div>
        );
      })}
    </div>
  );

  const renderMobileSubpage = () => {
    if (!mobileSubpage) return null;

    const subpageTitles: Record<MobileSettingsSubpage, string> = {
      account: 'Account',
      general: 'General & Sounds',
      appearance: 'Appearance',
      assistant: 'AI Preferences',
      voice: 'Voice & Audio',
      memory: 'Memory',
      shortcuts: 'Shortcuts',
      about: 'Data & Brand',
    };

    return (
      <div
        className="flex h-full w-full flex-col overflow-hidden rounded-t-[28px] md:hidden"
        style={{ backgroundColor: mobileSurfaceBg, color: 'var(--text-primary)' }}
      >
        {/* Subtle iOS Sheet Grabber */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1">
          <span
            aria-hidden="true"
            className="h-1 w-9 rounded-full opacity-35"
            style={{ backgroundColor: 'var(--text-faint)' }}
          />
        </div>

        {/* Mobile Subpage Top Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-1 pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileSubpage(null)}
              aria-label="Back to settings"
              className="jv-press jv-focus flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0"
              style={{
                backgroundColor: mobileCardBg,
                color: 'var(--text-primary)',
                boxShadow: iosCardShadow,
              }}
            >
              <ArrowLeft size={19} strokeWidth={1.9} />
            </button>
            <h1 className="m-0 truncate text-[19px] font-bold tracking-[-0.02em]">
              {subpageTitles[mobileSubpage]}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {savedNotice && dirtyCount === 0 && (
              <span
                className="rounded-full px-2.5 py-1 text-[12px] font-semibold"
                style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok-text)' }}
              >
                Saved
              </span>
            )}
            <button
              type="button"
              onClick={handleSave}
              aria-label="Save changes"
              className="jv-press jv-focus flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-0 transition-colors"
              style={{
                backgroundColor: dirtyCount > 0 ? 'var(--accent)' : mobileCardBg,
                color: dirtyCount > 0 ? '#FFFFFF' : savedNotice ? 'var(--status-ok-text)' : 'var(--text-faint)',
                boxShadow: dirtyCount > 0 ? 'var(--shadow-cta)' : iosCardShadow,
              }}
            >
              <Check size={19} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Scrollable Subpage Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-[calc(28px+env(safe-area-inset-bottom))]">
          {mobileSubpage === 'account' && (
            <div className="space-y-4">
              <div className="flex flex-col items-center pt-1 pb-2 text-center">
                <UserAvatar photoURL={userAccount?.photoURL} name={mobileDisplayName} size={84} />
                <div className="mt-3 text-[14px]" style={{ color: 'var(--text-muted)' }}>
                  {userAccount?.email || 'Cloud workspace'}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {onUpdateProfilePhoto && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => avatarInputRef.current?.click()}
                      className="jv-press jv-focus inline-flex h-9 items-center gap-1.5 rounded-full border-0 px-4 text-[13px] font-semibold disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {avatarBusy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                      <span>{userAccount?.photoURL ? 'Change photo' : 'Upload photo'}</span>
                    </button>
                  )}
                  {onUpdateProfilePhoto && userAccount?.photoURL && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => void handleRemoveAvatar()}
                      className="jv-press jv-focus inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold disabled:opacity-60"
                      style={{
                        borderColor: 'var(--status-danger-border)',
                        backgroundColor: 'transparent',
                        color: 'var(--status-danger)',
                      }}
                    >
                      <Trash2 size={13} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                {avatarError && (
                  <p className="mt-2 mb-0 text-[12.5px] font-medium" style={{ color: 'var(--status-danger)' }}>
                    {avatarError}
                  </p>
                )}
              </div>

              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="flex items-center justify-between gap-4 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>
                    Full name
                  </span>
                  <span className="truncate text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    {mobileDisplayName}
                  </span>
                </div>
                <label className="flex items-center justify-between gap-4 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="shrink-0 text-[15px]" style={{ color: 'var(--text-muted)' }}>
                    Nickname
                  </span>
                  <input
                    aria-label="Nickname"
                    value={draft.general.addressMeAs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        general: { ...draft.general, addressMeAs: e.target.value },
                      })
                    }
                    placeholder="How we greet you"
                    className="min-w-0 flex-1 border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </label>
              </div>
              <p className="px-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {assistantSummaryNames} calls you by your nickname. Tap the check mark above to save.
              </p>

              {userAccount && userAccount.interests.length > 0 && (
                <div
                  className="rounded-[22px] border p-4"
                  style={{
                    backgroundColor: mobileCardBg,
                    borderColor: mobileBorder,
                    boxShadow: iosCardShadow,
                  }}
                >
                  <div
                    className="mb-2.5 text-[12px] font-semibold tracking-[0.03em] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Your interests
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {userAccount.interests.map((interest) => (
                      <span
                        key={interest}
                        className="rounded-[10px] border px-3 py-1.5 text-[12.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-main)',
                          color: 'var(--text-primary)',
                          boxShadow: iosChipShadow,
                        }}
                      >
                        {interest}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div
                className="flex items-center justify-between gap-3 rounded-[20px] border px-4 py-3.5"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="min-w-0">
                  <div className="text-[15px] font-medium">Signed in via {userAccount?.providerLabel || 'Firebase'}</div>
                  <div className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                    Cloud synced with Firebase Firestore
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-3 py-1 text-[12.5px] font-semibold"
                  style={{ backgroundColor: 'var(--status-ok-bg)', color: 'var(--status-ok-text)' }}
                >
                  Synced
                </span>
              </div>

              {userAccount?.uid && (
                <div
                  className="flex items-center justify-between gap-3 rounded-[20px] border px-4 py-3.5"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[14.5px] font-medium">Account ID</div>
                    <div className="mt-0.5 truncate font-mono text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      {userAccount.uid}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyAccountUid()}
                    aria-label="Copy account ID"
                    className="jv-hover jv-focus flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-0 bg-transparent"
                    style={{ color: copiedUid ? 'var(--status-ok-text)' : 'var(--text-muted)' }}
                  >
                    {copiedUid ? <Check size={17} /> : <Copy size={17} />}
                  </button>
                </div>
              )}

              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onSignOut();
                  }}
                  className="jv-hover jv-focus flex w-full items-center gap-3 rounded-[20px] border px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder, color: 'var(--text-primary)' }}
                >
                  <LogOut size={18} />
                  <span>Sign out</span>
                </button>
              )}
            </div>
          )}

          {mobileSubpage === 'general' && (
            <div className="space-y-4">
              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="shrink-0 text-[15px]" style={{ color: 'var(--text-muted)' }}>Display name</span>
                  <input
                    aria-label="Address me as"
                    value={draft.general.addressMeAs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        general: { ...draft.general, addressMeAs: e.target.value },
                      })
                    }
                    className="min-w-0 flex-1 border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                </label>
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>App language</span>
                  <select
                    aria-label="Application language"
                    value={draft.general.language}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        general: { ...draft.general, language: e.target.value },
                      })
                    }
                    className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <option>English</option>
                    <option>Urdu</option>
                    <option>Roman Urdu</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>Startup screen</span>
                  <select
                    aria-label="Startup screen"
                    value={draft.general.startupScreen}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        general: {
                          ...draft.general,
                          startupScreen: e.target.value as AppSettings['general']['startupScreen'],
                        },
                      })
                    }
                    className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <option value="home">Chats</option>
                    <option value="projects">Projects</option>
                    <option value="live-voice">Live Voice</option>
                  </select>
                </label>
              </div>

              <div className="space-y-3">
                {[
                  {
                    id: 'notif',
                    icon: Bell,
                    title: 'Notifications',
                    desc: 'Show unobtrusive reminders inside the workspace.',
                    checked: draft.general.notifications,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, general: { ...draft.general, notifications: v } }),
                  },
                  {
                    id: 'briefing',
                    icon: Sparkles,
                    title: 'Daily briefing',
                    desc: 'Prepare a concise start-of-day summary with your tasks.',
                    checked: draft.general.dailyBriefing,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, general: { ...draft.general, dailyBriefing: v } }),
                  },
                  {
                    id: 'sounds',
                    icon: Volume2,
                    title: 'App sound effects',
                    desc: 'Play custom sounds for created tasks, due reminders, and alerts.',
                    checked: draft.general.soundEffectsEnabled !== false,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, general: { ...draft.general, soundEffectsEnabled: v } }),
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3.5 rounded-[20px] border px-4 py-3.5"
                      style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 shrink-0"><Icon size={19} strokeWidth={1.75} /></span>
                        <div className="min-w-0">
                          <div className="text-[15px] font-medium">{item.title}</div>
                          <div className="mt-0.5 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <MobilePillSwitch checked={item.checked} label={item.title} onChange={item.onChange} />
                    </div>
                  );
                })}
              </div>

              <div
                className="space-y-3 rounded-[20px] border p-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="flex items-center justify-between text-[14.5px] font-medium">
                  <span>Alert volume</span>
                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {Math.round((draft.general.soundVolume ?? 0.85) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  aria-label="Alert volume"
                  value={draft.general.soundVolume ?? 0.85}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      general: { ...draft.general, soundVolume: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-[#C2511F]"
                />
              </div>

              <div
                className="space-y-2.5 rounded-[20px] border p-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="text-[15px] font-medium">
                  {pushStatus?.nativeAndroid || isCapacitorNative()
                    ? 'Android background alarms'
                    : 'Background web push'}
                </div>
                <div className="text-[12.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                  {pushFeedback
                    ? pushFeedback
                    : pushStatus?.nativeAndroid
                      ? notifPerm === 'granted'
                        ? pushStatus.exactAlarm === 'denied'
                          ? 'Notifications allowed. Enable "Alarms & reminders" for exact-time lock-screen alerts.'
                          : 'Background task alarms active — works even when app is closed or screen is locked.'
                        : notifPerm === 'denied'
                          ? 'Notification permission denied. Enable in Android App Info → Notifications.'
                          : 'Allow notifications so scheduled task alarms ring in the background.'
                      : pushStatus?.subscribed
                        ? 'Subscribed for lock-screen and closed-tab Web Push reminders.'
                        : notifPerm === 'granted'
                          ? pushStatus?.serverConfigured
                            ? 'Browser alerts allowed. Enable push subscription for closed tabs.'
                            : 'Service worker alerts active for open tabs & backgrounded windows.'
                          : notifPerm === 'denied'
                            ? 'Blocked in browser settings. In-app reminder banners still work.'
                            : notifPerm === 'unsupported'
                              ? 'This browser uses in-app reminder banners only.'
                              : 'Allow background notifications with Done & +5m quick actions.'}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={pushBusy || (!pushStatus?.nativeAndroid && notifPerm === 'unsupported')}
                    onClick={async () => {
                      setPushBusy(true);
                      setPushFeedback(null);
                      try {
                        if (notifPerm === 'granted' && pushStatus?.subscribed) {
                          const res = await sendTestBackgroundNotification();
                          setPushFeedback(res.message);
                        } else {
                          const res = await subscribeToBackgroundPush();
                          setPushFeedback(res.message);
                          const next = await getBackgroundPushStatus();
                          setPushStatus(next);
                          setNotifPerm(next.permission);
                        }
                      } finally {
                        setPushBusy(false);
                      }
                    }}
                    className="jv-focus h-9 rounded-full border-0 px-4 text-[13px] font-semibold disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: pushStatus?.subscribed || notifPerm === 'granted' ? '#2E8B57' : 'var(--text-primary)',
                    }}
                  >
                    {pushBusy
                      ? 'Working…'
                      : pushStatus?.nativeAndroid
                        ? notifPerm === 'granted'
                          ? 'Test alarm (2s)'
                          : notifPerm === 'denied'
                            ? 'Enable in Android'
                            : 'Enable alarms'
                        : pushStatus?.subscribed
                          ? 'Test push'
                          : notifPerm === 'granted'
                            ? pushStatus?.serverConfigured
                              ? 'Enable push'
                              : 'Alerts active'
                            : notifPerm === 'denied'
                              ? 'Blocked'
                              : notifPerm === 'unsupported'
                                ? 'In-app only'
                                : 'Enable push'}
                  </button>
                  {pushStatus?.nativeAndroid && pushStatus.exactAlarm === 'denied' && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={async () => {
                        setPushBusy(true);
                        try {
                          await requestNativeExactAlarmPermission();
                          const next = await getBackgroundPushStatus();
                          setPushStatus(next);
                          setNotifPerm(next.permission);
                        } finally {
                          setPushBusy(false);
                        }
                      }}
                      className="jv-focus h-9 rounded-full border px-4 text-[13px] font-semibold disabled:opacity-60"
                      style={{
                        borderColor: mobileBorder,
                        backgroundColor: 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Allow exact alarms
                    </button>
                  )}
                  {notifPerm === 'granted' && !pushStatus?.subscribed && !pushStatus?.nativeAndroid && (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={async () => {
                        setPushBusy(true);
                        try {
                          const res = await sendTestBackgroundNotification();
                          setPushFeedback(res.message);
                        } finally {
                          setPushBusy(false);
                        }
                      }}
                      className="jv-focus h-9 rounded-full border px-4 text-[13px] font-semibold disabled:opacity-60"
                      style={{
                        borderColor: mobileBorder,
                        backgroundColor: 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Test alert
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="px-1 text-[13px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Custom notification sounds
                </div>
                {renderSoundRows()}
              </div>
            </div>
          )}

          {mobileSubpage === 'appearance' && (
            <div className="space-y-4">
              <div
                className="rounded-[20px] border p-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="mb-3 text-[15px] font-semibold">Color mode</div>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'light', label: 'Warm cream', previewBg: '#F7ECDF', previewCard: '#FFFFFF', previewDot: '#C2511F' },
                      { id: 'dark', label: 'Dark', previewBg: '#17100B', previewCard: '#241810', previewDot: '#E8742E' },
                      { id: 'system', label: 'System', previewBg: 'linear-gradient(135deg,#F7ECDF 50%,#17100B 50%)', previewCard: '#EBD3BC', previewDot: '#B84267' },
                    ] as Array<{ id: ThemeMode; label: string; previewBg: string; previewCard: string; previewDot: string }>
                  ).map((opt) => {
                    const on = draft.appearance.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, appearance: { ...draft.appearance, theme: opt.id } })
                        }
                        aria-pressed={on}
                        className="jv-focus flex flex-col items-start rounded-xl border p-2 text-left"
                        style={{
                          borderColor: on ? 'var(--accent)' : mobileBorder,
                          backgroundColor: on ? 'var(--bg-active-soft)' : 'var(--bg-input)',
                        }}
                      >
                        <div className="flex h-11 w-full items-end gap-1 rounded-lg p-1.5" style={{ background: opt.previewBg }}>
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: opt.previewDot }} />
                          <span className="h-2 flex-1 rounded-sm" style={{ backgroundColor: opt.previewCard }} />
                        </div>
                        <span className="mt-2 text-[12px] font-semibold">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label
                className="flex items-center justify-between gap-3 rounded-[20px] border px-4 py-3.5"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <span className="text-[15px] font-medium">Layout density</span>
                <select
                  aria-label="Density"
                  value={draft.appearance.density}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      appearance: {
                        ...draft.appearance,
                        density: e.target.value as DensityMode,
                      },
                    })
                  }
                  className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <option value="compact">Compact</option>
                  <option value="comfortable">Comfortable</option>
                </select>
              </label>

              <div
                className="flex items-center justify-between gap-4 rounded-[20px] border px-4 py-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="min-w-0">
                  <div className="text-[15.5px] font-medium">Winter snowfall</div>
                  <div className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    Interactive snowdrift, falling flakes, and seasonal greeting.
                  </div>
                </div>
                <MobilePillSwitch
                  checked={draft.appearance.winterTheme !== false}
                  label="Winter snowfall"
                  onChange={(v) =>
                    setDraft({ ...draft, appearance: { ...draft.appearance, winterTheme: v } })
                  }
                />
              </div>

              <div
                className="flex items-center justify-between gap-4 rounded-[20px] border px-4 py-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="min-w-0">
                  <div className="text-[15.5px] font-medium">Reduce motion</div>
                  <div className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    Calm orb animations, ripples, and page transitions.
                  </div>
                </div>
                <MobilePillSwitch
                  checked={draft.appearance.reduceMotion}
                  label="Reduce motion"
                  onChange={(v) =>
                    setDraft({ ...draft, appearance: { ...draft.appearance, reduceMotion: v } })
                  }
                />
              </div>
            </div>
          )}

          {mobileSubpage === 'assistant' && (
            <div className="space-y-4">
              <div
                className="rounded-[20px] border p-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="mb-2.5 text-[15px] font-semibold">Assistant access</div>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  {(
                    [
                      { id: 'both', label: 'Both' },
                      { id: 'jarvis-only', label: `Only ${jarvisLabel}` },
                      { id: 'hania-only', label: `Only ${haniaLabel}` },
                    ] as Array<{ id: AssistantAccessMode; label: string }>
                  ).map((opt) => {
                    const on = draft.ai.assistantAccess === opt.id;
                    const activeColor = opt.id === 'hania-only' ? 'var(--hania-accent)' : 'var(--accent)';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            ai: {
                              ...draft.ai,
                              assistantAccess: opt.id,
                              defaultAssistant:
                                opt.id === 'hania-only'
                                  ? 'hania'
                                  : opt.id === 'jarvis-only'
                                    ? 'jarvis'
                                    : draft.ai.defaultAssistant,
                            },
                          })
                        }
                        className="h-9 truncate rounded-lg border-0 px-2 text-[12.5px] font-semibold"
                        style={{
                          backgroundColor: on ? activeColor : 'transparent',
                          color: on ? '#FFFFFF' : 'var(--text-secondary)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                {isAssistantEnabled('jarvis', accessMode) && (
                  <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                    <span className="shrink-0 text-[15px]" style={{ color: 'var(--text-muted)' }}>Primary name</span>
                    <input
                      aria-label="Primary assistant name"
                      maxLength={24}
                      placeholder="JARVIS"
                      value={draft.ai.jarvisName}
                      onChange={(e) =>
                        setDraft({ ...draft, ai: { ...draft.ai, jarvisName: e.target.value } })
                      }
                      onBlur={(e) => {
                        if (!e.target.value.trim()) {
                          setDraft({ ...draft, ai: { ...draft.ai, jarvisName: 'JARVIS' } });
                        }
                      }}
                      className="min-w-0 flex-1 border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </label>
                )}
                {isAssistantEnabled('hania', accessMode) && (
                  <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                    <span className="shrink-0 text-[15px]" style={{ color: 'var(--text-muted)' }}>
                      {bothAssistantsActive ? 'Secondary name' : 'Assistant name'}
                    </span>
                    <input
                      aria-label="Secondary assistant name"
                      maxLength={24}
                      placeholder="HANIA"
                      value={draft.ai.haniaName}
                      onChange={(e) =>
                        setDraft({ ...draft, ai: { ...draft.ai, haniaName: e.target.value } })
                      }
                      onBlur={(e) => {
                        if (!e.target.value.trim()) {
                          setDraft({ ...draft, ai: { ...draft.ai, haniaName: 'HANIA' } });
                        }
                      }}
                      className="min-w-0 flex-1 border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  </label>
                )}
                {bothAssistantsActive && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderColor: mobileBorder }}>
                    <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>Default assistant</span>
                    <div className="inline-flex rounded-lg p-0.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                      {(['jarvis', 'hania'] as AssistantId[]).map((id) => {
                        const on = draft.ai.defaultAssistant === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setDraft({ ...draft, ai: { ...draft.ai, defaultAssistant: id } })}
                            className="h-8 rounded-md border-0 px-3 text-[12.5px] font-semibold"
                            style={{
                              backgroundColor: on
                                ? id === 'hania'
                                  ? 'var(--hania-accent)'
                                  : 'var(--accent)'
                                : 'transparent',
                              color: on ? '#FFFFFF' : 'var(--text-secondary)',
                            }}
                          >
                            {id === 'jarvis' ? jarvisLabel : haniaLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>Response style</span>
                  <select
                    aria-label="Response style"
                    value={draft.ai.responseStyle}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ai: { ...draft.ai, responseStyle: e.target.value as ResponseStyle },
                      })
                    }
                    className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <option value="direct">Direct and practical</option>
                    <option value="detailed">Detailed</option>
                    <option value="friendly">Friendly</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px]" style={{ color: 'var(--text-muted)' }}>Reply language</span>
                  <select
                    aria-label="Reply language"
                    value={draft.ai.replyLanguage}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ai: { ...draft.ai, replyLanguage: e.target.value },
                      })
                    }
                    className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    <option>Match my language</option>
                    <option>English</option>
                    <option>Urdu</option>
                    <option>Roman Urdu</option>
                  </select>
                </label>
              </div>

              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                {[
                  {
                    id: 'web',
                    title: 'Live web search',
                    desc: 'Ground answers with real-time web results.',
                    checked: draft.ai.webSearchEnabled,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, ai: { ...draft.ai, webSearchEnabled: v } }),
                  },
                  {
                    id: 'code',
                    title: 'Code formatting',
                    desc: 'Structured syntax-highlighted code blocks in replies.',
                    checked: draft.ai.codeRunnerEnabled,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, ai: { ...draft.ai, codeRunnerEnabled: v } }),
                  },
                  {
                    id: 'steps',
                    title: 'Show IDE agent steps',
                    desc: 'Display step-by-step context notes during coding requests.',
                    checked: draft.ai.showAgentActivity,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, ai: { ...draft.ai, showAgentActivity: v } }),
                  },
                  {
                    id: 'confirm',
                    title: 'Confirm destructive actions',
                    desc: 'Ask before clearing chats, memory, or deleting projects.',
                    checked: draft.ai.askBeforeRiskyActions,
                    onChange: (v: boolean) =>
                      setDraft({ ...draft, ai: { ...draft.ai, askBeforeRiskyActions: v } }),
                  },
                ].map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3.5 px-4 py-3.5"
                    style={{ borderColor: mobileBorder }}
                  >
                    <div className="min-w-0">
                      <div className="text-[15px] font-medium">{item.title}</div>
                      <div className="mt-0.5 text-[12.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {item.desc}
                      </div>
                    </div>
                    <MobilePillSwitch checked={item.checked} label={item.title} onChange={item.onChange} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {mobileSubpage === 'voice' && (
            <div className="space-y-4">
              {isAssistantEnabled('jarvis', accessMode) && (
                <div
                  className="space-y-2.5 rounded-[20px] border p-4"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                >
                  <div>
                    <div className="text-[15px] font-semibold">{jarvisLabel} voice</div>
                    <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      Voice profile for {jarvisLabel} replies and live calls.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`${jarvisLabel} voice`}
                      value={draft.voice.jarvisVoice}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voice: { ...draft.voice, jarvisVoice: e.target.value },
                        })
                      }
                      className="jv-focus h-10 min-w-0 flex-1 rounded-xl border px-3 text-[14px] font-medium outline-none"
                      style={inputStyle}
                    >
                      {MALE_VOICES.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={testingVoice !== null}
                      onClick={() => void testVoiceSample('jarvis')}
                      className="jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold disabled:opacity-60"
                      style={inputStyle}
                    >
                      <Volume2 size={15} /> {testingVoice === 'jarvis' ? 'Playing' : 'Preview'}
                    </button>
                  </div>
                </div>
              )}

              {isAssistantEnabled('hania', accessMode) && (
                <div
                  className="space-y-2.5 rounded-[20px] border p-4"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                >
                  <div>
                    <div className="text-[15px] font-semibold">{haniaLabel} voice</div>
                    <div className="text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      Warm voice profile for {haniaLabel}.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`${haniaLabel} voice`}
                      value={draft.voice.haniaVoice}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voice: { ...draft.voice, haniaVoice: e.target.value },
                        })
                      }
                      className="jv-focus h-10 min-w-0 flex-1 rounded-xl border px-3 text-[14px] font-medium outline-none"
                      style={inputStyle}
                    >
                      {FEMALE_VOICES.map((v) => (
                        <option key={v} value={v}>{v}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={testingVoice !== null}
                      onClick={() => void testVoiceSample('hania')}
                      className="jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold disabled:opacity-60"
                      style={inputStyle}
                    >
                      <Volume2 size={15} /> {testingVoice === 'hania' ? 'Playing' : 'Preview'}
                    </button>
                  </div>
                </div>
              )}

              <div
                className="space-y-4 rounded-[20px] border p-4"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[14.5px] font-medium">
                    <span>Speech speed</span>
                    <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {draft.voice.speechSpeed.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.5}
                    step={0.05}
                    aria-label="Speech speed"
                    value={draft.voice.speechSpeed}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, speechSpeed: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#C2511F]"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[14.5px] font-medium">
                    <span>Voice volume</span>
                    <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {Math.round(draft.voice.volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label="Voice volume"
                    value={draft.voice.volume}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, volume: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#C2511F]"
                  />
                </div>
              </div>

              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div
                  className="flex items-start justify-between gap-4 px-4 py-4"
                  style={{ borderColor: mobileBorder }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[15.5px] font-medium">Auto-read replies</div>
                    <p className="mt-0.5 mb-0 text-[13px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                      Automatically speak new chat replies aloud.
                    </p>
                  </div>
                  <MobilePillSwitch
                    checked={draft.voice.voiceOutputEnabled}
                    label="Auto-read replies"
                    onChange={(v) =>
                      setDraft({ ...draft, voice: { ...draft.voice, voiceOutputEnabled: v } })
                    }
                  />
                </div>
                <label className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <span className="text-[15px] font-medium">Listening language</span>
                  <select
                    aria-label="Listening language"
                    value={draft.voice.listeningLanguage}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        voice: { ...draft.voice, listeningLanguage: e.target.value },
                      })
                    }
                    className="border-0 bg-transparent text-right text-[15px] font-medium outline-none"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <option>Auto-detect</option>
                    <option>English</option>
                    <option>Urdu</option>
                    <option>Roman Urdu</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {mobileSubpage === 'memory' && (
            <div className="space-y-4">
              <div
                className="divide-y overflow-hidden rounded-[22px] border"
                style={{
                  backgroundColor: mobileCardBg,
                  borderColor: mobileBorder,
                  boxShadow: iosCardShadow,
                }}
              >
                <div className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold">Remember across chats</div>
                    <div className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      {memories.length} saved memories
                    </div>
                  </div>
                  <MobilePillSwitch
                    checked={draft.ai.memoryEnabled}
                    label="Remember across chats"
                    onChange={(v) => setDraft({ ...draft, ai: { ...draft.ai, memoryEnabled: v } })}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3.5" style={{ borderColor: mobileBorder }}>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold">Use memory in replies</div>
                    <div className="mt-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      Include scoped memory in every conversation.
                    </div>
                  </div>
                  <MobilePillSwitch
                    checked={draft.ai.useMemoryInReplies}
                    label="Use memory in replies"
                    onChange={(v) =>
                      setDraft({ ...draft, ai: { ...draft.ai, useMemoryInReplies: v } })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between px-1.5 pt-1">
                <span
                  className="text-[12px] font-semibold tracking-[0.03em] uppercase"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Saved facts &amp; notes
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddMemForm((v) => !v)}
                  className="jv-press jv-focus inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold"
                  style={{
                    backgroundColor: showAddMemForm ? 'var(--bg-subtle)' : mobileCardBg,
                    borderColor: mobileBorder,
                    color: 'var(--text-primary)',
                    boxShadow: iosChipShadow,
                  }}
                >
                  {showAddMemForm ? <X size={13} /> : <Plus size={13} />}
                  <span>{showAddMemForm ? 'Close' : 'Add'}</span>
                </button>
              </div>

              {showAddMemForm && (
                <form
                  className="space-y-2.5 rounded-[20px] border p-4"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = newMemText.trim();
                    if (!clean) return;
                    if (!isSafeDurableMemory(clean)) {
                      setMemCommandStatus({
                        ok: false,
                        message: 'Sensitive data (passwords, CNIC, cards, bank details) cannot be saved.',
                      });
                      return;
                    }
                    onAddMemory(clean, newMemCat, {
                      title: newMemTitle.trim() || undefined,
                      scope: newMemScope,
                      ownerPersona: newMemScope === 'personal' ? newMemPersona : undefined,
                      section: newMemSection,
                    });
                    setNewMemTitle('');
                    setNewMemText('');
                    setShowAddMemForm(false);
                    setMemCommandStatus({ ok: true, message: 'Memory saved.' });
                  }}
                >
                  <input
                    aria-label="Memory title"
                    maxLength={60}
                    value={newMemTitle}
                    onChange={(e) => setNewMemTitle(e.target.value)}
                    placeholder="Title (e.g. Profile, React App)"
                    className="jv-focus h-10 w-full rounded-xl border px-3 text-[13.5px] outline-none"
                    style={inputStyle}
                  />
                  <select
                    aria-label="Memory scope"
                    value={newMemScope === 'personal' ? `personal:${newMemPersona}` : 'shared'}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'shared') setNewMemScope('shared');
                      else if (v === 'personal:jarvis') {
                        setNewMemScope('personal');
                        setNewMemPersona('jarvis');
                      } else {
                        setNewMemScope('personal');
                        setNewMemPersona('hania');
                      }
                    }}
                    className="jv-focus h-10 w-full rounded-xl border px-3 text-[13.5px] outline-none"
                    style={inputStyle}
                  >
                    <option value="shared">Shared ({jarvisLabel} &amp; {haniaLabel})</option>
                    <option value="personal:jarvis">{jarvisLabel} personal</option>
                    <option value="personal:hania">{haniaLabel} personal</option>
                  </select>
                  <input
                    aria-label="New memory"
                    maxLength={320}
                    value={newMemText}
                    onChange={(e) => setNewMemText(e.target.value)}
                    placeholder="What should be remembered across chats?"
                    className="jv-focus h-10 w-full rounded-xl border px-3 text-[13.5px] outline-none"
                    style={inputStyle}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Memory section"
                      value={newMemSection}
                      onChange={(e) => setNewMemSection(e.target.value as MemorySection)}
                      className="jv-focus h-9 rounded-xl border px-2.5 text-[13px] outline-none"
                      style={inputStyle}
                    >
                      <option value="you">You</option>
                      <option value="area">Areas</option>
                    </select>
                    <select
                      aria-label="Memory category"
                      value={newMemCat}
                      onChange={(e) => setNewMemCat(e.target.value as MemoryItem['category'])}
                      className="jv-focus h-9 rounded-xl border px-2.5 text-[13px] outline-none"
                      style={inputStyle}
                    >
                      <option value="fact">Fact</option>
                      <option value="preference">Preference</option>
                      <option value="project">Project</option>
                      <option value="workflow">Workflow</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="jv-focus h-10 w-full rounded-xl border-0 text-[13.5px] font-semibold text-white"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Save memory
                  </button>
                </form>
              )}

              {onRunMemoryCommand && (
                <div className="space-y-1.5">
                  {memCommandStatus && (
                    <div
                      className="px-2 text-[12.5px] font-medium"
                      style={{
                        color: memCommandStatus.ok ? 'var(--status-ok-text)' : 'var(--status-danger)',
                      }}
                    >
                      {memCommandStatus.message}
                    </div>
                  )}
                  <form
                    onSubmit={handleSubmitMemoryCommand}
                    className="flex h-12 items-center gap-2 rounded-full border pr-1.5 pl-4"
                    style={{
                      backgroundColor: mobileCardBg,
                      borderColor: mobileBorder,
                      boxShadow: iosCardShadow,
                    }}
                  >
                    <input
                      aria-label="Tell assistant what to change in memory"
                      value={memCommand}
                      onChange={(e) => setMemCommand(e.target.value)}
                      disabled={memCommandBusy}
                      placeholder={`Tell ${bothAssistantsActive ? jarvisLabel : activeOnlyLabel} what to change`}
                      className="min-w-0 flex-1 border-0 bg-transparent text-[13.5px] outline-none"
                      style={{ color: 'var(--text-primary)' }}
                    />
                    <button
                      type="submit"
                      disabled={!memCommand.trim() || memCommandBusy}
                      aria-label="Apply memory change"
                      className="jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 disabled:opacity-45"
                      style={{
                        backgroundColor: memCommand.trim() ? 'var(--text-primary)' : 'var(--bg-active)',
                        color: memCommand.trim() ? 'var(--bg-editor)' : 'var(--text-muted)',
                      }}
                    >
                      {memCommandBusy ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <ArrowUp size={15} strokeWidth={2.2} />
                      )}
                    </button>
                  </form>
                </div>
              )}

              {sharedYouMemories.length > 0 && renderMobileMemorySection('You', sharedYouMemories)}
              {sharedAreaMemories.length > 0 && renderMobileMemorySection('Areas', sharedAreaMemories)}
              {jarvisPersonalMemories.length > 0 &&
                renderMobileMemorySection(`${jarvisLabel} personal`, jarvisPersonalMemories)}
              {haniaPersonalMemories.length > 0 &&
                renderMobileMemorySection(`${haniaLabel} personal`, haniaPersonalMemories)}

              {normalizedMemories.length === 0 && (
                <div
                  className="rounded-[20px] border px-4 py-8 text-center text-[13.5px]"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder, color: 'var(--text-faint)' }}
                >
                  Nothing saved yet. Add a note above or mention facts in chat.
                </div>
              )}

              <div
                className="divide-y overflow-hidden rounded-[22px] border"
                style={{
                  backgroundColor: mobileCardBg,
                  borderColor: mobileBorder,
                  boxShadow: iosCardShadow,
                }}
              >
                <button
                  type="button"
                  onClick={() => setConfirmKind('history')}
                  className="jv-hover flex w-full items-center justify-between border-0 bg-transparent px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ borderColor: mobileBorder, color: 'var(--text-primary)' }}
                >
                  <span>Clear all conversation history</span>
                  <Trash2 size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmKind('memories')}
                  className="jv-hover flex w-full items-center justify-between border-0 bg-transparent px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ color: 'var(--status-danger)' }}
                >
                  <span>Clear all saved memories</span>
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          )}

          {mobileSubpage === 'shortcuts' && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 px-1 text-[13px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Mobile gestures
                </div>
                <div
                  className="divide-y overflow-hidden rounded-[20px] border"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                >
                  {[
                    ['Open sidebar drawer', 'Swipe from left edge'],
                    ['Open right tasks/panel', 'Swipe from right edge'],
                    ['Start a new chat', 'Pull up at bottom of chat'],
                    ['Chat options sheet', 'Long-press any chat row'],
                    ['Skills & actions menu', 'Type / in message box'],
                  ].map(([label, hint]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-3 px-4 py-3.5"
                      style={{ borderColor: mobileBorder }}
                    >
                      <span className="text-[14px] font-medium">{label}</span>
                      <span className="text-right text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                        {hint}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 px-1 text-[13px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Keyboard shortcuts
                </div>
                <div
                  className="divide-y overflow-hidden rounded-[20px] border"
                  style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
                >
                  {[
                    ['Toggle sidebar', 'Ctrl + B'],
                    ['Toggle right panel', 'Ctrl + Alt + B'],
                    ['Command search', 'Ctrl + K'],
                    ['New conversation', 'Ctrl + N'],
                    ['Save active file in IDE', 'Ctrl + S'],
                    ['Send message', 'Enter'],
                    ['New line in composer', 'Shift + Enter'],
                    ['Close Settings', 'Esc'],
                  ].map(([label, keys]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                      style={{ borderColor: mobileBorder }}
                    >
                      <span className="text-[14px] font-medium">{label}</span>
                      <kbd
                        className="rounded-md border px-2 py-0.5 font-mono text-[11.5px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: mobileBorder,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mobileSubpage === 'about' && (
            <div className="space-y-4">
              <div
                className="rounded-[20px] border p-5"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <div className="text-[17px] font-semibold">{assistantSummaryNames}</div>
                <p className="mt-1 mb-4 text-[13.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Dual-AI continuity across chats, shared and personal memory, Live Voice, and Projects IDE — synced with Firebase Firestore.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBrand();
                  }}
                  className="jv-focus flex h-10 items-center gap-2 rounded-full border px-4 text-[13.5px] font-semibold"
                  style={{ borderColor: mobileBorder, backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}
                >
                  <Sparkles size={15} /> Open brand kit
                </button>
              </div>

              <div
                className="divide-y overflow-hidden rounded-[20px] border"
                style={{ backgroundColor: mobileCardBg, borderColor: mobileBorder }}
              >
                <button
                  type="button"
                  onClick={onExportAllData}
                  className="jv-hover flex w-full items-center justify-between border-0 bg-transparent px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ borderColor: mobileBorder, color: 'var(--text-primary)' }}
                >
                  <span>Export backup (JSON)</span>
                  <Download size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="jv-hover flex w-full items-center justify-between border-0 bg-transparent px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ borderColor: mobileBorder, color: 'var(--text-primary)' }}
                >
                  <span>Restore backup (Import JSON)</span>
                  <Upload size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmKind('reset')}
                  className="jv-hover flex w-full items-center justify-between border-0 bg-transparent px-4 py-3.5 text-left text-[15px] font-medium"
                  style={{ color: 'var(--status-danger)' }}
                >
                  <span>Reset all workspace data</span>
                  <Trash2 size={17} />
                </button>
              </div>

              {importStatus && (
                <div className="px-2 text-[13px] font-semibold" style={{ color: 'var(--accent-strong)' }}>
                  {importStatus}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderMobileMainMenu = () => {
    const mobileRows: Array<{
      id: MobileSettingsSubpage;
      label: string;
      icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    }> = filteredCategories.map((cat) => ({
      id: cat.id,
      label:
        cat.id === 'general'
          ? 'General & Sounds'
          : cat.label,
      icon:
        cat.id === 'appearance'
          ? Palette
          : cat.id === 'general'
            ? Bell
            : TAB_ICONS[cat.id],
    }));

    const trimmedQuery = query.trim();
    const overallSettingHits = trimmedQuery ? searchSettingsItems(trimmedQuery) : [];
    const memoryHits = trimmedQuery
      ? normalizedMemories
          .filter(
            (m) =>
              (m.title || '').toLowerCase().includes(trimmedQuery.toLowerCase()) ||
              m.content.toLowerCase().includes(trimmedQuery.toLowerCase()) ||
              m.category.toLowerCase().includes(trimmedQuery.toLowerCase()),
          )
          .slice(0, 6)
      : [];
    const interestHits =
      trimmedQuery && userAccount
        ? userAccount.interests.filter((i) => i.toLowerCase().includes(trimmedQuery.toLowerCase()))
        : [];
    const totalMobileHits = overallSettingHits.length + memoryHits.length + interestHits.length;

    const categoryBadgeTint: Record<MobileSettingsSubpage, { bg: string; color: string }> = {
      account: { bg: 'rgba(194,81,31,0.12)', color: 'var(--accent)' },
      general: { bg: 'rgba(194,81,31,0.12)', color: 'var(--accent)' },
      appearance: { bg: 'rgba(138,90,10,0.12)', color: 'var(--status-warn)' },
      assistant: { bg: 'rgba(184,66,103,0.12)', color: 'var(--hania-accent)' },
      voice: { bg: 'rgba(43,95,168,0.12)', color: 'var(--syn-fn)' },
      memory: { bg: 'rgba(47,158,107,0.12)', color: 'var(--status-ok-text)' },
      shortcuts: { bg: 'rgba(122,79,163,0.12)', color: 'var(--syn-type)' },
      about: { bg: 'rgba(107,84,68,0.12)', color: 'var(--text-secondary)' },
    };

    return (
      <div
        className="flex h-full w-full flex-col overflow-hidden rounded-t-[28px] md:hidden"
        style={{ backgroundColor: mobileSurfaceBg, color: 'var(--text-primary)' }}
      >
        {/* Subtle iOS Sheet Grabber */}
        <div className="flex shrink-0 justify-center pt-2.5 pb-1">
          <span
            aria-hidden="true"
            className="h-1 w-9 rounded-full opacity-35"
            style={{ backgroundColor: 'var(--text-faint)' }}
          />
        </div>

        {/* Mobile Root Header */}
        <div className="flex shrink-0 items-center justify-between px-4 pt-1 pb-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border-0"
            style={{
              backgroundColor: mobileCardBg,
              color: 'var(--text-primary)',
              boxShadow: iosCardShadow,
            }}
          >
            <X size={19} strokeWidth={1.9} />
          </button>

          <button
            type="button"
            onClick={() => setMobileSubpage('about')}
            aria-label="Data and brand kit"
            className="jv-press jv-focus flex h-10 w-10 items-center justify-center rounded-full border-0"
            style={{
              backgroundColor: mobileCardBg,
              color: 'var(--text-primary)',
              boxShadow: iosCardShadow,
            }}
          >
            <Info size={18} strokeWidth={1.85} />
          </button>
        </div>

        {/* Scrollable Real Mobile Settings Menu */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pt-1 pb-4">
          <h1 className="m-0 px-1 text-[30px] font-bold tracking-[-0.03em]">Settings</h1>

          {trimmedQuery ? (
            <div className="space-y-4">
              {overallSettingHits.length > 0 && (
                <section className="space-y-2">
                  <div
                    className="px-1.5 text-[12px] font-semibold tracking-[0.03em] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Settings
                  </div>
                  <div
                    className="divide-y overflow-hidden rounded-[22px] border"
                    style={{
                      backgroundColor: mobileCardBg,
                      borderColor: mobileBorder,
                      boxShadow: iosCardShadow,
                    }}
                  >
                    {overallSettingHits.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => {
                          setMobileSubpage(hit.target);
                          setQuery('');
                        }}
                        className="jv-hover jv-focus flex w-full items-center gap-3 border-0 bg-transparent px-4 py-3 text-left"
                        style={{ borderColor: mobileBorder }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {hit.title}
                          </div>
                          <div className="mt-0.5 truncate text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                            {hit.sectionLabel} · {hit.description}
                          </div>
                        </div>
                        <ChevronRight size={16} style={{ color: 'var(--text-faint)' }} />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {interestHits.length > 0 && (
                <section className="space-y-2">
                  <div
                    className="px-1.5 text-[12px] font-semibold tracking-[0.03em] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Your Interests
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSubpage('account');
                      setQuery('');
                    }}
                    className="jv-hover jv-focus flex w-full flex-wrap items-center gap-2 rounded-[22px] border p-3.5 text-left"
                    style={{
                      backgroundColor: mobileCardBg,
                      borderColor: mobileBorder,
                      boxShadow: iosCardShadow,
                    }}
                  >
                    {interestHits.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-[10px] border px-2.5 py-1 text-[12.5px] font-medium"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-main)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                    <ChevronRight size={16} className="ml-auto" style={{ color: 'var(--text-faint)' }} />
                  </button>
                </section>
              )}

              {memoryHits.length > 0 && (
                <section className="space-y-2">
                  <div
                    className="px-1.5 text-[12px] font-semibold tracking-[0.03em] uppercase"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Saved Memories
                  </div>
                  <div
                    className="divide-y overflow-hidden rounded-[22px] border"
                    style={{
                      backgroundColor: mobileCardBg,
                      borderColor: mobileBorder,
                      boxShadow: iosCardShadow,
                    }}
                  >
                    {memoryHits.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setMobileSubpage('memory');
                          setQuery('');
                        }}
                        className="jv-hover jv-focus flex w-full items-center gap-3 border-0 bg-transparent px-4 py-3 text-left"
                        style={{ borderColor: mobileBorder }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {m.title || 'Saved memory'}
                          </div>
                          <div className="mt-0.5 line-clamp-1 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                            {m.content}
                          </div>
                        </div>
                        <ChevronRight size={16} style={{ color: 'var(--text-faint)' }} />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {totalMobileHits === 0 && (
                <div
                  className="rounded-[22px] border px-4 py-8 text-center text-[13.5px]"
                  style={{
                    backgroundColor: mobileCardBg,
                    borderColor: mobileBorder,
                    color: 'var(--text-muted)',
                    boxShadow: iosCardShadow,
                  }}
                >
                  No settings or memories match &ldquo;{trimmedQuery}&rdquo;.
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Profile Summary Card */}
              <button
                type="button"
                onClick={() => setMobileSubpage('account')}
                className="jv-hover jv-focus flex w-full items-center gap-3.5 rounded-[22px] border px-4 py-3.5 text-left"
                style={{
                  backgroundColor: mobileCardBg,
                  borderColor: mobileBorder,
                  boxShadow: iosCardShadow,
                }}
              >
                <UserAvatar photoURL={userAccount?.photoURL} name={mobileDisplayName} size={50} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[16.5px] font-bold tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>
                    {mobileDisplayName}
                  </div>
                  <div className="mt-0.5 truncate text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    {userAccount?.email || 'Cloud workspace'} · {userAccount?.providerLabel || 'Synced'}
                  </div>
                </div>
                <ChevronRight size={17} style={{ color: 'var(--text-faint)' }} />
              </button>

              {/* Account Row */}
              <div
                className="overflow-hidden rounded-[22px] border"
                style={{
                  backgroundColor: mobileCardBg,
                  borderColor: mobileBorder,
                  boxShadow: iosCardShadow,
                }}
              >
                <button
                  type="button"
                  onClick={() => setMobileSubpage('account')}
                  className="jv-hover jv-focus flex w-full items-center gap-3.5 border-0 bg-transparent px-4 py-3 text-left text-[15.5px] font-medium"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'rgba(194,81,31,0.12)', color: 'var(--accent)' }}
                  >
                    <User size={17} strokeWidth={2} />
                  </span>
                  <span className="flex-1">Account &amp; Photo</span>
                  <ChevronRight size={16} style={{ color: 'var(--text-faint)' }} />
                </button>
              </div>

              {/* All Real Workspace Categories (100% Desktop Parity) */}
              <div
                className="divide-y overflow-hidden rounded-[22px] border"
                style={{
                  backgroundColor: mobileCardBg,
                  borderColor: mobileBorder,
                  boxShadow: iosCardShadow,
                }}
              >
                {mobileRows.map((row) => {
                  const Icon = row.icon;
                  const badge = categoryBadgeTint[row.id];
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setMobileSubpage(row.id)}
                      className="jv-hover jv-focus flex w-full items-center gap-3.5 border-0 bg-transparent px-4 py-3 text-left text-[15.5px] font-medium"
                      style={{ borderColor: mobileBorder, color: 'var(--text-primary)' }}
                    >
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                        style={{ backgroundColor: badge.bg, color: badge.color }}
                      >
                        <Icon size={17} strokeWidth={2} />
                      </span>
                      <span className="flex-1">{row.label}</span>
                      <ChevronRight size={16} style={{ color: 'var(--text-faint)' }} />
                    </button>
                  );
                })}
              </div>

              {/* Sign Out Card */}
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onSignOut();
                  }}
                  className="jv-hover jv-focus flex w-full items-center gap-3.5 rounded-[22px] border px-4 py-3 text-left text-[15.5px] font-medium"
                  style={{
                    backgroundColor: mobileCardBg,
                    borderColor: mobileBorder,
                    color: 'var(--status-danger)',
                    boxShadow: iosCardShadow,
                  }}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--status-danger-bg)', color: 'var(--status-danger)' }}
                  >
                    <LogOut size={16} strokeWidth={2} />
                  </span>
                  <span>Sign out</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Sticky Unsaved Changes Bar on Mobile Root */}
        {(dirtyCount > 0 || savedNotice) && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5"
            style={{ backgroundColor: 'var(--bg-sidebar)', borderColor: 'var(--border-main)' }}
          >
            {dirtyCount > 0 ? (
              <>
                <span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {dirtyCount === 1 ? '1 unsaved change' : `${dirtyCount} unsaved changes`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleDiscard}
                    className="jv-focus h-9 rounded-full border px-3.5 text-[13px] font-semibold"
                    style={inputStyle}
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="jv-focus h-9 rounded-full border-0 px-4 text-[13px] font-semibold text-white"
                    style={{ backgroundColor: 'var(--accent)', boxShadow: 'var(--shadow-cta)' }}
                  >
                    Save
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--status-ok-text)' }}>
                <Check size={15} strokeWidth={2.5} />
                <span>Changes saved</span>
              </div>
            )}
          </div>
        )}

        {/* Bottom Overall Search Bar (iOS Liquid Glass Pill) */}
        <div
          className="shrink-0 border-t px-4 pt-2.5 pb-[calc(12px+env(safe-area-inset-bottom))]"
          style={{
            borderColor: 'var(--border-soft)',
            backgroundColor: 'color-mix(in srgb, var(--bg-canvas) 82%, transparent)',
            backdropFilter: 'blur(20px) saturate(165%)',
            WebkitBackdropFilter: 'blur(20px) saturate(165%)',
          }}
        >
          <label
            className="flex h-11 items-center gap-2.5 rounded-full border px-4 transition-shadow focus-within:ring-2 focus-within:ring-[var(--accent-ring)]"
            style={{
              backgroundColor: mobileCardBg,
              borderColor: 'var(--border-main)',
              color: 'var(--text-faint)',
              boxShadow: iosCardShadow,
            }}
          >
            <Search size={16} strokeWidth={2} />
            <input
              type="search"
              aria-label="Search all settings"
              placeholder="Search settings, memory, interests..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] outline-none [&::-webkit-search-cancel-button]:hidden"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-0 p-0"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
              >
                <X size={13} strokeWidth={2.2} />
              </button>
            )}
          </label>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 pt-[calc(10px+env(safe-area-inset-top))] backdrop-blur-[6px] md:items-center md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
    >
      {/* Centered Settings Panel (Rounded sheet on mobile like chat canvas) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="fade-up flex h-full w-full flex-col overflow-hidden rounded-t-[28px] border-t md:h-[min(690px,86vh)] md:max-w-[920px] md:flex-row md:rounded-[24px] md:border"
        style={{
          backgroundColor: 'var(--bg-editor)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-menu)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Shared Hidden File Inputs for Avatar Photo & JSON Backup Restore */}
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => void handleAvatarFileChange(e)}
        />
        {renderBackupFileInput()}

        {/* Mobile Settings Root & Drill-Down UI (< 768px) */}
        {mobileSubpage ? renderMobileSubpage() : renderMobileMainMenu()}

        {/* Desktop Left Category Rail (>= 768px) */}
        <aside
          aria-label="Settings categories"
          className="hidden shrink-0 flex-col border-b md:flex md:w-[224px] md:border-r md:border-b-0"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-main)',
          }}
        >
          <div className="flex items-center justify-between px-4 pt-3.5 pb-2 md:px-5 md:pt-5 md:pb-3">
            <h2 className="m-0 text-[18px] font-bold tracking-[-0.02em]">Settings</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="jv-hover jv-focus flex h-9 w-9 items-center justify-center rounded-lg border-0 bg-transparent md:hidden"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={19} />
            </button>
          </div>

          <div className="px-4 pb-2.5 md:px-3.5">
            <label
              className="flex h-9 items-center gap-2 rounded-xl border px-3 transition-shadow focus-within:ring-2 focus-within:ring-[var(--accent-ring)]"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-main)',
                color: 'var(--text-faint)',
                boxShadow: 'inset 0 1px 2px rgba(42,31,23,0.04)',
              }}
            >
              <Search size={14} />
              <input
                aria-label="Search settings"
                placeholder="Search settings"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="border-0 bg-transparent p-0"
                  style={{ color: 'var(--text-faint)' }}
                >
                  <X size={13} />
                </button>
              )}
            </label>
          </div>

          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex gap-1 overflow-x-auto px-3 pb-2.5 md:flex-1 md:flex-col md:overflow-y-auto md:px-2.5 md:pb-4"
          >
            {filteredCategories.map((item) => {
              const Icon = TAB_ICONS[item.id];
              const on = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(item.id)}
                  className={`jv-hover jv-focus flex h-10 shrink-0 items-center gap-2.5 rounded-xl border px-3 text-left text-[13.5px] whitespace-nowrap transition-all md:h-9 md:w-full ${
                    on ? 'font-semibold' : 'font-medium'
                  }`}
                  style={{
                    backgroundColor: on ? 'var(--bg-card-solid)' : 'transparent',
                    borderColor: on ? 'var(--border-main)' : 'transparent',
                    color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                    boxShadow: on ? iosCardShadow : 'none',
                  }}
                >
                  <Icon size={16} strokeWidth={on ? 2.2 : 1.8} />
                  <span>{item.label}</span>
                </button>
              );
            })}
            {filteredCategories.length === 0 && (
              <div className="px-3 py-4 text-[12.5px]" style={{ color: 'var(--text-faint)' }}>
                No matching sections
              </div>
            )}
          </div>
        </aside>

        {/* Desktop Right Content Area (>= 768px) */}
        <div className="hidden min-h-0 flex-1 flex-col overflow-hidden md:flex">
          {/* Desktop Close Header inside content pane */}
          <div className="hidden shrink-0 items-center justify-end px-5 pt-4 pb-0 md:flex">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              title="Close (Esc)"
              className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={18} />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-9 md:pt-1 md:pb-6">
            <div className={`mx-auto max-w-[600px] ${tab === 'memory' ? 'flex min-h-full flex-col' : ''}`}>
              {!activeCategoryMeta && query && (
                <div className="py-12 text-center text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                  Try searching for theme, voice, memory, or backup.
                </div>
              )}

              {tab === 'general' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">General</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    Your cloud account, profile, language, and daily workflow preferences.
                  </p>

                  {userAccount && (
                    <div
                      className="mb-6 rounded-2xl border p-5"
                      style={{
                        backgroundColor: 'var(--bg-card-solid)',
                        borderColor: 'var(--border-main)',
                        boxShadow: iosCardShadow,
                      }}
                    >
                      {/* Top Identity Row */}
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-4">
                          <UserAvatar
                            photoURL={userAccount.photoURL}
                            name={userAccount.displayName || draft.general.addressMeAs || userAccount.email}
                            size={58}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[16px] font-bold tracking-[-0.015em]" style={{ color: 'var(--text-primary)' }}>
                              {userAccount.displayName || draft.general.addressMeAs || userAccount.email}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                              <span className="truncate">{userAccount.email}</span>
                              <span aria-hidden="true">·</span>
                              <span>{userAccount.providerLabel}</span>
                            </div>
                          </div>
                        </div>
                        <span
                          className="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--status-ok-bg)',
                            color: 'var(--status-ok-text)',
                          }}
                        >
                          Cloud synced
                        </span>
                      </div>

                      {/* Separate User Interest Tags */}
                      {userAccount.interests.length > 0 && (
                        <div
                          className="mt-4 border-t pt-3.5"
                          style={{ borderColor: 'var(--border-soft)' }}
                        >
                          <div
                            className="mb-2 text-[11.5px] font-semibold tracking-[0.04em] uppercase"
                            style={{ color: 'var(--text-faint)' }}
                          >
                            Interests
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {userAccount.interests.map((interest) => (
                              <span
                                key={interest}
                                className="rounded-lg border px-2.5 py-1 text-[12px] font-medium"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-main)',
                                  color: 'var(--text-secondary)',
                                  boxShadow: iosChipShadow,
                                }}
                              >
                                {interest}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Clean Horizontal Actions Bar */}
                      <div
                        className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3.5"
                        style={{ borderColor: 'var(--border-soft)' }}
                      >
                        {onUpdateProfilePhoto && (
                          <button
                            type="button"
                            disabled={avatarBusy}
                            onClick={() => avatarInputRef.current?.click()}
                            className="jv-hover jv-focus inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-[12.5px] font-semibold whitespace-nowrap disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--bg-input)',
                              borderColor: 'var(--border-input)',
                              color: 'var(--text-primary)',
                              boxShadow: iosChipShadow,
                            }}
                          >
                            {avatarBusy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                            <span>{userAccount.photoURL ? 'Change photo' : 'Upload photo'}</span>
                          </button>
                        )}
                        {onUpdateProfilePhoto && userAccount.photoURL && (
                          <button
                            type="button"
                            disabled={avatarBusy}
                            onClick={() => void handleRemoveAvatar()}
                            className="jv-hover jv-focus inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold whitespace-nowrap disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--status-danger-bg)',
                              borderColor: 'var(--status-danger-border)',
                              color: 'var(--status-danger)',
                            }}
                          >
                            <Trash2 size={13} />
                            <span>Remove</span>
                          </button>
                        )}
                        {onSignOut && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              void onSignOut();
                            }}
                            className="jv-hover jv-focus ml-auto inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-[12.5px] font-semibold whitespace-nowrap"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-main)',
                              color: 'var(--text-primary)',
                              boxShadow: iosChipShadow,
                            }}
                          >
                            <LogOut size={14} />
                            <span>Sign out</span>
                          </button>
                        )}
                      </div>
                      {avatarError && (
                        <div className="mt-2.5 text-[12px] font-medium" style={{ color: 'var(--status-danger)' }}>
                          {avatarError}
                        </div>
                      )}
                    </div>
                  )}

                  <FieldRow
                    label="Your display name"
                    desc={`The name ${assistantSummaryNames} ${bothAssistantsActive ? 'use' : 'uses'} to greet you.`}
                  >
                    <input
                      aria-label="Address me as"
                      value={draft.general.addressMeAs}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          general: { ...draft.general, addressMeAs: e.target.value },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                      style={inputStyle}
                    />
                  </FieldRow>

                  <FieldRow label="Application language" desc="Interface language preference.">
                    <select
                      aria-label="Application language"
                      value={draft.general.language}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          general: { ...draft.general, language: e.target.value },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                      style={inputStyle}
                    >
                      <option>English</option>
                      <option>Urdu</option>
                      <option>Roman Urdu</option>
                    </select>
                  </FieldRow>

                  <FieldRow
                    label="Startup screen"
                    desc="Which workspace opens first when the app loads."
                  >
                    <select
                      aria-label="Startup screen"
                      value={draft.general.startupScreen}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          general: {
                            ...draft.general,
                            startupScreen: e.target.value as AppSettings['general']['startupScreen'],
                          },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                      style={inputStyle}
                    >
                      <option value="home">Chats</option>
                      <option value="projects">Projects</option>
                      <option value="live-voice">Live Voice</option>
                    </select>
                  </FieldRow>

                  <ToggleRow
                    label="Notifications"
                    desc="Show unobtrusive reminders inside the workspace."
                    checked={draft.general.notifications}
                    onChange={(v) =>
                      setDraft({ ...draft, general: { ...draft.general, notifications: v } })
                    }
                  />
                  <ToggleRow
                    label="Daily briefing"
                    desc="Prepare a concise start-of-day summary with your tasks."
                    checked={draft.general.dailyBriefing}
                    onChange={(v) =>
                      setDraft({ ...draft, general: { ...draft.general, dailyBriefing: v } })
                    }
                  />

                  <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--border-soft)' }}>
                    <h2 className="m-0 text-[15px] font-semibold">Sounds &amp; reminders</h2>
                    <p className="mt-0.5 mb-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      Custom ringtones and alerts for tasks, reminders, and errors.
                    </p>

                    <ToggleRow
                      label="App sound effects"
                      desc="Play your uploaded sounds for created tasks, due reminders, and errors."
                      checked={draft.general.soundEffectsEnabled !== false}
                      onChange={(v) =>
                        setDraft({
                          ...draft,
                          general: { ...draft.general, soundEffectsEnabled: v },
                        })
                      }
                    />

                    <FieldRow
                      label="Alert volume"
                      desc={`${Math.round((draft.general.soundVolume ?? 0.85) * 100)}% volume for task ringtones and UI sounds.`}
                    >
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        aria-label="Alert volume"
                        value={draft.general.soundVolume ?? 0.85}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            general: {
                              ...draft.general,
                              soundVolume: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-[#C2511F] sm:w-[190px]"
                      />
                    </FieldRow>

                    <FieldRow
                      label={
                        pushStatus?.nativeAndroid || isCapacitorNative()
                          ? 'Android background alarms'
                          : 'Background push alerts'
                      }
                      desc={
                        pushFeedback
                          ? pushFeedback
                          : pushStatus?.nativeAndroid
                            ? notifPerm === 'granted'
                              ? pushStatus.exactAlarm === 'denied'
                                ? 'Notifications allowed. Enable "Alarms & reminders" for exact-time lock-screen alerts.'
                                : 'Background task alarms active — works even when app is closed or screen is locked.'
                              : notifPerm === 'denied'
                                ? 'Notification permission denied. Enable in Android App Info → Notifications.'
                                : 'Allow notifications so scheduled task alarms ring in the background.'
                            : pushStatus?.subscribed
                              ? 'Subscribed for lock-screen and closed-tab Web Push reminders.'
                              : notifPerm === 'granted'
                                ? pushStatus?.serverConfigured
                                  ? 'Browser alerts allowed. Enable push subscription for closed tabs.'
                                  : 'Service worker alerts active for open tabs & backgrounded windows.'
                                : notifPerm === 'denied'
                                  ? 'Blocked in browser settings. In-app reminder banners still work.'
                                  : notifPerm === 'unsupported'
                                    ? 'This browser uses in-app reminder banners only.'
                                    : 'Allow background notifications with Done & +5m quick actions.'
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pushBusy || (!pushStatus?.nativeAndroid && notifPerm === 'unsupported')}
                          onClick={async () => {
                            setPushBusy(true);
                            setPushFeedback(null);
                            try {
                              if (notifPerm === 'granted' && pushStatus?.subscribed) {
                                const res = await sendTestBackgroundNotification();
                                setPushFeedback(res.message);
                              } else {
                                const res = await subscribeToBackgroundPush();
                                setPushFeedback(res.message);
                                const next = await getBackgroundPushStatus();
                                setPushStatus(next);
                                setNotifPerm(next.permission);
                              }
                            } finally {
                              setPushBusy(false);
                            }
                          }}
                          className="jv-focus h-9 rounded-lg border px-3 text-[12.5px] font-semibold disabled:opacity-60"
                          style={{
                            borderColor: 'var(--border-card)',
                            backgroundColor: 'var(--bg-card-solid)',
                            color:
                              pushStatus?.subscribed || notifPerm === 'granted'
                                ? '#2E8B57'
                                : 'var(--text-primary)',
                          }}
                        >
                          {pushBusy
                            ? 'Working...'
                            : pushStatus?.nativeAndroid
                              ? notifPerm === 'granted'
                                ? 'Test alarm (2s)'
                                : notifPerm === 'denied'
                                  ? 'Enable in Android'
                                  : 'Enable alarms'
                              : pushStatus?.subscribed
                                ? 'Test push'
                                : notifPerm === 'granted'
                                  ? pushStatus?.serverConfigured
                                    ? 'Enable push'
                                    : 'Alerts active'
                                  : notifPerm === 'denied'
                                    ? 'Blocked'
                                    : notifPerm === 'unsupported'
                                      ? 'In-app only'
                                      : 'Enable push'}
                        </button>
                        {pushStatus?.nativeAndroid && pushStatus.exactAlarm === 'denied' && (
                          <button
                            type="button"
                            disabled={pushBusy}
                            onClick={async () => {
                              setPushBusy(true);
                              try {
                                await requestNativeExactAlarmPermission();
                                const next = await getBackgroundPushStatus();
                                setPushStatus(next);
                                setNotifPerm(next.permission);
                              } finally {
                                setPushBusy(false);
                              }
                            }}
                            className="jv-focus h-9 rounded-lg border px-3 text-[12.5px] font-semibold disabled:opacity-60"
                            style={{
                              borderColor: 'var(--border-card)',
                              backgroundColor: 'var(--bg-editor)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            Allow exact alarms
                          </button>
                        )}
                        {notifPerm === 'granted' && !pushStatus?.subscribed && !pushStatus?.nativeAndroid && (
                          <button
                            type="button"
                            disabled={pushBusy}
                            onClick={async () => {
                              setPushBusy(true);
                              try {
                                const res = await sendTestBackgroundNotification();
                                setPushFeedback(res.message);
                              } finally {
                                setPushBusy(false);
                              }
                            }}
                            className="jv-focus h-9 rounded-lg border px-3 text-[12.5px] font-semibold disabled:opacity-60"
                            style={{
                              borderColor: 'var(--border-card)',
                              backgroundColor: 'var(--bg-editor)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            Test alert
                          </button>
                        )}
                      </div>
                    </FieldRow>

                    <div className="mt-3 divide-y rounded-xl border" style={{ borderColor: 'var(--border-soft)' }}>
                      {SOUND_LIST.map((sound) => {
                        const isPlaying = testingSound === sound.id;
                        return (
                          <div
                            key={sound.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                            style={{ borderColor: 'var(--border-soft)' }}
                          >
                            <div className="min-w-0">
                              <div className="text-[13.5px] font-medium">{sound.label}</div>
                              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                                {sound.description}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (isPlaying) {
                                  stopAppSound(sound.id);
                                  setTestingSound(null);
                                  return;
                                }
                                setTestingSound(sound.id);
                                playAppSound(sound.id, {
                                  enabled: true,
                                  volume: draft.general.soundVolume ?? 0.85,
                                  loop: false,
                                });
                                window.setTimeout(() => {
                                  setTestingSound((prev) => (prev === sound.id ? null : prev));
                                }, sound.id === 'task_reminder' ? 6000 : 2800);
                              }}
                              aria-label={`${isPlaying ? 'Stop' : 'Preview'} ${sound.label}`}
                              className="jv-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold"
                              style={{
                                borderColor: isPlaying ? '#C2511F' : 'var(--border-card)',
                                backgroundColor: isPlaying ? 'var(--bg-active)' : 'var(--bg-card-solid)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {isPlaying ? <Square size={11} /> : <Play size={11} />}
                              {isPlaying ? 'Stop' : 'Preview'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'appearance' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Appearance</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    Color theme, layout density, and animation comfort.
                  </p>

                  <div className="border-b pb-5" style={{ borderColor: 'var(--border-soft)' }}>
                    <div className="text-[14px] font-semibold">Color mode</div>
                    <div className="mt-0.5 mb-3 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
                      Choose how {assistantSummaryNames} {bothAssistantsActive ? 'look' : 'looks'} on this device.
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { id: 'light', label: 'Warm cream', previewBg: '#F7ECDF', previewCard: '#FFFFFF', previewDot: '#C2511F' },
                          { id: 'dark', label: 'Dark', previewBg: '#17100B', previewCard: '#241810', previewDot: '#E8742E' },
                          { id: 'system', label: 'System', previewBg: 'linear-gradient(135deg,#F7ECDF 50%,#17100B 50%)', previewCard: '#EBD3BC', previewDot: '#B84267' },
                        ] as Array<{ id: ThemeMode; label: string; previewBg: string; previewCard: string; previewDot: string }>
                      ).map((opt) => {
                        const on = draft.appearance.theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                appearance: { ...draft.appearance, theme: opt.id },
                              })
                            }
                            aria-pressed={on}
                            className="jv-focus flex flex-col items-start rounded-xl border p-2 text-left transition-colors"
                            style={{
                              borderColor: on ? 'var(--accent)' : 'var(--border-main)',
                              backgroundColor: on ? 'var(--bg-active-soft)' : 'var(--bg-input)',
                            }}
                          >
                            <div
                              className="flex h-12 w-full items-end gap-1.5 rounded-lg p-2"
                              style={{ background: opt.previewBg }}
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: opt.previewDot }}
                              />
                              <span
                                className="h-2 flex-1 rounded-sm"
                                style={{ backgroundColor: opt.previewCard }}
                              />
                            </div>
                            <span
                              className="mt-2 text-[12.5px] font-semibold"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <FieldRow label="Layout density" desc="Adjust spacing across chat lists and panels.">
                    <select
                      aria-label="Density"
                      value={draft.appearance.density}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          appearance: {
                            ...draft.appearance,
                            density: e.target.value as DensityMode,
                          },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[200px]"
                      style={inputStyle}
                    >
                      <option value="compact">Compact</option>
                      <option value="comfortable">Comfortable</option>
                    </select>
                  </FieldRow>

                  <ToggleRow
                    label="Reduce motion"
                    desc="Calm orb animations, ripples, and page transitions."
                    checked={draft.appearance.reduceMotion}
                    onChange={(v) =>
                      setDraft({
                        ...draft,
                        appearance: { ...draft.appearance, reduceMotion: v },
                      })
                    }
                  />

                  <ToggleRow
                    label="Winter snowfall"
                    desc="Gentle desktop snowfall, interactive snowdrift on chat input, and seasonal greeting."
                    checked={draft.appearance.winterTheme !== false}
                    onChange={(v) =>
                      setDraft({
                        ...draft,
                        appearance: { ...draft.appearance, winterTheme: v },
                      })
                    }
                  />

                  {typeof document !== 'undefined' && Boolean(document.fullscreenEnabled) && (
                    <ToggleRow
                      label="Fullscreen mode"
                      desc="Optional immersive toggle — keeps your scroll position and typed draft intact."
                      checked={isFullscreen}
                      onChange={(wantFull) => {
                        if (wantFull && !document.fullscreenElement) {
                          document.documentElement.requestFullscreen?.().catch(() => {});
                        } else if (!wantFull && document.fullscreenElement) {
                          document.exitFullscreen?.().catch(() => {});
                        }
                      }}
                    />
                  )}
                </div>
              )}

              {tab === 'assistant' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">AI Preferences</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    {bothAssistantsActive
                      ? `${jarvisLabel} and ${haniaLabel} share the same history, project context, and memory.`
                      : `${activeOnlyLabel} is active as your single workspace assistant.`}
                  </p>

                  <FieldRow
                    label="Assistant access"
                    desc="Use both assistants or switch to only one."
                  >
                    <div
                      role="group"
                      aria-label="Assistant access"
                      className="inline-flex w-full rounded-lg border p-0.5 sm:w-auto"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-main)',
                      }}
                    >
                      {(
                        [
                          { id: 'both', label: 'Both' },
                          { id: 'jarvis-only', label: `Only ${jarvisLabel}` },
                          { id: 'hania-only', label: `Only ${haniaLabel}` },
                        ] as Array<{ id: AssistantAccessMode; label: string }>
                      ).map((opt) => {
                        const on = draft.ai.assistantAccess === opt.id;
                        const activeColor =
                          opt.id === 'hania-only'
                            ? 'var(--hania-accent)'
                            : 'var(--accent)';
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                ai: {
                                  ...draft.ai,
                                  assistantAccess: opt.id,
                                  defaultAssistant:
                                    opt.id === 'hania-only'
                                      ? 'hania'
                                      : opt.id === 'jarvis-only'
                                        ? 'jarvis'
                                        : draft.ai.defaultAssistant,
                                },
                              })
                            }
                            className="jv-focus h-8 flex-1 rounded-md border-0 px-3 text-[12.5px] font-semibold whitespace-nowrap transition-colors sm:flex-initial"
                            style={{
                              backgroundColor: on ? activeColor : 'transparent',
                              color: on ? '#FFFFFF' : 'var(--text-secondary)',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </FieldRow>

                  {isAssistantEnabled('jarvis', accessMode) && (
                    <FieldRow
                      label="Primary assistant name"
                      desc="Custom name for the analytical voice & workspace persona (default: JARVIS)."
                    >
                      <input
                        aria-label="Primary assistant name"
                        maxLength={24}
                        placeholder="JARVIS"
                        value={draft.ai.jarvisName}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            ai: { ...draft.ai, jarvisName: e.target.value },
                          })
                        }
                        onBlur={(e) => {
                          if (!e.target.value.trim()) {
                            setDraft({
                              ...draft,
                              ai: { ...draft.ai, jarvisName: 'JARVIS' },
                            });
                          }
                        }}
                        className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                        style={inputStyle}
                      />
                    </FieldRow>
                  )}

                  {isAssistantEnabled('hania', accessMode) && (
                    <FieldRow
                      label={bothAssistantsActive ? 'Secondary assistant name' : 'Assistant name'}
                      desc="Custom name for the warm conversational persona (default: HANIA)."
                    >
                      <input
                        aria-label="Secondary assistant name"
                        maxLength={24}
                        placeholder="HANIA"
                        value={draft.ai.haniaName}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            ai: { ...draft.ai, haniaName: e.target.value },
                          })
                        }
                        onBlur={(e) => {
                          if (!e.target.value.trim()) {
                            setDraft({
                              ...draft,
                              ai: { ...draft.ai, haniaName: 'HANIA' },
                            });
                          }
                        }}
                        className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                        style={inputStyle}
                      />
                    </FieldRow>
                  )}

                  {bothAssistantsActive && (
                    <FieldRow
                      label="Default assistant"
                      desc="Who greets you when starting a new session."
                    >
                      <div
                        className="inline-flex w-full rounded-lg border p-0.5 sm:w-auto"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-main)',
                        }}
                      >
                        {(['jarvis', 'hania'] as AssistantId[]).map((id) => {
                          const on = draft.ai.defaultAssistant === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  ai: { ...draft.ai, defaultAssistant: id },
                                })
                              }
                              className="jv-focus h-8 flex-1 rounded-md border-0 px-3.5 text-[12.5px] font-semibold transition-colors sm:flex-initial"
                              style={{
                                backgroundColor: on
                                  ? id === 'hania'
                                    ? 'var(--hania-accent)'
                                    : 'var(--accent)'
                                  : 'transparent',
                                color: on ? '#FFFFFF' : 'var(--text-secondary)',
                              }}
                            >
                              {id === 'jarvis' ? jarvisLabel : haniaLabel}
                            </button>
                          );
                        })}
                      </div>
                    </FieldRow>
                  )}

                  <FieldRow label="Response style" desc="How concise or detailed replies should be.">
                    <select
                      aria-label="Response style"
                      value={draft.ai.responseStyle}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          ai: {
                            ...draft.ai,
                            responseStyle: e.target.value as ResponseStyle,
                          },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                      style={inputStyle}
                    >
                      <option value="direct">Direct and practical</option>
                      <option value="detailed">Detailed</option>
                      <option value="friendly">Friendly</option>
                    </select>
                  </FieldRow>

                  <FieldRow
                    label="Reply language"
                    desc="English, Urdu, and Roman Urdu are supported."
                  >
                    <select
                      aria-label="Reply language"
                      value={draft.ai.replyLanguage}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          ai: { ...draft.ai, replyLanguage: e.target.value },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[210px]"
                      style={inputStyle}
                    >
                      <option>Match my language</option>
                      <option>English</option>
                      <option>Urdu</option>
                      <option>Roman Urdu</option>
                    </select>
                  </FieldRow>

                  <ToggleRow
                    label="Confirm destructive actions"
                    desc="Ask before clearing conversations, memory, or deleting projects."
                    checked={draft.ai.askBeforeRiskyActions}
                    onChange={(v) =>
                      setDraft({
                        ...draft,
                        ai: { ...draft.ai, askBeforeRiskyActions: v },
                      })
                    }
                  />
                  <ToggleRow
                    label="Show IDE agent steps"
                    desc="Display step-by-step context notes during coding requests."
                    checked={draft.ai.showAgentActivity}
                    onChange={(v) =>
                      setDraft({ ...draft, ai: { ...draft.ai, showAgentActivity: v } })
                    }
                  />
                </div>
              )}

              {tab === 'voice' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Voice & Audio</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    Distinct voices, speech pacing, volume, and dictation language.
                  </p>

                  {isAssistantEnabled('jarvis', accessMode) && (
                    <FieldRow
                      label={`${jarvisLabel} voice`}
                      desc={`Voice profile for ${jarvisLabel} replies and calls.`}
                    >
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`${jarvisLabel} voice`}
                          value={draft.voice.jarvisVoice}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              voice: { ...draft.voice, jarvisVoice: e.target.value },
                            })
                          }
                          className="jv-focus h-10 min-w-0 flex-1 rounded-lg border px-3 text-[13px] font-medium outline-none sm:h-9 sm:w-[140px]"
                          style={inputStyle}
                        >
                          {MALE_VOICES.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={testingVoice !== null}
                          onClick={() => testVoiceSample('jarvis')}
                          className="jv-hover jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold sm:h-9"
                          style={inputStyle}
                        >
                          <Volume2 size={14} /> {testingVoice === 'jarvis' ? 'Playing' : 'Preview'}
                        </button>
                      </div>
                    </FieldRow>
                  )}

                  {isAssistantEnabled('hania', accessMode) && (
                    <FieldRow
                      label={`${haniaLabel} voice`}
                      desc={`Warm voice profile for ${haniaLabel}.`}
                    >
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`${haniaLabel} voice`}
                          value={draft.voice.haniaVoice}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              voice: { ...draft.voice, haniaVoice: e.target.value },
                            })
                          }
                          className="jv-focus h-10 min-w-0 flex-1 rounded-lg border px-3 text-[13px] font-medium outline-none sm:h-9 sm:w-[140px]"
                          style={inputStyle}
                        >
                          {FEMALE_VOICES.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={testingVoice !== null}
                          onClick={() => testVoiceSample('hania')}
                          className="jv-hover jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold sm:h-9"
                          style={inputStyle}
                        >
                          <Volume2 size={14} /> {testingVoice === 'hania' ? 'Playing' : 'Preview'}
                        </button>
                      </div>
                    </FieldRow>
                  )}

                  <FieldRow
                    label="Speech speed"
                    desc={`${draft.voice.speechSpeed.toFixed(2)}× playback rate`}
                  >
                    <input
                      type="range"
                      min={0.75}
                      max={1.5}
                      step={0.05}
                      aria-label="Speech speed"
                      value={draft.voice.speechSpeed}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voice: { ...draft.voice, speechSpeed: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-[#C2511F] sm:w-[200px]"
                    />
                  </FieldRow>

                  <FieldRow
                    label="Voice volume"
                    desc={`${Math.round(draft.voice.volume * 100)}% output volume`}
                  >
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      aria-label="Voice volume"
                      value={draft.voice.volume}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voice: { ...draft.voice, volume: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-[#C2511F] sm:w-[200px]"
                    />
                  </FieldRow>

                  <ToggleRow
                    label="Auto-read replies"
                    desc="Play spoken audio automatically after each chat reply."
                    checked={draft.voice.voiceOutputEnabled}
                    onChange={(v) =>
                      setDraft({ ...draft, voice: { ...draft.voice, voiceOutputEnabled: v } })
                    }
                  />

                  <FieldRow
                    label="Listening language"
                    desc="Default recognition language for dictation."
                  >
                    <select
                      aria-label="Listening language"
                      value={draft.voice.listeningLanguage}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          voice: { ...draft.voice, listeningLanguage: e.target.value },
                        })
                      }
                      className="jv-focus h-10 w-full rounded-lg border px-3 text-[13.5px] font-medium outline-none sm:h-9 sm:w-[200px]"
                      style={inputStyle}
                    >
                      <option>Auto-detect</option>
                      <option>English</option>
                      <option>Urdu</option>
                      <option>Roman Urdu</option>
                    </select>
                  </FieldRow>
                </div>
              )}

              {tab === 'memory' && (() => {
                const renderMemorySection = (label: string, items: MemoryItem[]) => (
                  <section key={label} className="mb-6">
                    <div className="flex items-center justify-between px-1 pb-2">
                      <h2
                        className="m-0 text-[12px] font-semibold tracking-[0.04em] uppercase"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {label}
                      </h2>
                      <span
                        className="text-[11.5px] font-medium tabular-nums"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        {items.length}
                      </span>
                    </div>
                    <div
                      className="divide-y overflow-hidden rounded-2xl border"
                      style={{
                        backgroundColor: 'var(--bg-card-solid)',
                        borderColor: 'var(--border-main)',
                        boxShadow: iosCardShadow,
                      }}
                    >
                      {items.map((m) => {
                        const isEditing = editingMemId === m.id && editMemDraft !== null;
                        return (
                          <div key={m.id} style={{ borderColor: 'var(--border-soft)' }}>
                            <button
                              type="button"
                              onClick={() => startEditMemory(m)}
                              className="jv-hover jv-focus grid w-full grid-cols-1 gap-1 border-0 bg-transparent px-4 py-3.5 text-left transition-colors sm:grid-cols-[minmax(120px,160px)_1fr_auto] sm:items-center sm:gap-4"
                              aria-expanded={isEditing}
                            >
                              <span
                                className="truncate text-[13.5px] font-semibold"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                {m.title || 'Note'}
                              </span>
                              <span
                                className="truncate text-[13px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {m.content}
                              </span>
                              <span
                                className="text-[12px] whitespace-nowrap tabular-nums"
                                style={{ color: 'var(--text-faint)' }}
                              >
                                {formatMemoryUpdatedDate(m.updatedAt)}
                              </span>
                            </button>

                            {isEditing && editMemDraft && (
                              <div
                                className="space-y-3 border-t px-4 py-3.5"
                                style={{ borderColor: 'var(--border-soft)', backgroundColor: 'var(--bg-subtle)' }}
                              >
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                  <input
                                    aria-label="Edit memory title"
                                    maxLength={60}
                                    value={editMemDraft.title}
                                    onChange={(e) =>
                                      setEditMemDraft({ ...editMemDraft, title: e.target.value })
                                    }
                                    placeholder="Title (e.g. Profile)"
                                    className="jv-focus h-9 rounded-lg border px-3 text-[13px] outline-none"
                                    style={inputStyle}
                                  />
                                  <select
                                    aria-label="Edit memory scope"
                                    value={
                                      editMemDraft.scope === 'personal'
                                        ? `personal:${editMemDraft.ownerPersona}`
                                        : 'shared'
                                    }
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (v === 'shared') {
                                        setEditMemDraft({ ...editMemDraft, scope: 'shared' });
                                      } else if (v === 'personal:jarvis') {
                                        setEditMemDraft({
                                          ...editMemDraft,
                                          scope: 'personal',
                                          ownerPersona: 'jarvis',
                                        });
                                      } else {
                                        setEditMemDraft({
                                          ...editMemDraft,
                                          scope: 'personal',
                                          ownerPersona: 'hania',
                                        });
                                      }
                                    }}
                                    className="jv-focus h-9 rounded-lg border px-2.5 text-[13px] outline-none"
                                    style={inputStyle}
                                  >
                                    <option value="shared">Shared ({jarvisLabel} &amp; {haniaLabel})</option>
                                    <option value="personal:jarvis">{jarvisLabel} personal</option>
                                    <option value="personal:hania">{haniaLabel} personal</option>
                                  </select>
                                </div>

                                <textarea
                                  aria-label="Edit memory content"
                                  rows={2}
                                  maxLength={320}
                                  value={editMemDraft.content}
                                  onChange={(e) =>
                                    setEditMemDraft({ ...editMemDraft, content: e.target.value })
                                  }
                                  className="jv-focus w-full resize-none rounded-lg border px-3 py-2 text-[13.5px] leading-snug outline-none"
                                  style={inputStyle}
                                />

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      aria-label="Edit memory section"
                                      value={editMemDraft.section}
                                      onChange={(e) =>
                                        setEditMemDraft({
                                          ...editMemDraft,
                                          section: e.target.value as MemorySection,
                                        })
                                      }
                                      className="jv-focus h-8 rounded-lg border px-2 text-[12.5px] outline-none"
                                      style={inputStyle}
                                    >
                                      <option value="you">You</option>
                                      <option value="area">Areas</option>
                                    </select>
                                    <select
                                      aria-label="Edit memory category"
                                      value={editMemDraft.category}
                                      onChange={(e) =>
                                        setEditMemDraft({
                                          ...editMemDraft,
                                          category: e.target.value as MemoryItem['category'],
                                        })
                                      }
                                      className="jv-focus h-8 rounded-lg border px-2 text-[12.5px] outline-none"
                                      style={inputStyle}
                                    >
                                      <option value="fact">Fact</option>
                                      <option value="preference">Preference</option>
                                      <option value="project">Project</option>
                                      <option value="workflow">Workflow</option>
                                    </select>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      aria-label={`Delete memory ${m.content}`}
                                      onClick={() => {
                                        onDeleteMemory(m.id);
                                        setEditingMemId(null);
                                        setEditMemDraft(null);
                                      }}
                                      className="jv-hover jv-focus flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12.5px] font-medium"
                                      style={{
                                        borderColor: 'var(--status-danger-border)',
                                        backgroundColor: 'transparent',
                                        color: 'var(--status-danger)',
                                      }}
                                    >
                                      <Trash2 size={13} />
                                      <span>Delete</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMemId(null);
                                        setEditMemDraft(null);
                                      }}
                                      className="jv-hover jv-focus h-8 rounded-lg border px-2.5 text-[12.5px] font-medium"
                                      style={inputStyle}
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveMemoryEdit(m.id)}
                                      className="jv-focus h-8 rounded-lg border-0 px-3 text-[12.5px] font-semibold text-white"
                                      style={{ backgroundColor: 'var(--accent)' }}
                                    >
                                      Save
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );

                return (
                  <div className="flex min-h-full flex-col">
                    {/* Claude-style breadcrumb header */}
                    <div className="mb-6 flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2 text-[14.5px]">
                        <button
                          type="button"
                          onClick={() => setTab('assistant')}
                          className="jv-hover jv-focus flex items-center gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 text-[14.5px] font-medium whitespace-nowrap"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <ArrowLeft size={15} />
                          <span>{bothAssistantsActive ? `${jarvisLabel} & ${haniaLabel}` : activeOnlyLabel}</span>
                        </button>
                        <span aria-hidden="true" style={{ color: 'var(--text-faint)' }}>
                          /
                        </span>
                        <h1
                          className="m-0 truncate text-[14.5px] font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          Memory
                        </h1>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowAddMemForm((v) => !v)}
                        className="jv-hover jv-focus flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[12.5px] font-medium whitespace-nowrap"
                        style={inputStyle}
                      >
                        {showAddMemForm ? <X size={13} /> : <Plus size={13} />}
                        <span>{showAddMemForm ? 'Close' : 'Add'}</span>
                      </button>
                    </div>

                    {showAddMemForm && (
                      <form
                        className="mb-6 space-y-2.5 border-b pb-5"
                        style={{ borderColor: 'var(--border-soft)' }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const clean = newMemText.trim();
                          if (!clean) return;
                          if (!isSafeDurableMemory(clean)) {
                            setMemCommandStatus({
                              ok: false,
                              message: 'Sensitive data (passwords, CNIC, cards, bank details) cannot be saved.',
                            });
                            return;
                          }
                          onAddMemory(clean, newMemCat, {
                            title: newMemTitle.trim() || undefined,
                            scope: newMemScope,
                            ownerPersona: newMemScope === 'personal' ? newMemPersona : undefined,
                            section: newMemSection,
                          });
                          setNewMemTitle('');
                          setNewMemText('');
                          setShowAddMemForm(false);
                          setMemCommandStatus({ ok: true, message: 'Memory saved.' });
                        }}
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            aria-label="Memory title"
                            maxLength={60}
                            value={newMemTitle}
                            onChange={(e) => setNewMemTitle(e.target.value)}
                            placeholder="Title (e.g. Profile, React App)"
                            className="jv-focus h-9 rounded-lg border px-3 text-[13px] outline-none"
                            style={inputStyle}
                          />
                          <select
                            aria-label="Memory scope"
                            value={newMemScope === 'personal' ? `personal:${newMemPersona}` : 'shared'}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === 'shared') {
                                setNewMemScope('shared');
                              } else if (v === 'personal:jarvis') {
                                setNewMemScope('personal');
                                setNewMemPersona('jarvis');
                              } else {
                                setNewMemScope('personal');
                                setNewMemPersona('hania');
                              }
                            }}
                            className="jv-focus h-9 rounded-lg border px-2.5 text-[13px] outline-none"
                            style={inputStyle}
                          >
                            <option value="shared">Shared ({jarvisLabel} &amp; {haniaLabel})</option>
                            <option value="personal:jarvis">{jarvisLabel} personal</option>
                            <option value="personal:hania">{haniaLabel} personal</option>
                          </select>
                        </div>
                        <input
                          aria-label="New memory"
                          maxLength={320}
                          value={newMemText}
                          onChange={(e) => setNewMemText(e.target.value)}
                          placeholder="What should be remembered across chats?"
                          className="jv-focus h-9 w-full rounded-lg border px-3 text-[13px] outline-none"
                          style={inputStyle}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex gap-2">
                            <select
                              aria-label="Memory section"
                              value={newMemSection}
                              onChange={(e) => setNewMemSection(e.target.value as MemorySection)}
                              className="jv-focus h-8 rounded-lg border px-2 text-[12.5px] outline-none"
                              style={inputStyle}
                            >
                              <option value="you">You</option>
                              <option value="area">Areas</option>
                            </select>
                            <select
                              aria-label="Memory category"
                              value={newMemCat}
                              onChange={(e) => setNewMemCat(e.target.value as MemoryItem['category'])}
                              className="jv-focus h-8 rounded-lg border px-2 text-[12.5px] outline-none"
                              style={inputStyle}
                            >
                              <option value="fact">Fact</option>
                              <option value="preference">Preference</option>
                              <option value="project">Project</option>
                              <option value="workflow">Workflow</option>
                            </select>
                          </div>
                          <button
                            type="submit"
                            className="jv-focus h-8 rounded-lg border-0 px-3.5 text-[12.5px] font-semibold text-white"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Save memory
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Grouped Memory Sections matching reference screenshot */}
                    <div className="flex-1">
                      {sharedYouMemories.length > 0 && renderMemorySection('You', sharedYouMemories)}
                      {sharedAreaMemories.length > 0 && renderMemorySection('Areas', sharedAreaMemories)}
                      {jarvisPersonalMemories.length > 0 &&
                        renderMemorySection(`${jarvisLabel} personal`, jarvisPersonalMemories)}
                      {haniaPersonalMemories.length > 0 &&
                        renderMemorySection(`${haniaLabel} personal`, haniaPersonalMemories)}

                      {normalizedMemories.length === 0 && (
                        <div
                          className="border-t border-b py-12 text-center text-[13.5px]"
                          style={{ borderColor: 'var(--border-soft)', color: 'var(--text-faint)' }}
                        >
                          Nothing saved yet. Tell {jarvisLabel} or {haniaLabel} about yourself in chat or below.
                        </div>
                      )}

                      <div
                        className="mt-2 rounded-2xl border px-4"
                        style={{
                          backgroundColor: 'var(--bg-card-solid)',
                          borderColor: 'var(--border-main)',
                          boxShadow: iosCardShadow,
                        }}
                      >
                        <ToggleRow
                          label="Remember across chats"
                          desc="Automatically save, update, or forget durable facts you mention."
                          checked={draft.ai.memoryEnabled}
                          onChange={(v) =>
                            setDraft({ ...draft, ai: { ...draft.ai, memoryEnabled: v } })
                          }
                        />
                        <ToggleRow
                          label="Use memory in replies"
                          desc="Include scoped long-term memory in every conversation."
                          checked={draft.ai.useMemoryInReplies}
                          onChange={(v) =>
                            setDraft({ ...draft, ai: { ...draft.ai, useMemoryInReplies: v } })
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-3 pt-4">
                        <button
                          type="button"
                          onClick={() => setConfirmKind('history')}
                          className="jv-hover jv-focus rounded-xl border px-3 py-1.5 text-[12.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-main)',
                            color: 'var(--text-muted)',
                            boxShadow: iosChipShadow,
                          }}
                        >
                          Clear chats
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmKind('memories')}
                          className="jv-hover jv-focus rounded-xl border px-3 py-1.5 text-[12.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--status-danger-bg)',
                            borderColor: 'var(--status-danger-border)',
                            color: 'var(--status-danger)',
                          }}
                        >
                          Clear all memory
                        </button>
                      </div>
                    </div>

                    {/* Sticky bottom natural-language editor bar ("Tell Claude what to change") */}
                    {onRunMemoryCommand && (
                      <div className="sticky bottom-0 mt-6 bg-gradient-to-t from-[var(--bg-editor)] via-[var(--bg-editor)] to-transparent pt-3 pb-1">
                        {memCommandStatus && (
                          <div
                            className="mb-2 px-2 text-[12.5px] font-medium"
                            style={{
                              color: memCommandStatus.ok
                                ? 'var(--status-ok-text)'
                                : 'var(--status-danger)',
                            }}
                          >
                            {memCommandStatus.message}
                          </div>
                        )}
                        <form
                          onSubmit={handleSubmitMemoryCommand}
                          className="flex h-12 items-center gap-2 rounded-full border pr-1.5 pl-4 transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-card-solid)',
                            borderColor: 'var(--border-main)',
                            boxShadow: 'var(--shadow-card)',
                          }}
                        >
                          <input
                            aria-label="Tell assistant what to change in memory"
                            value={memCommand}
                            onChange={(e) => setMemCommand(e.target.value)}
                            disabled={memCommandBusy}
                            placeholder={`Tell ${bothAssistantsActive ? jarvisLabel : activeOnlyLabel} what to change`}
                            className="min-w-0 flex-1 border-0 bg-transparent text-[13.5px] outline-none"
                            style={{ color: 'var(--text-primary)' }}
                          />
                          <button
                            type="submit"
                            disabled={!memCommand.trim() || memCommandBusy}
                            aria-label="Apply memory change"
                            className="jv-focus flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-0 transition-opacity disabled:opacity-45"
                            style={{
                              backgroundColor: memCommand.trim()
                                ? 'var(--text-primary)'
                                : 'var(--bg-active)',
                              color: memCommand.trim()
                                ? 'var(--bg-editor)'
                                : 'var(--text-muted)',
                            }}
                          >
                            {memCommandBusy ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <ArrowUp size={15} strokeWidth={2.2} />
                            )}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })()}

              {tab === 'shortcuts' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Shortcuts</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    Keyboard controls for navigating desktop and laptop workspaces.
                  </p>

                  <div>
                    {[
                      ['Toggle sidebar', 'Ctrl + B'],
                      ['Toggle right panel', 'Ctrl + Alt + B'],
                      ['New conversation', 'Ctrl + N'],
                      ['Save active file in IDE', 'Ctrl + S'],
                      ['Send message', 'Enter'],
                      ['New line in composer', 'Shift + Enter'],
                      ['Close Settings', 'Esc'],
                    ].map(([label, keys]) => (
                      <div
                        key={label}
                        className="flex items-center justify-between border-b py-3.5 last:border-b-0"
                        style={{ borderColor: 'var(--border-soft)' }}
                      >
                        <span className="text-[13.5px] font-medium">{label}</span>
                        <kbd
                          className="rounded-md border px-2 py-0.5 font-mono text-[11.5px] font-semibold"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-main)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'about' && (
                <div>
                  <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Data & Brand</h1>
                  <p className="mt-1 mb-5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                    Manage workspace backups, local storage, and visual identity assets.
                  </p>

                  <FieldRow
                    label="Brand identity"
                    desc="View app icon, light and dark logomarks, and color palette."
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenBrand();
                      }}
                      className="jv-hover jv-focus flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold"
                      style={inputStyle}
                    >
                      <Sparkles size={14} /> Open brand kit
                    </button>
                  </FieldRow>

                  <FieldRow
                    label="Export backup"
                    desc="Download conversations, projects, memory, and settings as JSON."
                  >
                    <button
                      type="button"
                      onClick={onExportAllData}
                      className="jv-hover jv-focus flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold"
                      style={inputStyle}
                    >
                      <Download size={14} /> Export
                    </button>
                  </FieldRow>

                  <FieldRow
                    label="Restore backup"
                    desc="Import a previously exported workspace JSON file."
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="jv-hover jv-focus flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold"
                        style={inputStyle}
                      >
                        <Upload size={14} /> Import
                      </button>
                    </div>
                  </FieldRow>

                  {importStatus && (
                    <div
                      className="border-b py-2.5 text-[12.5px] font-semibold"
                      style={{ borderColor: 'var(--border-soft)', color: 'var(--accent-strong)' }}
                    >
                      {importStatus}
                    </div>
                  )}

                  <FieldRow
                    label="Reset workspace"
                    desc="Clear all conversations, projects, memory, and restore default preferences."
                  >
                    <button
                      type="button"
                      onClick={() => setConfirmKind('reset')}
                      className="jv-hover jv-focus flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[13px] font-semibold"
                      style={{
                        backgroundColor: 'transparent',
                        borderColor: 'var(--status-danger-border)',
                        color: 'var(--status-danger)',
                      }}
                    >
                      <Trash2 size={14} /> Reset all data
                    </button>
                  </FieldRow>

                  <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]" style={{ color: 'var(--text-faint)' }}>
                    <span>{assistantSummaryNames}</span>
                    <span aria-hidden="true">·</span>
                    <span>Synced with Firebase Firestore</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Integrated Footer Save Bar */}
          {(dirtyCount > 0 || savedNotice) && (
            <div
              className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-9"
              style={{
                backgroundColor: 'var(--bg-sidebar)',
                borderColor: 'var(--border-main)',
              }}
            >
              {dirtyCount > 0 ? (
                <>
                  <span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {dirtyCount === 1 ? '1 unsaved change' : `${dirtyCount} unsaved changes`}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleDiscard}
                      className="jv-hover jv-focus h-9 rounded-lg border px-3.5 text-[13px] font-semibold"
                      style={inputStyle}
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      className="jv-focus h-9 rounded-lg border-0 px-4 text-[13px] font-semibold text-white"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Save changes
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--status-ok-text)' }}>
                  <Check size={15} strokeWidth={2.5} />
                  <span>Changes saved</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmKind !== null}
        title={
          confirmKind === 'memories'
            ? 'Clear shared memory?'
            : confirmKind === 'history'
              ? 'Clear all conversation history?'
              : 'Reset entire workspace?'
        }
        description={
          confirmKind === 'memories'
            ? `All saved memories used by ${assistantSummaryNames} will be permanently deleted.`
            : confirmKind === 'history'
              ? 'Every conversation thread will be cleared. Your projects and settings remain intact.'
              : 'All projects, conversations, memories, and custom settings will be cleared and reset to defaults.'
        }
        confirmLabel="Confirm"
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          if (confirmKind === 'memories') onClearMemories();
          else if (confirmKind === 'history') onClearAllHistory();
          else if (confirmKind === 'reset') onResetAllData();
          setConfirmKind(null);
        }}
      />
    </div>
  );
};
