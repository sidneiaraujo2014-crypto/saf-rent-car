import React from 'react';
import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react';
import type { CompanyConfig } from '../types/erp';
import {
  isRgpdConsentComplete,
  OFFICIAL_GROUP_COMPANIES,
  PORTAL_LINKS,
  resolveLegalCompanyIdentity,
  type RgpdConsentState,
} from '../lib/rgpdConsent';

interface RgpdConsentBlockProps {
  value: RgpdConsentState;
  onChange: (next: RgpdConsentState) => void;
  company?: Partial<CompanyConfig> | null;
  subjectLabel?: string;
  disabled?: boolean;
  compact?: boolean;
  requiredHint?: boolean;
}

export const RgpdConsentBlock: React.FC<RgpdConsentBlockProps> = ({
  value,
  onChange,
  company,
  subjectLabel = 'Cliente / Motorista / Fornecedor / Funcionário',
  disabled = false,
  compact = false,
  requiredHint = false,
}) => {
  const { legalName, nif } = resolveLegalCompanyIdentity(company);
  const allAccepted = isRgpdConsentComplete(value);
  const acceptedCount =
    Number(value.privacyPolicyAccepted) +
    Number(value.dataAccuracyAccepted) +
    Number(value.tollsJointProcessingAccepted);

  const toggleOne = (field: 'privacyPolicyAccepted' | 'dataAccuracyAccepted' | 'tollsJointProcessingAccepted') => {
    if (disabled) return;
    const next: RgpdConsentState = {
      ...value,
      [field]: !value[field],
    };
    if (isRgpdConsentComplete(next)) {
      next.acceptedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    }
    onChange(next);
  };

  const toggleAll = () => {
    if (disabled) return;
    const target = !allAccepted;
    onChange({
      privacyPolicyAccepted: target,
      dataAccuracyAccepted: target,
      tollsJointProcessingAccepted: target,
      acceptedAt: target ? new Date().toISOString().slice(0, 16).replace('T', ' ') : undefined,
    });
  };

  return (
    <div
      className={`rounded-xl border transition-colors ${
        allAccepted
          ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20'
          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50'
      } ${compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
        <div className="flex items-center gap-2 min-w-0">
          {allAccepted ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[#C6A15B] shrink-0" />
          )}
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-zinc-950 dark:text-white leading-tight">
              Declarações RGPD, Veracidade &amp; Autorização de Portagens ({acceptedCount}/3)
            </h4>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Entidade: <strong className="text-zinc-800 dark:text-zinc-200">{legalName}</strong> · NIF{' '}
              <strong className="font-mono text-zinc-800 dark:text-zinc-200">{nif || '517162903'}</strong> · Perfil:{' '}
              {subjectLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {value.acceptedAt && allAccepted && (
            <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
              Aceite em {value.acceptedAt}
            </span>
          )}
          {!disabled && (
            <button
              type="button"
              onClick={toggleAll}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                allAccepted
                  ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-[#C6A15B]/60 bg-[#C6A15B]/15 text-zinc-900 dark:text-[#E5C77B] hover:bg-[#C6A15B]/25'
              }`}
            >
              {allAccepted ? 'Todas aceites (3/3)' : 'Aceitar todas (3/3)'}
            </button>
          )}
        </div>
      </div>

      {/* Group entities reference */}
      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          Empresas abrangidas: <strong>{OFFICIAL_GROUP_COMPANIES.sidnei.name}</strong> (NIF{' '}
          <span className="font-mono">{OFFICIAL_GROUP_COMPANIES.sidnei.nif}</span>) ·{' '}
          <strong>{OFFICIAL_GROUP_COMPANIES.christianny.name}</strong> (NIF{' '}
          <span className="font-mono">{OFFICIAL_GROUP_COMPANIES.christianny.nif}</span>)
        </span>
      </div>

      {/* 3 Official Checkboxes */}
      <div className="space-y-2.5 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
        {/* Checkbox 1 */}
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.privacyPolicyAccepted}
            onChange={() => toggleOne('privacyPolicyAccepted')}
            className="mt-0.5 h-4 w-4 rounded border-zinc-400 accent-[#C6A15B] shrink-0 cursor-pointer"
          />
          <span>
            Declaro que autorizo a <strong>{legalName}</strong> (NIF{' '}
            <span className="font-mono font-semibold">{nif || '517162903'}</span>) a proceder ao tratamento dos meus
            dados pessoais nos termos descritos na Política de Privacidade e no RGPD, bem como nos portais associados
            disponíveis em{' '}
            <a
              href={PORTAL_LINKS.ascendi}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-sky-600 dark:text-sky-400 underline hover:opacity-80 inline-flex items-center gap-0.5"
            >
              https://portal.ascendi.pt
              <ExternalLink className="w-2.5 h-2.5" />
            </a>
            .
          </span>
        </label>

        {/* Checkbox 2 */}
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.dataAccuracyAccepted}
            onChange={() => toggleOne('dataAccuracyAccepted')}
            className="mt-0.5 h-4 w-4 rounded border-zinc-400 accent-[#C6A15B] shrink-0 cursor-pointer"
          />
          <span>
            Declaro, na qualidade de titular dos dados fornecidos e dos dados de pesquisa por mim introduzidos,
            processados no contexto deste sistema e respetivo contrato, que os mesmos são verdadeiros, corretos e
            precisos. Mais declaro assumir toda a responsabilidade por quaisquer danos, diretos ou indiretos, causados
            em consequência da inexatidão, incorreção e/ou falsidade dos referidos dados.
          </span>
        </label>

        {/* Checkbox 3 */}
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={disabled}
            checked={value.tollsJointProcessingAccepted}
            onChange={() => toggleOne('tollsJointProcessingAccepted')}
            className="mt-0.5 h-4 w-4 rounded border-zinc-400 accent-[#C6A15B] shrink-0 cursor-pointer"
          />
          <span>
            Autorizo que a <strong>{legalName}</strong> (NIF{' '}
            <span className="font-mono font-semibold">{nif || '517162903'}</span>), a Ascendi O&amp;M, a Via Verde
            Portugal, a ViaLivre e a Portvias, enquanto responsáveis conjuntos pelo tratamento, realizem as operações de
            tratamento necessárias para efeitos de consulta online de eventuais dívidas de portagens, identificação de
            condutor em multas/contraordenações e posterior pagamento num ato único, por referência à matrícula e
            período inseridos neste formulário/contrato. Para o efeito, os dados fornecidos (matrícula, período de
            pesquisa/locação, e-mail ou n.º de telemóvel e, opcionalmente, nome, NIF e morada) poderão ser transmitidos
            à Ascendi O&amp;M, à{' '}
            <a
              href={PORTAL_LINKS.viaVerde}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-sky-600 dark:text-sky-400 underline hover:opacity-80"
            >
              Via Verde Portugal
            </a>
            , à{' '}
            <a
              href={PORTAL_LINKS.viaLivre}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-sky-600 dark:text-sky-400 underline hover:opacity-80"
            >
              ViaLivre
            </a>{' '}
            e à{' '}
            <a
              href={PORTAL_LINKS.portvias}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-sky-600 dark:text-sky-400 underline hover:opacity-80"
            >
              Portvias
            </a>
            , as quais consultarão os valores em dívida e detalhes das passagens nos respetivos sistemas de informação e
            comunicarão o valor total em dívida e detalhe das respetivas passagens.
          </span>
        </label>
      </div>

      {requiredHint && !allAccepted && (
        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
          Marque as 3 declarações acima (ou clique em “Aceitar todas (3/3)”) para confirmar a aceitação legal RGPD e
          consulta de portagens/multas.
        </p>
      )}
    </div>
  );
};
