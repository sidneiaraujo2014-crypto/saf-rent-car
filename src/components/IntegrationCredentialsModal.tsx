import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { IntegrationPlatform } from '../types/erp';

export type VaultAuthType =
  | 'bearer'
  | 'api_key_header'
  | 'basic'
  | 'oauth2_client_credentials';

export interface ServerVaultSummary {
  platform: string;
  companyId: string;
  source: 'vault' | 'env' | 'none';
  configured: boolean;
  baseUrl?: string;
  authType: VaultAuthType;
  username?: string;
  clientId?: string;
  accountId?: string;
  tokenUrl?: string;
  oauthScope?: string;
  customHeaderName?: string;
  orderingEnabled?: boolean;
  hasApiKey: boolean;
  maskedApiKey?: string;
  hasPassword: boolean;
  maskedPassword?: string;
  hasClientSecret: boolean;
  maskedClientSecret?: string;
  updatedAt?: string;
  updatedByEmail?: string;
}

interface IntegrationCredentialsModalProps {
  open: boolean;
  platform: IntegrationPlatform;
  platformLabel: string;
  companyId: string;
  companyLabel: string;
  companies?: Array<{ id: string; label: string }>;
  onSwitchCompany?: (companyId: string) => void;
  vault?: ServerVaultSummary;
  getIdToken: () => Promise<string | null>;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
}

const DEFAULT_API_HINTS: Partial<
  Record<
    IntegrationPlatform,
    {
      urlPlaceholder: string;
      defaultUrl: string;
      defaultTokenUrl?: string;
      defaultScope?: string;
      auth: VaultAuthType;
      helperNote?: string;
    }
  >
> = {
  uber: {
    urlPlaceholder: 'https://api.uber.com/v1/vehicles/partners/payments',
    defaultUrl: 'https://api.uber.com/v1/vehicles/partners/payments',
    defaultTokenUrl: 'https://auth.uber.com/oauth/v2/token',
    auth: 'oauth2_client_credentials',
  },
  bolt: {
    urlPlaceholder: 'https://node.bolt.eu/fleet-integration-gateway/fleetIntegration/v1',
    defaultUrl: 'https://node.bolt.eu/fleet-integration-gateway/fleetIntegration/v1',
    defaultTokenUrl: 'https://oidc.bolt.eu/token',
    defaultScope: 'fleet-integration:api',
    auth: 'oauth2_client_credentials',
    helperNote:
      'Bolt Frotas usa OAuth2 (Client ID + Client Secret do Portal Bolt Frotas → Definições → API). Cada empresa (ex.: Sidnei Faria Lda. e Christianny Carvalho Lda.) guarda as suas credenciais de forma permanente e independente.',
  },
  uber_eats: {
    urlPlaceholder: 'https://api.uber.com/v1/eats/payments',
    defaultUrl: 'https://api.uber.com/v1/eats/payments',
    defaultTokenUrl: 'https://auth.uber.com/oauth/v2/token',
    auth: 'oauth2_client_credentials',
  },
  prio: {
    urlPlaceholder: 'https://api.prio.pt/fleet/v1/transactions',
    defaultUrl: 'https://api.prio.pt/fleet/v1/transactions',
    auth: 'bearer',
  },
  prio_electric: {
    urlPlaceholder: 'https://api.prio.pt/electric/v1/sessions',
    defaultUrl: 'https://api.prio.pt/electric/v1/sessions',
    auth: 'bearer',
  },
  galp: {
    urlPlaceholder: 'https://api.galpfrota.pt/v1/transactions',
    defaultUrl: 'https://api.galpfrota.pt/v1/transactions',
    auth: 'bearer',
  },
  via_verde: {
    urlPlaceholder: 'https://api.viaverde.pt/empresas/v1/movements',
    defaultUrl: 'https://api.viaverde.pt/empresas/v1/movements',
    auth: 'basic',
  },
  cartrack: {
    urlPlaceholder: 'https://fleetapi-pt.cartrack.com/rest/vehicles/status',
    defaultUrl: 'https://fleetapi-pt.cartrack.com/rest/vehicles/status',
    auth: 'basic',
    helperNote:
      'Cartrack Portugal usa Autenticação Basic em https://fleetapi-pt.cartrack.com/rest/vehicles/status: introduza o Utilizador da conta (ex.: SIDN00002) e a API Key / Palavra-passe gerada no Cartrack FleetWeb → Definições → API.',
  },
  drive360: {
    urlPlaceholder: 'https://api.brightmotive.com/v1/parts/search',
    defaultUrl: 'https://api.brightmotive.com/v1/parts/search',
    auth: 'api_key_header',
  },
  vehicle_lookup: {
    urlPlaceholder: 'https://api.apivehiculo.com/v1/vehicles',
    defaultUrl: 'https://api.apivehiculo.com/v1/vehicles',
    auth: 'api_key_header',
  },
};

