'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { captureException } from '@/lib/observability';
import { Button, Card } from '@/components/ui';

interface Props { children: ReactNode }
interface State { error: (Error & { digest?: string }) | null }

/** Keep a client-side admin render failure inside the dashboard route. */
export class AdminErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[PerpsX admin render error]', error, info.componentStack);
    captureException(error, { source: 'admin-dashboard', componentStack: info.componentStack });
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="mx-auto max-w-[1200px] px-4 pb-16 pt-5 sm:pt-8">
        <h1 className="mb-4 text-xl font-semibold">Team dashboard</h1>
        <div role="alert">
          <Card className="space-y-3">
            <div>
              <p className="text-sm font-medium">The dashboard couldn’t render.</p>
              <p className="mt-1 text-sm text-text-muted">Reload the dashboard to try again. Your trading account and positions are separate from this page.</p>
              <p className="mt-2 font-data text-xs text-text-dim">Reference: {this.state.error.digest ?? this.state.error.name ?? 'admin-render-error'}</p>
            </div>
            <Button size="sm" onClick={() => window.location.reload()}>Reload dashboard</Button>
          </Card>
        </div>
      </div>
    );
  }
}
