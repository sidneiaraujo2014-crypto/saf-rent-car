import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useErp } from '../context/ErpContext';
import { translations } from '../i18n/translations';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { language } = useErp();
  const t = translations[language];
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={isIOS ? t.installIOS : t.installApp}
        className={`inline-flex items-center gap-2 rounded-lg border border-[#C6A15B]/50 text-[#8F6D2C] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs font-medium' : 'px-3.5 py-2 text-xs font-semibold'
        }`}
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>{isIOS ? t.installIOS : t.installApp}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-zinc-950 dark:text-white">
                {t.installApp} — SAF ERP 10.0
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-zinc-600 dark:text-zinc-300 list-decimal list-inside">
                <li>Toque no botão <strong>Partilhar</strong> na barra do Safari.</li>
                <li>Deslize para baixo e selecione <strong>Adicionar ao Ecrã Principal</strong>.</li>
                <li>Confirme tocando em <strong>Adicionar</strong>.</li>
              </ol>
            ) : (
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                Para instalar como aplicação dedicada no computador ou telemóvel, clique no ícone de instalação na barra de endereços do navegador (Chrome / Edge) ou abra o menu do navegador e escolha <strong>Instalar SAF RENT A CAR ERP 10.0</strong>.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full py-2 px-4 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-sm font-medium hover:opacity-90 transition-opacity"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { language } = useErp();
  const t = translations[language];

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg no-print">
      <WifiOff className="w-3.5 h-3.5" />
      <span>{t.offlineNotice}</span>
    </div>
  );
};
