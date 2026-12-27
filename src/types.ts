export type AssistantId = 'jarvis' | 'hania';

export type ScreenId = 'home' | 'projects' | 'ide' | 'live-voice' | 'settings' | 'brand' | 'memory';

export type ThemeMode = 'light' | 'dark' | 'system';

export type DensityMode = 'compact' | 'comfortable';

export type ResponseStyle = 'direct' | 'detailed' | 'friendly';

export type ProjectKind = 'product' | 'client' | 'personal';

export type ProjectStatus = 'active' | 'review' | 'completed';

export type IdeAssistAction = 'chat' | 'generate' | 'explain' | 'debug' | 'refactor' | 'suggest';

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  sizeBytes?: number;
  dataUrl?: string;
  textContent?: string;
  url?: string;
  fileId?: string;
  thumbnailUrl?: string;
  isCloud?: boolean;
}

export interface MessageSource {
  url: string;
  title?: string;
  domain?: string;
  faviconUrl?: string;
  publishedDate?: string;
  snippet?: string;
}

export interface AiActivityEvent {
  id: string;
  type: 'thought' | 'search' | 'memory_read' | 'memory_save' | 'memory_delete' | 'tool_call';
  status: 'running' | 'done' | 'error';
  title: string;
  detail: string;
  results?: MessageSource[];
  memoryContent?: string;
  memoryTopic?: string;
  searchSuggestionsHtml?: string;
  startedAt: string;
  endedAt?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  assistantId?: AssistantId;
  content: string;
  timestamp: string;
  via?: 'typed' | 'voice';
  status?: 'streaming' | 'done' | 'error' | 'stopped';
  error?: string;
  attachments?: ChatAttachment[];
  skillsUsed?: string[];
  activeSkillId?: string;
  sources?: MessageSource[];
  searching?: boolean;
  searchNotice?: string;
  activityEvents?: AiActivityEvent[];
  searchSuggestionsHtml?: string;
}

export type TaskRepeat = 'none' | 'daily' | 'weekdays' | 'weekly';

export interface ChatTask {
  id: string;
  text: string;
  done: boolean;
  meta?: string;
  source?: 'ai' | 'manual';
  createdAt?: string;
  dueAt?: string;
  reminded?: boolean;
  snoozedUntil?: string;
  repeat?: TaskRepeat;
}

export interface Conversation {
  id: string;
  title: string;
  pinned: boolean;
  archived: boolean;
  projectId?: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  tasks: ChatTask[];
}

export type MemoryScope = 'shared' | 'personal';

export type MemorySection = 'you' | 'area';

export interface MemoryItem {
  id: string;
  title?: string;
  content: string;
  category: 'preference' | 'project' | 'fact' | 'workflow';
  sourceAssistant: AssistantId;
  scope?: MemoryScope;
  ownerPersona?: AssistantId;
  section?: MemorySection;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryOperation {
  action: 'add' | 'update' | 'delete';
  id?: string;
  title?: string;
  content?: string;
  category?: MemoryItem['category'];
  scope?: MemoryScope;
  ownerPersona?: AssistantId;
  section?: MemorySection;
  matchQuery?: string;
}

export interface ProjectFileNode {
  id: string;
  name: string;
  path: string; // normalized POSIX relative path, e.g. "src/components/App.tsx"
  type: 'file' | 'folder';
  content?: string;
  language?: string;
  modified?: boolean;
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  kind: ProjectKind;
  status: ProjectStatus;
  stack: string[];
  tileGradient: string;
  lastFile?: string;
  agentPending?: number;
  createdAt: string;
  updatedAt: string;
  files: ProjectFileNode[];
}

export interface VoiceSettings {
  jarvisVoice: string;
  haniaVoice: string;
  speechSpeed: number; // 0.75 - 1.5
  volume: number; // 0 - 1
  voiceOutputEnabled: boolean;
  listeningLanguage: string;
  preferredMicLabel: string;
  preferredSpeakerLabel: string;
  approveByVoice?: boolean;
  allowWhileLocked?: boolean;
}

export interface GeneralSettings {
  language: string;
  startupScreen: 'home' | 'projects' | 'live-voice';
  notifications: boolean;
  soundEffectsEnabled?: boolean;
  soundVolume?: number; // 0 - 1
  addressMeAs: string;
  quietHours: string;
  dailyBriefing: boolean;
  briefingTime: string;
  includeTasks: boolean;
  proactiveSuggestions: boolean;
}

export interface AppearanceSettings {
  theme: ThemeMode;
  density: DensityMode;
  reduceMotion: boolean;
  winterTheme?: boolean;
}

export type AssistantAccessMode = 'both' | 'jarvis-only' | 'hania-only';

export interface AiSettings {
  defaultAssistant: AssistantId;
  assistantAccess: AssistantAccessMode;
  jarvisName: string;
  haniaName: string;
  responseStyle: ResponseStyle;
  replyLanguage: string;
  askBeforeRiskyActions: boolean;
  showAgentActivity: boolean;
  memoryEnabled: boolean;
  useMemoryInReplies: boolean;
  webSearchEnabled: boolean;
  codeRunnerEnabled: boolean;
}

export interface AppSettings {
  general: GeneralSettings;
  appearance: AppearanceSettings;
  ai: AiSettings;
  voice: VoiceSettings;
}

export interface AppDataSnapshot {
  version: number;
  exportedAt: string;
  activeAssistant: AssistantId;
  conversations: Conversation[];
  memories: MemoryItem[];
  projects: Project[];
  settings: AppSettings;
}

export interface IdeDiffSuggestion {
  id: string;
  filePath: string;
  summary: string;
  originalContent: string;
  proposedContent: string;
  additions: number;
  deletions: number;
  status: 'pending' | 'applied' | 'rejected';
}

export interface IdeChatEntry {
  id: string;
  role: 'user' | 'assistant';
  assistantId?: AssistantId;
  content: string;
  timestamp: string;
  action?: IdeAssistAction;
  steps?: string[];
  diff?: IdeDiffSuggestion;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  preferredName: string;
  photoDataUrl?: string;
  interests: string[];
  onboardingCompleted: boolean;
  activeAssistant: AssistantId;
  settings: AppSettings;
  createdAt?: string;
  updatedAt?: string;
}

