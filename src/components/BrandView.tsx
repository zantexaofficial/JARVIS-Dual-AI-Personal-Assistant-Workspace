import React from 'react';
import { JarvisLogoMark } from './JarvisLogo.tsx';
import type { AssistantAccessMode, AssistantId } from '../types.ts';
import {
  isAssistantEnabled,
  resolveAssistantDisplayName,
} from '../utils/assistant.ts';

interface BrandViewProps {
  activeAssistant: AssistantId;
  assistantAccess?: AssistantAccessMode;
  assistantNames?: { jarvisName?: string; haniaName?: string };
  onSelectAssistant: (id: AssistantId) => void;
}

const SWATCHES = [
  { hex: '#F28540', name: 'Jarvis Amber' },
  { hex: '#FFB088', name: 'Shared Sync' },
  { hex: '#E45E8C', name: 'Hania Rose' },
  { hex: '#D96226', name: 'Deep Ember' },
  { hex: '#C43D6D', name: 'Deep Rose' },
];

export const BrandView: React.FC<BrandViewProps> = ({
  activeAssistant,
  assistantAccess = 'both',
  assistantNames,
  onSelectAssistant,
}) => {
  const jarvisName = resolveAssistantDisplayName('jarvis', assistantNames);
  const haniaName = resolveAssistantDisplayName('hania', assistantNames);
  const activeName = resolveAssistantDisplayName(activeAssistant, assistantNames);

  return (
    <main className="flex-1 overflow-y-auto bg-transparent">
      <div className="mx-auto max-w-[1120px] px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="m-0 text-[30px] leading-tight font-extrabold tracking-[-0.03em]">
            {activeName} brand
          </h1>
          <span className="text-[14px] font-semibold" style={{ color: 'var(--text-muted)' }}>
            Transparent dual PNG mark — left amber orb ({jarvisName}) and right rose orb ({haniaName}) together everywhere.
          </span>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[340px_1fr]">
          {/* App Icon */}
          <div
            className="flex flex-col items-center justify-center gap-4 rounded-[24px] border p-8"
            style={{
              backgroundColor: 'var(--bg-titlebar)',
              borderColor: 'var(--border-card)',
            }}
          >
            <JarvisLogoMark size={220} variant="icon" assistant={activeAssistant} />
            <div className="text-center">
              <div className="text-[14px] font-extrabold">Transparent dual logo</div>
              <div className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                Dock, taskbar, browser favicon &amp; PWA icon
              </div>
            </div>
            <div className="flex w-full items-center justify-center gap-3 border-t pt-3 text-[11.5px] font-bold" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#F28540' }} />
                {jarvisName}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#FFB088' }} />
                Sync
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#E45E8C' }} />
                {haniaName}
              </span>
            </div>
            <div className="mt-1 flex gap-2">
              {isAssistantEnabled('jarvis', assistantAccess) && (
                <button
                  type="button"
                  onClick={() => onSelectAssistant('jarvis')}
                  className="jv-focus h-8 rounded-full border px-3.5 text-[12px] font-extrabold"
                  style={{
                    backgroundColor: activeAssistant === 'jarvis' ? '#C2511F' : 'transparent',
                    borderColor: activeAssistant === 'jarvis' ? '#C2511F' : 'var(--border-input)',
                    color: activeAssistant === 'jarvis' ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  {jarvisName}
                </button>
              )}
              {isAssistantEnabled('hania', assistantAccess) && (
                <button
                  type="button"
                  onClick={() => onSelectAssistant('hania')}
                  className="jv-focus h-8 rounded-full border px-3.5 text-[12px] font-extrabold"
                  style={{
                    backgroundColor: activeAssistant === 'hania' ? '#B84267' : 'transparent',
                    borderColor: activeAssistant === 'hania' ? '#B84267' : 'var(--border-input)',
                    color: activeAssistant === 'hania' ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  {haniaName}
                </button>
              )}
            </div>
          </div>

          {/* Right column */}
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              {/* Light mark */}
              <div
                className="flex items-center gap-5 rounded-[24px] border px-5 py-5"
                style={{
                  backgroundColor: '#FFFAF3',
                  borderColor: '#EBD3BC',
                  color: '#2A1F17',
                }}
              >
                <JarvisLogoMark size={108} variant="mark" assistant={activeAssistant} />
                <div>
                  <div className="text-[14px] font-extrabold">Logomark, light</div>
                  <div className="text-[12px] font-semibold" style={{ color: '#6B5444' }}>
                    On cream or white
                  </div>
                </div>
              </div>

              {/* Dark mark */}
              <div
                className="flex items-center gap-5 rounded-[24px] border px-5 py-5"
                style={{
                  backgroundColor: '#231913',
                  borderColor: '#3A2A1E',
                }}
              >
                <JarvisLogoMark size={108} variant="mark" assistant={activeAssistant} />
                <div>
                  <div className="text-[14px] font-extrabold text-[#FFF4E8]">Logomark, dark</div>
                  <div className="text-[12px] font-semibold text-[#D9C7B3]">
                    On espresso or dark
                  </div>
                </div>
              </div>
            </div>

            {/* Horizontal lockup */}
            <div
              className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border px-7 py-6"
              style={{
                backgroundColor: 'var(--bg-titlebar)',
                borderColor: 'var(--border-card)',
              }}
            >
              <div className="flex items-center gap-4">
                <JarvisLogoMark size={72} variant="mark" assistant={activeAssistant} />
                <div>
                  <div className="text-[36px] leading-none font-extrabold tracking-[-0.035em]">
                    {jarvisName} &amp; {haniaName}
                  </div>
                  <div
                    className="mt-1.5 text-[11px] font-extrabold tracking-[0.22em]"
                    style={{ color: 'var(--accent-strong)' }}
                  >
                    DUAL AI WORKSPACE
                  </div>
                </div>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-[14px] font-extrabold">Horizontal lockup</div>
                <div className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  Both orbs always paired together
                </div>
              </div>
            </div>

            {/* Small sizes + Palette */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_320px]">
              <div
                className="flex flex-col justify-between gap-4 rounded-[24px] border px-6 py-5"
                style={{
                  backgroundColor: 'var(--bg-titlebar)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <div className="text-[14px] font-extrabold">Small sizes</div>
                <div className="flex flex-wrap items-end gap-5">
                  {[96, 64, 48, 32, 16].map((sz) => (
                    <JarvisLogoMark key={sz} size={sz} variant="icon" assistant={activeAssistant} />
                  ))}
                </div>
              </div>

              <div
                className="flex flex-col justify-between gap-4 rounded-[24px] border px-6 py-5"
                style={{
                  backgroundColor: 'var(--bg-titlebar)',
                  borderColor: 'var(--border-card)',
                }}
              >
                <div className="text-[14px] font-extrabold">Colors</div>
                <div className="flex items-start justify-between gap-2">
                  {SWATCHES.map((sw) => (
                    <div key={sw.hex} className="flex flex-col items-center gap-1.5" title={sw.name}>
                      <span
                        className="h-10 w-10 rounded-xl border border-black/10"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <span
                        className="font-mono text-[10.5px] font-bold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {sw.hex.slice(1)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
};
