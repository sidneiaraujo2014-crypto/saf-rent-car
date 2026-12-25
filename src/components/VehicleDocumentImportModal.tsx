import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { Vehicle, VehicleFieldSource } from '../types/erp';
import {
  ExtractedVehicleDocumentData,
  VehicleImportEvaluationResult,
  VehicleImportFieldKey,
  applySelectedVehicleImportFields,
  evaluateVehicleDocumentImport,
  parseVehicleDocumentText,
} from '../lib/checkViaturaEngine';
import { Modal } from './Modal';

/**
 * Lightweight browser-side fallback to extract readable UTF-8/Latin1 strings from uncompressed PDF text streams
 * when the backend OCR endpoint is unavailable or returns non-JSON.
 */
function extractClientFallbackPdfText(buffer: ArrayBuffer): string {
  try {
    const raw = new TextDecoder('latin1').decode(new Uint8Array(buffer));
    const matches: string[] = [];
    const parenRegex = /\(([^()\\]{3,200})\)/g;
    let m: RegExpExecArray | null;
    while ((m = parenRegex.exec(raw)) !== null) {
      const cleaned = m[1].replace(/[^\x20-\x7E\xC0-\xFF]/g, ' ').trim();
      if (cleaned.length >= 2) matches.push(cleaned);
    }
    return matches.join('\n');
  } catch {
    return '';
  }
}

interface VehicleDocumentImportModalProps {
  open: boolean;
  onClose: () => void;
  currentVehicle: Partial<Vehicle>;
  onApplyPatch: (patch: Partial<Vehicle>, appliedLabels: string[]) => void;
}

