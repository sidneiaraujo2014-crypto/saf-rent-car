import React, { useEffect, useState } from 'react';
import {
  Building2,
  Car,
  Clock,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  ShieldAlert,
  Sun,
  UserCheck,
  ArrowLeftRight,
} from 'lucide-react';
import { ErpProvider, useErp } from './context/ErpContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { ErpShell } from './components/ErpShell';
import { PortalModule } from './modules/PortalModule';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  CommercialWebsiteView,
  type WebsiteAvailabilitySubmission,
} from './components/CommercialWebsiteView';
import type { PublicWebsiteConfig, PublicWebsiteVehicle } from './lib/websiteEngine';
import type { PortalPanelId } from './types/erp';

const PendingApprovalView: React.FC = () => {
  const { user, userProfile, signOut } = useErp();
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-zinc-50 dark:bg-[#0A0A0B]">
      <div className="max-w-md w-full p-8 rounded-xl bg-white dark:bg-[#111114] border border-[#C6A15B]/40 space-y-5 text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#C6A15B]/15 flex items-center justify-center">
          <Clock className="w-6 h-6 text-[#C6A15B]" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-white">
            Conta Pendente de Aprovação
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-2 leading-relaxed">
            O registo de <strong className="text-zinc-900 dark:text-zinc-200">{userProfile?.email || user?.email}</strong> foi recebido com sucesso, mas o acesso aos painéis permanece bloqueado até um administrador atribuir o seu perfil, empresa e filial autorizados.
          </p>
          <div className="mt-4 p-3 rounded-lg bg-zinc-100 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 text-left space-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
            <p>
              <strong>Estado:</strong> A aguardar aprovação administrativa
            </p>
            <p>
              <strong>UID Firebase:</strong>{' '}
              <span className="font-mono text-zinc-800 dark:text-zinc-200 select-all">{user?.uid}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Terminar Sessão
        </button>
      </div>
    </div>
  );
};

