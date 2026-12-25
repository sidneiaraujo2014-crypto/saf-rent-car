import React, { useState } from 'react';
import { Globe, KeyRound, Lock, Mail, Moon, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { translations } from '../i18n/translations';
import { LanguageCode } from '../types/erp';
import { PWAInstallButton } from './PWAInstallButton';

import { FIREBASE_PROJECT_INFO } from '../lib/firebase';

const SHOWROOM_IMG = '/src/assets/images/saf_showroom_hero_1797111067021.jpg';
const EMBLEM_IMG = '/src/assets/images/saf_brand_emblem_1797111068827.jpg';

type AuthMode = 'login' | 'register' | 'reset';

function translateAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Provedor E-mail/Palavra-passe desativado na Consola Firebase (auth/operation-not-allowed). Utilize "Entrar com Google" ou ative o método E-mail/Palavra-passe em Firebase Console → Authentication → Sign-in method.';
  }
  if (msg.includes('auth/unauthorized-domain')) {
    return 'Este domínio não está autorizado na Consola Firebase (Authentication → Settings → Authorized domains).';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return 'E-mail ou palavra-passe incorretos. Verifique as credenciais ou utilize "Recuperar" para redefinir o acesso.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Endereço de e-mail inválido. Verifique o formato introduzido.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'Este endereço de e-mail já possui conta registada. Utilize "Entrar" ou "Recuperar".';
  }
  if (msg.includes('auth/weak-password')) {
    return 'A palavra-passe é demasiado curta. Deve conter pelo menos 6 caracteres.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Demasiadas tentativas falhadas. Aguarde alguns minutos ou utilize a recuperação de palavra-passe.';
  }
  if (msg.includes('auth/network-request-failed')) {
    return 'Erro de rede ao contactar os servidores Firebase. Verifique a ligação à Internet e tente novamente.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Janela de autenticação Google fechada antes de concluir.';
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'O navegador bloqueou a janela de autenticação Google. Permita pop-ups para este domínio e tente novamente.';
  }
  return msg || 'Falha na autenticação.';
}