export const IntegrationCredentialsModal: React.FC<IntegrationCredentialsModalProps> = ({
  open,
  platform,
  platformLabel,
  companyId,
  companyLabel,
  companies,
  onSwitchCompany,
  vault,
  getIdToken,
  onClose,
  onSaved,
}) => {
  const hint = DEFAULT_API_HINTS[platform];
  const [liveVault, setLiveVault] = useState<ServerVaultSummary | undefined>(
    vault && vault.companyId === companyId ? vault : undefined
  );
  const [loadingVault, setLoadingVault] = useState(false);

  const [authType, setAuthType] = useState<VaultAuthType>(liveVault?.authType || hint?.auth || 'bearer');
  const [baseUrl, setBaseUrl] = useState(liveVault?.baseUrl || hint?.defaultUrl || '');
  const [apiKey, setApiKey] = useState('');
  const [username, setUsername] = useState(liveVault?.username || '');
  const [password, setPassword] = useState('');
  const [clientId, setClientId] = useState(liveVault?.clientId || '');
  const [clientSecret, setClientSecret] = useState('');
  const [tokenUrl, setTokenUrl] = useState(liveVault?.tokenUrl || hint?.defaultTokenUrl || '');
  const [oauthScope, setOauthScope] = useState(liveVault?.oauthScope || hint?.defaultScope || '');
  const [accountId, setAccountId] = useState(liveVault?.accountId || '');
  const [customHeaderName, setCustomHeaderName] = useState(liveVault?.customHeaderName || 'X-API-Key');
  const [orderingEnabled, setOrderingEnabled] = useState(Boolean(liveVault?.orderingEnabled));

  const [showKey, setShowKey] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [clearPassword, setClearPassword] = useState(false);
  const [clearClientSecret, setClearClientSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  const activeScopeKeyRef = useRef<string>('');

  const applyVaultToForm = (v: ServerVaultSummary | undefined) => {
    const h = DEFAULT_API_HINTS[platform];
    setLiveVault(v);
    setAuthType(v?.authType || h?.auth || 'bearer');
    setBaseUrl(v?.baseUrl || h?.defaultUrl || '');
    setApiKey('');
    setUsername(v?.username || '');
    setPassword('');
    setClientId(v?.clientId || '');
    setClientSecret('');
    setTokenUrl(v?.tokenUrl || h?.defaultTokenUrl || '');
    setOauthScope(v?.oauthScope || h?.defaultScope || '');
    setAccountId(v?.accountId || '');
    setCustomHeaderName(v?.customHeaderName || 'X-API-Key');
    setOrderingEnabled(Boolean(v?.orderingEnabled));
    setShowKey(false);
    setShowPass(false);
    setShowSecret(false);
    setClearApiKey(false);
    setClearPassword(false);
    setClearClientSecret(false);
    setConfirmDelete(false);
  };

  // Load fresh company-scoped vault directly from server when modal opens or (platform, companyId) changes.
  // Never wipes form or statusMsg just because parent re-rendered after a save.
  useEffect(() => {
    if (!open) {
      activeScopeKeyRef.current = '';
      return;
    }
    const scopeKey = `${platform}::${companyId}`;
    if (activeScopeKeyRef.current === scopeKey) return;
    activeScopeKeyRef.current = scopeKey;

    setStatusMsg(null);
    const matchingPropVault = vault && vault.companyId === companyId ? vault : undefined;
    applyVaultToForm(matchingPropVault);

    let cancelled = false;
    setLoadingVault(true);
    (async () => {
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const resp = await fetch(`/api/integrations/status?companyId=${encodeURIComponent(companyId)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          ok?: boolean;
          platforms?: Array<{ id: string; vault?: ServerVaultSummary }>;
        };
        const found = data.platforms?.find((p) => p.id === platform)?.vault;
        if (!cancelled && activeScopeKeyRef.current === scopeKey) {
          applyVaultToForm(found);
        }
      } catch {
        // Keep initial matchingPropVault on transient failure
      } finally {
        if (!cancelled) setLoadingVault(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, platform, companyId]);

  if (!open) return null;

  const effectiveVault = liveVault;

  const persistCredentials = async (runTestAfter: boolean) => {
    const effectiveBaseUrl = baseUrl.trim() || hint?.defaultUrl || '';
    if (!effectiveBaseUrl) {
      setStatusMsg({ type: 'err', text: 'Introduza o URL HTTPS da API do fornecedor.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');

      const resp = await fetch('/api/integrations/credentials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          platform,
          companyId,
          baseUrl: effectiveBaseUrl,
          authType,
          apiKey: apiKey.trim() || undefined,
          username: username.trim(),
          password: password.trim() || undefined,
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim() || undefined,
          tokenUrl: tokenUrl.trim() || undefined,
          oauthScope: oauthScope.trim() || undefined,
          accountId: accountId.trim(),
          customHeaderName: authType === 'api_key_header' ? customHeaderName.trim() || 'X-API-Key' : undefined,
          orderingEnabled: platform === 'drive360' ? orderingEnabled : undefined,
          clearApiKey: clearApiKey || undefined,
          clearPassword: clearPassword || undefined,
          clearClientSecret: clearClientSecret || undefined,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        error?: string;
        vault?: ServerVaultSummary;
      };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || json.message || 'Falha ao guardar credenciais no servidor.');
      }

      // Immediately update local vault state with confirmed cloud record & clear only typed secret buffers
      if (json.vault) {
        setLiveVault(json.vault);
        setBaseUrl(json.vault.baseUrl || effectiveBaseUrl);
        if (json.vault.username) setUsername(json.vault.username);
        if (json.vault.clientId) setClientId(json.vault.clientId);
        setApiKey('');
        setPassword('');
        setClientSecret('');
        setClearApiKey(false);
        setClearPassword(false);
        setClearClientSecret(false);
      }

      if (runTestAfter) {
        setTesting(true);
        const testResp = await fetch('/api/integrations/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ platform, companyId }),
        });
        const testJson = (await testResp.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
        };
        setTesting(false);
        await onSaved(
          testJson.ok
            ? `${json.message} ${testJson.message || ''}`.trim()
            : `Chaves guardadas permanentemente na nuvem. Teste: ${testJson.message || 'verifique o URL/chaves.'}`
        );
        setStatusMsg({
          type: testJson.ok ? 'ok' : 'warn',
          text: testJson.ok
            ? `Guardado permanentemente! ${testJson.message || 'Ligação confirmada!'}`
            : `Chaves guardadas permanentemente na nuvem (não precisa colar de novo). Aviso do teste: ${
                testJson.message || 'Falha de resposta remota.'
              }`,
        });
        return;
      }

      await onSaved(
        json.message ||
          'Credenciais guardadas permanentemente no cofre na nuvem. Não precisará voltar a introduzi-las.'
      );
      setStatusMsg({
        type: 'ok',
        text:
          json.message ||
          'Credenciais guardadas permanentemente no cofre na nuvem! Pode fechar esta janela — ficarão sempre salvas.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar credenciais.',
      });
    } finally {
      setSaving(false);
      setTesting(false);
    }
  };

  const handleDeleteVault = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch(
        `/api/integrations/credentials/${encodeURIComponent(platform)}?companyId=${encodeURIComponent(companyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Falha ao remover credenciais.');
      }
      setLiveVault(undefined);
      await onSaved(json.message || 'Credenciais removidas do cofre.');
      onClose();
    } catch (err) {
      setStatusMsg({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao remover credenciais.' });
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  };

  const hasSavedSecret = Boolean(
    effectiveVault?.hasApiKey || effectiveVault?.hasPassword || effectiveVault?.hasClientSecret
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 text-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#C6A15B]/15 text-[#E5C77B] border border-[#C6A15B]/30">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                Configurar Chaves &amp; Senha API — {platformLabel}
              </h3>
              <p className="text-[11px] text-zinc-400">
                Empresa ativa: <strong className="text-zinc-200">{companyLabel}</strong>
                {effectiveVault?.source === 'vault' && effectiveVault.updatedAt
                  ? ` · Guardado em ${effectiveVault.updatedAt.slice(0, 16).replace('T', ' ')}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void persistCredentials(false);
          }}
          className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4 text-xs"
        >
          {/* Company Selector (allows configuring Sidnei & Christianny Bolt/Cartrack back-to-back) */}
          {companies && companies.length > 1 && onSwitchCompany && (
            <div className="rounded-xl border border-[#C6A15B]/35 bg-[#C6A15B]/10 p-3">
              <label className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#E5C77B]">
                <span>Empresa Destino das Chaves (Cofre Isolado por Empresa)</span>
                {loadingVault && <span className="text-[10px] text-zinc-300">A carregar cofre...</span>}
              </label>
              <select
                value={companyId}
                onChange={(e) => onSwitchCompany(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Persistent Vault Status Card */}
          {effectiveVault?.source === 'vault' ? (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <Lock className="h-3.5 w-3.5 text-emerald-400" />
                  {hasSavedSecret
                    ? 'Chaves guardadas permanentemente na nuvem (não precisa voltar a colar)'
                    : 'Identificador guardado — falta adicionar a Senha / Client Secret'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {effectiveVault.clientId && (
                  <span className="rounded bg-zinc-900/90 border border-zinc-700 px-2 py-0.5 font-mono text-sky-300">
                    Client ID: {effectiveVault.clientId}
                  </span>
                )}
                {effectiveVault.username && (
                  <span className="rounded bg-zinc-900/90 border border-zinc-700 px-2 py-0.5 font-mono text-sky-300">
                    Utilizador: {effectiveVault.username}
                  </span>
                )}
                {effectiveVault.hasApiKey && (
                  <span className="rounded bg-emerald-950/90 border border-emerald-500/40 px-2 py-0.5 font-mono text-emerald-300">
                    ✓ Chave API: {effectiveVault.maskedApiKey || '••••••'}
                  </span>
                )}
                {effectiveVault.hasPassword && (
                  <span className="rounded bg-emerald-950/90 border border-emerald-500/40 px-2 py-0.5 font-mono text-emerald-300">
                    ✓ Senha: {effectiveVault.maskedPassword || 'Guardada'}
                  </span>
                )}
                {effectiveVault.hasClientSecret && (
                  <span className="rounded bg-emerald-950/90 border border-emerald-500/40 px-2 py-0.5 font-mono text-emerald-300">
                    ✓ Client Secret: {effectiveVault.maskedClientSecret || 'Guardado'}
                  </span>
                )}
                {!hasSavedSecret && (
                  <span className="rounded bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 font-medium text-amber-200">
                    Preencha a Senha / Secret abaixo e clique Guardar
                  </span>
                )}
              </div>
              {hint?.helperNote && <p className="text-emerald-200/80">{hint.helperNote}</p>}
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-xl border border-zinc-700/80 bg-zinc-900/70 p-3 text-[11px] text-zinc-300">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#E5C77B]" />
              <div className="space-y-1">
                <div>
                  <strong>Cofre Permanente na Nuvem (AES-256-GCM):</strong> Depois de clicar em{' '}
                  <strong>Guardar Chaves</strong>, ficam cifradas e salvas permanentemente na base de dados — não
                  precisará voltar a colar da próxima vez.
                </div>
                {hint?.helperNote && <div className="text-zinc-400">{hint.helperNote}</div>}
              </div>
            </div>
          )}

          {/* Auth Scheme Selector */}
          <div>
            <label className="mb-1 block font-medium text-zinc-300">Tipo de Autenticação da API</label>
            <select
              value={authType}
              onChange={(e) => setAuthType(e.target.value as VaultAuthType)}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
            >
              <option value="bearer">Bearer Token / Chave API (Authorization: Bearer)</option>
              <option value="api_key_header">Chave API por Cabeçalho (X-API-Key + Segredo opcional)</option>
              <option value="basic">Utilizador &amp; Palavra-passe (Basic Auth)</option>
              <option value="oauth2_client_credentials">OAuth2 (Client ID + Client Secret + URL Token)</option>
            </select>
          </div>

          {/* Base URL */}
          <div>
            <label className="mb-1 block font-medium text-zinc-300">URL Base da API (HTTPS obrigatório) *</label>
            <input
              required
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={hint?.urlPlaceholder || 'https://api.fornecedor.com/v1/...'}
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white placeholder:text-zinc-500"
            />
          </div>

          {/* Bearer / API Key Header fields */}
          {(authType === 'bearer' || authType === 'api_key_header') && (
            <>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="font-medium text-zinc-300">
                    Chave API / Access Token {effectiveVault?.hasApiKey ? '' : '*'}
                  </label>
                  {effectiveVault?.hasApiKey && !clearApiKey && (
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                        ✓ Salva ({effectiveVault.maskedApiKey || '••••'}) — deixe vazio para manter
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClearApiKey(true);
                          setApiKey('');
                        }}
                        className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  )}
                  {clearApiKey && (
                    <span className="rounded bg-amber-500/15 border border-amber-500/40 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                      Chave anterior será removida ao guardar
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value);
                      if (e.target.value.trim()) setClearApiKey(false);
                    }}
                    placeholder={
                      effectiveVault?.hasApiKey && !clearApiKey
                        ? `Já salva (${effectiveVault.maskedApiKey || '••••'}) — só escreva se quiser substituir`
                        : 'Cole aqui a Chave API ou Access Token...'
                    }
                    className={`w-full rounded-xl border py-2 pl-3 pr-10 font-mono text-white placeholder:text-zinc-400 ${
                      effectiveVault?.hasApiKey && !clearApiKey
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-zinc-700 bg-zinc-900'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {authType === 'api_key_header' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-zinc-300">Nome do Cabeçalho HTTP</label>
                    <input
                      value={customHeaderName}
                      onChange={(e) => setCustomHeaderName(e.target.value)}
                      placeholder="X-API-Key"
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <label className="font-medium text-zinc-300">Senha / API Secret (Opcional)</label>
                      {effectiveVault?.hasPassword && (
                        <span className="font-mono text-[10px] font-semibold text-emerald-300">
                          ✓ Salva ({effectiveVault.maskedPassword || '••••'})
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          effectiveVault?.hasPassword
                            ? `Salva (${effectiveVault.maskedPassword || '••••'}) — vazio mantém`
                            : 'Opcional...'
                        }
                        className={`w-full rounded-xl border py-2 pl-3 pr-10 font-mono text-white placeholder:text-zinc-400 ${
                          effectiveVault?.hasPassword
                            ? 'border-emerald-500/40 bg-emerald-950/20'
                            : 'border-zinc-700 bg-zinc-900'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((s) => !s)}
                        className="absolute right-2.5 top-2 text-zinc-400 hover:text-white cursor-pointer"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Basic Auth (Username + Password) */}
          {authType === 'basic' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-zinc-300">Utilizador / E-mail da API *</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex.: SIDN00002"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white placeholder:text-zinc-500"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="font-medium text-zinc-300">
                    Palavra-passe / API Key {effectiveVault?.hasPassword ? '' : '*'}
                  </label>
                  {effectiveVault?.hasPassword && !clearPassword && (
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[10px] font-semibold text-emerald-300">
                        ✓ Salva ({effectiveVault.maskedPassword || '••••'})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClearPassword(true);
                          setPassword('');
                        }}
                        className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  )}
                  {clearPassword && (
                    <span className="text-[10px] font-semibold text-amber-200">Será removida</span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (e.target.value.trim()) setClearPassword(false);
                    }}
                    placeholder={
                      effectiveVault?.hasPassword && !clearPassword
                        ? `Já salva (${effectiveVault.maskedPassword || '••••'}) — vazio mantém`
                        : 'Palavra-passe / API Password...'
                    }
                    className={`w-full rounded-xl border py-2 pl-3 pr-10 font-mono text-white placeholder:text-zinc-400 ${
                      effectiveVault?.hasPassword && !clearPassword
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-zinc-700 bg-zinc-900'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    className="absolute right-2.5 top-2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* OAuth2 Client Credentials */}
          {authType === 'oauth2_client_credentials' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-zinc-300">Client ID</label>
                  <input
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Client ID do portal..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white placeholder:text-zinc-500"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="font-medium text-zinc-300">Client Secret</label>
                    {effectiveVault?.hasClientSecret && !clearClientSecret && (
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-[10px] font-semibold text-emerald-300">
                          ✓ Salvo ({effectiveVault.maskedClientSecret || '••••'})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setClearClientSecret(true);
                            setClientSecret('');
                          }}
                          className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          Limpar
                        </button>
                      </div>
                    )}
                    {clearClientSecret && (
                      <span className="text-[10px] font-semibold text-amber-200">Será removido</span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showSecret ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={clientSecret}
                      onChange={(e) => {
                        setClientSecret(e.target.value);
                        if (e.target.value.trim()) setClearClientSecret(false);
                      }}
                      placeholder={
                        effectiveVault?.hasClientSecret && !clearClientSecret
                          ? `Já salvo (${effectiveVault.maskedClientSecret || '••••'}) — vazio mantém`
                          : 'Cole aqui o Client Secret...'
                      }
                      className={`w-full rounded-xl border py-2 pl-3 pr-10 font-mono text-white placeholder:text-zinc-400 ${
                        effectiveVault?.hasClientSecret && !clearClientSecret
                          ? 'border-emerald-500/40 bg-emerald-950/20'
                          : 'border-zinc-700 bg-zinc-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSecret((s) => !s)}
                      className="absolute right-2.5 top-2 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-zinc-300">
                    URL de Token OAuth2 (HTTPS)
                  </label>
                  <input
                    type="url"
                    value={tokenUrl}
                    onChange={(e) => setTokenUrl(e.target.value)}
                    placeholder={hint?.defaultTokenUrl || 'https://oidc.bolt.eu/token'}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white placeholder:text-zinc-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-300">
                    Scope OAuth2 (Bolt: fleet-integration:api)
                  </label>
                  <input
                    value={oauthScope}
                    onChange={(e) => setOauthScope(e.target.value)}
                    placeholder={hint?.defaultScope || 'fleet-integration:api'}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white placeholder:text-zinc-500"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="font-medium text-zinc-300">
                    Ou Access Token Direto (opcional se não usar URL de Token)
                  </label>
                  {effectiveVault?.hasApiKey && (
                    <span className="font-mono text-[10px] font-semibold text-emerald-300">
                      ✓ Token salvo ({effectiveVault.maskedApiKey || '••••'})
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      effectiveVault?.hasApiKey
                        ? `Já salvo (${effectiveVault.maskedApiKey || '••••'}) — vazio mantém`
                        : 'Access Token opcional...'
                    }
                    className={`w-full rounded-xl border py-2 pl-3 pr-10 font-mono text-white placeholder:text-zinc-400 ${
                      effectiveVault?.hasApiKey
                        ? 'border-emerald-500/40 bg-emerald-950/20'
                        : 'border-zinc-700 bg-zinc-900'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-2 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Optional Account ID */}
          <div>
            <label className="mb-1 block font-medium text-zinc-300">
              ID da Conta / Organização (Opcional — ex.: Account ID Drive360 / Frota)
            </label>
            <input
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="Ex.: SAF-PT-001"
              className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white placeholder:text-zinc-500"
            />
          </div>

          {platform === 'drive360' && (
            <label className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={orderingEnabled}
                onChange={(e) => setOrderingEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#C6A15B]"
              />
              <span className="text-xs text-zinc-200">
                Autorizar envio direto de encomendas de peças via API Drive360 / Brightmotive
              </span>
            </label>
          )}

          {statusMsg && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                statusMsg.type === 'err'
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                  : statusMsg.type === 'warn'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {/* Actions Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3.5">
            <div className="flex items-center gap-2">
              {(effectiveVault?.source === 'vault' || effectiveVault?.configured || hasSavedSecret) && (
                confirmDelete ? (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDeleteVault}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Confirmar Remoção
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-xl border border-zinc-700 px-2.5 py-2 text-xs text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                    >
                      Voltar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover / Desligar API
                  </button>
                )
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-zinc-700 px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving || testing || loadingVault}
                onClick={() => void persistCredentials(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/15 px-3.5 py-2 text-xs font-semibold text-[#E5C77B] hover:bg-[#C6A15B]/25 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
                {testing ? 'A testar...' : 'Guardar & Testar'}
              </button>
              <button
                type="submit"
                disabled={saving || testing || loadingVault}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving ? 'A guardar...' : effectiveVault?.source === 'vault' ? 'Atualizar Chaves' : 'Guardar Permanentemente'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
