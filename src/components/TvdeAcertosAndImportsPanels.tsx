import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ExternalLink,
  FileUp,
  KeyRound,
  Link2,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import {
  Client,
  IntegrationPlatform,
  IntegrationRecord,
} from '../types/erp';
import { FLEET_CONNECTORS } from '../lib/fleetConnectorsEngine';
import {
  detectRealPortalCsvFormat,
  parseBoltFleetRows,
  parsePrioElectricRows,
  parseUberFleetRows,
  parseCsvText,
} from '../lib/realIntegrationParser';
import { Modal } from './Modal';
import {
  IntegrationCredentialsModal,
  ServerVaultSummary,
} from './IntegrationCredentialsModal';
import { TvdePaymentsBoard } from './TvdePaymentsBoard';

const TVDE_CONNECTOR_LIST: Array<'uber' | 'bolt' | 'prio' | 'prio_electric' | 'via_verde'> = [
  'uber',
  'bolt',
  'prio',
  'prio_electric',
  'via_verde',
];

function parseQuickNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  let str = String(val ?? '').trim().replace(/[€$\s]/g, '');
  if (!str) return 0;
  if (str.includes(',') && str.includes('.')) {
    str = str.lastIndexOf(',') > str.lastIndexOf('.') ? str.replace(/\./g, '').replace(',', '.') : str.replace(/,/g, '');
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : 0;
}

export const TvdeAcertosPanel: React.FC<{
  drivers: Client[];
  onBanner: (banner: { kind: 'ok' | 'err'; msg: string }) => void;
  onImportWeek?: (periodStart: string, periodEnd: string) => void;
  initialPeriodStart?: string;
  initialPeriodEnd?: string;
}> = ({ drivers, onBanner, onImportWeek, initialPeriodStart, initialPeriodEnd }) => {
  return (
    <TvdePaymentsBoard
      drivers={drivers}
      onBanner={onBanner}
      onImportWeek={onImportWeek}
      initialPeriodStart={initialPeriodStart}
      initialPeriodEnd={initialPeriodEnd}
    />
  );
};