export const VehicleDocumentImportModal: React.FC<VehicleDocumentImportModalProps> = ({
  open,
  onClose,
  currentVehicle,
  onApplyPatch,
}) => {
  const { getIdToken } = useErp();

  const [documentType, setDocumentType] = useState<'checkviatura' | 'dua'>('checkviatura');
  const [fileName, setFileName] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractionMethod, setExtractionMethod] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedVehicleDocumentData | null>(null);
  const [selectedFields, setSelectedFields] = useState<Record<string, boolean>>({});
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');

  const resetState = () => {
    setFileName('');
    setExtractError(null);
    setExtractionMethod(null);
    setExtracted(null);
    setSelectedFields({});
    setPastedText('');
  };

  const resolvedSource: VehicleFieldSource =
    documentType === 'dua'
      ? extractionMethod === 'ocr'
        ? 'dua_ocr'
        : 'dua_pdf'
      : 'checkviatura_pdf';

  const evaluation: VehicleImportEvaluationResult | null = useMemo(() => {
    if (!extracted) return null;
    return evaluateVehicleDocumentImport({
      openVehicle: currentVehicle,
      extracted: extracted as unknown as Record<string, unknown>,
      source: resolvedSource,
      documentRef: fileName || undefined,
    });
  }, [extracted, currentVehicle, resolvedSource, fileName]);

  const applyExtractedData = (data: ExtractedVehicleDocumentData, method: string, refName: string) => {
    setExtractionMethod(method);
    setExtracted(data);

    const src: VehicleFieldSource =
      documentType === 'dua'
        ? method.includes('ocr')
          ? 'dua_ocr'
          : 'dua_pdf'
        : 'checkviatura_pdf';

    const evalPreview = evaluateVehicleDocumentImport({
      openVehicle: currentVehicle,
      extracted: data as unknown as Record<string, unknown>,
      source: src,
      documentRef: refName,
    });
    const defaults: Record<string, boolean> = {};
    for (const diff of evalPreview.diffs) {
      defaults[diff.field] = diff.selectedByDefault;
    }
    setSelectedFields(defaults);
  };

  const handleExtractPastedText = () => {
    const txt = pastedText.trim();
    if (txt.length < 10) {
      setExtractError('Cole o texto do relatório CheckViatura ou DUA (mínimo 10 caracteres).');
      return;
    }
    setExtractError(null);
    const parsed = parseVehicleDocumentText(txt);
    const foundCount = [
      parsed.plate,
      parsed.brand,
      parsed.model,
      parsed.vin,
      parsed.firstRegistrationDate,
      parsed.fuelType,
    ].filter(Boolean).length;
    if (foundCount === 0) {
      setExtractError('Não foi possível identificar matrícula, marca, modelo ou VIN no texto colado.');
      return;
    }
    setFileName('texto-colado-checkviatura');
    applyExtractedData(parsed, 'texto_colado', 'texto-colado-checkviatura');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setExtracting(true);
    setExtractError(null);
    setFileName(file.name);

    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Erro ao ler ficheiro.'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

      const resp = await fetch('/api/vehicles/import-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          documentType,
          fileName: file.name,
          mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          base64,
        }),
      });

      const rawBody = await resp.text();
      let json: {
        ok?: boolean;
        extractionMethod?: string;
        extracted?: ExtractedVehicleDocumentData;
        error?: string;
      } | null = null;

      try {
        json = JSON.parse(rawBody);
      } catch {
        json = null;
      }

      if (!json) {
        // Server returned non-JSON (e.g. proxy HTML error or static preview) — try local PDF text extraction fallback!
        if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
          const buf = await file.arrayBuffer();
          const localText = extractClientFallbackPdfText(buf);
          const localParsed = parseVehicleDocumentText(localText);
          const localFound = [
            localParsed.plate,
            localParsed.brand,
            localParsed.model,
            localParsed.vin,
            localParsed.firstRegistrationDate,
          ].filter(Boolean).length;
          if (localFound >= 2) {
            applyExtractedData(localParsed, 'pdf_local', file.name);
            return;
          }
        }
        setShowPasteBox(true);
        throw new Error(
          resp.status === 413
            ? 'O PDF excede o limite de envio do servidor. Use a opção "Colar texto do CheckViatura / DUA" abaixo.'
            : 'O servidor de leitura PDF/OCR devolveu uma resposta inválida. Pode abrir o PDF, copiar o texto e usar "Colar texto do CheckViatura / DUA" abaixo.'
        );
      }

      if (!resp.ok || !json.ok || !json.extracted) {
        if (resp.status === 422 || resp.status >= 500) {
          setShowPasteBox(true);
        }
        throw new Error(
          json.error ||
            'Não foi possível extrair dados deste documento.'
        );
      }

      const extractedObj = { ...json.extracted };
      const hasAnyField = Object.values(extractedObj).some(
        (v) => v !== undefined && v !== null && String(v).trim() !== '' && v !== 0
      );
      if (!hasAnyField) {
        setShowPasteBox(true);
        throw new Error(
          'Nenhum campo técnico foi identificado automaticamente neste PDF. Pode colar o texto do CheckViatura/DUA na caixa acima.'
        );
      }

      applyExtractedData(extractedObj, json.extractionMethod || 'pdf_text', file.name);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : 'Erro ao processar documento.');
      setExtracted(null);
    } finally {
      setExtracting(false);
    }
  };

  const handleFieldEdit = (field: VehicleImportFieldKey, value: string) => {
    setExtracted((prev) => {
      if (!prev) return prev;
      if (field === 'year' || field === 'powerHp') {
        const n = Number(value);
        return { ...prev, [field]: Number.isFinite(n) && value.trim() !== '' ? n : undefined };
      }
      return { ...prev, [field]: value || undefined };
    });
  };

  const handleApplySelected = () => {
    if (!evaluation || evaluation.blocked || !extracted) return;
    const chosenKeys = Object.entries(selectedFields)
      .filter(([, checked]) => checked)
      .map(([k]) => k as VehicleImportFieldKey);
    if (chosenKeys.length === 0) return;

    const patch = applySelectedVehicleImportFields({
      currentForm: currentVehicle,
      evaluation,
      selectedFields: chosenKeys,
    });
    const labels = evaluation.diffs
      .filter((d) => chosenKeys.includes(d.field))
      .map((d) => d.label);

    onApplyPatch(patch, labels);
    resetState();
    onClose();
  };

  const selectedCount = Object.values(selectedFields).filter(Boolean).length;

  return (
    <Modal
      open={open}
      onClose={() => {
        resetState();
        onClose();
      }}
      title="Importar Relatório CheckViatura ou DUA"
      subtitle={`Viatura aberta: ${currentVehicle.plate || '(nova viatura)'} · Extração de texto PDF com fallback OCR e revisão seletiva`}
      size="xl"
    >
      <div className="space-y-4 text-xs">
        {/* Document Source Selector & Upload */}
        <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
              Origem do Documento
            </label>
            <select
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value as 'checkviatura' | 'dua')}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              <option value="checkviatura">Relatório CheckViatura (PDF)</option>
              <option value="dua">DUA / Documento Único Automóvel (PDF ou Foto)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
              Carregar Ficheiro (.PDF, .JPG, .PNG)
            </label>
            <label className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer hover:opacity-90">
              {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
              <span>{extracting ? 'A extrair texto e campos...' : fileName ? `Substituir (${fileName})` : 'Escolher Relatório ou DUA'}</span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={extracting}
                onChange={handleFileChange}
              />
            </label>
          </div>
          <div className="sm:col-span-3 flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              {showPasteBox
                ? 'Ocultar caixa de colagem de texto'
                : 'Ou colar texto diretamente do CheckViatura / DUA (instantâneo)'}
            </button>
          </div>
        </div>

        {showPasteBox && (
          <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
            <label className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
              Cole aqui o texto copiado do PDF CheckViatura ou da página CheckViatura.pt:
            </label>
            <textarea
              rows={4}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Ex.: Matrícula: BB-16-UT | Marca: TOYOTA | Modelo: Yaris | VIN: VNKKLAB320A027098 | Combustível: Híbrido | 1.ª Matrícula: 03/2023..."
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleExtractPastedText}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
              >
                Analisar Texto Colado
              </button>
            </div>
          </div>
        )}

        {/* Protection Guarantee Notice */}
        <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 flex items-start gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
          <ShieldCheck className="w-4 h-4 text-[#C6A15B] shrink-0 mt-0.5" />
          <div>
            <strong>Proteção de dados operacionais:</strong> A importação de relatórios ou DUA{' '}
            <strong className="text-zinc-900 dark:text-white">nunca altera a quilometragem atual nem o valor de compra</strong> da viatura. Datas apenas com mês e ano (ex.: <code>2021-03</code>) mantêm o dia em branco até confirmação pelo DUA.
          </div>
        </div>

        {extractError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{extractError}</span>
          </div>
        )}

        {/* Evaluation Preview & Diffs */}
        {evaluation && extracted && (
          <div className="space-y-4">
            {/* Plate Mismatch Blocker */}
            {evaluation.blocked ? (
              <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border-2 border-red-500 text-red-800 dark:text-red-200 flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">Importação bloqueada: matrícula diferente</p>
                  <p className="mt-1">{evaluation.blockReason}</p>
                  <p className="mt-1 text-[11px] opacity-80">
                    Confirme que selecionou o ficheiro correto para a viatura aberta antes de aplicar quaisquer dados.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Matrícula validada ({evaluation.extractedClean.plate || currentVehicle.plate || 'nova ficha'}) · Método:{' '}
                    <strong>
                      {extractionMethod === 'pdf_text'
                        ? 'Texto embebido no PDF'
                        : extractionMethod === 'texto_colado'
                          ? 'Texto colado'
                          : extractionMethod === 'pdf_local'
                            ? 'Leitura local PDF'
                            : 'OCR IA (Gemini)'}
                    </strong>
                  </span>
                </div>
                <span className="font-mono text-[11px]">
                  {selectedCount} campo(s) selecionado(s)
                </span>
              </div>
            )}

            {/* Editable Diff Table with Selective Checkboxes */}
            {evaluation.diffs.length === 0 ? (
              <p className="text-center py-6 text-zinc-500">
                Nenhum campo técnico reconhecido neste documento.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-3 py-2 w-10">Aplicar</th>
                      <th className="px-3 py-2">Campo</th>
                      <th className="px-3 py-2">Valor Atual na Ficha</th>
                      <th className="px-3 py-2">Valor Extraído (Editável)</th>
                      <th className="px-3 py-2">Estado / Precisão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {evaluation.diffs.map((diff) => (
                      <tr
                        key={diff.field}
                        className={diff.status !== 'unchanged' ? 'bg-amber-50/30 dark:bg-amber-950/10' : ''}
                      >
                        <td className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            disabled={evaluation.blocked}
                            checked={Boolean(selectedFields[diff.field])}
                            onChange={(e) =>
                              setSelectedFields((prev) => ({
                                ...prev,
                                [diff.field]: e.target.checked,
                              }))
                            }
                            className="accent-[#C6A15B]"
                          />
                        </td>
                        <td className="px-3 py-2 font-semibold text-zinc-900 dark:text-white">
                          {diff.label}
                        </td>
                        <td className="px-3 py-2 font-mono text-zinc-500">
                          {diff.currentValue !== undefined && diff.currentValue !== ''
                            ? String(diff.currentValue)
                            : '— (vazio)'}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            value={String(diff.proposedValue ?? '')}
                            disabled={evaluation.blocked}
                            onChange={(e) =>
                              handleFieldEdit(diff.field, e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono text-xs rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="px-3 py-2 text-[11px]">
                          {diff.precisionNote ? (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              {diff.precisionNote}
                            </span>
                          ) : diff.status === 'new' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              Novo campo
                            </span>
                          ) : diff.status === 'changed' ? (
                            <span className="text-[#9A7732] dark:text-[#D4AF37] font-semibold">
                              Diferente do atual
                            </span>
                          ) : (
                            <span className="text-zinc-400">Igual</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  resetState();
                  onClose();
                }}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={evaluation.blocked || selectedCount === 0}
                onClick={handleApplySelected}
                className="px-5 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                Aplicar Campos Selecionados ({selectedCount})
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
