import React, { useMemo, useState } from 'react';
import { BookmarkPlus, Check, Loader2, Plus, Trash2, X } from 'lucide-react';
import { getColorSwatchHex, normalizeCatalogKey } from '../lib/vehicleCatalog';

interface CatalogSelectFieldProps {
  label: string;
  required?: boolean;
  value: string;
  onChange: (next: string) => void;
  options: string[];
  primaryGroupLabel?: string;
  secondaryOptions?: string[];
  secondaryGroupLabel?: string;
  customOptions?: string[];
  placeholder?: string;
  addPlaceholder?: string;
  showColorSwatch?: boolean;
  disabled?: boolean;
  onSaveOption: (newValue: string) => Promise<{ ok: boolean; value?: string; error?: string }>;
  onRemoveOption?: (optionValue: string) => Promise<{ ok: boolean; error?: string }>;
  selectClassName?: string;
  labelClassName?: string;
}

const ADD_NEW_SENTINEL = '__ADD_NEW_CATALOG_OPTION__';

export const CatalogSelectField: React.FC<CatalogSelectFieldProps> = ({
  label,
  required,
  value,
  onChange,
  options,
  primaryGroupLabel,
  secondaryOptions,
  secondaryGroupLabel,
  customOptions = [],
  placeholder = 'Selecionar...',
  addPlaceholder = 'Escreva a nova opção...',
  showColorSwatch = false,
  disabled = false,
  onSaveOption,
  onRemoveOption,
  selectClassName = '',
  labelClassName = '',
}) => {
  const [adding, setAdding] = useState(false);
  const [managingCustom, setManagingCustom] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const normalizedSecondary = useMemo(() => {
    if (!secondaryOptions?.length) return [];
    const primarySet = new Set(options.map(normalizeCatalogKey));
    return secondaryOptions.filter((item) => !primarySet.has(normalizeCatalogKey(item)));
  }, [options, secondaryOptions]);

  const allOptions = useMemo(
    () => [...options, ...normalizedSecondary],
    [options, normalizedSecondary]
  );

  // Match current value case-insensitively against known options
  const matchedOption = useMemo(() => {
    const trimmed = (value || '').trim();
    if (!trimmed) return '';
    const norm = normalizeCatalogKey(trimmed);
    const found = allOptions.find((opt) => normalizeCatalogKey(opt) === norm);
    return found || '';
  }, [value, allOptions]);

  const hasUnsavedCurrentValue = Boolean(value?.trim() && !matchedOption);
  const selectedSwatch = showColorSwatch ? getColorSwatchHex(value) : null;

  const handleSaveNew = async (rawToSave: string) => {
    const cleaned = rawToSave.trim();
    if (!cleaned) {
      setFeedback({ ok: false, msg: 'Escreva um valor antes de guardar.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveOption(cleaned);
      if (!res.ok) {
        setFeedback({ ok: false, msg: res.error || 'Não foi possível guardar na lista.' });
        return;
      }
      const savedVal = res.value || cleaned;
      onChange(savedVal);
      setDraft('');
      setAdding(false);
      setFeedback({ ok: true, msg: `"${savedVal}" guardado na lista.` });
      setTimeout(() => setFeedback(null), 2600);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveCustom = async (opt: string) => {
    if (!onRemoveOption) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onRemoveOption(opt);
      if (!res.ok) {
        setFeedback({ ok: false, msg: res.error || 'Não foi possível remover opção.' });
        return;
      }
      setFeedback({ ok: true, msg: `"${opt}" removido das opções personalizadas.` });
      setTimeout(() => setFeedback(null), 2400);
    } finally {
      setBusy(false);
    }
  };

  const effectiveSelectValue = matchedOption || (value?.trim() ? value : '');

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className={labelClassName || 'text-xs font-medium text-zinc-700 dark:text-zinc-300'}>
          {label}
          {required ? ' *' : ''}
        </label>
        <div className="flex items-center gap-1.5">
          {hasUnsavedCurrentValue && !adding && (
            <button
              type="button"
              disabled={busy || disabled}
              onClick={() => void handleSaveNew(value)}
              title={`Guardar "${value}" permanentemente na lista`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <BookmarkPlus className="w-2.5 h-2.5" />}
              Salvar atual
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setAdding((v) => !v);
              setManagingCustom(false);
              setFeedback(null);
              if (!adding && hasUnsavedCurrentValue) {
                setDraft(value.trim());
              }
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border border-[#C6A15B]/40 bg-[#C6A15B]/10 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            {adding ? <X className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
            {adding ? 'Fechar' : 'Cadastrar'}
          </button>
        </div>
      </div>

      <div className="relative flex items-center">
        {showColorSwatch && selectedSwatch && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 w-3.5 h-3.5 rounded-full border border-zinc-400/60 shadow-inner"
            style={{ backgroundColor: selectedSwatch }}
          />
        )}
        <select
          required={required && !adding}
          disabled={disabled}
          value={effectiveSelectValue}
          onChange={(e) => {
            const picked = e.target.value;
            if (picked === ADD_NEW_SENTINEL) {
              setAdding(true);
              setManagingCustom(false);
              setFeedback(null);
              return;
            }
            onChange(picked);
          }}
          className={`${selectClassName} ${showColorSwatch && selectedSwatch ? 'pl-8' : ''}`}
        >
          <option value="">{placeholder}</option>
          {hasUnsavedCurrentValue && (
            <option value={value}>{value} (atual · clique "Salvar atual" para guardar)</option>
          )}
          {secondaryOptions && secondaryOptions.length > 0 ? (
            <>
              {options.length > 0 && (
                <optgroup label={primaryGroupLabel || 'Recomendados'}>
                  {options.map((opt) => (
                    <option key={`p-${opt}`} value={opt}>
                      {opt}
                    </option>
                  ))}
                </optgroup>
              )}
              {normalizedSecondary.length > 0 && (
                <optgroup label={secondaryGroupLabel || 'Outras opções guardadas'}>
                  {normalizedSecondary.map((opt) => (
                    <option key={`s-${opt}`} value={opt}>
                      {opt}
                    </option>
                  ))}
                </optgroup>
              )}
            </>
          ) : (
            options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))
          )}
          <option value={ADD_NEW_SENTINEL}>+ Cadastrar nova opção...</option>
        </select>
      </div>

      {adding && (
        <div className="mt-1.5 p-2 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/5 dark:bg-[#C6A15B]/10 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveNew(draft);
                } else if (e.key === 'Escape') {
                  setAdding(false);
                }
              }}
              placeholder={addPlaceholder}
              autoFocus
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#C6A15B]"
            />
            <button
              type="button"
              disabled={busy || !draft.trim()}
              onClick={() => void handleSaveNew(draft)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-[#C6A15B] text-zinc-950 hover:bg-[#b5914d] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
            >
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
              Guardar
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 dark:text-zinc-400">
            <span>Fica guardado permanentemente para todas as viaturas.</span>
            {customOptions.length > 0 && onRemoveOption && (
              <button
                type="button"
                onClick={() => setManagingCustom((v) => !v)}
                className="underline hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer shrink-0"
              >
                {managingCustom ? 'Ocultar salvos' : `Salvos (${customOptions.length})`}
              </button>
            )}
          </div>
          {managingCustom && customOptions.length > 0 && onRemoveOption && (
            <div className="pt-1.5 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap gap-1 max-h-24 overflow-y-auto">
              {customOptions.map((opt) => (
                <span
                  key={opt}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                >
                  {opt}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRemoveCustom(opt)}
                    title={`Remover "${opt}"`}
                    className="text-zinc-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <p
          className={`mt-1 text-[11px] font-medium ${
            feedback.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
          }`}
        >
          {feedback.msg}
        </p>
      )}
    </div>
  );
};