export const TvdeImportsAndDocsPanel: React.FC<{
  drivers: Client[];
  onBanner: (banner: { kind: 'ok' | 'err'; msg: string }) => void;
}> = ({ drivers, onBanner }) => {
  const {
    integrationRecords,
    integrationSyncLogs,
    integrationConfigs,
    vehicles,
    canWrite,
    importIntegrationBatch,
    updateIntegrationRecord,
    getIdToken,
    language,
    activeCompany,
    userProfile,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const [serverStatus, setServerStatus] = useState<
    Record<
      string,
      {
        configured: boolean;
        statusLabel?: string;
        source?: 'vault' | 'env' | 'none';
        vault?: ServerVaultSummary;
      }
    >
  >({});
  const [canManageCredentials, setCanManageCredentials] = useState(false);
  const [credModalPlatform, setCredModalPlatform] = useState<IntegrationPlatform | null>(null);
  const [busyPlatform, setBusyPlatform] = useState<string | null>(null);
  const [assigningRecord, setAssigningRecord] = useState<IntegrationRecord | null>(null);
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignCostBearer, setAssignCostBearer] = useState<'driver' | 'saf'>('driver');
  const [savingAssign, setSavingAssign] = useState(false);

  const canConfigureKeys =
    canManageCredentials ||
    userProfile?.role === 'superadmin' ||
    userProfile?.role === 'admin';

  const reloadConnectorStatus = useCallback(async () => {
    try {
      const token = await getIdToken();
      if (!token) return;
      const qs = activeCompany?.id ? `?companyId=${encodeURIComponent(activeCompany.id)}` : '';
      const resp = await fetch(`/api/integrations/connectors-status${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        canManageCredentials?: boolean;
        platforms?: Array<{
          id: string;
          configured: boolean;
          statusLabel?: string;
          source?: 'vault' | 'env' | 'none';
          vault?: ServerVaultSummary;
        }>;
      };
      if (typeof data.canManageCredentials === 'boolean') {
        setCanManageCredentials(data.canManageCredentials);
      }
      if (Array.isArray(data.platforms)) {
        const map: Record<
          string,
          {
            configured: boolean;
            statusLabel?: string;
            source?: 'vault' | 'env' | 'none';
            vault?: ServerVaultSummary;
          }
        > = {};
        for (const p of data.platforms) {
          map[p.id] = {
            configured: p.configured,
            statusLabel: p.statusLabel,
            source: p.source,
            vault: p.vault,
          };
        }
        setServerStatus(map);
      }
    } catch {
      // silent
    }
  }, [getIdToken, activeCompany?.id]);

  useEffect(() => {
    void reloadConnectorStatus();
  }, [reloadConnectorStatus]);

  const unattributedRecords = useMemo(
    () =>
      integrationRecords.filter(
        (r) =>
          (r.platform === 'uber' ||
            r.platform === 'bolt' ||
            r.platform === 'prio' ||
            r.platform === 'prio_electric' ||
            r.platform === 'via_verde') &&
          (r.attributionStatus === 'unattributed' || !r.matchedDriverId)
      ),
    [integrationRecords]
  );

  const handleQuickFileImport = async (
    platform: IntegrationPlatform,
    file: File | undefined
  ) => {
    if (!file) return;
    setBusyPlatform(platform);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf') || file.type === 'application/pdf' || file.type.startsWith('image/')) {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Erro ao ler PDF.'));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        const resp = await fetch('/api/integrations/ocr-document', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ platform, mimeType: file.type || 'application/pdf', fileName: file.name, base64 }),
        });
        const json = (await resp.json()) as {
          ok?: boolean;
          draft?: {
            invoiceNumber?: string;
            issueDate?: string;
            totalGross?: number;
            missingDetailLines?: boolean;
            rows?: Array<Record<string, unknown>>;
          };
          error?: string;
        };
        if (!resp.ok || !json.ok || !json.draft) throw new Error(json.error || 'Erro ao extrair PDF.');
        const rows =
          json.draft.rows && json.draft.rows.length > 0
            ? json.draft.rows.map((r) => ({
                recordDate: String(r.recordDate || json.draft?.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
                occurredAt: r.occurredAt ? String(r.occurredAt) : undefined,
                vehiclePlate: r.vehiclePlate ? String(r.vehiclePlate).toUpperCase() : undefined,
                driverName: r.driverName ? String(r.driverName) : undefined,
                cardOrIdentifier: r.cardOrIdentifier ? String(r.cardOrIdentifier) : undefined,
                stationOrLocation: r.stationOrLocation ? String(r.stationOrLocation) : undefined,
                grossAmount: parseQuickNumber(r.grossAmount),
                netAmount: parseQuickNumber(r.netAmount ?? r.grossAmount),
                fuelLiters: parseQuickNumber(r.fuelLiters) || undefined,
                electricKwh: parseQuickNumber(r.electricKwh) || undefined,
                externalId: r.externalId ? String(r.externalId) : json.draft?.invoiceNumber,
              }))
            : [
                {
                  recordDate: json.draft.issueDate || new Date().toISOString().slice(0, 10),
                  externalId: json.draft.invoiceNumber || file.name,
                  grossAmount: json.draft.totalGross || 0,
                  netAmount: json.draft.totalGross || 0,
                  attributionStatus: 'unattributed' as const,
                  attributionReason: 'Despesa por atribuir: PDF sem detalhe por motorista ou matrícula.',
                  notes: 'Despesa por atribuir (PDF)',
                },
              ];

        const res = await importIntegrationBatch({
          platform,
          sourceType: 'pdf',
          fileName: file.name,
          sourceDocumentUrl: dataUrl.length < 3_500_000 ? dataUrl : undefined,
          sourceDocumentMime: file.type || 'application/pdf',
          supplierInvoiceNumber: json.draft.invoiceNumber,
          rows,
        });
        onBanner({
          kind: 'ok',
          msg: `PDF ${file.name} importado: ${res.importedCount} novo(s), ${res.duplicateCount} duplicado(s) ignorado(s).`,
        });
      } else {
        let headers: string[] = [];
        let raw: Record<string, unknown>[] = [];
        if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
          const text = await file.text();
          const parsed = parseCsvText(text);
          headers = parsed.headers;
          raw = parsed.rows;
        } else {
          const buffer = await file.arrayBuffer();
          const wb = XLSX.read(buffer, { type: 'array' });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
          headers = raw[0] ? Object.keys(raw[0]) : [];
        }

        const detected = detectRealPortalCsvFormat(headers);
        let rows: Array<Partial<IntegrationRecord>>;
        let effectivePlatform: IntegrationPlatform = platform;

        if (detected === 'uber' || detected === 'bolt' || detected === 'prio_electric') {
          const strRows: Record<string, string>[] = raw.map((r) => {
            const out: Record<string, string> = {};
            for (const [k, v] of Object.entries(r)) out[k] = String(v ?? '');
            return out;
          });
          if (detected === 'uber') {
            effectivePlatform = 'uber';
            rows = parseUberFleetRows(headers, strRows, file.name).records;
          } else if (detected === 'bolt') {
            effectivePlatform = 'bolt';
            rows = parseBoltFleetRows(headers, strRows, file.name).records;
          } else {
            effectivePlatform = 'prio_electric';
            rows = parsePrioElectricRows(headers, strRows, file.name).records;
          }
        } else {
          const pick = (row: Record<string, unknown>, keys: string[]) => {
            for (const k of Object.keys(row)) {
              const nk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
              if (keys.some((wanted) => nk.includes(wanted))) return row[k];
            }
            return undefined;
          };
          rows = raw.map((r) => {
            const dtRaw = String(pick(r, ['occurred', 'data hora', 'data/hora', 'timestamp', 'data', 'date']) || '');
            const recordDate = dtRaw.match(/\d{4}-\d{2}-\d{2}/)?.[0] || new Date().toISOString().slice(0, 10);
            const gross = parseQuickNumber(pick(r, ['bruto', 'gross', 'valor', 'amount', 'total', 'importancia']));
            const netRaw = pick(r, ['totalvaluewithtaxes', 'liquido', 'net', 'payout', 'a receber', 'pago a si']);
            const net = netRaw !== undefined && String(netRaw).trim() !== '' ? parseQuickNumber(netRaw) : gross;
            return {
              recordDate,
              occurredAt: dtRaw.includes(':') ? dtRaw : undefined,
              vehiclePlate: String(pick(r, ['matricula', 'plate', 'veiculo', 'viatura']) || '').trim().toUpperCase() || undefined,
              driverName: String(pick(r, ['motorista', 'driver', 'condutor', 'nome']) || '').trim() || undefined,
              driverExternalCode: String(pick(r, ['codigo', 'driver_id', 'uuid']) || '').trim() || undefined,
              cardOrIdentifier: String(pick(r, ['cartao', 'identificador', 'card', 'obu']) || '').trim() || undefined,
              stationOrLocation: String(pick(r, ['posto', 'portagem', 'local', 'station', 'entrada']) || '').trim() || undefined,
              externalId: String(pick(r, ['fatura', 'invoice', 'referencia', 'id']) || '').trim() || undefined,
              grossAmount: gross,
              netAmount: net,
              feeOrCommission: parseQuickNumber(pick(r, ['taxa', 'comissao', 'fee'])) || undefined,
              fuelLiters: parseQuickNumber(pick(r, ['litro', 'liter'])) || undefined,
              electricKwh: parseQuickNumber(pick(r, ['kwh', 'energia'])) || undefined,
            };
          });
        }
        const res = await importIntegrationBatch({
          platform: effectivePlatform,
          sourceType: lower.endsWith('.csv') ? 'csv' : 'xlsx',
          fileName: file.name,
          rows,
        });
        onBanner({
          kind: 'ok',
          msg: `Ficheiro ${file.name} importado: ${res.importedCount} novos, ${res.duplicateCount} duplicados ignorados, ${res.divergenceCount} por atribuir.`,
        });
      }
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro na importação.' });
    } finally {
      setBusyPlatform(null);
    }
  };

  const handleSaveManualAttribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningRecord || !assignDriverId) return;
    setSavingAssign(true);
    try {
      const drv = drivers.find((d) => d.id === assignDriverId);
      const veh = vehicles.find((v) => v.plate === assigningRecord.vehiclePlate);
      await updateIntegrationRecord(assigningRecord.id, {
        matchedDriverId: drv?.id,
        driverName: drv?.name,
        matchedVehicleId: veh?.id || assigningRecord.matchedVehicleId,
        attributionStatus: 'attributed',
        attributionReason: `Atribuído manualmente por ${userProfile?.displayName || 'Equipa SAF'}`,
        costBearer: assignCostBearer,
        matchStatus: 'approved',
        divergenceReason: '',
        approvedBy: userProfile?.displayName || 'Equipa SAF',
        approvedAt: new Date().toISOString(),
      });
      setAssigningRecord(null);
      onBanner({ kind: 'ok', msg: `Movimento atribuído a ${drv?.name || 'motorista'} com auditoria registada.` });
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao atribuir movimento.' });
    } finally {
      setSavingAssign(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 5 Fleet/TVDE Connector Quick Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {TVDE_CONNECTOR_LIST.map((key) => {
          const meta = FLEET_CONNECTORS.find((c) => c.id === key)!;
          const srv = serverStatus[key];
          const cfg = integrationConfigs.find((c) => c.platform === key);
          const lastLog = integrationSyncLogs.find((l) => l.platform === key);
          const configured = Boolean(srv?.configured);
          return (
            <div
              key={key}
              className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-1.5">
                  <h3 className="text-xs font-bold text-zinc-950 dark:text-white">{meta.label}</h3>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${
                      configured
                        ? 'text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30'
                    }`}
                  >
                    {configured ? 'API Ativa' : 'A aguardar acesso técnico'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">Formatos: {meta.acceptedFormats}</p>
                <p className="text-[10px] text-zinc-400 font-mono">
                  Últ. importação: {cfg?.lastSyncAt ? cfg.lastSyncAt.replace('T', ' ').slice(0, 16) : 'Nunca'}
                </p>
                {srv?.source === 'vault' && srv.vault && (
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 font-medium">
                    <Lock className="w-2.5 h-2.5 shrink-0" />
                    <span>
                      Salvo permanente ·{' '}
                      {srv.vault.maskedApiKey ||
                        (srv.vault.hasPassword
                          ? `Senha ${srv.vault.maskedPassword || 'guardada'}`
                          : srv.vault.hasClientSecret
                            ? `Secret ${srv.vault.maskedClientSecret || 'guardado'}`
                            : 'Guardado')}
                    </span>
                  </p>
                )}
                {lastLog && lastLog.errorCount > 0 && (
                  <p className="text-[10px] text-red-600 dark:text-red-400">
                    {lastLog.errorCount} erro(s) no último lote
                  </p>
                )}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-zinc-100 dark:border-zinc-900">
                <a
                  href={meta.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-800 dark:text-zinc-200"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Abrir portal oficial</span>
                </a>
                {canWrite && (
                  <label className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer">
                    <FileUp className="w-3 h-3" />
                    <span>{busyPlatform === key ? 'A importar...' : 'Importar ficheiro'}</span>
                    <input
                      type="file"
                      className="hidden"
                      accept=".csv,.xlsx,.xls,.pdf,image/jpeg,image/png"
                      disabled={busyPlatform !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleQuickFileImport(key, f);
                      }}
                    />
                  </label>
                )}
                {canConfigureKeys && (
                  <button
                    type="button"
                    onClick={() => setCredModalPlatform(key)}
                    className={`w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                      srv?.source === 'vault'
                        ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300 hover:border-emerald-500'
                        : 'border-[#C6A15B]/70 bg-[#C6A15B]/10 text-zinc-900 dark:text-[#D4AF37] hover:bg-[#C6A15B]/20'
                    }`}
                  >
                    <KeyRound className="w-3 h-3" />
                    <span>
                      {srv?.source === 'vault' ? 'Gerir Chaves & Senha' : 'Configurar Chaves & Senha'}
                    </span>
                  </button>
                )}
                {configured && (
                  <button
                    type="button"
                    disabled={busyPlatform !== null}
                    onClick={async () => {
                      setBusyPlatform(key);
                      try {
                        const token = await getIdToken();
                        const resp = await fetch('/api/integrations/sync', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                          body: JSON.stringify({ platform: key, companyId: activeCompany.id }),
                        });
                        const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
                        onBanner({
                          kind: data.ok ? 'ok' : 'err',
                          msg: data.message || data.error || 'Sincronização executada.',
                        });
                      } finally {
                        setBusyPlatform(null);
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-emerald-600 text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Sincronizar agora</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Unattributed Review Queue */}
      <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
              Movimentos “Por atribuir” para Revisão ({unattributedRecords.length})
            </h3>
          </div>
          <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-[#C6A15B]" />
            Sem atribuição automática ambígua
          </span>
        </div>

        {unattributedRecords.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-zinc-500">
            Todos os movimentos importados estão atribuídos ao motorista certo.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Data / Hora</th>
                  <th className="px-3 py-2">Conector</th>
                  <th className="px-3 py-2">Matrícula / Cartão</th>
                  <th className="px-3 py-2">Motivo “Por atribuir”</th>
                  <th className="px-3 py-2 text-right">Valor</th>
                  <th className="px-3 py-2 text-right">Atribuir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {unattributedRecords.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-3 py-2 font-mono">
                      {(rec.occurredAt || rec.recordDate).replace('T', ' ').slice(0, 16)}
                    </td>
                    <td className="px-3 py-2 font-semibold uppercase">{rec.platform}</td>
                    <td className="px-3 py-2 font-mono">
                      {rec.vehiclePlate || '—'} {rec.cardOrIdentifier ? `· ${rec.cardOrIdentifier}` : ''}
                    </td>
                    <td className="px-3 py-2 text-amber-700 dark:text-amber-400">
                      {rec.attributionReason || rec.divergenceReason || 'Sem motorista identificado no horário.'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {formatCurrency(rec.netAmount || rec.grossAmount, language, cur)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => {
                            setAssigningRecord(rec);
                            setAssignDriverId('');
                            setAssignCostBearer('driver');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Atribuir motorista</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual Attribution Modal */}
      <Modal
        open={Boolean(assigningRecord)}
        title="Atribuir Movimento ao Motorista Certo"
        onClose={() => setAssigningRecord(null)}
        size="md"
      >
        {assigningRecord && (
          <form onSubmit={handleSaveManualAttribution} className="space-y-4">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <p>
                <strong>Conector:</strong> {assigningRecord.platform.toUpperCase()} ·{' '}
                <strong className="font-mono">{(assigningRecord.occurredAt || assigningRecord.recordDate).replace('T', ' ').slice(0, 16)}</strong>
              </p>
              <p>
                <strong>Matrícula:</strong> {assigningRecord.vehiclePlate || '—'} ·{' '}
                <strong>Valor:</strong> {formatCurrency(assigningRecord.netAmount || assigningRecord.grossAmount, language, cur)}
              </p>
              {assigningRecord.attributionReason && (
                <p className="text-amber-600 dark:text-amber-400">{assigningRecord.attributionReason}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Selecionar Motorista *
              </label>
              <select
                required
                value={assignDriverId}
                onChange={(e) => setAssignDriverId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Escolha o motorista...</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} {d.tvdeProfile?.currentVehiclePlate ? `(${d.tvdeProfile.currentVehiclePlate})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Responsável pelo Custo
              </label>
              <select
                value={assignCostBearer}
                onChange={(e) => setAssignCostBearer(e.target.value as 'driver' | 'saf')}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="driver">Repassado ao motorista (entra no acerto semanal)</option>
                <option value="saf">Suportado pela SAF (não desconta ao motorista)</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssigningRecord(null)}
                className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAssign}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>{savingAssign ? 'A guardar...' : 'Confirmar Atribuição'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {credModalPlatform && (
        <IntegrationCredentialsModal
          open={Boolean(credModalPlatform)}
          platform={credModalPlatform}
          platformLabel={
            FLEET_CONNECTORS.find((c) => c.id === credModalPlatform)?.label || credModalPlatform
          }
          companyId={activeCompany.id}
          companyLabel={activeCompany.tradeName || activeCompany.companyName}
          vault={serverStatus[credModalPlatform]?.vault}
          getIdToken={getIdToken}
          onClose={() => setCredModalPlatform(null)}
          onSaved={async (msg) => {
            onBanner({ kind: 'ok', msg });
            await reloadConnectorStatus();
          }}
        />
      )}
    </div>
  );
};
