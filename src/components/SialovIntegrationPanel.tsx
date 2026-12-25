import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import type { IntegrationPlatform } from '../types/erp';
import {
  detectRealPortalCsvFormat,
  parseBoltFleetRows,
  parseCsvText,
  parsePrioElectricRows,
  parseUberFleetRows,
} from '../lib/realIntegrationParser';
import { normalizeOccurredAt } from '../lib/fleetConnectorsEngine';
import {
  IntegrationCredentialsModal,
  ServerVaultSummary,
} from './IntegrationCredentialsModal';

const BATCH_CHUNK_SIZE = 170;

const SIALOV_PLATFORMS: Array<{
  id: IntegrationPlatform;
  label: string;
  short: string;
  group: 'tvde' | 'expenses' | 'fleet';
}> = [
  { id: 'uber', label: 'Uber Fleet Hub (TVDE)', short: 'Uber', group: 'tvde' },
  { id: 'bolt', label: 'Bolt Frotas (TVDE)', short: 'Bolt', group: 'tvde' },
  { id: 'uber_eats', label: 'Uber Eats', short: 'Uber Eats', group: 'tvde' },
  { id: 'prio', label: 'PRIO Frota (Combustível)', short: 'PRIO Frota', group: 'expenses' },
  { id: 'prio_electric', label: 'PRIO Electric (EV)', short: 'PRIO EV', group: 'expenses' },
  { id: 'via_verde', label: 'Via Verde (Portagens)', short: 'Via Verde', group: 'expenses' },
  { id: 'galp', label: 'Galp Frota', short: 'Galp', group: 'expenses' },
  { id: 'cartrack', label: 'Cartrack (GPS / Km)', short: 'Cartrack', group: 'fleet' },
];

const API_PLATFORMS: IntegrationPlatform[] = [
  'uber',
  'bolt',
  'prio',
  'prio_electric',
  'via_verde',
  'galp',
  'cartrack',
];

function getSundayFromAnyDate(iso: string): string {
  const base = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    const now = new Date();
    const day = now.getDay();
    const diffToSun = day === 0 ? 0 : 7 - day;
    now.setDate(now.getDate() + diffToSun);
    return now.toISOString().slice(0, 10);
  }
  const day = base.getUTCDay();
  const diffToSun = day === 0 ? 0 : 7 - day;
  base.setUTCDate(base.getUTCDate() + diffToSun);
  return base.toISOString().slice(0, 10);
}

