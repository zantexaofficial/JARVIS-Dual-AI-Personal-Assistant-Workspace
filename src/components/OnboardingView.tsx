import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Check, Loader2, LogOut, Plus } from 'lucide-react';
import type { User } from 'firebase/auth';
import { JarvisLogoMark } from './JarvisLogo.tsx';

interface OnboardingViewProps {
  user: User;
  initialName?: string;
  initialInterests?: string[];
  onComplete: (preferredName: string, interests: string[]) => Promise<void>;
  onSignOut: () => Promise<void>;
}

const SUGGESTED_INTERESTS = [
  'Web Development',
  'Mobile Apps',
  'AI & Automation',
  'UI / UX Design',
  'Python & Backend',
  'Business & Freelancing',
  'Content & Writing',
  'Study & Research',
  'Productivity',
  'Finance & Accounting',
];

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  user,
  initialName = '',
  initialInterests = [],
  onComplete,
  onSignOut,
}) => {
  const [name, setName] = useState(initialName || user.displayName || '');
  const [selectedInterests, setSelectedInterests] = useState<string[]>(initialInterests);
  const [customInterest, setCustomInterest] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleInterest = (topic: string) => {
    setErrorMsg(null);
    setSelectedInterests((prev) => {
      if (prev.includes(topic)) {
        return prev.filter((item) => item !== topic);
      }
      if (prev.length >= 12) {
        setErrorMsg('You can choose up to 12 interests.');
        return prev;
      }
      return [...prev, topic];
    });
  };

  const handleAddCustomInterest = () => {
    const cleaned = customInterest.trim().slice(0, 48);
    if (!cleaned) return;
    setErrorMsg(null);
    if (selectedInterests.some((i) => i.toLowerCase() === cleaned.toLowerCase())) {
      setCustomInterest('');
      return;
    }
    if (selectedInterests.length >= 12) {
      setErrorMsg('You can choose up to 12 interests.');
      return;
    }
    setSelectedInterests((prev) => [...prev, cleaned]);
    setCustomInterest('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 40);
    if (!cleanName) {
      setErrorMsg('Please enter the name JARVIS and HANIA should call you.');
      return;
    }
    if (selectedInterests.length === 0) {
      setErrorMsg('Please select or add at least one interest so memory starts accurately.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      await onComplete(cleanName, selectedInterests);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to save your onboarding preferences.',
      );
      setSaving(false);
    }
  };

  const customChoices = selectedInterests.filter((item) => !SUGGESTED_INTERESTS.includes(item));

  return (
    <div
      className="aura-stage-bg flex min-h-[100dvh] w-full items-center justify-center overflow-y-auto px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6"
      style={{ color: 'var(--text-primary)' }}
    >
      <div
        className="fade-up w-full max-w-[600px] rounded-2xl border p-6 sm:p-9"
        style={{
          backgroundColor: 'var(--bg-card-solid)',
          borderColor: 'var(--border-card)',
          boxShadow: 'var(--shadow-card)',
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <JarvisLogoMark size={44} variant="icon" assistant="jarvis" />
            <div>
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-faint)' }}>
                Signed in as {user.email}
              </div>
              <h1 className="m-0 text-[24px] leading-tight font-bold tracking-[-0.02em]">
                Personalize your memory
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="jv-hover jv-focus flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-semibold"
            style={{
              backgroundColor: 'transparent',
              borderColor: 'var(--border-main)',
              color: 'var(--text-muted)',
            }}
          >
            <LogOut size={14} />
            <span>Sign out</span>
          </button>
        </div>

        <p className="mt-3 text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Confirm your name and pick what you care about. These durable facts are saved straight into
          your Firebase Memory so JARVIS and HANIA remember them across every device.
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger-border)',
              color: 'var(--status-danger)',
            }}
          >
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          <div>
            <label
              htmlFor="onboard-name"
              className="mb-1.5 block text-[13.5px] font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              What should we call you?
            </label>
            <input
              id="onboard-name"
              type="text"
              maxLength={40}
              placeholder="Enter your preferred name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="jv-focus h-11 w-full rounded-xl border px-3.5 text-[14.5px] font-medium outline-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-input)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Your interests &amp; focus areas
              </span>
              <span className="text-[12.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
                {selectedInterests.length} / 12 selected
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {[...SUGGESTED_INTERESTS, ...customChoices].map((topic) => {
                const selected = selectedInterests.includes(topic);
                return (
                  <button
                    key={topic}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleInterest(topic)}
                    className="jv-press jv-focus flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--accent)' : 'var(--bg-input)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border-input)',
                      color: selected ? '#FFFFFF' : 'var(--text-secondary)',
                    }}
                  >
                    {selected && <Check size={14} strokeWidth={2.4} />}
                    <span>{topic}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                aria-label="Add custom interest"
                maxLength={48}
                placeholder="Add another interest (e.g. React, E-commerce, Poetry)"
                value={customInterest}
                onChange={(e) => setCustomInterest(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomInterest();
                  }
                }}
                className="jv-focus h-10 min-w-0 flex-1 rounded-xl border px-3.5 text-[13.5px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-input)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={handleAddCustomInterest}
                className="jv-hover jv-focus flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-input)',
                  color: 'var(--text-primary)',
                }}
              >
                <Plus size={15} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="jv-press jv-focus flex h-11 w-full items-center justify-center gap-2 rounded-xl border-0 text-[14.5px] font-semibold text-white whitespace-nowrap"
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: 'var(--shadow-cta)',
            }}
          >
            {saving ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <>
                <span>Save to memory &amp; open workspace</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
