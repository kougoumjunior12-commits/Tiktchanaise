import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Masquer automatiquement lorsque l'application tourne déjà en mode standalone installée
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Installer l'application YAMA sur votre appareil"
        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          isInstallable
            ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/60 text-amber-200'
            : 'bg-[#151D2B] hover:bg-[#1E293B] border-slate-700/90 text-slate-200 hover:text-amber-300'
        }`}
      >
        <Download className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Installer l&apos;application</span>
        <span className="sm:hidden">Installer</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-md rounded-xl bg-[#0E131D] border border-slate-700/90 p-6 shadow-2xl text-slate-100">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5 text-amber-400" aria-hidden="true" />
                </div>
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display text-base font-semibold text-slate-100"
                  >
                    Installer l&apos;application YAMA
                  </h3>
                  <p className="text-xs text-slate-400">
                    Accès direct depuis votre écran d&apos;accueil ou bureau
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Fermer la fenêtre d'installation"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
                <p>
                  Sur iPhone ou iPad (Safari), ajoutez YAMA en 3 gestes :
                </p>
                <ol className="space-y-2 rounded-lg bg-[#131A26] border border-slate-800 p-3.5 text-xs sm:text-sm">
                  <li className="flex items-center gap-2">
                    <span className="font-mono text-amber-400 font-semibold">1.</span>
                    <span>
                      Touchez le bouton <strong className="text-slate-100">Partager</strong>{' '}
                      <Share className="inline w-3.5 h-3.5 text-amber-400 mx-0.5" aria-hidden="true" />{' '}
                      dans la barre Safari.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="font-mono text-amber-400 font-semibold">2.</span>
                    <span>
                      Faites défiler et touchez{' '}
                      <strong className="text-slate-100">Sur l&apos;écran d&apos;accueil</strong>.
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="font-mono text-amber-400 font-semibold">3.</span>
                    <span>
                      Confirmez en touchant <strong className="text-slate-100">Ajouter</strong>.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
                <p>
                  Votre navigateur est prêt pour l&apos;installation PWA de YAMA :
                </p>
                <ol className="space-y-2 rounded-lg bg-[#131A26] border border-slate-800 p-3.5 text-xs sm:text-sm">
                  <li>
                    <span className="font-mono text-amber-400 font-semibold mr-2">1.</span>
                    Si vous utilisez un aperçu intégré, ouvrez d&apos;abord l&apos;application dans un onglet dédié.
                  </li>
                  <li>
                    <span className="font-mono text-amber-400 font-semibold mr-2">2.</span>
                    Sur <strong className="text-slate-100">Android (Chrome)</strong> : ouvrez le menu{' '}
                    <strong className="text-slate-100">⋮</strong> puis{' '}
                    <strong className="text-slate-100">Installer l&apos;application</strong> ou{' '}
                    <strong className="text-slate-100">Ajouter à l&apos;écran d&apos;accueil</strong>.
                  </li>
                  <li>
                    <span className="font-mono text-amber-400 font-semibold mr-2">3.</span>
                    Sur <strong className="text-slate-100">PC / Mac (Chrome, Edge)</strong> : cliquez sur
                    l&apos;icône d&apos;installation dans la barre d&apos;adresse.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="mt-5 w-full rounded-lg bg-amber-500 hover:bg-amber-400 py-2.5 text-sm font-semibold text-[#0B0F17] transition-colors"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}
