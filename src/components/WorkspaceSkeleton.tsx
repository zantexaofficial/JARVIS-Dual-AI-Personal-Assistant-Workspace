import React from 'react';
import { Moon, Sun } from 'lucide-react';

interface WorkspaceSkeletonProps {
  effectiveTheme: 'light' | 'dark';
  onToggleTheme?: () => void;
  statusText?: string;
}

const SIDEBAR_RECENT_WIDTHS = ['82%', '68%', '76%', '61%', '72%'];

const SkeletonBlock: React.FC<{
  className?: string;
  delayMs?: number;
  style?: React.CSSProperties;
}> = ({ className = '', delayMs = 0, style }) => (
  <div
    aria-hidden="true"
    className={`jv-skeleton ${className}`}
    style={
      {
        '--sk-delay': `${delayMs}ms`,
        ...style,
      } as React.CSSProperties
    }
  />
);

export const WorkspaceSkeleton: React.FC<WorkspaceSkeletonProps> = ({
  effectiveTheme,
  onToggleTheme,
  statusText = 'Preparing workspace',
}) => {
  const isDarkUi = effectiveTheme === 'dark';
  const topButtonBg = isDarkUi ? '#241810' : 'var(--bg-card-solid)';
  const topButtonShadow = isDarkUi
    ? '0 2px 10px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.05)'
    : '0 1px 4px rgba(42, 31, 23, 0.08), 0 0 0 1px rgba(42, 31, 23, 0.05)';

  return (
    <div
      data-testid="workspace-skeleton"
      role="status"
      aria-busy="true"
      aria-label={statusText}
      className="flex h-[100dvh] max-h-[100dvh] w-full overflow-hidden overscroll-none select-none pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <span className="sr-only">{statusText}…</span>

      {/* Desktop Left Floating Sidebar Skeleton (exact match to PrimarySidebar 272px geometry) */}
      <aside
        aria-hidden="true"
        className="hidden shrink-0 flex-col overflow-hidden rounded-[24px] border lg:my-2.5 lg:ml-2.5 lg:flex lg:w-[272px]"
        style={{
          backgroundColor: 'var(--bg-sidebar)',
          borderColor: 'var(--border-soft)',
          boxShadow: isDarkUi
            ? '0 8px 30px rgba(0, 0, 0, 0.45)'
            : '0 4px 22px rgba(42, 31, 23, 0.08)',
        }}
      >
        {/* Brand Title & Collapse Action */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-3">
          <SkeletonBlock className="h-6 w-24 rounded-lg" delayMs={0} />
          <SkeletonBlock className="h-8 w-8 rounded-full" delayMs={60} />
        </div>

        {/* Workspace Quick Nav Tabs */}
        <div className="grid shrink-0 grid-cols-6 gap-1 px-3 pb-3">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock
              key={i}
              className="h-9 rounded-xl"
              delayMs={40 + i * 45}
            />
          ))}
        </div>

        {/* Scrollable Pinned & Recents List */}
        <div className="min-h-0 flex-1 overflow-hidden px-3 pt-1">
          <div className="flex items-center justify-between px-2 py-2">
            <SkeletonBlock className="h-3 w-12 rounded-md" delayMs={80} />
            <SkeletonBlock className="h-3.5 w-3.5 rounded" delayMs={100} />
          </div>

          <div className="space-y-1.5 px-1 pb-3">
            {[0, 1].map((idx) => (
              <div key={idx} className="flex h-10 items-center gap-3 px-2">
                <SkeletonBlock className="h-4 w-4 shrink-0 rounded-md" delayMs={110 + idx * 50} />
                <SkeletonBlock
                  className="h-3.5 rounded-md"
                  delayMs={130 + idx * 50}
                  style={{ width: idx === 0 ? '64%' : '52%' }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-2 pt-3 pb-2">
            <SkeletonBlock className="h-3 w-14 rounded-md" delayMs={160} />
            <SkeletonBlock className="h-4 w-4 rounded-full" delayMs={180} />
          </div>

          <div className="space-y-1.5 px-1">
            {SIDEBAR_RECENT_WIDTHS.map((width, idx) => (
              <div key={idx} className="flex h-10 items-center px-2">
                <SkeletonBlock
                  className="h-3.5 rounded-md"
                  delayMs={180 + idx * 55}
                  style={{ width }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Dock: [Settings] [Search Pill] [New Chat] */}
        <div className="flex shrink-0 items-center gap-2.5 px-4 pt-2 pb-[calc(14px+env(safe-area-inset-bottom))]">
          <SkeletonBlock className="h-11 w-11 shrink-0 rounded-full" delayMs={260} />
          <SkeletonBlock className="h-11 min-w-0 flex-1 rounded-full" delayMs={300} />
          <SkeletonBlock className="h-11 w-11 shrink-0 rounded-full" delayMs={340} />
        </div>
      </aside>

      {/* Right Workspace Column */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Bar Skeleton (exact h-[58px] md:h-[52px] 3-column grid + safe-area top) */}
        <header className="grid h-[calc(58px+env(safe-area-inset-top))] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3.5 pt-[env(safe-area-inset-top)] md:h-[calc(52px+env(safe-area-inset-top))] md:px-4">
          {/* Left slot: Mobile drawer trigger skeleton + desktop header title skeleton */}
          <div className="flex min-w-0 items-center gap-2">
            <div
              className="flex h-[42px] w-[42px] items-center justify-center rounded-full md:h-9 md:w-9 lg:hidden"
              style={{ backgroundColor: topButtonBg, boxShadow: topButtonShadow }}
            >
              <SkeletonBlock className="h-4 w-4 rounded" delayMs={40} />
            </div>
            <SkeletonBlock className="hidden h-3.5 w-32 rounded-md lg:block" delayMs={80} />
          </div>

          {/* Center slot: Assistant Switcher Capsule Skeleton */}
          <div
            className="flex h-[42px] shrink-0 items-center gap-1 rounded-full p-1 md:h-9"
            style={{ backgroundColor: topButtonBg, boxShadow: topButtonShadow }}
          >
            <SkeletonBlock className="h-full w-[68px] rounded-full" delayMs={90} />
            <SkeletonBlock className="h-full w-[66px] rounded-full" delayMs={140} />
          </div>

          {/* Right slot: Theme toggle + Right Action Capsule Skeleton */}
          <div className="flex items-center justify-end gap-2">
            {onToggleTheme && (
              <button
                type="button"
                data-testid="skeleton-theme-toggle"
                onClick={onToggleTheme}
                aria-label={`Switch to ${isDarkUi ? 'light' : 'dark'} theme`}
                title={`Switch to ${isDarkUi ? 'light' : 'dark'} theme`}
                className="jv-press jv-focus flex h-[42px] w-[42px] items-center justify-center rounded-full border-0 md:h-9 md:w-9"
                style={{
                  backgroundColor: topButtonBg,
                  color: 'var(--text-primary)',
                  boxShadow: topButtonShadow,
                }}
              >
                {isDarkUi ? <Sun size={16} strokeWidth={1.9} /> : <Moon size={16} strokeWidth={1.9} />}
              </button>
            )}
            <div className="flex items-center gap-[2px]">
              <div
                className="flex h-[42px] w-[44px] items-center justify-center rounded-l-full rounded-r-[8px] md:h-9 md:w-10"
                style={{ backgroundColor: topButtonBg, boxShadow: topButtonShadow }}
              >
                <SkeletonBlock className="h-4 w-4 rounded-full" delayMs={120} />
              </div>
              <div
                className="flex h-[42px] w-[44px] items-center justify-center rounded-r-full rounded-l-[8px] md:h-9 md:w-10"
                style={{ backgroundColor: topButtonBg, boxShadow: topButtonShadow }}
              >
                <SkeletonBlock className="h-4 w-4 rounded" delayMs={170} />
              </div>
            </div>
          </div>
        </header>

        {/* Seamless Rounded Sheet Skeleton matching HomeView */}
        <div
          className="aura-sheet-bg flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[28px] border-0 md:mx-2.5 md:mb-2.5 md:rounded-[24px] md:border"
          style={{
            borderColor: 'var(--border-soft)',
            boxShadow: isDarkUi
              ? '0 8px 32px rgba(0, 0, 0, 0.45)'
              : '0 -1px 16px rgba(42, 31, 23, 0.04)',
          }}
        >
          {/* Centered Welcome Stage Skeleton */}
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-4 py-6 sm:px-6">
            {/* Aura Orb Placeholder */}
            <div className="relative flex items-center justify-center">
              <SkeletonBlock
                className="h-[112px] w-[112px] rounded-full sm:h-[136px] sm:w-[136px]"
                delayMs={40}
              />
            </div>

            {/* Greeting Headline & Subtitle */}
            <SkeletonBlock
              className="mt-5 h-8 w-[220px] rounded-xl sm:h-10 sm:w-[320px]"
              delayMs={110}
            />
            <SkeletonBlock
              className="mt-3 h-4 w-[264px] rounded-lg sm:w-[380px]"
              delayMs={160}
            />

            {/* 4 Quick Prompt Cards (Single-Elevation, Zero Nested Cards) */}
            <div className="mt-7 grid w-full max-w-[640px] grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-start gap-2.5 rounded-2xl border px-3.5 py-3"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-main)',
                    boxShadow: 'var(--shadow-card)',
                  }}
                >
                  <SkeletonBlock className="h-7 w-7 rounded-lg" delayMs={190 + idx * 55} />
                  <SkeletonBlock
                    className="h-3.5 rounded-md"
                    delayMs={230 + idx * 55}
                    style={{ width: idx % 2 === 0 ? '78%' : '66%' }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Bottom Anchored Composer Skeleton */}
          <div className="mx-auto mb-16 w-full max-w-[720px] shrink-0 px-3 sm:px-6 md:mb-5">
            <div
              className="rounded-[24px] border px-4 py-3.5"
              style={{
                backgroundColor: 'var(--bg-composer)',
                borderColor: 'var(--border-card)',
                boxShadow: 'var(--shadow-composer)',
              }}
            >
              <SkeletonBlock className="h-4 w-[46%] max-w-[240px] rounded-md" delayMs={240} />
              <div className="mt-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SkeletonBlock className="h-9 w-9 rounded-full" delayMs={280} />
                  <SkeletonBlock className="h-7 w-16 rounded-full" delayMs={320} />
                </div>
                <div className="flex items-center gap-2">
                  <SkeletonBlock className="h-9 w-9 rounded-full" delayMs={350} />
                  <SkeletonBlock className="h-9 w-9 rounded-full" delayMs={390} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Footer Skeleton */}
      <nav
        aria-hidden="true"
        className="fixed right-0 bottom-0 left-0 z-30 grid h-[calc(3.5rem+env(safe-area-inset-bottom))] grid-cols-5 items-center border-0 px-3 pb-[env(safe-area-inset-bottom)] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] md:hidden"
        style={{
          backgroundColor: 'var(--bg-editor)',
          boxShadow: isDarkUi
            ? '0 -1px 0 rgba(255, 255, 255, 0.06)'
            : '0 -1px 0 var(--border-soft)',
        }}
      >
        {[0, 1, 2, 3, 4].map((idx) => (
          <div key={idx} className="flex items-center justify-center">
            <SkeletonBlock className="h-8 w-12 rounded-full" delayMs={220 + idx * 40} />
          </div>
        ))}
      </nav>
    </div>
  );
};
