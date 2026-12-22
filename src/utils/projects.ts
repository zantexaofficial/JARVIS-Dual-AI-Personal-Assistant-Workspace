import type { Project, ProjectFileNode, ProjectKind, ProjectStatus } from '../types.ts';
import { detectLanguage } from './syntax.ts';

export function normalizeRelativePath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned;
}

export function getParentPath(path: string): string {
  const norm = normalizeRelativePath(path);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? '' : norm.slice(0, idx);
}

export function getBaseName(path: string): string {
  const norm = normalizeRelativePath(path);
  const idx = norm.lastIndexOf('/');
  return idx === -1 ? norm : norm.slice(idx + 1);
}

export function createFileNode(
  rawPath: string,
  content = '',
): ProjectFileNode {
  const path = normalizeRelativePath(rawPath);
  const name = getBaseName(path);
  return {
    id: `f_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    path,
    type: 'file',
    content,
    language: detectLanguage(name),
    modified: false,
    updatedAt: new Date().toISOString(),
  };
}

export function createFolderNode(rawPath: string): ProjectFileNode {
  const path = normalizeRelativePath(rawPath);
  return {
    id: `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: getBaseName(path),
    path,
    type: 'folder',
    updatedAt: new Date().toISOString(),
  };
}

export interface TreeRow {
  node: ProjectFileNode;
  depth: number;
}

export function buildSortedTreeRows(
  files: ProjectFileNode[],
  expandedFolders: Record<string, boolean>,
): TreeRow[] {
  const byParent = new Map<string, ProjectFileNode[]>();
  for (const node of files) {
    const parent = getParentPath(node.path);
    const arr = byParent.get(parent) ?? [];
    arr.push(node);
    byParent.set(parent, arr);
  }
  for (const arr of byParent.values()) {
    arr.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  const rows: TreeRow[] = [];
  const walk = (parent: string, depth: number) => {
    const children = byParent.get(parent) ?? [];
    for (const child of children) {
      rows.push({ node: child, depth });
      if (child.type === 'folder' && expandedFolders[child.path]) {
        walk(child.path, depth + 1);
      }
    }
  };
  walk('', 0);
  return rows;
}

export function upsertFileInProject(
  project: Project,
  rawPath: string,
  content: string,
  modified = true,
): Project {
  const path = normalizeRelativePath(rawPath);
  if (!path) return project;
  const now = new Date().toISOString();

  // Ensure parent folders exist
  const segments = path.split('/');
  const nextFiles = [...project.files];
  for (let i = 1; i < segments.length; i++) {
    const folderPath = segments.slice(0, i).join('/');
    if (!nextFiles.some((f) => f.type === 'folder' && f.path === folderPath)) {
      nextFiles.push({
        id: `d_${Math.random().toString(36).slice(2, 9)}`,
        name: segments[i - 1],
        path: folderPath,
        type: 'folder',
        updatedAt: now,
      });
    }
  }

  const existingIdx = nextFiles.findIndex((f) => f.type === 'file' && f.path === path);
  if (existingIdx >= 0) {
    nextFiles[existingIdx] = {
      ...nextFiles[existingIdx],
      content,
      modified,
      language: detectLanguage(getBaseName(path)),
      updatedAt: now,
    };
  } else {
    nextFiles.push({
      ...createFileNode(path, content),
      modified,
      updatedAt: now,
    });
  }

  return {
    ...project,
    files: nextFiles,
    lastFile: path,
    updatedAt: now,
  };
}

export function deleteNodeFromProject(project: Project, pathToDelete: string): Project {
  const norm = normalizeRelativePath(pathToDelete);
  const prefix = `${norm}/`;
  const nextFiles = project.files.filter(
    (f) => f.path !== norm && !f.path.startsWith(prefix),
  );
  return {
    ...project,
    files: nextFiles,
    lastFile:
      project.lastFile === norm || project.lastFile?.startsWith(prefix)
        ? nextFiles.find((f) => f.type === 'file')?.path
        : project.lastFile,
    updatedAt: new Date().toISOString(),
  };
}

export function filterProjects(
  projects: Project[],
  options: {
    query: string;
    kind: 'all' | ProjectKind;
    status?: 'all' | ProjectStatus;
  },
): Project[] {
  const q = options.query.trim().toLowerCase();
  return [...projects]
    .filter((p) => {
      if (options.kind !== 'all' && p.kind !== options.kind) return false;
      if (options.status && options.status !== 'all' && p.status !== options.status) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.stack.some((s) => s.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const diffMs = Math.max(0, nowMs - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Edited just now';
  if (mins < 60) return `Edited ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs === 1 ? 'Edited today' : `Edited ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Edited yesterday';
  if (days < 7) return `Edited ${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return 'Edited last week';
  return `Edited ${weeks} weeks ago`;
}

export function buildProjectPreviewHtml(project: Project): string | null {
  const htmlFile =
    project.files.find((f) => f.type === 'file' && f.path === 'index.html') ||
    project.files.find((f) => f.type === 'file' && f.name.toLowerCase().endsWith('.html'));

  if (!htmlFile || htmlFile.content === undefined) return null;

  let html = htmlFile.content;
  const cssFiles = project.files.filter(
    (f) => f.type === 'file' && f.name.toLowerCase().endsWith('.css'),
  );
  const jsFiles = project.files.filter(
    (f) => f.type === 'file' && f.name.toLowerCase().endsWith('.js'),
  );

  // Bridge console logs/errors back to parent IDE console via postMessage
  const consoleShim = `<script>
(function() {
  function send(level, args) {
    try {
      var text = Array.prototype.slice.call(args).map(function(a) {
        if (typeof a === 'object') { try { return JSON.stringify(a); } catch(e) { return String(a); } }
        return String(a);
      }).join(' ');
      parent.postMessage({ source: 'jarvis-preview', level: level, text: text }, '*');
    } catch(e) {}
  }
  var origLog = console.log, origWarn = console.warn, origErr = console.error;
  console.log = function() { send('log', arguments); origLog.apply(console, arguments); };
  console.warn = function() { send('warn', arguments); origWarn.apply(console, arguments); };
  console.error = function() { send('error', arguments); origErr.apply(console, arguments); };
  window.addEventListener('error', function(e) { send('error', [e.message + (e.lineno ? ' (line ' + e.lineno + ')' : '')]); });
})();
</script>`;

  const inlineCss = cssFiles.map((c) => `<style>/* ${c.path} */\n${c.content ?? ''}</style>`).join('\n');
  const inlineJs = jsFiles
    .map((j) => `<script>/* ${j.path} */\ntry {\n${j.content ?? ''}\n} catch (err) { console.error(err.message); }</script>`)
    .join('\n');

  // Remove external refs to local css/js files so inline versions run cleanly inside srcdoc
  for (const c of cssFiles) {
    const escaped = c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`<link[^>]*href=["']\\.?/?${escaped}["'][^>]*>`, 'gi'), '');
  }
  for (const j of jsFiles) {
    const escaped = j.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`<script[^>]*src=["']\\.?/?${escaped}["'][^>]*>\\s*<\\/script>`, 'gi'), '');
  }

  if (html.includes('</head>')) {
    html = html.replace('</head>', `${consoleShim}\n${inlineCss}\n</head>`);
  } else {
    html = `${consoleShim}\n${inlineCss}\n${html}`;
  }

  if (html.includes('</body>')) {
    html = html.replace('</body>', `${inlineJs}\n</body>`);
  } else {
    html = `${html}\n${inlineJs}`;
  }

  return html;
}
