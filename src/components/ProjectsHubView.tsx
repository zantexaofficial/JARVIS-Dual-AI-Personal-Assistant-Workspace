import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AssistantId, Project, ProjectKind, ProjectStatus } from '../types.ts';
import { filterProjects, formatRelativeTime } from '../utils/projects.ts';
import { ConfirmModal } from './ConfirmModal.tsx';

interface ProjectsHubViewProps {
  projects: Project[];
  activeAssistant: AssistantId;
  assistantDisplayName?: string;
  onOpenProject: (projectId: string) => void;
  onCreateProject: (input: {
    name: string;
    description: string;
    kind: ProjectKind;
    status: ProjectStatus;
    stack: string[];
    template: 'web' | 'python' | 'blank';
  }) => void;
  onUpdateProject: (
    projectId: string,
    patch: Partial<Pick<Project, 'name' | 'description' | 'kind' | 'status' | 'stack'>>,
  ) => void;
  onDeleteProject: (projectId: string) => void;
}

const STATUS_STYLE: Record<ProjectStatus, { label: string; bg: string; color: string }> = {
  active: { label: 'Active', bg: 'var(--status-ok-bg)', color: 'var(--status-ok-text)' },
  review: { label: 'Review', bg: 'var(--bg-active-soft)', color: 'var(--accent-strong)' },
  completed: { label: 'Completed', bg: 'var(--bg-subtle)', color: 'var(--text-secondary)' },
};

