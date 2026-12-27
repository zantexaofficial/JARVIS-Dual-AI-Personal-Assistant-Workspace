import React, { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Database,
  PenLine,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AssistantId, MemoryItem, MemoryScope } from '../types.ts';
import type { AddMemoryOptions } from '../utils/memory.ts';
import { formatChatLocalTime } from '../utils/navigation.ts';

interface MemoryViewProps {
  memories: MemoryItem[];
  activeAssistant: AssistantId;
  onAddMemory: (
    content: string,
    category: MemoryItem['category'],
    options?: AddMemoryOptions,
  ) => void;
  onUpdateMemory: (id: string, updates: Partial<MemoryItem>) => void;
  onDeleteMemory: (id: string) => void;
}

type FilterTab = 'all' | 'you' | 'area' | 'fact';

const CATEGORY_LABELS: Record<MemoryItem['category'], string> = {
  preference: 'Preference',
  project: 'Project',
  workflow: 'Workflow',
  fact: 'Fact',
};

export const MemoryView: React.FC<MemoryViewProps> = ({
  memories,
  activeAssistant,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryItem['category']>('preference');
  const [scope, setScope] = useState<MemoryScope>('shared');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memories.filter((m) => {
      if (filter === 'you' && m.section !== 'you' && m.category !== 'preference') return false;
      if (
        filter === 'area' &&
        m.section !== 'area' &&
        m.category !== 'project' &&
        m.category !== 'workflow'
      ) {
        return false;
      }
      if (filter === 'fact' && m.category !== 'fact') return false;
      if (!q) return true;
      return `${m.title || ''} ${m.content} ${m.category} ${m.scope || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [memories, query, filter]);

  const resetForm = () => {
    setTitle('');
    setContent('');
    setCategory('preference');
    setScope('shared');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = content.trim();
    if (!cleaned) return;
    onAddMemory(cleaned, category, {
      title: title.trim() || undefined,
      scope,
      ownerPersona: activeAssistant,
      section: category === 'preference' ? 'you' : 'area',
    });
    resetForm();
    setIsAdding(false);
  };

  const handleStartEdit = (m: MemoryItem) => {
    setIsAdding(false);
    setEditingId(m.id);
    setTitle(m.title || '');
    setContent(m.content);
    setCategory(m.category);
    setScope(m.scope || 'shared');
  };

  const handleSaveEdit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const cleaned = content.trim();
    if (!cleaned) return;
    onUpdateMemory(id, {
      title: title.trim() || undefined,
      content: cleaned,
      category,
      scope,
      section: category === 'preference' ? 'you' : 'area',
    });
    setEditingId(null);
    resetForm();
  };

  const tabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: `All (${memories.length})` },
    { id: 'you', label: 'About you' },
    { id: 'area', label: 'Projects' },
    { id: 'fact', label: 'Facts' },
  ];

  return (
    <div
      className="h-full overflow-y-auto overscroll-contain"
      style={{ color: 'var(--text-primary)' }}
    >
      <div className="mx-auto max-w-[820px] px-4 pt-5 pb-28 sm:px-6 sm:pb-12">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-5">
          <div className="flex items-start gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border"
              style={{
                borderColor: 'var(--border-card)',
                backgroundColor: 'var(--bg-card-solid)',
                color: 'var(--accent)',
              }}
            >
              <Brain size={20} strokeWidth={1.9} />
            </div>
            <div>
              <h1 className="m-0 text-[22px] font-bold tracking-[-0.02em]">Memories</h1>
              <p className="m-0 mt-0.5 text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                Named topics saved privately for your chats with Jarvis &amp; Hania.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              resetForm();
              setIsAdding((v) => !v);
            }}
            className="jv-press flex min-h-[44px] items-center gap-2 rounded-xl border-0 px-4 text-[13.5px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--accent)',
              color: '#ffffff',
            }}
          >
            <Plus size={16} />
            <span>Add memory</span>
          </button>
        </div>

        {/* Search + Filter bar */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label
            className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border px-3 sm:max-w-[320px]"
            style={{
              borderColor: 'var(--border-card)',
              backgroundColor: 'var(--bg-card-solid)',
            }}
          >
            <Search size={15} style={{ color: 'var(--text-faint)' }} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memories…"
              aria-label="Search memories"
              className="min-w-0 flex-1 border-0 bg-transparent text-[13.5px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear memory search"
                className="flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={14} />
              </button>
            )}
          </label>

          <div className="flex flex-wrap gap-1.5">
            {tabs.map((t) => {
              const active = filter === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilter(t.id)}
                  className="jv-hover min-h-[38px] rounded-xl border px-3 text-[12.5px] font-medium transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border-soft)',
                    backgroundColor: active ? 'var(--bg-active)' : 'var(--bg-card-solid)',
                    color: active ? 'var(--accent-strong, var(--text-primary))' : 'var(--text-muted)',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Create Form */}
        {isAdding && (
          <form
            onSubmit={handleCreate}
            className="mb-5 rounded-2xl border p-4 sm:p-5"
            style={{
              borderColor: 'var(--accent)',
              backgroundColor: 'var(--bg-card-solid)',
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="m-0 text-[15px] font-semibold">New memory topic</h2>
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                aria-label="Close new memory form"
                className="flex h-10 w-10 items-center justify-center rounded-xl border-0 bg-transparent"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Topic name
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Favourite colour"
                  maxLength={60}
                  className="min-h-[44px] w-full rounded-xl border px-3 text-[13.5px] outline-none"
                  style={{
                    borderColor: 'var(--border-card)',
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Category
                  </span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
                    className="min-h-[44px] w-full rounded-xl border px-2.5 text-[13px] outline-none"
                    style={{
                      borderColor: 'var(--border-card)',
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="preference">Preference</option>
                    <option value="fact">Fact</option>
                    <option value="project">Project</option>
                    <option value="workflow">Workflow</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Scope
                  </span>
                  <select
                    value={scope}
                    onChange={(e) => setScope(e.target.value as MemoryScope)}
                    className="min-h-[44px] w-full rounded-xl border px-2.5 text-[13px] outline-none"
                    style={{
                      borderColor: 'var(--border-card)',
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="shared">Shared</option>
                    <option value="personal">Personal</option>
                  </select>
                </label>
              </div>
            </div>

            <label className="mt-3 block">
              <span className="mb-1 block text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Details
              </span>
              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="What should Jarvis & Hania remember?"
                maxLength={320}
                required
                className="w-full resize-none rounded-xl border px-3 py-2.5 text-[13.5px] outline-none"
                style={{
                  borderColor: 'var(--border-card)',
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="jv-hover min-h-[44px] rounded-xl border px-4 text-[13px] font-medium"
                style={{
                  borderColor: 'var(--border-card)',
                  backgroundColor: 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="jv-press min-h-[44px] rounded-xl border-0 px-4 text-[13px] font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Save memory
              </button>
            </div>
          </form>
        )}

        {/* Memory Cards */}
        {filtered.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.map((m) => {
              const isEditing = editingId === m.id;
              if (isEditing) {
                return (
                  <form
                    key={m.id}
                    onSubmit={(e) => handleSaveEdit(e, m.id)}
                    className="flex flex-col gap-2.5 rounded-2xl border p-4"
                    style={{
                      borderColor: 'var(--accent)',
                      backgroundColor: 'var(--bg-card-solid)',
                    }}
                  >
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Topic name"
                      maxLength={60}
                      className="min-h-[42px] w-full rounded-xl border px-3 text-[13.5px] font-medium outline-none"
                      style={{
                        borderColor: 'var(--border-card)',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <textarea
                      rows={3}
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      maxLength={320}
                      required
                      className="w-full resize-none rounded-xl border px-3 py-2 text-[13px] outline-none"
                      style={{
                        borderColor: 'var(--border-card)',
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex gap-2">
                        <select
                          value={category}
                          onChange={(e) => setCategory(e.target.value as MemoryItem['category'])}
                          className="min-h-[38px] rounded-lg border px-2 text-[12px]"
                          style={{
                            borderColor: 'var(--border-card)',
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <option value="preference">Preference</option>
                          <option value="fact">Fact</option>
                          <option value="project">Project</option>
                          <option value="workflow">Workflow</option>
                        </select>
                        <select
                          value={scope}
                          onChange={(e) => setScope(e.target.value as MemoryScope)}
                          className="min-h-[38px] rounded-lg border px-2 text-[12px]"
                          style={{
                            borderColor: 'var(--border-card)',
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <option value="shared">Shared</option>
                          <option value="personal">Personal</option>
                        </select>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            resetForm();
                          }}
                          aria-label="Cancel edit"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border"
                          style={{
                            borderColor: 'var(--border-card)',
                            backgroundColor: 'transparent',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <X size={16} />
                        </button>
                        <button
                          type="submit"
                          aria-label="Save changes"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border-0 text-white"
                          style={{ backgroundColor: 'var(--accent)' }}
                        >
                          <Check size={16} />
                        </button>
                      </div>
                    </div>
                  </form>
                );
              }

              return (
                <div
                  key={m.id}
                  className="flex flex-col justify-between rounded-2xl border p-4 transition-colors"
                  style={{
                    borderColor: 'var(--border-card)',
                    backgroundColor: 'var(--bg-card-solid)',
                  }}
                >
                  <div>
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[14.5px] font-semibold">
                          {m.title || CATEGORY_LABELS[m.category]}
                        </div>
                        <div
                          className="mt-0.5 text-[11.5px]"
                          style={{ color: 'var(--text-faint)' }}
                        >
                          {CATEGORY_LABELS[m.category]} · {m.scope === 'personal' ? 'Personal' : 'Shared'}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(m)}
                          aria-label={`Edit ${m.title || 'memory'}`}
                          className="jv-hover flex h-10 w-10 items-center justify-center rounded-xl border-0 bg-transparent"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <PenLine size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMemory(m.id)}
                          aria-label={`Delete ${m.title || 'memory'}`}
                          className="jv-hover flex h-10 w-10 items-center justify-center rounded-xl border-0 bg-transparent"
                          style={{ color: '#c44747' }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <p
                      className="m-0 break-words text-[13.5px] leading-relaxed"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {m.content}
                    </p>
                  </div>

                  <div
                    className="mt-3 flex items-center justify-between border-t pt-2.5 text-[11.5px]"
                    style={{
                      borderColor: 'var(--border-soft)',
                      color: 'var(--text-faint)',
                    }}
                  >
                    <span className="capitalize">{m.sourceAssistant}</span>
                    <span>{formatChatLocalTime(m.updatedAt || m.createdAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="flex flex-col items-center justify-center rounded-2xl border px-6 py-14 text-center"
            style={{
              borderColor: 'var(--border-card)',
              backgroundColor: 'var(--bg-card-solid)',
            }}
          >
            <Database size={28} style={{ color: 'var(--text-faint)' }} aria-hidden="true" />
            <p className="mt-3 mb-1 text-[14.5px] font-medium">
              {query || filter !== 'all' ? 'No matching memories' : 'No memories saved yet'}
            </p>
            <p className="m-0 max-w-[360px] text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {query || filter !== 'all'
                ? 'Try clearing your search or switching category tabs.'
                : 'Ask Jarvis or Hania to remember something, or add a topic above.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