const BlockedAccountView: React.FC = () => {
  const { userProfile, signOut } = useErp();
  const isArchived = userProfile?.archived || userProfile?.accountStatus === 'archived';
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-zinc-50 dark:bg-[#0A0A0B]">
      <div className="max-w-md w-full p-8 rounded-xl bg-white dark:bg-[#111114] border border-red-500/30 space-y-5 text-center">
        <div className="w-12 h-12 mx-auto rounded-full bg-red-500/10 flex items-center justify-center">
          <ShieldAlert className="w-6 h-6 text-red-500" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-white">
            {isArchived ? 'Conta Arquivada / Sem Acesso' : 'Acesso Desativado ou Bloqueado'}
          </h1>
          <p className="text-xs text-zinc-500 mt-2 leading-relaxed">
            A conta <strong>{userProfile?.email}</strong> não está ativa para aceder ao SAF RENT A CAR ERP 10.0. Contacte o administrador para reativação.
          </p>
          {userProfile?.blockedReason && (
            <p className="mt-3 text-xs text-red-600 dark:text-red-400 bg-red-500/10 rounded-md p-2.5">
              Motivo: {userProfile.blockedReason}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={signOut}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Terminar Sessão
        </button>
      </div>
    </div>
  );
};

const PANEL_CARDS: Record<
  PortalPanelId,
  { title: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }
> = {
  erp: {
    title: 'Painel Interno ERP',
    subtitle: 'Módulos administrativos, operacionais, frota, financeiro e auditoria conforme as suas permissões.',
    icon: LayoutDashboard,
  },
  client: {
    title: 'Portal do Cliente',
    subtitle: 'Reservas, contratos, faturas, pagamentos, cauções e pedidos de assistência.',
    icon: UserCheck,
  },
  driver: {
    title: 'Portal do Motorista TVDE',
    subtitle: 'Viatura atribuída, checklists, receitas, despesas, extratos semanais e acertos.',
    icon: Car,
  },
};

const PanelSelectorView: React.FC = () => {
  const { userProfile, authorizedPanels, setActivePanel, activeCompany, currentRole, signOut } = useErp();

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-zinc-50 dark:bg-[#0A0A0B]">
      <div className="max-w-2xl w-full p-8 rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-5">
          <div>
            <p className="text-xs font-semibold text-[#C6A15B] uppercase tracking-wider">
              SAF RENT A CAR ERP 10.0
            </p>
            <h1 className="text-xl font-bold text-zinc-950 dark:text-white mt-1">
              Escolha o Painel Autorizado
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Sessão: <strong>{userProfile?.displayName}</strong> ({currentRole.name}) · Empresa:{' '}
              <strong>{activeCompany.tradeName}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 hover:border-red-500/40 hover:text-red-500 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {authorizedPanels.map((panelId) => {
            const meta = PANEL_CARDS[panelId];
            const Icon = meta.icon;
            return (
              <button
                key={panelId}
                type="button"
                onClick={() => setActivePanel(panelId)}
                className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#0A0A0B] hover:border-[#C6A15B] text-left transition-colors group cursor-pointer space-y-3"
              >
                <div className="w-10 h-10 rounded-lg bg-[#C6A15B]/15 border border-[#C6A15B]/30 flex items-center justify-center text-[#C6A15B]">
                  <Icon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-white group-hover:text-[#C6A15B]">
                    {meta.title}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1 leading-relaxed">{meta.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const StandalonePortalShell: React.FC<{ mode: 'client' | 'driver' }> = ({ mode }) => {
  const {
    userProfile,
    activeCompany,
    authorizedPanels,
    setActivePanel,
    theme,
    toggleTheme,
    signOut,
  } = useErp();

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-[#0A0A0B] text-zinc-950 dark:text-zinc-100 flex flex-col">
      <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#0A0A0B] text-white border-b border-zinc-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#C6A15B]/15 border border-[#C6A15B]/40 flex items-center justify-center text-[#C6A15B] shrink-0">
            {mode === 'driver' ? <Car className="w-5 h-5" /> : <UserCheck className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <p className="font-display font-bold text-sm tracking-tight truncate">
              SAF RENT A CAR · {mode === 'driver' ? 'Portal do Motorista' : 'Portal do Cliente'}
            </p>
            <p className="text-[11px] text-zinc-400 truncate flex items-center gap-1.5">
              <Building2 className="w-3 h-3 text-[#C6A15B]" />
              <span>{activeCompany.tradeName}</span>
              <span>·</span>
              <span>{userProfile?.displayName || userProfile?.email}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {authorizedPanels.length > 1 && (
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 text-[#D4AF37] text-xs font-medium hover:bg-[#C6A15B]/20 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trocar Painel</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-zinc-800 text-zinc-300 hover:border-[#C6A15B] cursor-pointer"
            aria-label="Alternar tema"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 text-xs text-zinc-300 hover:text-red-400 hover:border-red-500/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Terminar Sessão</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
        <PortalModule forcedMode={mode} />
      </main>
    </div>
  );
};

const TwoFactorChallengeView: React.FC = () => {
  const { user, verify2FALogin, signOut } = useErp();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await verify2FALogin(code);
      if (!res.ok) {
        setError(res.error || 'Código 2FA inválido ou expirado.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-zinc-50 dark:bg-[#0A0A0B]">
      <div className="max-w-sm w-full p-8 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 space-y-5">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#C6A15B]/15 border border-[#C6A15B]/40 flex items-center justify-center">
            <KeyRound className="w-6 h-6 text-[#C6A15B]" />
          </div>
          <h1 className="text-lg font-semibold text-zinc-950 dark:text-white">
            Verificação em Dois Fatores (2FA)
          </h1>
          <p className="text-xs text-zinc-500">
            Introduza o código de 6 dígitos da sua app autenticadora ou um código de recuperação para{' '}
            <strong className="text-zinc-700 dark:text-zinc-300">{user?.email}</strong>.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="000000 ou XXXX-XXXX"
            className="w-full px-4 py-3 text-center font-mono text-base tracking-widest rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-[#C6A15B]"
          />
          <button
            type="submit"
            disabled={busy || !code.trim()}
            className="w-full py-3 rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? 'A verificar no servidor...' : 'Confirmar Acesso'}
          </button>
        </form>

        <button
          type="button"
          onClick={signOut}
          className="w-full py-2 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
        >
          Cancelar e terminar sessão
        </button>
      </div>
    </div>
  );
};

const StandaloneWebsiteRoute: React.FC = () => {
  const { user, getIdToken } = useErp();
  const [loading, setLoading] = useState(true);
  const [previewLocked, setPreviewLocked] = useState(false);
  const [config, setConfig] = useState<PublicWebsiteConfig | null>(null);
  const [vehicles, setVehicles] = useState<PublicWebsiteVehicle[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const token = user ? await getIdToken() : null;
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const [cfgResp, catResp] = await Promise.all([
          fetch('/api/public/website/config', { headers }),
          fetch('/api/public/website/catalog', { headers }),
        ]);
        if (!active) return;
        if (cfgResp.status === 403 || catResp.status === 403) {
          setPreviewLocked(true);
          setConfig(null);
          setVehicles([]);
        } else if (cfgResp.ok && catResp.ok) {
          const cfgJson = (await cfgResp.json()) as { config: PublicWebsiteConfig };
          const catJson = (await catResp.json()) as { vehicles: PublicWebsiteVehicle[] };
          setPreviewLocked(false);
          setConfig(cfgJson.config);
          setVehicles(catJson.vehicles || []);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, getIdToken]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0A0A0B] text-white">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 mx-auto rounded-full border-2 border-[#C6A15B] border-t-transparent animate-spin" />
          <p className="text-xs text-zinc-400">SAF Rent a Car | Braga</p>
        </div>
      </div>
    );
  }

  if (previewLocked || !config) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0A0A0B] p-6 text-white">
        <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-[#111114] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#C6A15B]/15 text-[#C6A15B]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold tracking-tight">SAF Rent a Car | Braga</h1>
          <p className="text-xs leading-relaxed text-zinc-400">
            Este website encontra-se em <strong>pré-visualização privada</strong> até autorização de publicação pela administração no ERP.
          </p>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-lg bg-[#C6A15B] px-5 py-2.5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#d8b774]"
          >
            Aceder ao ERP SAF
          </a>
        </div>
      </div>
    );
  }

  const handlePublicSubmit = async (
    payload: WebsiteAvailabilitySubmission
  ): Promise<{ ok: boolean; error?: string; statusLabel?: string }> => {
    const token = user ? await getIdToken() : null;
    const resp = await fetch('/api/public/website/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      statusLabel?: string;
    };
    if (!resp.ok) {
      return { ok: false, error: json.error || 'Não foi possível enviar o pedido.' };
    }
    return { ok: true, statusLabel: json.statusLabel || 'A aguardar confirmação' };
  };

  return (
    <CommercialWebsiteView
      config={config}
      vehicles={vehicles}
      isPreviewBannerVisible={!config.isExternallyPublished}
      onSubmitAvailabilityRequest={handlePublicSubmit}
    />
  );
};

const ErpRouter: React.FC = () => {
  const {
    authReady,
    profileReady,
    user,
    isPendingApproval,
    isBlocked,
    mfaRequired,
    authorizedPanels,
    activePanel,
  } = useErp();
  const isStandaloneWebsite =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/site');

  if (isStandaloneWebsite) {
    return <StandaloneWebsiteRoute />;
  }

  if (!authReady || (user && !profileReady)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-[#0A0A0B]">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 mx-auto rounded-full border-2 border-[#C6A15B] border-t-transparent animate-spin" />
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            SAF RENT A CAR ERP 10.0 · A carregar perfil e empresa autorizados...
          </p>
        </div>
      </div>
    );
  }

  let content: React.ReactNode;
  if (!user) {
    content = <LoginScreen />;
  } else if (isPendingApproval) {
    content = <PendingApprovalView />;
  } else if (isBlocked || authorizedPanels.length === 0) {
    content = <BlockedAccountView />;
  } else if (mfaRequired) {
    content = <TwoFactorChallengeView />;
  } else if (authorizedPanels.length > 1 && !activePanel) {
    content = <PanelSelectorView />;
  } else if (activePanel === 'client') {
    content = <StandalonePortalShell mode="client" />;
  } else if (activePanel === 'driver') {
    content = <StandalonePortalShell mode="driver" />;
  } else {
    content = <ErpShell />;
  }

  return (
    <>
      {content}
      <OfflineIndicator />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ErpProvider>
        <ErpRouter />
      </ErpProvider>
    </ErrorBoundary>
  );
}
