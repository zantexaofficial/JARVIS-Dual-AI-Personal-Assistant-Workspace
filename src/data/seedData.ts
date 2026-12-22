import type { Conversation, MemoryItem, Project } from '../types.ts';
import { DEFAULT_SETTINGS } from '../utils/settings.ts';
import type { PersistedState } from '../utils/storage.ts';

const NOW = new Date().toISOString();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

export const SEED_MEMORIES: MemoryItem[] = [
  {
    id: 'mem_seed_1',
    content: 'Prefers direct, practical answers with clean code and zero fluff.',
    category: 'preference',
    sourceAssistant: 'jarvis',
    createdAt: daysAgo(5),
    updatedAt: daysAgo(5),
  },
  {
    id: 'mem_seed_2',
    content: 'Primary flagship project is naya-bazar, a multi-vendor marketplace.',
    category: 'project',
    sourceAssistant: 'jarvis',
    createdAt: daysAgo(4),
    updatedAt: daysAgo(4),
  },
  {
    id: 'mem_seed_3',
    content: 'Both JARVIS and HANIA share English, Urdu, and Roman Urdu fluency.',
    category: 'workflow',
    sourceAssistant: 'hania',
    createdAt: daysAgo(2),
    updatedAt: daysAgo(2),
  },
];

export const SEED_PROJECTS: Project[] = [
  {
    id: 'proj_naya_bazar',
    name: 'naya-bazar',
    description: 'Multi-vendor marketplace for the Pakistani market with interactive product preview.',
    kind: 'product',
    status: 'review',
    stack: ['HTML', 'CSS', 'JavaScript'],
    tileGradient: 'linear-gradient(160deg,#F58A4B,#C2511F)',
    lastFile: 'index.html',
    agentPending: 1,
    createdAt: daysAgo(12),
    updatedAt: hoursAgo(2),
    files: [
      { id: 'd_nb_src', name: 'src', path: 'src', type: 'folder', updatedAt: hoursAgo(2) },
      { id: 'd_nb_comp', name: 'components', path: 'src/components', type: 'folder', updatedAt: hoursAgo(2) },
      {
        id: 'f_nb_html',
        name: 'index.html',
        path: 'index.html',
        type: 'file',
        language: 'HTML',
        updatedAt: hoursAgo(2),
        content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Naya Bazar — Featured Product</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="shell">
    <header class="nav">
      <div class="brand">Naya Bazar</div>
      <span class="cart-pill">Cart: <strong id="cartCount">0</strong></span>
    </header>
    <article class="card">
      <div class="badge">Verified Seller · CraftHouse PK</div>
      <h1>Handwoven Cotton Kurta</h1>
      <p class="desc">Breathable summer cotton crafted by local artisans with fine collar stitching.</p>
      <div class="meta">
        <span class="price">Rs. 3,450</span>
        <span class="rating">★ 4.8</span>
      </div>
      <button id="addBtn">Add to cart</button>
    </article>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
      },
      {
        id: 'f_nb_css',
        name: 'styles.css',
        path: 'styles.css',
        type: 'file',
        language: 'CSS',
        updatedAt: hoursAgo(2),
        content: `body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: #F7ECDF;
  color: #2A1F17;
  display: flex;
  justify-content: center;
  padding: 28px 16px;
}
.shell { width: 100%; max-width: 440px; }
.nav {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 18px;
}
.brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
.cart-pill {
  background: #FFFFFF;
  border: 1px solid #EBD3BC;
  padding: 6px 12px;
  border-radius: 99px;
  font-size: 13px;
}
.card {
  background: #FFFFFF;
  border: 1px solid #EBD3BC;
  border-radius: 20px;
  padding: 22px;
  box-shadow: 0 10px 26px rgba(120, 60, 20, 0.10);
}
.badge {
  display: inline-block;
  background: #FBE3D0;
  color: #B4481A;
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 99px;
}
h1 { margin: 12px 0 8px; font-size: 24px; }
.desc { margin: 0 0 16px; color: #6B5444; line-height: 1.5; font-size: 14px; }
.meta { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
.price { font-size: 20px; font-weight: 800; }
.rating { font-weight: 700; color: #8A5A0A; }
button {
  width: 100%;
  height: 44px;
  border: 0;
  border-radius: 12px;
  background: #C2511F;
  color: #FFFFFF;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
button:hover { background: #B4481A; }`,
      },
      {
        id: 'f_nb_js',
        name: 'app.js',
        path: 'app.js',
        type: 'file',
        language: 'JavaScript',
        updatedAt: hoursAgo(2),
        content: `let count = 0;
const btn = document.getElementById('addBtn');
const counter = document.getElementById('cartCount');

btn.addEventListener('click', () => {
  count += 1;
  counter.textContent = String(count);
  console.log('Added item to cart. Total items:', count);
});

console.log('Naya Bazar preview ready.');`,
      },
      {
        id: 'f_nb_card',
        name: 'ProductCard.tsx',
        path: 'src/components/ProductCard.tsx',
        type: 'file',
        language: 'TypeScript React',
        modified: true,
        updatedAt: hoursAgo(2),
        content: `import { VendorBadge } from './VendorBadge';

type Product = {
  id: string;
  title: string;
  price: number;
  image: string;
  vendor: { name: string; verified?: boolean };
  rating: number;
};

type Props = { product: Product; onAdd: (id: string) => void };

// Product card used on the home and category pages
export function ProductCard({ product, onAdd }: Props) {
  const { id, title, price, image, vendor, rating } = product;

  return (
    <article className="card">
      <img src={image} alt={title} loading="lazy" />
      <VendorBadge name={vendor.name} verified={vendor.verified} />
      <h3>{title}</h3>
      <div className="meta">
        <span>Rs. {price.toLocaleString()}</span>
        <span>★ {rating.toFixed(1)}</span>
      </div>
      <button onClick={() => onAdd(id)}>Add to cart</button>
    </article>
  );
}`,
      },
      {
        id: 'f_nb_badge',
        name: 'VendorBadge.tsx',
        path: 'src/components/VendorBadge.tsx',
        type: 'file',
        language: 'TypeScript React',
        updatedAt: hoursAgo(3),
        content: `type Props = { name: string; verified?: boolean };

export function VendorBadge({ name, verified = false }: Props) {
  return (
    <span className="vendor">
      {name}
      {verified && <i aria-label="Verified seller">✓</i>}
    </span>
  );
}`,
      },
      {
        id: 'f_nb_pkg',
        name: 'package.json',
        path: 'package.json',
        type: 'file',
        language: 'JSON',
        updatedAt: daysAgo(2),
        content: `{
  "name": "naya-bazar",
  "private": true,
  "version": "1.0.0",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build"
  }
}`,
      },
      {
        id: 'f_nb_readme',
        name: 'README.md',
        path: 'README.md',
        type: 'file',
        language: 'Markdown',
        updatedAt: daysAgo(2),
        content: `# Naya Bazar

Multi-vendor marketplace starter project.

- Open \`index.html\` and press **Run** for the live interactive preview.
- Edit \`styles.css\` or \`app.js\` and hit **Save** to update instantly.`,
      },
    ],
  },
  {
    id: 'proj_jarvis_web',
    name: 'jarvis-workspace',
    description: 'Dual-personality AI assistant shell with the Aura home stage and Live Voice.',
    kind: 'personal',
    status: 'active',
    stack: ['React', 'TypeScript'],
    tileGradient: 'linear-gradient(160deg,#F2A5A0,#D9694F)',
    lastFile: 'config.json',
    createdAt: daysAgo(9),
    updatedAt: hoursAgo(5),
    files: [
      {
        id: 'f_jw_cfg',
        name: 'config.json',
        path: 'config.json',
        type: 'file',
        language: 'JSON',
        updatedAt: hoursAgo(5),
        content: `{
  "app": "JARVIS",
  "personalities": ["JARVIS", "HANIA"],
  "sharedMemory": true,
  "theme": "warm-cream"
}`,
      },
      {
        id: 'f_jw_py',
        name: 'assistant.py',
        path: 'assistant.py',
        type: 'file',
        language: 'Python',
        updatedAt: daysAgo(1),
        content: `class DualAssistant:
    def __init__(self, active: str = "jarvis"):
        self.active = active
        self.memory = []

    def switch(self, persona: str) -> None:
        if persona not in ("jarvis", "hania"):
            raise ValueError("Unknown assistant")
        self.active = persona

    def remember(self, note: str) -> None:
        self.memory.append(note)`,
      },
    ],
  },
  {
    id: 'proj_bise_portal',
    name: 'bise-portal',
    description: 'Answer copy evaluation portal where examiners check papers with structured marking.',
    kind: 'client',
    status: 'active',
    stack: ['React', 'Rubrics'],
    tileGradient: 'linear-gradient(160deg,#E9A25A,#B4481A)',
    lastFile: 'README.md',
    createdAt: daysAgo(14),
    updatedAt: daysAgo(1),
    files: [
      {
        id: 'f_bp_md',
        name: 'README.md',
        path: 'README.md',
        type: 'file',
        language: 'Markdown',
        updatedAt: daysAgo(1),
        content: `# BISE Evaluation Portal

Structured marking workflow for exam sheets with transparent rubric checks.`,
      },
    ],
  },
  {
    id: 'proj_salu_assistant',
    name: 'salu-ai-assistant',
    description: 'Campus assistant proposal and service architecture for student Q&A.',
    kind: 'client',
    status: 'review',
    stack: ['Architecture', 'Docs'],
    tileGradient: 'linear-gradient(160deg,#F0B36E,#C2511F)',
    lastFile: 'proposal.md',
    createdAt: daysAgo(10),
    updatedAt: daysAgo(3),
    files: [
      {
        id: 'f_sa_md',
        name: 'proposal.md',
        path: 'proposal.md',
        type: 'file',
        language: 'Markdown',
        updatedAt: daysAgo(3),
        content: `# SALU Campus Assistant\n\nUnified voice and web guide for admissions, schedules, and department contacts.`,
      },
    ],
  },
  {
    id: 'proj_bayt_hikmah',
    name: 'bayt-al-hikmah',
    description: 'Digital library installable as a progressive web app with offline reading.',
    kind: 'client',
    status: 'completed',
    stack: ['PWA', 'Library'],
    tileGradient: 'linear-gradient(160deg,#D9A07A,#9B3F1B)',
    lastFile: 'README.md',
    createdAt: daysAgo(20),
    updatedAt: daysAgo(6),
    files: [
      {
        id: 'f_bh_md',
        name: 'README.md',
        path: 'README.md',
        type: 'file',
        language: 'Markdown',
        updatedAt: daysAgo(6),
        content: `# Bayt al-Hikmah\n\nOffline-friendly catalog and reading room.`,
      },
    ],
  },
  {
    id: 'proj_med_billing',
    name: 'medical-store-billing',
    description: 'Billing and inventory workflow designed for high-speed pharmacy counters.',
    kind: 'product',
    status: 'active',
    stack: ['Web', 'Billing'],
    tileGradient: 'linear-gradient(160deg,#F2A5A0,#C2511F)',
    lastFile: 'billing.py',
    createdAt: daysAgo(18),
    updatedAt: daysAgo(7),
    files: [
      {
        id: 'f_mb_py',
        name: 'billing.py',
        path: 'billing.py',
        type: 'file',
        language: 'Python',
        updatedAt: daysAgo(7),
        content: `def calculate_total(items, discount_pct=0.0):
    subtotal = sum(item["qty"] * item["price"] for item in items)
    return round(subtotal * (1 - discount_pct / 100), 2)`,
      },
    ],
  },
];

