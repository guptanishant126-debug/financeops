import { ShieldAlert } from 'lucide-react';
import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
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
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B1220] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#17243A] border border-[#EF4444]/40 rounded-2xl p-6 shadow-2xl text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-full bg-[#EF4444]/15 text-[#EF4444] flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-[#F8FAFC]">Application Error</h1>
            <p className="text-sm text-[#94A3B8]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.assign('/dashboard')}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#3978F6] text-white hover:bg-[#2563EB]"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