export const LoginScreen: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    sessionRevokedNotice,
    language,
    setLanguage,
    theme,
    toggleTheme,
  } = useErp();
  const t = translations[language];

  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSigningIn(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else if (mode === 'register') {
        await registerWithEmail(displayName, email, password);
      } else {
        await sendPasswordReset(email);
        setSuccessMsg(
          'Se o e-mail existir no sistema, enviámos um link seguro de recuperação de palavra-passe.'
        );
      }
    } catch (err) {
      setErrorMsg(translateAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const inputCls =
    'w-full pl-9 pr-3 py-2.5 text-sm rounded-lg bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#C6A15B]';

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-zinc-50 dark:bg-[#0A0A0B]">
      {/* Left Architectural Visual Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between p-12 bg-[#0A0A0B] overflow-hidden">
        {!imgFailed ? (
          <img
            src={SHOWROOM_IMG}
            alt="SAF Rent a Car Showroom em Braga, Portugal"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-[#0A0A0B] to-[#1A1610]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B] via-[#0A0A0B]/45 to-[#0A0A0B]/30" />

        <div className="relative z-10 flex items-center gap-3.5">
          <img
            src={EMBLEM_IMG}
            alt="SAF Rent a Car"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-lg object-cover border border-[#C6A15B]/40"
          />
          <div>
            <p className="font-display font-bold text-lg tracking-tight text-white">
              SAF RENT A CAR
            </p>
            <p className="text-xs text-[#C6A15B] font-medium">
              ERP 10.0 · Braga, Portugal · Multiempresa PT &amp; BR
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="font-display text-4xl font-semibold text-white tracking-tight leading-tight text-balance">
            Gestão Empresarial Integrada de Frota, Rent-a-Car e TVDE
          </h1>
          <p className="mt-4 text-sm text-zinc-300 leading-relaxed">
            Sidnei Faria Unipessoal Lda. — Plataforma multiempresa para Portugal e Brasil com controlo de viaturas, contratos, operações Uber e Bolt, tesouraria, permissões granulares, 2FA e auditoria completa.
          </p>
          <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-300">
            <span>Multiempresa PT / BR</span>
            <span aria-hidden="true">·</span>
            <span>RBAC 12+ Perfis</span>
            <span aria-hidden="true">·</span>
            <span>2FA &amp; Controlo de Sessões</span>
            <span aria-hidden="true">·</span>
            <span>Auditoria &amp; Reciclagem</span>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img
              src={EMBLEM_IMG}
              alt="SAF Rent a Car"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-lg object-cover border border-[#C6A15B]/40"
            />
            <span className="font-display font-bold text-base text-zinc-950 dark:text-white">
              SAF ERP 10.0
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <PWAInstallButton compact />
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Globe className="w-3.5 h-3.5 text-zinc-500" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="text-xs bg-transparent text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
                aria-label="Idioma"
              >
                <option value="pt-PT">PT-PT</option>
                <option value="pt-BR">PT-BR</option>
                <option value="en">EN</option>
                <option value="fr">FR</option>
              </select>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
              aria-label="Alternar tema"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="w-full max-w-sm mx-auto my-8">
          <div className="mb-6">
            <p className="text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] mb-1.5">
              {t.companyLegal}
            </p>
            <h2 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
              {mode === 'login'
                ? t.signInTitle
                : mode === 'register'
                  ? 'Criar Conta de Cliente'
                  : 'Recuperar Acesso'}
            </h2>
            <p className="mt-1.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              {mode === 'login'
                ? t.signInSubtitle
                : mode === 'register'
                  ? 'O registo público cria automaticamente uma conta no Portal do Cliente (reservas, contratos, faturas e cauções) — nunca como funcionário. Contas internas da equipa são atribuídas pelo administrador.'
                  : 'Introduza o seu e-mail para receber o link de redefinição de palavra-passe.'}
            </p>
          </div>

          {/* Auth Mode Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 mb-5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
            {(
              [
                ['login', 'Entrar'],
                ['register', 'Registar'],
                ['reset', 'Recuperar'],
              ] as [AuthMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`py-1.5 font-medium rounded-md transition-colors cursor-pointer ${
                  mode === m
                    ? 'bg-white dark:bg-[#0A0A0B] text-zinc-950 dark:text-[#D4AF37]'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {sessionRevokedNotice && (
            <div className="mb-4 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
              {sessionRevokedNotice}
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 space-y-2">
              <p>{errorMsg}</p>
              {errorMsg.includes('auth/operation-not-allowed') && (
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={signingIn}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
                >
                  Continuar com Conta Google agora
                </button>
              )}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}

          {/* Email / Password / Recovery Form */}
          <form onSubmit={handleFormSubmit} className="space-y-3">
            {mode === 'register' && (
              <div className="relative">
                <UserPlus className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nome completo"
                  className={inputCls}
                />
              </div>
            )}

            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={mode === 'register' ? 'Seu e-mail de cliente' : 'E-mail profissional ou de cliente'}
                className={inputCls}
              />
            </div>

            {mode !== 'reset' && (
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Palavra-passe"
                  className={inputCls}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {signingIn
                  ? 'A processar...'
                  : mode === 'login'
                    ? 'Entrar com E-mail e Palavra-passe'
                    : mode === 'register'
                      ? 'Criar Conta de Cliente'
                      : 'Enviar Link de Recuperação'}
              </span>
            </button>
          </form>

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase">
              <span className="px-2 bg-zinc-50 dark:bg-[#0A0A0B] text-zinc-400">
                ou acesso rápido
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium text-sm hover:border-[#C6A15B] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.7 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.69 3.2 12.17 3.2 7.21 3.2 3.2 7.21 3.2 12.17s4.01 8.97 8.97 8.97c5.18 0 8.61-3.64 8.61-8.77 0-.59-.07-1.04-.15-1.27z"
              />
            </svg>
            <span>
              {mode === 'register' ? 'Registar como Cliente com Google' : t.signInGoogle}
            </span>
          </button>

          <div className="mt-6 flex items-start gap-2.5 text-xs text-zinc-500 dark:text-zinc-400">
            <ShieldCheck className="w-4 h-4 text-[#C6A15B] shrink-0 mt-0.5" />
            <span>
              Acesso protegido por 2FA (TOTP), controlo de sessões ativas, permissões RBAC no backend e registo de auditoria.
            </span>
          </div>
        </div>

        <footer className="text-xs text-zinc-500 dark:text-zinc-500 flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-zinc-200 dark:border-zinc-900">
          <span>{t.companyLegal}</span>
          <span className="font-mono text-[10px] text-zinc-400">
            Firebase: {FIREBASE_PROJECT_INFO.projectId}
          </span>
        </footer>
      </div>
    </div>
  );
};
