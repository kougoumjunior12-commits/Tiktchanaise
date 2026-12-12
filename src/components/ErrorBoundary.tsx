import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erreur inattendue lors du chargement de YAMA.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('YAMA ErrorBoundary:', error, info);
  }

  private handleResetAndReload = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore cleanup errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl bg-[#0E131D] border border-slate-800 p-6 shadow-xl space-y-4 text-center">
            <div className="text-lg font-bold text-amber-400">YAMA — Récupération</div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Une erreur d&apos;affichage s&apos;est produite. Rechargez la page pour réinitialiser
              l&apos;interface proprement.
            </p>
            {this.state.errorMessage && (
              <p className="text-xs font-mono text-slate-400 bg-[#131A26] border border-slate-800 rounded-lg p-2.5 break-words">
                {this.state.errorMessage}
              </p>
            )}
            <button
              type="button"
              onClick={() => void this.handleResetAndReload()}
              className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-sm font-semibold transition-colors"
            >
              Recharger l&apos;application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
