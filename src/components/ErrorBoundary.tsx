import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  detail?: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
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

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-screen items-center justify-center p-6"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          <div
            className="w-full max-w-md rounded-2xl border p-6"
            style={{
              backgroundColor: 'var(--bg-card-solid)',
              borderColor: 'var(--border-card)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  color: 'var(--status-danger)',
                }}
              >
                <AlertTriangle size={20} />
              </div>
              <div>
                <h1 className="m-0 text-[18px] font-bold">Something went wrong</h1>
                <p className="mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                  The workspace hit an unexpected sync or runtime error.
                </p>
              </div>
            </div>

            <div
              className="mt-4 rounded-xl border p-3 text-[13px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-soft)',
                color: 'var(--text-secondary)',
              }}
            >
              <div>{this.state.message}</div>
              {this.state.detail && (
                <div className="mt-1 font-mono text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
                  {this.state.detail}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="jv-focus mt-5 flex h-10 w-full items-center justify-center gap-2 rounded-xl border-0 text-[13.5px] font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <RotateCcw size={15} /> Reload workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
