import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useKshetraStore } from '../store/useKshetraStore';

interface ErrorBoundaryProps {
  moduleName: string;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Unexpected module error' };
  }

  componentDidCatch(error: Error) {
    useKshetraStore
      .getState()
      .captureException('ui_boundary', error.message || 'Module crash', this.props.moduleName);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div className="hud-surface rounded-lg p-4 text-slate-200 flex flex-col gap-2">
          <div className="flex items-center gap-2 text-amber-400 text-sm font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{this.props.moduleName} recovered from an error</span>
          </div>
          <p className="text-xs text-slate-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 border border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload Module
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