function getWeekBoundsFromSunday(sundayIso: string): { start: string; end: string } {
  const end = getSundayFromAnyDate(sundayIso);
  const d = new Date(`${end}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  return { start: d.toISOString().slice(0, 10), end };
}

function shiftSunday(sundayIso: string, deltaWeeks: number): string {
  const d = new Date(`${sundayIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return getSundayFromAnyDate(new Date().toISOString().slice(0, 10));
  d.setUTCDate(d.getUTCDate() + deltaWeeks * 7);
  return d.toISOString().slice(0, 10);
}

function formatPtDate(iso: string): string {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function parseStrictNum(val: unknown): number | undefined {
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  let str = String(val ?? '').trim().replace(/[€$R\s]/g, '');
  if (!str) return undefined;
  if (str.includes(',') && str.includes('.')) {
    str =
      str.lastIndexOf(',') > str.lastIndexOf('.')
        ? str.replace(/\./g, '').replace(',', '.')
        : str.replace(/,/g, '');
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeIsoDate(raw: unknown, fallback: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return fallback;
}

function extractCsvValue(row: Record<string, string>, patterns: RegExp[]): string {
  const keys = Object.keys(row);
  for (const re of patterns) {
    const found = keys.find((k) => re.test(k.toLowerCase()));
    if (found && String(row[found] ?? '').trim()) return String(row[found]).trim();
  }
  return '';
}

interface ParsedRow {
  recordDate: string;
  occurredAt?: string;
  periodStart?: string;
  periodEnd?: string;
  vehiclePlate?: string;
  driverName?: string;
  driverExternalCode?: string;
  externalId?: string;
  grossAmount: number;
  feeOrCommission?: number;
  tips?: number;
  incentives?: number;
  adjustments?: number;
  netAmount?: number;
  tripsCount?: number;
  fuelLiters?: number;
  electricKwh?: number;
  cardOrIdentifier?: string;
  stationOrLocation?: string;
  odometerKm?: number;
  gpsLat?: number;
  gpsLng?: number;
  notes?: string;
  brand?: string;
  model?: string;
  year?: number;
}

interface QueuedFile {
  id: string;
  fileName: string;
  platform: IntegrationPlatform;
  headers: string[];
  rawRows: Record<string, string>[];
  detectedPeriodStart?: string;
  detectedPeriodEnd?: string;
  parsedRows: ParsedRow[];
  totalAmount: number;
  status: 'uploaded' | 'error';
  errorMsg?: string;
}

interface ServerStatusItem {
  id: IntegrationPlatform;
  label: string;
  configured: boolean;
  statusLabel?: string;
  vault?: ServerVaultSummary;
}

function parseRowsForPlatform(
  platform: IntegrationPlatform,
  fileName: string,
  headers: string[],
  rawRows: Record<string, string>[],
  periodStart: string,
  periodEnd: string,
  companyLabel: string
): {
  rows: ParsedRow[];
  totalAmount: number;
  detectedPeriodStart?: string;
  detectedPeriodEnd?: string;
} {
  // Build CSV text for specialized Uber / Bolt / PRIO EV parsers
  const esc = (v: string) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvRebuilt =
    headers.length > 0
      ? [headers.map(esc).join(','), ...rawRows.map((r) => headers.map((h) => esc(r[h] ?? '')).join(','))].join('\n')
      : '';

  if (platform === 'uber' && rawRows.length > 0) {
    const parsed = parseUberFleetRows(headers, rawRows, fileName);
    if (parsed.records.length > 0) {
      const rows: ParsedRow[] = parsed.records.map((rec) => ({
        recordDate: rec.periodEnd || periodEnd,
        periodStart: rec.periodStart || periodStart,
        periodEnd: rec.periodEnd || periodEnd,
        driverName: rec.driverName,
        driverExternalCode: rec.driverExternalCode,
        externalId: rec.externalId,
        grossAmount: Number(rec.grossAmount ?? rec.netAmount ?? 0),
        feeOrCommission: rec.feeOrCommission,
        tips: rec.tips,
        incentives: rec.incentives,
        netAmount: Number(rec.netAmount ?? rec.grossAmount ?? 0),
        tripsCount: rec.tripsCount,
        notes: rec.notes || `Uber Fleet ${periodStart} a ${periodEnd} (${companyLabel})`,
      }));
      const totalAmount = rows.reduce((s, r) => s + (r.netAmount ?? r.grossAmount ?? 0), 0);
      return {
        rows,
        totalAmount,
        detectedPeriodStart: parsed.periodStart || undefined,
        detectedPeriodEnd: parsed.periodEnd || undefined,
      };
    }
  }

  if (platform === 'bolt' && rawRows.length > 0) {
    const parsed = parseBoltFleetRows(headers, rawRows, fileName);
    if (parsed.records.length > 0) {
      const rows: ParsedRow[] = parsed.records.map((rec) => ({
        recordDate: rec.periodEnd || periodEnd,
        periodStart: rec.periodStart || periodStart,
        periodEnd: rec.periodEnd || periodEnd,
        driverName: rec.driverName,
        driverExternalCode: rec.driverExternalCode,
        externalId: rec.externalId,
        grossAmount: Number(rec.grossAmount ?? rec.netAmount ?? 0),
        feeOrCommission: rec.feeOrCommission,
        tips: rec.tips,
        incentives: rec.incentives,
        netAmount: Number(rec.netAmount ?? rec.grossAmount ?? 0),
        tripsCount: rec.tripsCount,
        notes: rec.notes || `Bolt Frotas ${periodStart} a ${periodEnd} (${companyLabel})`,
      }));
      const totalAmount = rows.reduce((s, r) => s + (r.netAmount ?? r.grossAmount ?? 0), 0);
      return {
        rows,
        totalAmount,
        detectedPeriodStart: parsed.periodStart || undefined,
        detectedPeriodEnd: parsed.periodEnd || undefined,
      };
    }
  }

  if (platform === 'prio_electric' && rawRows.length > 0) {
    const parsed = parsePrioElectricRows(headers, rawRows, fileName);
    if (parsed.records.length > 0) {
      const rows: ParsedRow[] = parsed.records.map((rec) => {
        const g = Math.abs(Number(rec.grossAmount ?? rec.netAmount ?? 0));
        const n = Math.abs(Number(rec.netAmount ?? rec.grossAmount ?? 0));
        return {
          recordDate: rec.recordDate || periodEnd,
          occurredAt: rec.occurredAt,
          vehiclePlate: rec.vehiclePlate || undefined,
          cardOrIdentifier: rec.cardOrIdentifier || undefined,
          stationOrLocation: rec.stationOrLocation || undefined,
          electricKwh: rec.electricKwh,
          externalId: rec.externalId,
          grossAmount: g,
          netAmount: n,
          notes: rec.notes || `PRIO Elétrico (${companyLabel})`,
        };
      });
      const totalAmount = rows.reduce((s, r) => s + Math.abs(r.netAmount ?? r.grossAmount ?? 0), 0);
      return { rows, totalAmount };
    }
  }

  // Generic smart column extractor for Via Verde, PRIO Frota, Galp, Cartrack, Uber Eats, or custom Excel/CSV
  const rows: ParsedRow[] = [];
  for (const r of rawRows) {
    const dateRaw = extractCsvValue(r, [
      /data\s*(de\s*)?(movimento|entrada|passagem|transa|abast|oper|fatura|registo)/,
      /^data$/,
      /^date$/,
      /period_end|data_fim/,
    ]);
    const dateTimeRaw = extractCsvValue(r, [/data[\/\s_-]*hora|timestamp|datetime/]);
    const plate = extractCsvValue(r, [/matr[ií]cula|placa|viatura|plate|registration|ve[ií]culo/]).toUpperCase();
    const driverName = extractCsvValue(r, [/motorista|condutor|entregador|driver|^nome$|^name$/]);
    const driverCode = extractCsvValue(r, [/uuid|driver_id|driverid|c[oó]digo\s*motorista|id\s*motorista/]);
    const card = extractCsvValue(r, [/cart[aã]o|card|identificador|obu|tag|dispositivo/]);
    const station = extractCsvValue(r, [/posto|portagem|barreira|parque|sa[ií]da|local|station|location|descri[cç][aã]o/]);
    const extId = extractCsvValue(r, [/fatura|invoice|refer[eê]ncia|transaction_id|trip_id|^id$/]);
    const grossRaw = parseStrictNum(
      extractCsvValue(r, [/valor\s*bruto|total|valor|amount|montante|import[aâ]ncia|gross|fatura[cç][aã]o/])
    );
    const netRaw = parseStrictNum(
      extractCsvValue(r, [/valor\s*l[ií]quido|l[ií]quido|net|payout|a\s*receber|valor\s*final/])
    );
    const feeRaw = parseStrictNum(extractCsvValue(r, [/taxa|comiss[aã]o|fee|commission/]));
    const liters = parseStrictNum(extractCsvValue(r, [/litros|liters|volume|qtd|quantidade/]));
    const kwh = parseStrictNum(extractCsvValue(r, [/kwh|energia|el[eé]trica/]));
    const odo = parseStrictNum(extractCsvValue(r, [/od[oó]metro|odometer|quilometragem|^km$/]));
    const lat = parseStrictNum(extractCsvValue(r, [/latitude|^lat$/]));
    const lng = parseStrictNum(extractCsvValue(r, [/longitude|^lng$|^lon$/]));
    const brand = extractCsvValue(r, [/marca|brand|make/]);
    const model = extractCsvValue(r, [/modelo|model/]);
    const year = parseStrictNum(extractCsvValue(r, [/^ano$|^year$/]));

    const gross = grossRaw ?? netRaw ?? 0;
    const net = netRaw ?? grossRaw ?? 0;
    if (
      gross === 0 &&
      net === 0 &&
      !plate &&
      !driverName &&
      !card &&
      platform !== 'cartrack'
    ) {
      continue;
    }

    const isExpense = ['prio', 'prio_electric', 'galp', 'via_verde'].includes(platform);
    const recordDate = ['uber', 'bolt', 'uber_eats'].includes(platform)
      ? periodEnd
      : normalizeIsoDate(dateRaw || dateTimeRaw, periodEnd);
    const normOcc = normalizeOccurredAt(dateTimeRaw || dateRaw);

    rows.push({
      recordDate,
      occurredAt: normOcc?.occurredAt || undefined,
      periodStart: ['uber', 'bolt', 'uber_eats'].includes(platform) ? periodStart : undefined,
      periodEnd: ['uber', 'bolt', 'uber_eats'].includes(platform) ? periodEnd : undefined,
      vehiclePlate: plate || undefined,
      driverName: driverName || undefined,
      driverExternalCode: driverCode || undefined,
      externalId: extId || undefined,
      grossAmount: isExpense ? Math.abs(gross) : gross,
      feeOrCommission: feeRaw !== undefined ? Math.abs(feeRaw) : undefined,
      netAmount: isExpense ? Math.abs(net) : net,
      fuelLiters: liters,
      electricKwh: kwh,
      cardOrIdentifier: card || undefined,
      stationOrLocation: station || undefined,
      odometerKm: odo,
      gpsLat: lat,
      gpsLng: lng,
      brand: brand || undefined,
      model: model || undefined,
      year,
      notes: station || `${platform.toUpperCase()} (${companyLabel})`,
    });
  }

  const totalAmount = rows.reduce(
    (s, r) => s + Math.abs(r.netAmount ?? r.grossAmount ?? 0),
    0
  );
  return { rows, totalAmount };
}

async function readTabularFile(file: File): Promise<{
  headers: string[];
  rows: Record<string, string>[];
}> {
  const nameLower = file.name.toLowerCase();
  if (nameLower.endsWith('.xlsx') || nameLower.endsWith('.xls')) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', raw: false });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) return { headers: [], rows: [] };
    const ws = wb.Sheets[firstSheet];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    if (jsonRows.length === 0) return { headers: [], rows: [] };
    const headers = Object.keys(jsonRows[0]);
    const rows = jsonRows.map((jr) => {
      const obj: Record<string, string> = {};
      for (const h of headers) obj[h] = String(jr[h] ?? '').trim();
      return obj;
    });
    return { headers, rows };
  }
  const text = await file.text();
  return parseCsvText(text);
}

export interface SialovIntegrationPanelProps {
  initialPeriodEnd?: string;
  initialMode?: 'files' | 'api';
  compactModal?: boolean;
  autoRegisterFleetVehiclesFromRows?: (
    platform: IntegrationPlatform,
    rows: ParsedRow[]
  ) => Promise<{ createdVehicles: number; enrichedVehicles: number; linkedTags: number }>;
  onProcessed?: (periodStart: string, periodEnd: string) => void;
  onOpenTvdeWeek?: (periodStart: string, periodEnd: string) => void;
  onOpenAdvanced?: () => void;
}

export const SialovIntegrationPanel: React.FC<SialovIntegrationPanelProps> = ({
  initialPeriodEnd,
  initialMode = 'files',
  compactModal = false,
  autoRegisterFleetVehiclesFromRows,
  onProcessed,
  onOpenTvdeWeek,
  onOpenAdvanced,
}) => {
  const {
    activeCompany,
    visibleCompanies,
    setActiveCompanyId,
    language,
    canWrite,
    hasPermission,
    getIdToken,
    importIntegrationBatch,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const companyLabel = activeCompany.tradeName || activeCompany.companyName || 'SAF Rent a Car';
  const allowImport = canWrite && hasPermission('integrations', 'import');

  const [mode, setMode] = useState<'files' | 'api'>(initialMode);
  const [closingSunday, setClosingSunday] = useState<string>(() =>
    getSundayFromAnyDate(initialPeriodEnd || new Date().toISOString().slice(0, 10))
  );
  const { start: periodStart, end: periodEnd } = useMemo(
    () => getWeekBoundsFromSunday(closingSunday),
    [closingSunday]
  );

  // Step 1 & 2 state (Sialov 3-step file flow)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedRawFiles, setSelectedRawFiles] = useState<File[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [replaceWeek, setReplaceWeek] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err' | 'warn'; msg: string } | null>(null);
  const [lastResult, setLastResult] = useState<{
    imported: number;
    duplicates: number;
    unmatched: number;
    createdVehicles: number;
    periodStart: string;
    periodEnd: string;
  } | null>(null);

  // API Oficial state
  const [serverStatuses, setServerStatuses] = useState<ServerStatusItem[]>([]);
  const [loadingApi, setLoadingApi] = useState(false);
  const [syncingApiPlatform, setSyncingApiPlatform] = useState<IntegrationPlatform | null>(null);
  const [credModalPlatform, setCredModalPlatform] = useState<IntegrationPlatform | null>(null);

  const loadApiStatuses = useCallback(async () => {
    setLoadingApi(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const resp = await fetch(`/api/integrations/status?companyId=${encodeURIComponent(activeCompany.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { platforms?: ServerStatusItem[] };
      if (Array.isArray(data.platforms)) {
        setServerStatuses(data.platforms);
      }
    } catch {
      // silent fallback
    } finally {
      setLoadingApi(false);
    }
  }, [activeCompany.id, getIdToken]);

  useEffect(() => {
    loadApiStatuses();
  }, [loadApiStatuses]);

  // Step 1: pick files (supports drag-and-drop & file dialog)
  const addPickedFiles = (fileList: FileList | File[]) => {
    const allowed = Array.from(fileList).filter((f) =>
      /\.(csv|xlsx|xls)$/i.test(f.name)
    );
    if (allowed.length === 0) {
      setBanner({
        kind: 'warn',
        msg: 'Selecione apenas ficheiros com extensão .csv, .xls ou .xlsx.',
      });
      return;
    }
    setBanner(null);
    setSelectedRawFiles((prev) => {
      const existingKeys = new Set(prev.map((x) => `${x.name}:${x.size}`));
      const next = [...prev];
      for (const f of allowed) {
        if (!existingKeys.has(`${f.name}:${f.size}`)) next.push(f);
      }
      return next;
    });
  };

  // Step 2: Upload & parse all selected files automatically
  const handleUploadAndAnalyze = async (explicitFiles?: File[]) => {
    const list = explicitFiles || selectedRawFiles;
    if (list.length === 0) {
      setBanner({ kind: 'warn', msg: 'Passo 1: escolha primeiro um ou mais ficheiros (.csv, .xls, .xlsx).' });
      return;
    }
    setUploading(true);
    setBanner(null);
    setLastResult(null);
    try {
      const parsedQueue: QueuedFile[] = [];
      let detectedWeekEnd: string | undefined;

      for (const file of list) {
        const id = `${file.name}_${file.size}_${Math.random().toString(36).slice(2, 7)}`;
        try {
          const { headers, rows: rawRows } = await readTabularFile(file);
          if (rawRows.length === 0) {
            parsedQueue.push({
              id,
              fileName: file.name,
              platform: 'uber',
              headers,
              rawRows: [],
              parsedRows: [],
              totalAmount: 0,
              status: 'error',
              errorMsg: 'Ficheiro vazio ou sem linhas válidas.',
            });
            continue;
          }
          const detectedFmt = detectRealPortalCsvFormat(headers, file.name);
          const platform: IntegrationPlatform = detectedFmt || 'uber';
          const res = parseRowsForPlatform(
            platform,
            file.name,
            headers,
            rawRows,
            periodStart,
            periodEnd,
            companyLabel
          );
          if (res.detectedPeriodEnd && !detectedWeekEnd) {
            detectedWeekEnd = res.detectedPeriodEnd;
          }
          parsedQueue.push({
            id,
            fileName: file.name,
            platform,
            headers,
            rawRows,
            detectedPeriodStart: res.detectedPeriodStart,
            detectedPeriodEnd: res.detectedPeriodEnd,
            parsedRows: res.rows,
            totalAmount: res.totalAmount,
            status: 'uploaded',
          });
        } catch (err) {
          parsedQueue.push({
            id,
            fileName: file.name,
            platform: 'uber',
            headers: [],
            rawRows: [],
            parsedRows: [],
            totalAmount: 0,
            status: 'error',
            errorMsg: err instanceof Error ? err.message : 'Erro ao ler o ficheiro.',
          });
        }
      }

      setQueuedFiles((prev) => [...prev, ...parsedQueue]);
      setSelectedRawFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (detectedWeekEnd) {
        const nextSun = getSundayFromAnyDate(detectedWeekEnd);
        if (nextSun !== closingSunday) {
          setClosingSunday(nextSun);
          setBanner({
            kind: 'ok',
            msg: `${parsedQueue.length} ficheiro(s) carregado(s). Semana ajustada automaticamente para o fecho ${formatPtDate(nextSun)}.`,
          });
          return;
        }
      }

      const totalRows = parsedQueue.reduce((s, q) => s + q.parsedRows.length, 0);
      setBanner({
        kind: 'ok',
        msg: `${parsedQueue.length} ficheiro(s) carregado(s) · ${totalRows} linha(s) pronta(s) para processar.`,
      });
    } finally {
      setUploading(false);
    }
  };

  // Re-parse queued rows whenever platform override or closingSunday changes
  const handleChangeFilePlatform = (fileId: string, nextPlatform: IntegrationPlatform) => {
    setQueuedFiles((prev) =>
      prev.map((q) => {
        if (q.id !== fileId) return q;
        const res = parseRowsForPlatform(
          nextPlatform,
          q.fileName,
          q.headers,
          q.rawRows,
          periodStart,
          periodEnd,
          companyLabel
        );
        return {
          ...q,
          platform: nextPlatform,
          parsedRows: res.rows,
          totalAmount: res.totalAmount,
          detectedPeriodStart: res.detectedPeriodStart,
          detectedPeriodEnd: res.detectedPeriodEnd,
        };
      })
    );
  };

  // Step 3: Process all uploaded files into Firestore in safe chunks
  const handleProcessQueue = async () => {
    if (!allowImport) {
      setBanner({ kind: 'err', msg: 'Sem permissão para importar ficheiros.' });
      return;
    }
    const validFiles = queuedFiles.filter((q) => q.status === 'uploaded' && q.rawRows.length > 0);
    if (validFiles.length === 0) {
      setBanner({ kind: 'warn', msg: 'Carregue primeiro pelo menos 1 ficheiro válido no Passo 2.' });
      return;
    }

    setProcessing(true);
    setBanner(null);
    let totalImported = 0;
    let totalDuplicates = 0;
    let totalUnmatched = 0;
    let totalCreatedVehicles = 0;

    try {
      for (let i = 0; i < validFiles.length; i++) {
        const qf = validFiles[i];
        // Re-bind closing week dates right before import
        const fresh = parseRowsForPlatform(
          qf.platform,
          qf.fileName,
          qf.headers,
          qf.rawRows,
          periodStart,
          periodEnd,
          companyLabel
        );
        const rows = fresh.rows;
        if (rows.length === 0) continue;

        setProgressMsg(
          `A processar ${qf.fileName} (${i + 1}/${validFiles.length}) — ${rows.length} linha(s)...`
        );

        if ((qf.platform === 'cartrack' || qf.platform === 'via_verde') && autoRegisterFleetVehiclesFromRows) {
          const fl = await autoRegisterFleetVehiclesFromRows(qf.platform, rows);
          totalCreatedVehicles += fl.createdVehicles;
        }

        const isTvde = ['uber', 'bolt', 'uber_eats'].includes(qf.platform);
        for (let offset = 0; offset < rows.length; offset += BATCH_CHUNK_SIZE) {
          const chunk = rows.slice(offset, offset + BATCH_CHUNK_SIZE);
          const summary = await importIntegrationBatch({
            platform: qf.platform,
            sourceType: qf.fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx',
            fileName: qf.fileName,
            rows: chunk,
            replaceExistingInPeriod:
              offset === 0 && replaceWeek && isTvde
                ? { periodStart, periodEnd }
                : undefined,
            autoUpdateOdometer: qf.platform === 'cartrack',
          });
          totalImported += summary.importedCount;
          totalDuplicates += summary.duplicateCount;
          totalUnmatched += summary.unmatchedCount;
        }
      }

      setLastResult({
        imported: totalImported,
        duplicates: totalDuplicates,
        unmatched: totalUnmatched,
        createdVehicles: totalCreatedVehicles,
        periodStart,
        periodEnd,
      });
      setQueuedFiles([]);
      setBanner({
        kind: 'ok',
        msg: `Processamento concluído: ${totalImported} registos importados, ${totalDuplicates} duplicados ignorados, ${totalUnmatched} por atribuir.`,
      });
      onProcessed?.(periodStart, periodEnd);
    } catch (err) {
      setBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao processar os ficheiros.',
      });
    } finally {
      setProcessing(false);
      setProgressMsg('');
    }
  };

  // Sync a single platform via Official API for the selected week
  const handleSyncOfficialApi = async (platform: IntegrationPlatform) => {
    setSyncingApiPlatform(platform);
    setBanner(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');
      const resp = await fetch('/api/integrations/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          platform,
          startDate: periodStart,
          endDate: periodEnd,
          companyId: activeCompany.id,
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        status?: string;
        rows?: Record<string, unknown>[];
        message?: string;
        error?: string;
      };
      if (!json.ok) {
        setBanner({
          kind: json.status === 'pending_config' ? 'warn' : 'err',
          msg:
            json.message ||
            json.error ||
            'API ainda não configurada. Clique em "Configurar API" para ligar as credenciais no cofre encriptado.',
        });
        return;
      }
      const rows: ParsedRow[] = (json.rows || []).map((r) => ({
        recordDate: ['uber', 'bolt', 'uber_eats'].includes(platform)
          ? periodEnd
          : normalizeIsoDate(r.recordDate || r.date || r.timestamp, periodEnd),
        periodStart: ['uber', 'bolt', 'uber_eats'].includes(platform) ? periodStart : undefined,
        periodEnd: ['uber', 'bolt', 'uber_eats'].includes(platform) ? periodEnd : undefined,
        vehiclePlate: String(r.vehiclePlate || r.plate || r.registration || '').trim().toUpperCase() || undefined,
        driverName: String(r.driverName || r.driver || '').trim() || undefined,
        driverExternalCode: String(r.driverExternalCode || r.driver_id || '').trim() || undefined,
        externalId: String(r.externalId || r.externalReference || r.id || '').trim() || undefined,
        grossAmount: parseStrictNum(r.grossAmount ?? r.gross ?? r.amount) ?? 0,
        feeOrCommission: parseStrictNum(r.feeOrCommission ?? r.fee ?? r.commission),
        tips: parseStrictNum(r.tips),
        incentives: parseStrictNum(r.incentives ?? r.bonus),
        netAmount: parseStrictNum(r.netAmount ?? r.net ?? r.amount) ?? 0,
        tripsCount: parseStrictNum(r.tripsCount ?? r.trips),
        fuelLiters: parseStrictNum(r.fuelLiters ?? r.liters),
        electricKwh: parseStrictNum(r.electricKwh ?? r.kwh),
        cardOrIdentifier: String(r.cardOrIdentifier || r.card || r.obu || r.tag || '').trim() || undefined,
        stationOrLocation: String(r.stationOrLocation || r.location || r.description || '').trim() || undefined,
        odometerKm: parseStrictNum(r.odometerKm ?? r.odometer ?? r.km),
        gpsLat: parseStrictNum(r.gpsLat ?? r.latitude ?? r.lat),
        gpsLng: parseStrictNum(r.gpsLng ?? r.longitude ?? r.lng),
        notes: String(r.notes || r.description || '').trim() || undefined,
      }));
      if ((platform === 'cartrack' || platform === 'via_verde') && autoRegisterFleetVehiclesFromRows) {
        await autoRegisterFleetVehiclesFromRows(platform, rows);
      }
      const summary = await importIntegrationBatch({
        platform,
        sourceType: 'api',
        rows,
        autoUpdateOdometer: platform === 'cartrack',
      });
      setBanner({
        kind: 'ok',
        msg: `API ${platform.toUpperCase()} sincronizada (${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)}): ${summary.importedCount} importados, ${summary.duplicateCount} duplicados ignorados.`,
      });
      onProcessed?.(periodStart, periodEnd);
    } catch (err) {
      setBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro na sincronização via API.',
      });
    } finally {
      setSyncingApiPlatform(null);
    }
  };

  const totalQueuedRows = useMemo(
    () => queuedFiles.reduce((s, q) => s + q.parsedRows.length, 0),
    [queuedFiles]
  );

  return (
    <div className={compactModal ? 'space-y-4' : 'space-y-5'}>
      {/* Mode Switcher + Closing Sunday Selector */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-1.5 bg-zinc-100 dark:bg-zinc-900 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('files')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'files'
                ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Ficheiros (.csv / .xls / .xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('api')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'api'
                ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" />
            <span>API Oficial (Automática)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-zinc-500">Fecho Semanal:</span>
          <div className="inline-flex items-center rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setClosingSunday(shiftSunday(closingSunday, -1))}
              className="px-2 py-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Semana anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono">
              <Calendar className="w-3.5 h-3.5 text-[#C6A15B]" />
              <input
                type="date"
                value={closingSunday}
                onChange={(e) => {
                  if (e.target.value) setClosingSunday(getSundayFromAnyDate(e.target.value));
                }}
                className="bg-transparent text-zinc-900 dark:text-white font-semibold outline-none cursor-pointer"
              />
            </div>
            <button
              type="button"
              onClick={() => setClosingSunday(shiftSunday(closingSunday, 1))}
              className="px-2 py-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Semana seguinte"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <span className="text-[11px] font-mono text-zinc-500">
            ({formatPtDate(periodStart)} a {formatPtDate(periodEnd)})
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`flex items-start gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
            banner.kind === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : banner.kind === 'warn'
                ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          {banner.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{banner.msg}</span>
        </div>
      )}

      {/* ==================== MODE 1: SIALOV 3-STEP FILE FLOW ==================== */}
      {mode === 'files' && (
        <div className="space-y-4">
          {/* Step 1: Select Files */}
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-md bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-bold flex items-center justify-center">
                  1
                </span>
                <div>
                  <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                    Selecionar Arquivos (.csv, .xls, .xlsx)
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Uber, Bolt, PRIO Frota, PRIO Elétrico, Via Verde, Galp ou Cartrack — deteção automática.
                  </p>
                </div>
              </div>
              {onOpenAdvanced && (
                <button
                  type="button"
                  onClick={onOpenAdvanced}
                  className="text-[11px] font-semibold text-zinc-500 hover:text-[#9A7732] dark:hover:text-[#D4AF37] underline cursor-pointer"
                >
                  Modo avançado (colunas / PDF)
                </button>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                addPickedFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl px-4 py-6 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                  : 'border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] bg-zinc-50/70 dark:bg-zinc-900/40'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".csv,.xls,.xlsx"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addPickedFiles(e.target.files);
                }}
              />
              <Upload className="w-6 h-6 mx-auto mb-2 text-[#C6A15B]" />
              <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                Clique para escolher ou arraste os ficheiros da semana aqui
              </p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Pode selecionar vários ficheiros ao mesmo tempo ({companyLabel})
              </p>
            </div>

            {selectedRawFiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {selectedRawFiles.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-[11px] text-zinc-800 dark:text-zinc-200"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#C6A15B]" />
                    <span className="max-w-[200px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedRawFiles((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Step 2: Upload & Verify */}
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-md bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-bold flex items-center justify-center">
                  2
                </span>
                <div>
                  <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                    Fazer Upload dos Arquivos
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Deteta automaticamente a plataforma e mostra os totais antes de gravar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={uploading || selectedRawFiles.length === 0}
                onClick={() => handleUploadAndAnalyze()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Upload className={`w-3.5 h-3.5 ${uploading ? 'animate-pulse' : ''}`} />
                <span>{uploading ? 'A ler ficheiros...' : `Upload (${selectedRawFiles.length})`}</span>
              </button>
            </div>

            {queuedFiles.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Nenhum ficheiro carregado ainda. Escolha os ficheiros no Passo 1 e clique em <strong>Upload</strong>.
              </p>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                {queuedFiles.map((qf) => (
                  <div
                    key={qf.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-zinc-50/50 dark:bg-zinc-900/30 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-zinc-900 dark:text-white truncate">{qf.fileName}</p>
                      {qf.status === 'error' ? (
                        <p className="text-[11px] text-red-600 dark:text-red-400">{qf.errorMsg}</p>
                      ) : (
                        <p className="text-[11px] text-zinc-500 font-mono tabular-nums">
                          {qf.parsedRows.length} linha(s) · Total:{' '}
                          <strong className="text-zinc-800 dark:text-zinc-200">
                            {formatCurrency(qf.totalAmount, language, cur)}
                          </strong>
                          {qf.detectedPeriodStart && qf.detectedPeriodEnd && (
                            <span className="ml-2 text-amber-700 dark:text-amber-400">
                              (ficheiro: {formatPtDate(qf.detectedPeriodStart)}–{formatPtDate(qf.detectedPeriodEnd)})
                            </span>
                          )}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={qf.platform}
                        onChange={(e) =>
                          handleChangeFilePlatform(qf.id, e.target.value as IntegrationPlatform)
                        }
                        className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-[11px] font-semibold"
                      >
                        {SIALOV_PLATFORMS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.short}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setQueuedFiles((prev) => prev.filter((x) => x.id !== qf.id))}
                        className="p-1.5 text-zinc-400 hover:text-red-500 cursor-pointer"
                        title="Remover ficheiro"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Step 3: Pick Closing Date & Process */}
          <div className="p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-md bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-bold flex items-center justify-center">
                  3
                </span>
                <div>
                  <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                    Processar os Arquivos
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Os movimentos Uber/Bolt ficam vinculados exatamente ao fecho semanal selecionado.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono font-bold text-[#9A7732] dark:text-[#D4AF37]">
                Fecho: {formatPtDate(periodEnd)}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceWeek}
                    onChange={(e) => setReplaceWeek(e.target.checked)}
                    className="accent-[#C6A15B]"
                  />
                  <span>Substituir registos Uber/Bolt anteriores desta semana (evita duplicados)</span>
                </label>
                {progressMsg && (
                  <p className="text-[11px] font-mono text-[#9A7732] dark:text-[#D4AF37]">{progressMsg}</p>
                )}
              </div>

              <button
                type="button"
                disabled={processing || totalQueuedRows === 0 || !allowImport}
                onClick={handleProcessQueue}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <CheckCircle2 className={`w-4 h-4 ${processing ? 'animate-spin' : ''}`} />
                <span>
                  {processing
                    ? 'A processar...'
                    : `Processar (${totalQueuedRows} linhas)`}
                </span>
              </button>
            </div>

            {lastResult && (
              <div className="mt-3 p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/20 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-0.5">
                  <p className="font-bold">
                    Semana {formatPtDate(lastResult.periodStart)} a {formatPtDate(lastResult.periodEnd)} importada
                  </p>
                  <p className="font-mono text-[11px]">
                    {lastResult.imported} importados · {lastResult.duplicates} dup. ignorados · {lastResult.unmatched} por atribuir
                    {lastResult.createdVehicles > 0 ? ` · ${lastResult.createdVehicles} viatura(s) criada(s)` : ''}
                  </p>
                </div>
                {onOpenTvdeWeek && (
                  <button
                    type="button"
                    onClick={() => onOpenTvdeWeek(lastResult.periodStart, lastResult.periodEnd)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                  >
                    <span>Abrir Fechamento TVDE</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODE 2: OFFICIAL API SYNC ==================== */}
      {mode === 'api' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#C6A15B] shrink-0 mt-0.5" />
              <span>
                As chaves de API ficam guardadas de forma encriptada no servidor para{' '}
                <strong className="text-zinc-950 dark:text-white">{companyLabel}</strong>. Clique em{' '}
                <strong>Sincronizar Semana</strong> para puxar diretamente o período{' '}
                <span className="font-mono font-semibold">
                  {formatPtDate(periodStart)}–{formatPtDate(periodEnd)}
                </span>
                .
              </span>
            </div>
            <button
              type="button"
              onClick={loadApiStatuses}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-[#9A7732] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingApi ? 'animate-spin' : ''}`} />
              <span>Atualizar estado</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {API_PLATFORMS.map((platId) => {
              const meta = SIALOV_PLATFORMS.find((p) => p.id === platId)!;
              const srv = serverStatuses.find((s) => s.id === platId);
              const configured = Boolean(srv?.configured);
              const busy = syncingApiPlatform === platId;
              return (
                <div
                  key={platId}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-zinc-950 dark:text-white">{meta.label}</h4>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {configured
                          ? 'Ligada no cofre encriptado do servidor'
                          : 'Pendente de chaves API (pode importar CSV/Excel entretanto)'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                        configured
                          ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                      }`}
                    >
                      {configured ? 'API Ativa' : 'Por configurar'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !allowImport}
                      onClick={() => handleSyncOfficialApi(platId)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                        configured
                          ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90'
                          : 'border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-[#C6A15B]'
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                      <span>{busy ? 'A sincronizar...' : 'Sincronizar Semana'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCredModalPlatform(platId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Configurar API</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {credModalPlatform && (
        <IntegrationCredentialsModal
          open={Boolean(credModalPlatform)}
          platform={credModalPlatform}
          platformLabel={
            SIALOV_PLATFORMS.find((p) => p.id === credModalPlatform)?.label ||
            credModalPlatform.toUpperCase()
          }
          companyId={activeCompany.id}
          companyLabel={companyLabel}
          companies={visibleCompanies.map((c) => ({
            id: c.id,
            label: `${c.tradeName || c.companyName}${c.taxId ? ` (${c.taxId})` : ''}`,
          }))}
          onSwitchCompany={(nextId) => setActiveCompanyId(nextId)}
          vault={serverStatuses.find((s) => s.id === credModalPlatform)?.vault}
          getIdToken={getIdToken}
          onClose={() => setCredModalPlatform(null)}
          onSaved={async (msg) => {
            setBanner({ kind: 'ok', msg });
            await loadApiStatuses();
          }}
        />
      )}
    </div>
  );
};