export const SEED_CONVERSATIONS: Conversation[] = [
  {
    id: 'conv_welcome',
    title: 'New Aura Session',
    pinned: true,
    archived: false,
    createdAt: NOW,
    updatedAt: NOW,
    messages: [],
    tasks: [],
  },
  {
    id: 'conv_bazar_plan',
    title: 'Naya Bazar build plan',
    pinned: true,
    archived: false,
    projectId: 'proj_naya_bazar',
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
    messages: [
      {
        id: 'm_bp_1',
        role: 'user',
        content: 'Outline the top 3 priorities for the Naya Bazar product card.',
        timestamp: daysAgo(1),
        via: 'typed',
        status: 'done',
      },
      {
        id: 'm_bp_2',
        role: 'assistant',
        assistantId: 'jarvis',
        content:
          'Here are the three highest-impact improvements:\n\n1. **Verified vendor badge** directly beneath the thumbnail to build trust.\n2. **Lazy-loaded product images** (`loading="lazy"`) for fast mobile browsing.\n3. **Clear PKR price & rating row** above a full-width primary action button.',
        timestamp: daysAgo(1),
        via: 'typed',
        status: 'done',
      },
      {
        id: 'm_bp_3',
        role: 'assistant',
        assistantId: 'hania',
        content:
          'I also kept the note in shared memory — whenever you open `ProductCard.tsx` in the IDE, I can help refine the spacing or contrast for mobile shoppers too.',
        timestamp: daysAgo(1),
        via: 'typed',
        status: 'done',
      },
    ],
    tasks: [{ id: 't_bp_1', text: 'Add lazy loading to images', done: true }],
  },
  {
    id: 'conv_plan_day',
    title: 'Plan my day',
    pinned: false,
    archived: false,
    createdAt: hoursAgo(3),
    updatedAt: hoursAgo(3),
    messages: [
      {
        id: 'm_pd_1',
        role: 'user',
        content: 'Give me a focused afternoon schedule.',
        timestamp: hoursAgo(3),
        via: 'typed',
        status: 'done',
      },
      {
        id: 'm_pd_2',
        role: 'assistant',
        assistantId: 'hania',
        content:
          'Let’s keep it calm and achievable:\n\n- **Block 1 (45 min):** Finish the `naya-bazar` product preview polish.\n- **Block 2 (15 min):** Quick break, hydrate, step away from the screen.\n- **Block 3 (40 min):** Review open client tasks in Projects Hub.',
        timestamp: hoursAgo(3),
        via: 'typed',
        status: 'done',
      },
    ],
    tasks: [],
  },
];

export const INITIAL_STATE: PersistedState = {
  version: 1,
  activeAssistant: 'jarvis',
  conversations: SEED_CONVERSATIONS,
  memories: SEED_MEMORIES,
  projects: SEED_PROJECTS,
  settings: DEFAULT_SETTINGS,
};
