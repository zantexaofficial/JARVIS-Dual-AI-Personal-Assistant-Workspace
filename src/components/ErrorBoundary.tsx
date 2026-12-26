import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  detail?: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    let detail: string | undefined;
    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && typeof parsed === 'object' && parsed.error) {
        readable = parsed.error.includes('Quota exceeded')
          ? 'Daily Firestore usage quota reached. Please try again after midnight Pacific or review your Firebase plan.'
          : parsed.error;
        detail = parsed.path ? `${parsed.operationType || 'op'} on ${parsed.path}` : undefined;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable, detail };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught render error:', error);
  }

  private handleResetAndReload = () => {
    try {
      window.sessionStorage.clear();
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('jv_workspace_cache_')) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-[100dvh] w-full items-center justify-center p-5"
          style={{ backgroundColor: 'var(--bg-canvas, #F3EFEA)', color: 'var(--text-primary, #2A1F17)' }}
        >
          <div
            className="w-full max-w-md rounded-2xl border p-6"
            style={{
              backgroundColor: 'var(--bg-card-solid, #FFFFFF)',
              borderColor: 'var(--border-card, #EBD3BC)',
              boxShadow: 'var(--shadow-card, 0 6px 18px rgba(95, 48, 16, 0.08))',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--status-danger-bg, #FBE1DE)',
                  color: 'var(--status-danger, #B3261E)',
                }}
              >
                <AlertTriangle size={20} />
              </div>
              <div>
                <h1 className="m-0 text-[18px] font-bold">
                  {this.props.fallbackTitle || 'Something went wrong'}
                </h1>
                <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted, #6B5444)' }}>
                  The workspace hit an unexpected sync or runtime error.
                </p>
              </div>
            </div>

            <div
              className="mt-4 rounded-xl border p-3 text-[13px] break-words"
              style={{
                backgroundColor: 'var(--bg-subtle, #F1ECE6)',
                borderColor: 'var(--border-soft, #F1E3D2)',
                color: 'var(--text-secondary, #4A382C)',
              }}
            >
              <div>{this.state.message}</div>
              {this.state.detail && (
                <div className="mt-1 font-mono text-[11.5px]" style={{ color: 'var(--text-faint, #7A6455)' }}>
                  {this.state.detail}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="jv-focus flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 text-[13.5px] font-semibold text-white"
                style={{ backgroundColor: 'var(--accent, #C2511F)' }}
              >
                <RotateCcw size={15} /> Reload workspace
              </button>
              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="jv-focus flex h-9 w-full cursor-pointer items-center justify-center rounded-xl border bg-transparent text-[12.5px] font-semibold"
                style={{
                  borderColor: 'var(--border-card, #EBD3BC)',
                  color: 'var(--text-muted, #6B5444)',
                }}
              >
                Clear local cache &amp; reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