export const ProjectsHubView: React.FC<ProjectsHubViewProps> = ({
  projects,
  activeAssistant,
  assistantDisplayName,
  onOpenProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
}) => {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | ProjectKind>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  // Form fields
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formKind, setFormKind] = useState<ProjectKind>('product');
  const [formStatus, setFormStatus] = useState<ProjectStatus>('active');
  const [formStack, setFormStack] = useState('HTML, CSS, JavaScript');
  const [formTemplate, setFormTemplate] = useState<'web' | 'python' | 'blank'>('web');

  const recentProject = useMemo(() => {
    if (projects.length === 0) return null;
    return [...projects].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    )[0];
  }, [projects]);

  const filtered = useMemo(
    () => filterProjects(projects, { query, kind: kindFilter, status: statusFilter }),
    [projects, query, kindFilter, statusFilter],
  );

  const openCreateModal = () => {
    setEditing(null);
    setFormName('');
    setFormDesc('');
    setFormKind('product');
    setFormStatus('active');
    setFormStack('HTML, CSS, JavaScript');
    setFormTemplate('web');
    setModalOpen(true);
  };

  const openEditModal = (project: Project) => {
    setEditing(project);
    setFormName(project.name);
    setFormDesc(project.description);
    setFormKind(project.kind);
    setFormStatus(project.status);
    setFormStack(project.stack.join(', '));
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const name = formName.trim();
    if (!name) return;
    const stack = formStack
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);

    if (editing) {
      onUpdateProject(editing.id, {
        name,
        description: formDesc.trim() || 'Workspace project',
        kind: formKind,
        status: formStatus,
        stack,
      });
    } else {
      onCreateProject({
        name,
        description: formDesc.trim() || 'New workspace project',
        kind: formKind,
        status: formStatus,
        stack,
        template: formTemplate,
      });
    }
    setModalOpen(false);
  };

  const filterDefs: Array<{ id: 'all' | ProjectKind; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'product', label: 'Products' },
    { id: 'client', label: 'Client work' },
    { id: 'personal', label: 'Personal' },
  ];

  return (
    <main className="flex-1 overflow-y-auto bg-transparent">
      <div className="mx-auto max-w-[1120px] px-5 pt-6 pb-[calc(24px+env(safe-area-inset-bottom))] sm:px-8 md:pb-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="m-0 text-[30px] leading-tight font-extrabold tracking-[-0.03em]">
              Projects
            </h1>
            <p className="mt-1 text-[14px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Open a project to code with{' '}
              {assistantDisplayName || (activeAssistant === 'hania' ? 'HANIA' : 'JARVIS')} beside
              you.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className="flex h-[38px] w-full items-center gap-2 rounded-[11px] border px-3 sm:w-[230px]"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-faint)',
              }}
            >
              <Search size={15} />
              <input
                aria-label="Search projects"
                placeholder="Search projects"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </label>
            <div
              className="flex h-[38px] items-center rounded-[11px] border p-0.5"
              style={{
                backgroundColor: 'var(--bg-card-solid)',
                borderColor: 'var(--border-card)',
              }}
            >
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Card view"
                className="jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0"
                style={{
                  backgroundColor: viewMode === 'grid' ? 'var(--bg-active)' : 'transparent',
                  color: viewMode === 'grid' ? 'var(--accent-strong)' : 'var(--text-muted)',
                }}
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                className="jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0"
                style={{
                  backgroundColor: viewMode === 'list' ? 'var(--bg-active)' : 'transparent',
                  color: viewMode === 'list' ? 'var(--accent-strong)' : 'var(--text-muted)',
                }}
              >
                <List size={15} />
              </button>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="jv-press jv-focus flex h-[38px] items-center gap-2 rounded-[11px] border-0 px-4 text-[13px] font-extrabold text-white"
              style={{
                backgroundColor: 'var(--accent)',
                boxShadow: 'var(--shadow-cta)',
              }}
            >
              <Plus size={15} strokeWidth={2.5} /> New project
            </button>
          </div>
        </div>

        {/* CONTINUE WHERE YOU LEFT OFF card */}
        {recentProject && (
          <div
            onClick={() => onOpenProject(recentProject.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onOpenProject(recentProject.id);
            }}
            className="jv-card-lift fade-up jv-focus mt-5 flex cursor-pointer flex-col items-start gap-3.5 rounded-[20px] border p-4 sm:flex-row sm:items-center sm:gap-5 sm:px-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
            }}
          >
            <div className="relative h-16 w-16 shrink-0">
              <div
                className="aura-glow absolute -inset-2 rounded-full"
                style={{
                  background: 'radial-gradient(circle, rgba(242,122,61,.4), transparent 70%)',
                }}
              />
              <div
                className="aura-spin absolute inset-0 rounded-full"
                style={{
                  background:
                    'conic-gradient(from 0deg, #FFC48F, #F27A3D, #F2A5A0, #FFD79A, #FFC48F)',
                }}
              />
              <div
                className="absolute inset-1.5 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 30% 26%, rgba(255,255,255,.95), transparent 55%), linear-gradient(160deg, #FFD9B8, #F58A4B)',
                }}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div
                className="text-[11px] font-extrabold tracking-[0.1em]"
                style={{ color: 'var(--accent-strong)' }}
              >
                CONTINUE WHERE YOU LEFT OFF
              </div>
              <div className="mt-0.5 truncate text-[18px] font-extrabold tracking-tight">
                {recentProject.name}
              </div>
              <div className="mt-0.5 text-[13px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Last file{' '}
                <span className="font-mono text-[12px]" style={{ color: 'var(--text-primary)' }}>
                  {recentProject.lastFile || recentProject.files[0]?.name || '—'}
                </span>{' '}
                · {recentProject.files.filter((f) => f.type === 'file').length} files ·{' '}
                {formatRelativeTime(recentProject.updatedAt)}
              </div>
            </div>

            <span
              className="flex h-[38px] items-center gap-2 rounded-[11px] px-4 text-[13px] font-extrabold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Open project <ArrowRight size={15} />
            </span>
          </div>
        )}

        {/* Filters */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {filterDefs.map((f) => {
            const on = kindFilter === f.id;
            const count =
              f.id === 'all' ? projects.length : projects.filter((p) => p.kind === f.id).length;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setKindFilter(f.id)}
                className="jv-press jv-focus flex h-8 items-center gap-2 rounded-full border px-3.5 text-[13px] font-bold transition-all"
                style={{
                  backgroundColor: on ? 'var(--text-primary)' : 'var(--bg-card)',
                  borderColor: on ? 'var(--text-primary)' : 'var(--border-card)',
                  color: on ? 'var(--bg-titlebar)' : 'var(--text-secondary)',
                  boxShadow: on ? 'var(--shadow-card)' : 'none',
                }}
              >
                {f.label}
                <span className="text-[11px] font-extrabold opacity-75">{count}</span>
              </button>
            );
          })}

          <div className="flex-1" />

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
            className="jv-focus h-8 rounded-full border px-3 text-[12.5px] font-bold outline-none"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
              color: 'var(--text-secondary)',
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="review">Review</option>
            <option value="completed">Completed</option>
          </select>
        </div>

        {/* Projects Grid / List */}
        {viewMode === 'grid' ? (
          <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <button
              type="button"
              onClick={openCreateModal}
              className="jv-hover jv-focus flex min-h-[158px] flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed px-4 text-center transition-colors"
              style={{
                borderColor: 'var(--border-dashed)',
                backgroundColor: 'rgba(255,255,255,0.28)',
                color: 'var(--text-muted)',
              }}
            >
              <span
                className="flex h-9 w-9 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--bg-active-soft)',
                  color: 'var(--accent-strong)',
                }}
              >
                <Plus size={18} />
              </span>
              <span className="text-[13px] font-extrabold">Start a new project</span>
              <span className="text-[12px] font-semibold" style={{ color: 'var(--text-faint)' }}>
                Blank, web app, or Python starter
              </span>
            </button>

            {filtered.map((p, idx) => {
              const st = STATUS_STYLE[p.status];
              return (
                <article
                  key={p.id}
                  onClick={() => onOpenProject(p.id)}
                  className="jv-card-lift fade-up group flex min-h-[158px] cursor-pointer flex-col rounded-[18px] border p-4"
                  style={{
                    animationDelay: `${Math.min(idx, 6) * 45}ms`,
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-card)',
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] text-[15px] font-extrabold text-white"
                      style={{ background: p.tileGradient, boxShadow: '0 3px 10px rgba(120,50,20,0.22)' }}
                    >
                      {p.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-[14px] font-extrabold">{p.name}</h2>
                      <div
                        className="text-[12px] font-medium"
                        style={{ color: 'var(--text-faint)' }}
                      >
                        {st.label} · {formatRelativeTime(p.updatedAt)}
                      </div>
                    </div>
                  </div>

                  <p
                    className="mt-2.5 line-clamp-2 text-[12.5px] leading-relaxed font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {p.description}
                  </p>

                  <div className="flex-1" />

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div
                      className="min-w-0 truncate text-[12px] font-medium"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {p.stack.slice(0, 3).join(' · ') || 'General'}
                    </div>

                    <div className="flex items-center gap-1 opacity-80 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label={`Edit ${p.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(p);
                        }}
                        className="jv-hover jv-focus flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent"
                        style={{ color: 'var(--text-icon)' }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${p.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(p);
                        }}
                        className="jv-hover jv-focus flex h-7 w-7 items-center justify-center rounded-lg border-0 bg-transparent"
                        style={{ color: 'var(--status-danger)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div
            className="mt-4 overflow-x-auto rounded-[18px] border"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
            }}
          >
            <table className="w-full min-w-[620px] border-collapse text-left text-[13px]">
              <thead>
                <tr
                  className="border-b text-[11px] font-extrabold tracking-[0.08em] uppercase"
                  style={{
                    borderColor: 'var(--border-soft)',
                    color: 'var(--text-faint)',
                  }}
                >
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Stack</th>
                  <th className="px-4 py-3">Modified</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const st = STATUS_STYLE[p.status];
                  return (
                    <tr
                      key={p.id}
                      onClick={() => onOpenProject(p.id)}
                      className="jv-hover cursor-pointer border-b last:border-b-0"
                      style={{ borderColor: 'var(--border-soft)' }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[13px] font-extrabold text-white"
                            style={{ background: p.tileGradient }}
                          >
                            {p.name.charAt(0).toUpperCase()}
                          </span>
                          <div>
                            <div className="font-extrabold">{p.name}</div>
                            <div
                              className="max-w-[280px] truncate text-[12px] font-medium"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {p.description}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-extrabold"
                          style={{ backgroundColor: st.bg, color: st.color }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[12px] font-semibold">
                        {p.stack.join(', ') || '—'}
                      </td>
                      <td
                        className="px-4 py-3 text-[12px] font-semibold"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatRelativeTime(p.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(p);
                            }}
                            aria-label={`Edit ${p.name}`}
                            className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
                            style={{ color: 'var(--text-icon)' }}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTarget(p);
                            }}
                            aria-label={`Delete ${p.name}`}
                            className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
                            style={{ color: 'var(--status-danger)' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filtered.length === 0 && (
          <div
            className="mt-8 flex flex-col items-center rounded-2xl border py-12 text-center"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-card)',
            }}
          >
            <FolderOpen size={28} style={{ color: 'var(--text-faint)' }} />
            <div className="mt-3 text-[15px] font-extrabold">No matching projects</div>
            <p className="mt-1 text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Try adjusting your search or create a new project.
            </p>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="fade-up w-full max-w-lg rounded-2xl border p-6"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-menu)',
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] font-extrabold tracking-tight">
                {editing ? 'Edit project' : 'Create new project'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="jv-hover jv-focus flex h-8 w-8 items-center justify-center rounded-lg border-0 bg-transparent"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <label className="block">
                <span className="mb-1 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  Project name
                </span>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. portfolio-site"
                  className="jv-focus h-9 w-full rounded-[10px] border px-3 text-[13.5px] font-semibold outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  Description
                </span>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="What are you building?"
                  className="jv-focus w-full resize-none rounded-[10px] border p-3 text-[13.5px] font-medium outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                    Category
                  </span>
                  <select
                    value={formKind}
                    onChange={(e) => setFormKind(e.target.value as ProjectKind)}
                    className="jv-focus h-9 w-full rounded-[10px] border px-3 text-[13px] font-semibold outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-input)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="product">Product</option>
                    <option value="client">Client work</option>
                    <option value="personal">Personal</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                    Status
                  </span>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as ProjectStatus)}
                    className="jv-focus h-9 w-full rounded-[10px] border px-3 text-[13px] font-semibold outline-none"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-input)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="active">Active</option>
                    <option value="review">Review</option>
                    <option value="completed">Completed</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                  Tags / stack (comma-separated)
                </span>
                <input
                  value={formStack}
                  onChange={(e) => setFormStack(e.target.value)}
                  placeholder="HTML, CSS, JavaScript"
                  className="jv-focus h-9 w-full rounded-[10px] border px-3 text-[13px] font-semibold outline-none"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-input)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              {!editing && (
                <div>
                  <span className="mb-1.5 block text-[12px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                    Starter template
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['web', 'Web Preview'],
                        ['python', 'Python'],
                        ['blank', 'Blank'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setFormTemplate(id)}
                        className="jv-focus h-9 rounded-[10px] border text-[12.5px] font-bold"
                        style={{
                          backgroundColor:
                            formTemplate === id ? 'var(--bg-active)' : 'var(--bg-input)',
                          borderColor:
                            formTemplate === id ? 'var(--accent)' : 'var(--border-input)',
                          color:
                            formTemplate === id ? 'var(--accent-strong)' : 'var(--text-secondary)',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="jv-hover jv-focus h-9 rounded-xl border px-4 text-[13px] font-bold"
                style={{
                  backgroundColor: 'var(--bg-card-solid)',
                  borderColor: 'var(--border-input)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="jv-focus h-9 rounded-xl border-0 px-5 text-[13px] font-extrabold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {editing ? 'Save changes' : 'Create project'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="Delete project?"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" and all of its files will be permanently deleted.`
            : ''
        }
        confirmLabel="Delete project"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteProject(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </main>
  );
};
