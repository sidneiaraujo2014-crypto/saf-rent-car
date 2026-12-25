import React, { useMemo, useState } from 'react';
import { Building2, CheckCircle2, Copy, Sparkles, XCircle } from 'lucide-react';
import {
  NATIONALITY_OPTIONS,
  analyzeSmartIban,
  formatIbanDisplay,
  normalizeNationality,
} from '../lib/validators';

interface SmartIbanInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  compact?: boolean;
  className?: string;
}

export const SmartIbanInput: React.FC<SmartIbanInputProps> = ({
  value,
  onChange,
  label = 'IBAN',
  placeholder = 'PT50 0000 0000 0000 0000 0000 0',
  compact = false,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const info = useMemo(() => analyzeSmartIban(value), [value]);

  const handleChange = (raw: string) => {
    // Allow clearing cleanly
    if (!raw.trim()) {
      onChange('');
      return;
    }
    onChange(formatIbanDisplay(raw));
  };

  const handleConvertNib = () => {
    if (info.convertedFromNib) {
      onChange(info.convertedFromNib);
    }
  };

  const handleCopy = async () => {
    if (!info.formatted) return;
    try {
      await navigator.clipboard.writeText(info.formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures in restricted iframes
    }
  };

  const hasValue = info.clean.length > 0;
  const borderClass = !hasValue
    ? 'border-zinc-200 dark:border-zinc-800 focus:border-[#C6A15B]'
    : info.valid
      ? 'border-emerald-500/70 focus:border-emerald-500'
      : info.isPortugueseNibCandidate
        ? 'border-[#C6A15B] focus:border-[#C6A15B]'
        : 'border-red-400 dark:border-red-700 focus:border-red-500';

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {label}
        </label>
        {hasValue && (
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
              info.valid
                ? 'text-emerald-600 dark:text-emerald-400'
                : info.isPortugueseNibCandidate
                  ? 'text-[#9A7732] dark:text-[#D4AF37]'
                  : 'text-red-500'
            }`}
          >
            {info.valid ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>IBAN válido</span>
              </>
            ) : info.isPortugueseNibCandidate ? (
              <>
                <Sparkles className="w-3 h-3" />
                <span>NIB PT detetado</span>
              </>
            ) : (
              <>
                <XCircle className="w-3 h-3" />
                <span>
                  {info.expectedLength && info.clean.length < info.expectedLength
                    ? `${info.clean.length}/${info.expectedLength}`
                    : 'Inválido'}
                </span>
              </>
            )}
          </span>
        )}
      </div>

      <div className="relative flex items-center gap-1.5">
        <input
          type="text"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className={`w-full ${
            compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-sm'
          } font-mono rounded-lg bg-white dark:bg-zinc-900 border ${borderClass} text-zinc-950 dark:text-white focus:outline-none pr-8`}
        />
        {hasValue && info.valid && (
          <button
            type="button"
            onClick={handleCopy}
            title="Copiar IBAN formatado"
            className="absolute right-2 p-1 text-zinc-400 hover:text-[#C6A15B] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Smart bank / NIB / validation helper line */}
      {hasValue && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          {info.isPortugueseNibCandidate && info.convertedFromNib ? (
            <button
              type="button"
              onClick={handleConvertNib}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C6A15B]/15 text-[#9A7732] dark:text-[#D4AF37] font-semibold hover:bg-[#C6A15B]/25 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>Converter NIB → PT50 ({info.bankName || 'Portugal'})</span>
            </button>
          ) : info.bankName ? (
            <span className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-400 font-medium">
              <Building2 className="w-3 h-3 text-[#C6A15B] shrink-0" />
              <span>
                {info.bankName}
                {info.bic ? ` · BIC ${info.bic}` : ''}
              </span>
            </span>
          ) : !info.valid && info.reason ? (
            <span className="text-red-500">{info.reason}</span>
          ) : info.countryName ? (
            <span className="text-zinc-500">{info.countryName} ({info.countryCode})</span>
          ) : null}

          {copied && <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Copiado!</span>}
        </div>
      )}
    </div>
  );
};

interface NationalitySelectProps {
  value: string;
  onChange: (nextValue: string) => void;
  label?: string;
  compact?: boolean;
  className?: string;
}

const OTHER_SENTINEL = '__OTHER__';

export const NationalitySelect: React.FC<NationalitySelectProps> = ({
  value,
  onChange,
  label = 'Nacionalidade',
  compact = false,
  className = '',
}) => {
  const normalized = useMemo(() => normalizeNationality(value), [value]);
  const isKnownOption =
    !normalized || (NATIONALITY_OPTIONS as readonly string[]).includes(normalized);
  const [customMode, setCustomMode] = useState(!isKnownOption);

  const selectValue = customMode || !isKnownOption ? OTHER_SENTINEL : normalized;

  const handleSelectChange = (next: string) => {
    if (next === OTHER_SENTINEL) {
      setCustomMode(true);
      if (isKnownOption) onChange('');
      return;
    }
    setCustomMode(false);
    onChange(next);
  };

  return (
    <div className={className}>
      <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
        {label}
      </label>
      <div className="space-y-1.5">
        <select
          value={selectValue}
          onChange={(e) => handleSelectChange(e.target.value)}
          className={`w-full ${
            compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-sm'
          } rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]`}
        >
          <option value="">Selecionar...</option>
          {NATIONALITY_OPTIONS.map((nat) => (
            <option key={nat} value={nat}>
              {nat}
            </option>
          ))}
          <option value={OTHER_SENTINEL}>Outra nacionalidade...</option>
        </select>

        {(customMode || !isKnownOption) && (
          <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Escreva a nacionalidade..."
            className={`w-full ${
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-1.5 text-xs'
            } rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]`}
          />
        )}
      </div>
    </div>
  );
};
