import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/60 text-emerald-200 text-xs font-bold cursor-pointer transition-colors"
        title="Install Saharanpur VI on Android / Mobile"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{isInstallable ? 'Install App' : 'Mobile App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 pointer-events-auto">
          <div className="w-full max-w-md rounded-xl bg-[#0d131f] border border-slate-700 p-5 text-slate-100 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-300 font-display font-bold text-base">
                <Smartphone className="w-5 h-5" />
                <span>Install Saharanpur VI on Phone</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center bg-slate-800 hover:bg-slate-700 cursor-pointer"
                aria-label="Close Install Guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-slate-300 space-y-2 list-decimal list-inside leading-relaxed">
                <li>Open this game URL in <strong>Safari</strong> on iPhone/iPad.</li>
                <li>Tap the <strong>Share</strong> icon in Safari toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Launch <strong>Saharanpur VI</strong> full-screen just like an app!</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <div className="p-3 rounded-lg bg-[#131b29] border border-slate-800 space-y-1.5">
                  <p className="font-bold text-amber-300">Instant Android App Install (No APK Wait)</p>
                  <p>1. Open the game link in <strong>Chrome</strong> on your Android phone.</p>
                  <p>2. Tap the <strong>⋮ Menu</strong> (top-right) → <strong>Install app</strong> / <strong>Add to Home screen</strong>.</p>
                  <p>3. It installs with the Ghanta Ghar icon, runs full-screen landscape &amp; works offline!</p>
                </div>
                <div className="p-3 rounded-lg bg-[#131b29] border border-slate-800 space-y-1.5">
                  <p className="font-bold text-sky-300">Need a Standalone .APK File?</p>
                  <p>
                    AI Studio exports web apps (not binary APKs directly). Paste the shared app link into{' '}
                    <span className="font-mono-num text-cyan-300">pwabuilder.com</span> → click{' '}
                    <strong>Package for Stores → Android</strong> to download a signed <strong>.APK</strong> in 1 minute.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};
