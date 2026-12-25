import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  FileUp,
  Fuel,
  Gauge,
  MapPin,
  RefreshCw,
  Search,
  Settings2,
  Smartphone,
  Trash2,
  Upload,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  Client,
  Contract,
  IntegrationPlatform,
  IntegrationRecord,
  LanguageCode,
  Vehicle,
} from '../types/erp';
import {
  computeConnectorDedupHash,
  deduplicateOperationalIntegrationRecords,
  getOperationalRecordDate,
  normalizeOccurredAt,
} from '../lib/fleetConnectorsEngine';
import {
  detectRealPortalCsvFormat,
  parseBoltFleetRows,
  parseCsvText,
  parsePrioElectricRows,
  parseUberFleetRows,
} from '../lib/realIntegrationParser';
import { formatCurrency } from '../i18n/translations';

export type TargetFieldKey =
  | 'recordDate'
  | 'occurredAt'
  | 'vehiclePlate'
  | 'driverName'
  | 'driverExternalCode'
  | 'externalId'
  | 'grossAmount'
  | 'feeOrCommission'
  | 'tips'
  | 'incentives'
  | 'adjustments'
  | 'netAmount'
  | 'tripsCount'
  | 'fuelLiters'
  | 'electricKwh'
  | 'cardOrIdentifier'
  | 'stationOrLocation'
  | 'odometerKm'
  | 'gpsLat'
  | 'gpsLng'
  | 'movementAlert'
  | 'notes';

export const IMPORT_TARGET_FIELDS: { key: TargetFieldKey; label: string; aliases: string[] }[] = [
  { key: 'recordDate', label: 'Data do Registo', aliases: ['recorddate', 'date', 'data', 'dia', 'periodo', 'period_start', 'data de entrada', 'data movimento'] },
  { key: 'occurredAt', label: 'Data e Hora Exata', aliases: ['occurredat', 'datetime', 'data hora', 'data/hora', 'timestamp', 'hora', 'data passagem', 'data de saida'] },
  { key: 'vehiclePlate', label: 'Matrícula Viatura', aliases: ['vehicleplate', 'plate', 'matricula', 'matrícula', 'veiculo', 'viatura', 'placa', 'registo', 'registration'] },
  { key: 'driverName', label: 'Nome Motorista', aliases: ['drivername', 'driver', 'motorista', 'condutor', 'entregador', 'nome', 'name'] },
  { key: 'driverExternalCode', label: 'Código / ID Motorista', aliases: ['driverexternalcode', 'driver_id', 'driverid', 'codigo motorista', 'uuid', 'id motorista'] },
  { key: 'externalId', label: 'ID Externo / Fatura', aliases: ['externalid', 'id', 'referencia', 'referência', 'fatura', 'invoice', 'transaction_id', 'trip_id', 'doc'] },
  { key: 'grossAmount', label: 'Valor Bruto', aliases: ['grossamount', 'gross', 'bruto', 'valor bruto', 'faturacao', 'faturação', 'total', 'valor', 'amount', 'montante', 'importancia'] },
  { key: 'feeOrCommission', label: 'Taxa / Comissão', aliases: ['feeorcommission', 'fee', 'commission', 'taxa', 'comissao', 'comissão', 'service_fee'] },
  { key: 'tips', label: 'Gorjetas', aliases: ['tips', 'tip', 'gorjeta', 'gorjetas', 'gratificacao'] },
  { key: 'incentives', label: 'Incentivos / Bónus', aliases: ['incentives', 'bonus', 'bónus', 'incentivo', 'incentivos', 'campanha', 'promo'] },
  { key: 'adjustments', label: 'Ajustes / Estornos', aliases: ['adjustments', 'adjustment', 'ajuste', 'ajustes', 'reembolso'] },
  { key: 'netAmount', label: 'Valor Líquido', aliases: ['netamount', 'net', 'liquido', 'líquido', 'valor liquido', 'payout', 'a receber', 'liquidacao', 'valor final'] },
  { key: 'tripsCount', label: 'Nº Viagens', aliases: ['tripscount', 'trips', 'viagens', 'entregas', 'corridas', 'deliveries'] },
  { key: 'fuelLiters', label: 'Litros Combustível', aliases: ['fuelliters', 'liters', 'litros', 'qtd', 'quantidade', 'volume'] },
  { key: 'electricKwh', label: 'Energia (kWh)', aliases: ['electrickwh', 'kwh', 'energia', 'eletrica', 'carregamento'] },
  { key: 'cardOrIdentifier', label: 'Cartão / Identificador VV', aliases: ['cardoridentifier', 'card', 'cartao', 'cartão', 'identificador', 'obu', 'dispositivo', 'tag'] },
  { key: 'stationOrLocation', label: 'Posto / Portagem / Local', aliases: ['stationorlocation', 'station', 'posto', 'portagem', 'entrada', 'saida', 'local', 'location', 'morada', 'parque', 'barreira'] },
  { key: 'odometerKm', label: 'Odómetro (Km)', aliases: ['odometerkm', 'odometer', 'odometro', 'odómetro', 'km', 'quilometragem', 'mileage'] },
  { key: 'gpsLat', label: 'GPS Latitude', aliases: ['gpslat', 'lat', 'latitude'] },
  { key: 'gpsLng', label: 'GPS Longitude', aliases: ['gpslng', 'lng', 'lon', 'longitude'] },
  { key: 'movementAlert', label: 'Alerta / Evento', aliases: ['movementalert', 'alert', 'alerta', 'evento', 'event', 'ignicao', 'ignition'] },
  { key: 'notes', label: 'Observações', aliases: ['notes', 'obs', 'observacoes', 'descricao', 'descrição', 'detalhes'] },
];

const CORE_WEEKLY_PLATFORMS: IntegrationPlatform[] = [
  'uber',
  'bolt',
  'prio',
  'prio_electric',
  'via_verde',
];

const SECONDARY_PLATFORMS: IntegrationPlatform[] = [
  'galp',
  'cartrack',
  'drive360',
  'uber_eats',
];

const ALL_IMPORT_PLATFORMS: IntegrationPlatform[] = [
  ...CORE_WEEKLY_PLATFORMS,
  ...SECONDARY_PLATFORMS,
  'vehicle_lookup',
];

const PLATFORM_UI: Record<
  IntegrationPlatform,
  { label: string; short: string; kind: 'revenue' | 'expense' | 'fleet'; hint: string; icon: React.ComponentType<{ className?: string }> }
> = {
  uber: { label: 'Uber Fleet', short: 'Uber', kind: 'revenue', hint: 'payments_driver CSV', icon: Car },
  bolt: { label: 'Bolt Frotas', short: 'Bolt', kind: 'revenue', hint: 'Ganhos_por_motorista CSV', icon: Smartphone },
  uber_eats: { label: 'Uber Eats', short: 'Uber Eats', kind: 'revenue', hint: 'Extrato semanal CSV/XLSX', icon: Smartphone },
  prio: { label: 'PRIO Frota', short: 'PRIO Frota', kind: 'expense', hint: 'Abastecimentos CSV/XLSX', icon: Fuel },
  prio_electric: { label: 'PRIO Elétrico', short: 'PRIO EV', kind: 'expense', hint: 'Transações Detalhadas CSV', icon: Zap },
  via_verde: { label: 'Via Verde', short: 'Via Verde', kind: 'expense', hint: 'Portagens / OBU CSV/XLSX', icon: MapPin },
  galp: { label: 'Galp Frota', short: 'Galp', kind: 'expense', hint: 'Abastecimentos CSV/XLSX', icon: Fuel },
  cartrack: { label: 'Cartrack', short: 'Cartrack', kind: 'fleet', hint: 'GPS / Odómetro CSV/XLSX', icon: Gauge },
  drive360: { label: 'Drive360', short: 'Drive360', kind: 'fleet', hint: 'Peças / Oficina CSV/XLSX', icon: Wrench },
  vehicle_lookup: { label: 'Consulta Matrícula', short: 'Matrícula', kind: 'fleet', hint: 'CSV/XLSX', icon: Car },
};

const WEEKLY_TVDE_SET = new Set<IntegrationPlatform>(['uber', 'bolt', 'uber_eats']);
const EXPENSE_SET = new Set<IntegrationPlatform>(['prio', 'prio_electric', 'galp', 'via_verde']);
const FLEET_VEHICLE_SET = new Set<IntegrationPlatform>(['via_verde', 'cartrack']);
const BATCH_CHUNK_SIZE = 170;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normPlate(p?: string): string {
  return (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normCodeLocal(v?: string): string {
  return (v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normNameLocal(v?: string): string {
  return (v || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normPtTokens(v?: string): string[] {
  return normNameLocal(v)
    .split(' ')
    .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t))
    .map((t) =>
      t
        .replace(/z/g, 's')
        .replace(/ph/g, 'f')
        .replace(/y/g, 'i')
        .replace(/([bcdfghjklmnpqrstvwx])\1+/g, '$1')
        .replace(/^felipe$/, 'filipe')
    );
}

function parseSmartNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  let str = String(val).trim().replace(/[€$R\s]/g, '');
  if (!str) return undefined;
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  const n = Number(str);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeIsoDate(val: unknown, fallbackDate?: string): string {
  const fallback =
    fallbackDate && fallbackDate.length >= 10
      ? fallbackDate.slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number' && val > 25000 && val < 80000) {
    const d = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str) return fallback;
  return normalizeOccurredAt(str).recordDate;
}

function getIsoWeekRange(refIso?: string): { start: string; end: string } {
  const base = refIso && refIso.length >= 10 ? new Date(`${refIso.slice(0, 10)}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) {
    return getIsoWeekRange(new Date().toISOString().slice(0, 10));
  }
  const day = base.getUTCDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(base);
  mon.setUTCDate(base.getUTCDate() + diffToMon);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  return {
    start: mon.toISOString().slice(0, 10),
    end: sun.toISOString().slice(0, 10),
  };
}

function shiftIsoWeekRange(startIso: string, deltaWeeks: number): { start: string; end: string } {
  const base = new Date(`${(startIso || new Date().toISOString().slice(0, 10)).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return getIsoWeekRange();
  base.setUTCDate(base.getUTCDate() + deltaWeeks * 7);
  return getIsoWeekRange(base.toISOString().slice(0, 10));
}

function formatPtDate(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

function formatPtShort(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  const [, m, d] = iso.slice(0, 10).split('-');
  return d && m ? `${d}/${m}` : iso;
}

function autoGuessMapping(headers: string[], saved?: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  const headerSet = new Set(headers);
  if (saved) {
    for (const [k, v] of Object.entries(saved)) {
      if (v && headerSet.has(v)) result[k] = v;
    }
  }
  const normalizedHeaders = headers.map((h) => ({
    raw: h,
    norm: h
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim(),
  }));

  for (const field of IMPORT_TARGET_FIELDS) {
    if (result[field.key]) continue;
    const exact = normalizedHeaders.find(
      (nh) => nh.norm === field.key.toLowerCase() || field.aliases.includes(nh.norm)
    );
    if (exact) {
      result[field.key] = exact.raw;
      continue;
    }
    const partial = normalizedHeaders.find((nh) =>
      field.aliases.some((alias) => alias.length >= 4 && nh.norm.includes(alias))
    );
    if (partial) {
      result[field.key] = partial.raw;
    }
  }
  return result;
}

function computeClientHash(
  platform: IntegrationPlatform,
  row: Partial<IntegrationRecord>,
  supplierInvoiceNumber?: string
): string {
  const dtNorm = normalizeOccurredAt(row.occurredAt || row.recordDate);
  const recordDate = dtNorm.recordDate.slice(0, 32);
  const rawPlate = (row.vehiclePlate || '').trim().toUpperCase().slice(0, 24);
  const grossAmount = Number(row.grossAmount) || 0;
  const netAmount = row.netAmount !== undefined ? Number(row.netAmount) || 0 : grossAmount;
  const externalId = (row.externalId || '').trim().slice(0, 120);
  return computeConnectorDedupHash(platform, {
    recordDate,
    occurredAt: dtNorm.occurredAt,
    externalId,
    vehiclePlate: rawPlate,
    driverExternalCode: row.driverExternalCode,
    driverName: row.driverName,
    cardOrIdentifier: row.cardOrIdentifier,
    grossAmount,
    netAmount,
    stationOrLocation: row.stationOrLocation,
    odometerKm: row.odometerKm,
    supplierInvoiceNumber: row.supplierInvoiceNumber || supplierInvoiceNumber,
  });
}

function buildTvdeKeys(
  platform: IntegrationPlatform,
  dateIso: string,
  pStart: string | undefined,
  pEnd: string | undefined,
  fileName: string,
  drvCode: string | undefined,
  drvName: string | undefined,
  gross: number,
  net: number
): string[] {
  if (!WEEKLY_TVDE_SET.has(platform)) return [];
  const opDate = getOperationalRecordDate({
    platform,
    recordDate: dateIso,
    periodStart: pStart,
    periodEnd: pEnd,
    sourceDocumentName: fileName,
  });
  const wk = getIsoWeekRange(opDate || pStart || undefined).start;
  if (!wk) return [];
  const gKey = round2(gross).toFixed(2);
  const nKey = round2(net).toFixed(2);
  const keys: string[] = [];
  const cKey = normCodeLocal(drvCode);
  const nNorm = normPtTokens(drvName).join(' ');
  if (cKey) keys.push(`${platform}|${wk}|c:${cKey}|${gKey}|${nKey}`);
  if (nNorm) keys.push(`${platform}|${wk}|n:${nNorm}|${gKey}|${nKey}`);
  return keys;
}

interface QueuedImportFile {
  id: string;
  fileName: string;
  sourceType: 'csv' | 'xlsx' | 'pdf';
  platform: IntegrationPlatform;
  autoDetected: boolean;
  companyAccountLabel: string;
  detectedWeekStart?: string;
  detectedWeekEnd?: string;
  rawHeaders: string[];
  rawRows: Record<string, unknown>[];
  colMapping: Record<string, string>;
  replaceWeek: boolean;
  filterOnlyTargetWeek: boolean;
  invoiceNumber: string;
  sourceDocUrl?: string;
  sourceDocMime?: string;
  ocrWarning?: string;
  selectedIdxs: Set<number>;
  userTouchedSelection: boolean;
}

interface PreviewRowItem {
  idx: number;
  rowObj: Partial<IntegrationRecord>;
  previewStatus: 'new' | 'duplicate' | 'unmatched' | 'divergence' | 'outside_week';
  isOutsideWeek: boolean;
  note: string;
  matchedVehiclePlate?: string;
  matchedDriverName?: string;
  matchedContractNumber?: string;
}

interface EvaluatedFilePreview {
  rows: PreviewRowItem[];
  newCount: number;
  selectableCount: number;
  dupCount: number;
  outsideWeekCount: number;
  unmatchedCount: number;
  divergenceCount: number;
  selectedRows: PreviewRowItem[];
  selectedTotal: number;
}

interface ImportResultEntry {
  fileName: string;
  platform: IntegrationPlatform;
  importedCount: number;
  duplicateCount: number;
  replacedCount: number;
  unmatchedCount: number;
  divergenceCount: number;
  createdVehicles: number;
  linkedTags: number;
}

export interface SmartImportWorkspaceProps {
  initialPlatform?: IntegrationPlatform;
  initialPeriodStart?: string;
  initialPeriodEnd?: string;
  companyName: string;
  currency: string;
  language: LanguageCode;
  allowImport: boolean;
  allowVehicleCreate: boolean;
  allowDelete: boolean;
  integrationRecords: IntegrationRecord[];
  groupIntegrationRecords: IntegrationRecord[];
  vehicles: Vehicle[];
  groupVehicles: Vehicle[];
  clients: Client[];
  groupClients: Client[];
  contracts: Contract[];
  groupContracts: Contract[];
  getSavedMapping: (platform: IntegrationPlatform) => Record<string, string> | undefined;
  savePlatformMapping: (platform: IntegrationPlatform, mapping: Record<string, string>) => Promise<void>;
  getIdToken: () => Promise<string | null>;
  autoRegisterFleetVehiclesFromRows: (
    platform: IntegrationPlatform,
    rows: Partial<IntegrationRecord>[]
  ) => Promise<{ createdVehicles: number; enrichedVehicles: number; linkedTags: number }>;
  importIntegrationBatch: (params: {
    platform: IntegrationPlatform;
    sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
    fileName?: string;
    sourceDocumentUrl?: string;
    sourceDocumentMime?: string;
    companyAccountLabel?: string;
    supplierInvoiceNumber?: string;
    rows: Partial<IntegrationRecord>[];
    autoPostFinance?: boolean;
    autoUpdateOdometer?: boolean;
    replaceExistingInPeriod?: { periodStart: string; periodEnd: string };
  }) => Promise<{
    importedCount: number;
    duplicateCount: number;
    unmatchedCount: number;
    divergenceCount: number;
    replacedCount?: number;
  }>;
  onCleanupDuplicates?: () => Promise<void>;
  cleaningDuplicates?: boolean;
  groupDuplicateCount?: number;
  onOpenReconcile?: (platform?: IntegrationPlatform) => void;
  onOpenTvdeWeek?: (periodStart: string, periodEnd: string) => void;
  onBanner: (banner: { type: 'ok' | 'warn' | 'err'; text: string }) => void;
}

export const SmartImportWorkspace: React.FC<SmartImportWorkspaceProps> = ({
  initialPlatform,
  initialPeriodStart,
  initialPeriodEnd,
  companyName,
  currency,
  language,
  allowImport,
  allowVehicleCreate,
  allowDelete,
  integrationRecords,
  groupIntegrationRecords,
  vehicles,
  groupVehicles,
  clients,
  groupClients,
  contracts,
  groupContracts,
  getSavedMapping,
  savePlatformMapping,
  getIdToken,
  autoRegisterFleetVehiclesFromRows,
  importIntegrationBatch,
  onCleanupDuplicates,
  cleaningDuplicates,
  groupDuplicateCount = 0,
  onOpenReconcile,
  onOpenTvdeWeek,
  onBanner,
}) => {
  const defaultWeek = useMemo(() => getIsoWeekRange(), []);
  const [periodStart, setPeriodStart] = useState(
    initialPeriodStart && initialPeriodStart.length >= 10
      ? getIsoWeekRange(initialPeriodStart).start
      : defaultWeek.start
  );
  const [periodEnd, setPeriodEnd] = useState(
    initialPeriodEnd && initialPeriodEnd.length >= 10
      ? initialPeriodEnd.slice(0, 10)
      : initialPeriodStart && initialPeriodStart.length >= 10
        ? getIsoWeekRange(initialPeriodStart).end
        : defaultWeek.end
  );

  useEffect(() => {
    if (initialPeriodStart && initialPeriodStart.length >= 10) {
      const wk = getIsoWeekRange(initialPeriodStart);
      setPeriodStart(wk.start);
      setPeriodEnd(
        initialPeriodEnd && initialPeriodEnd.length >= 10 ? initialPeriodEnd.slice(0, 10) : wk.end
      );
    }
  }, [initialPeriodStart, initialPeriodEnd]);

  const [queue, setQueue] = useState<QueuedImportFile[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [showMappingForId, setShowMappingForId] = useState<string | null>(null);
  const [showInvoiceOptions, setShowInvoiceOptions] = useState(false);
  const [globalCompanyLabel, setGlobalCompanyLabel] = useState(companyName);
  const [globalInvoiceNumber, setGlobalInvoiceNumber] = useState('');
  const [globalPdfUrl, setGlobalPdfUrl] = useState<string | undefined>(undefined);
  const [globalPdfMime, setGlobalPdfMime] = useState<string | undefined>(undefined);
  const [globalPdfName, setGlobalPdfName] = useState<string>('');
  const [showSecondaryPlatforms, setShowSecondaryPlatforms] = useState(false);

  const [autoPostFinance, setAutoPostFinance] = useState(false);
  const [autoUpdateOdometer, setAutoUpdateOdometer] = useState(true);
  const [autoRegisterVehicles, setAutoRegisterVehicles] = useState(true);

  const [isDraggingGlobal, setIsDraggingGlobal] = useState(false);
  const [draggingPlatformCard, setDraggingPlatformCard] = useState<IntegrationPlatform | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [weekAutoNotice, setWeekAutoNotice] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<ImportResultEntry[] | null>(null);

  const [previewSearch, setPreviewSearch] = useState('');
  const [previewLimit, setPreviewLimit] = useState<number>(50);
  const [previewStatusFilter, setPreviewStatusFilter] = useState<'all' | 'new' | 'issue' | 'duplicate'>('all');

  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const platformFileInputRef = useRef<HTMLInputElement>(null);
  const pendingPlatformHintRef = useRef<IntegrationPlatform | undefined>(initialPlatform);

  useEffect(() => {
    setGlobalCompanyLabel(companyName);
  }, [companyName]);

  const allMatchVehicles = useMemo(
    () =>
      vehicles.length > 0
        ? [...vehicles, ...groupVehicles.filter((gv) => !vehicles.some((v) => v.id === gv.id))]
        : groupVehicles,
    [vehicles, groupVehicles]
  );

  const allMatchClients = useMemo(
    () =>
      clients.length > 0
        ? [...clients, ...groupClients.filter((gc) => !clients.some((c) => c.id === gc.id))]
        : groupClients,
    [clients, groupClients]
  );

  const allMatchContracts = useMemo(
    () =>
      contracts.length > 0
        ? [...contracts, ...groupContracts.filter((gct) => !contracts.some((ct) => ct.id === gct.id))]
        : groupContracts,
    [contracts, groupContracts]
  );

  const dedupedGroupRecords = useMemo(
    () => deduplicateOperationalIntegrationRecords(groupIntegrationRecords).unique,
    [groupIntegrationRecords]
  );

  // Build week selector options (current + 24 past + any weeks with imported data)
  const weekOptions = useMemo(() => {
    const map = new Map<string, { start: string; end: string; label: string; count: number; revenue: number }>();
    const pushWeek = (startIso: string) => {
      const wk = getIsoWeekRange(startIso);
      const key = `${wk.start}_${wk.end}`;
      if (!map.has(key)) {
        map.set(key, {
          start: wk.start,
          end: wk.end,
          label: `${formatPtDate(wk.start)} a ${formatPtDate(wk.end)}`,
          count: 0,
          revenue: 0,
        });
      }
      return key;
    };
    if (periodStart) pushWeek(periodStart);
    const curMon = getIsoWeekRange().start;
    for (let w = 1; w >= -24; w--) {
      pushWeek(shiftIsoWeekRange(curMon, w).start);
    }
    for (const r of dedupedGroupRecords) {
      const opDate = getOperationalRecordDate(r);
      if (!opDate || opDate.length < 10) continue;
      const key = pushWeek(opDate);
      const entry = map.get(key)!;
      entry.count += 1;
      if (WEEKLY_TVDE_SET.has(r.platform)) {
        entry.revenue = round2(entry.revenue + (Number(r.netAmount ?? r.grossAmount) || 0));
      }
    }
    return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
  }, [periodStart, dedupedGroupRecords]);

  // Live per-platform stats for the selected week (from existing Firestore records)
  const weekPlatformStats = useMemo(() => {
    const stats: Record<IntegrationPlatform, { count: number; total: number }> = {
      uber: { count: 0, total: 0 },
      bolt: { count: 0, total: 0 },
      uber_eats: { count: 0, total: 0 },
      prio: { count: 0, total: 0 },
      prio_electric: { count: 0, total: 0 },
      via_verde: { count: 0, total: 0 },
      galp: { count: 0, total: 0 },
      cartrack: { count: 0, total: 0 },
      drive360: { count: 0, total: 0 },
      vehicle_lookup: { count: 0, total: 0 },
    };
    for (const r of dedupedGroupRecords) {
      const opDate = getOperationalRecordDate(r);
      if (!opDate || opDate < periodStart || opDate > periodEnd) continue;
      const st = stats[r.platform];
      if (!st) continue;
      st.count += 1;
      const val = WEEKLY_TVDE_SET.has(r.platform)
        ? Number(r.netAmount ?? r.grossAmount) || 0
        : Math.abs(Number(r.netAmount || r.grossAmount) || 0);
      st.total = round2(st.total + val);
    }
    return stats;
  }, [dedupedGroupRecords, periodStart, periodEnd]);

  // Active-company counts per platform in selected week (for "Substituir semana" badge)
  const activeCompanyWeekCounts = useMemo(() => {
    const counts: Partial<Record<IntegrationPlatform, number>> = {};
    for (const r of integrationRecords) {
      if (r.deletedAt) continue;
      const opDate = getOperationalRecordDate(r);
      if (!opDate || opDate < periodStart || opDate > periodEnd) continue;
      counts[r.platform] = (counts[r.platform] || 0) + 1;
    }
    return counts;
  }, [integrationRecords, periodStart, periodEnd]);

  const coreReadyCount = useMemo(
    () =>
      CORE_WEEKLY_PLATFORMS.filter(
        (p) => weekPlatformStats[p].count > 0 || queue.some((q) => q.platform === p)
      ).length,
    [weekPlatformStats, queue]
  );

  // Evaluate preview rows for every queued file (reactively updates when week, mapping, or replace toggles change)
  const evaluatedByFileId = useMemo(() => {
    const map = new Map<string, EvaluatedFilePreview>();
    const hasTargetWeek = Boolean(periodStart && periodEnd && periodStart <= periodEnd);

    // Track hashes & TVDE semantic keys across files queued in the SAME batch so intra-batch duplicates are caught too
    const batchSeenHashes = new Set<string>();
    const batchSeenTvde = new Set<string>();

    for (const qFile of queue) {
      const isWeeklyTvde = WEEKLY_TVDE_SET.has(qFile.platform);
      const isExpense = EXPENSE_SET.has(qFile.platform);
      const isTelemetry = qFile.platform === 'cartrack';

      const existingForDedup = groupIntegrationRecords.filter((r) => {
        if (r.deletedAt || r.platform !== qFile.platform) return false;
        if (qFile.replaceWeek && hasTargetWeek) {
          const isActiveCompanyRecord = integrationRecords.some((ir) => ir.id === r.id);
          const opDate = getOperationalRecordDate(r);
          if (isActiveCompanyRecord && opDate && opDate >= periodStart && opDate <= periodEnd) {
            return false;
          }
        }
        return true;
      });

      const existingHashes = new Set(existingForDedup.map((r) => r.externalHash).filter(Boolean));
      const existingTvdeKeys = new Set(
        existingForDedup.flatMap((r) =>
          buildTvdeKeys(
            qFile.platform,
            r.recordDate,
            r.periodStart,
            r.periodEnd,
            r.sourceDocumentName || '',
            r.driverExternalCode,
            r.driverName,
            Number(r.grossAmount) || 0,
            Number(r.netAmount ?? r.grossAmount) || 0
          )
        )
      );

      const seenInFile = new Set<string>();
      const seenTvdeInFile = new Set<string>();

      const rows: PreviewRowItem[] = qFile.rawRows.map((raw, idx) => {
        const getVal = (key: TargetFieldKey) => {
          const mappedCol = qFile.colMapping[key];
          return mappedCol ? raw[mappedCol] : undefined;
        };
        const gross = parseSmartNumber(getVal('grossAmount')) ?? 0;
        const netVal = parseSmartNumber(getVal('netAmount'));
        const net = netVal !== undefined ? netVal : gross;
        const plate = String(getVal('vehiclePlate') || '').trim().toUpperCase() || undefined;
        const driverName = String(getVal('driverName') || '').trim() || undefined;
        const driverCode = String(getVal('driverExternalCode') || '').trim() || undefined;
        const rawDateVal = getVal('recordDate') || getVal('occurredAt');
        const parsedDate = normalizeIsoDate(rawDateVal, hasTargetWeek ? periodEnd : undefined);
        const rawOccurredAt = String(getVal('occurredAt') || '').trim() || undefined;
        const odometerKm = parseSmartNumber(getVal('odometerKm'));
        const stationOrLocation = String(getVal('stationOrLocation') || '').trim() || undefined;
        const externalId = String(getVal('externalId') || '').trim() || undefined;

        const rowPeriodStart = isWeeklyTvde && hasTargetWeek
          ? periodStart
          : typeof raw.periodStart === 'string' && raw.periodStart.trim()
            ? raw.periodStart.trim().slice(0, 10)
            : periodStart || undefined;
        const rowPeriodEnd = isWeeklyTvde && hasTargetWeek
          ? periodEnd
          : typeof raw.periodEnd === 'string' && raw.periodEnd.trim()
            ? raw.periodEnd.trim().slice(0, 10)
            : periodEnd || undefined;
        const recordDate = isWeeklyTvde && hasTargetWeek ? periodEnd : parsedDate;

        const rowObj: Partial<IntegrationRecord> = {
          recordDate,
          occurredAt: isWeeklyTvde ? undefined : rawOccurredAt,
          periodStart: rowPeriodStart,
          periodEnd: rowPeriodEnd,
          vehiclePlate: plate,
          driverName,
          driverExternalCode: driverCode,
          externalId,
          grossAmount: gross,
          feeOrCommission: parseSmartNumber(getVal('feeOrCommission')),
          tips: parseSmartNumber(getVal('tips')),
          incentives: parseSmartNumber(getVal('incentives')),
          adjustments: parseSmartNumber(getVal('adjustments')),
          netAmount: net,
          tripsCount: parseSmartNumber(getVal('tripsCount')),
          fuelLiters: parseSmartNumber(getVal('fuelLiters')),
          electricKwh: parseSmartNumber(getVal('electricKwh')),
          cardOrIdentifier: String(getVal('cardOrIdentifier') || '').trim() || undefined,
          stationOrLocation,
          odometerKm,
          gpsLat: parseSmartNumber(getVal('gpsLat')),
          gpsLng: parseSmartNumber(getVal('gpsLng')),
          movementAlert: String(getVal('movementAlert') || '').trim() || undefined,
          notes: String(getVal('notes') || '').trim() || undefined,
        };

        const isOutsideWeek =
          !isWeeklyTvde &&
          hasTargetWeek &&
          Boolean(recordDate && (recordDate < periodStart || recordDate > periodEnd));

        const invRef = (qFile.invoiceNumber || globalInvoiceNumber).trim() || undefined;
        const hash = computeClientHash(qFile.platform, rowObj, invRef);
        const tvdeKeys = buildTvdeKeys(
          qFile.platform,
          recordDate,
          rowPeriodStart,
          rowPeriodEnd,
          qFile.fileName,
          driverCode,
          driverName,
          gross,
          net
        );
        const isDuplicate =
          existingHashes.has(hash) ||
          seenInFile.has(hash) ||
          batchSeenHashes.has(hash) ||
          tvdeKeys.some((k) => existingTvdeKeys.has(k) || seenTvdeInFile.has(k) || batchSeenTvde.has(k));

        seenInFile.add(hash);
        batchSeenHashes.add(hash);
        for (const k of tvdeKeys) {
          seenTvdeInFile.add(k);
          batchSeenTvde.add(k);
        }

        const matchedVehicle = plate
          ? allMatchVehicles.find((v) => normPlate(v.plate) === normPlate(plate))
          : undefined;
        const drvCodeLower = (driverCode || '').toLowerCase();
        const drvTokens = normPtTokens(driverName);
        const matchedDriver = isWeeklyTvde
          ? allMatchClients.find((c) => {
              if (drvCodeLower) {
                const p = c.tvdeProfile;
                if (
                  p?.uberCode?.toLowerCase() === drvCodeLower ||
                  p?.boltCode?.toLowerCase() === drvCodeLower ||
                  p?.uberEatsCode?.toLowerCase() === drvCodeLower
                ) {
                  return true;
                }
              }
              if (drvTokens.length === 0) return false;
              const cTokens = normPtTokens(c.name);
              if (cTokens.length === 0) return false;
              if (cTokens.join(' ') === drvTokens.join(' ')) return true;
              if (
                drvTokens.length >= 3 &&
                cTokens.length >= 3 &&
                drvTokens[0] === cTokens[0] &&
                drvTokens[drvTokens.length - 1] === cTokens[cTokens.length - 1]
              ) {
                const shorter = drvTokens.length <= cTokens.length ? drvTokens : cTokens;
                const longer = drvTokens.length <= cTokens.length ? cTokens : drvTokens;
                let j = 0;
                for (let i = 0; i < shorter.length; i++) {
                  while (j < longer.length && longer[j] !== shorter[i]) j++;
                  if (j === longer.length) return false;
                  j++;
                }
                return true;
              }
              return false;
            })
          : undefined;

        const matchedContract = !isWeeklyTvde && matchedVehicle
          ? allMatchContracts.find(
              (ct) =>
                ct.vehicleId === matchedVehicle.id &&
                ct.status !== 'cancelled' &&
                ct.startDate <= recordDate &&
                (!ct.endDate || ct.endDate >= recordDate)
            )
          : undefined;

        let previewStatus: PreviewRowItem['previewStatus'] = 'new';
        let note = 'Pronto';
        if (isDuplicate) {
          previewStatus = 'duplicate';
          note = 'Duplicado';
        } else if (qFile.filterOnlyTargetWeek && isOutsideWeek) {
          previewStatus = 'outside_week';
          note = `Fora (${formatPtShort(recordDate)})`;
        } else if ((isExpense || isTelemetry) && !matchedVehicle) {
          previewStatus = 'unmatched';
          note = plate ? `Matrícula ${plate} nova` : 'Sem matrícula';
        } else if (isWeeklyTvde && !matchedDriver) {
          previewStatus = 'unmatched';
          note = 'Motorista não cadastrado';
        } else if (isTelemetry && matchedVehicle && odometerKm && odometerKm < matchedVehicle.currentKm) {
          previewStatus = 'divergence';
          note = `Km < atual (${matchedVehicle.currentKm})`;
        } else if (qFile.platform === 'via_verde' && matchedVehicle && !matchedContract) {
          previewStatus = 'divergence';
          note = 'Sem contrato na data';
        } else if (isOutsideWeek) {
          note = `Data ${formatPtShort(recordDate)}`;
        }

        return {
          idx,
          rowObj,
          previewStatus,
          isOutsideWeek,
          note,
          matchedVehiclePlate: matchedVehicle?.plate,
          matchedDriverName: matchedDriver?.name,
          matchedContractNumber: matchedContract?.contractNumber,
        };
      });

      const selectable = rows.filter(
        (r) => r.previewStatus !== 'duplicate' && r.previewStatus !== 'outside_week'
      );
      const effectiveSelected = qFile.userTouchedSelection
        ? selectable.filter((r) => qFile.selectedIdxs.has(r.idx))
        : selectable;

      map.set(qFile.id, {
        rows,
        newCount: rows.filter((r) => r.previewStatus === 'new').length,
        selectableCount: selectable.length,
        dupCount: rows.filter((r) => r.previewStatus === 'duplicate').length,
        outsideWeekCount: rows.filter((r) => r.isOutsideWeek).length,
        unmatchedCount: rows.filter((r) => r.previewStatus === 'unmatched').length,
        divergenceCount: rows.filter((r) => r.previewStatus === 'divergence').length,
        selectedRows: effectiveSelected,
        selectedTotal: round2(
          effectiveSelected.reduce((sum, r) => sum + (Number(r.rowObj.netAmount ?? r.rowObj.grossAmount) || 0), 0)
        ),
      });
    }
    return map;
  }, [
    queue,
    periodStart,
    periodEnd,
    groupIntegrationRecords,
    integrationRecords,
    globalInvoiceNumber,
    allMatchVehicles,
    allMatchClients,
    allMatchContracts,
  ]);

  const queueTotals = useMemo(() => {
    let selectedCount = 0;
    let dupCount = 0;
    let revenueTotal = 0;
    let expenseTotal = 0;
    let hasExpense = false;
    let hasCartrack = false;
    let hasFleetVehicle = false;
    for (const qFile of queue) {
      const ev = evaluatedByFileId.get(qFile.id);
      if (!ev) continue;
      selectedCount += ev.selectedRows.length;
      dupCount += ev.dupCount;
      if (WEEKLY_TVDE_SET.has(qFile.platform)) {
        revenueTotal = round2(revenueTotal + ev.selectedTotal);
      } else if (EXPENSE_SET.has(qFile.platform)) {
        expenseTotal = round2(expenseTotal + Math.abs(ev.selectedTotal));
        hasExpense = true;
      }
      if (qFile.platform === 'cartrack') hasCartrack = true;
      if (FLEET_VEHICLE_SET.has(qFile.platform)) hasFleetVehicle = true;
    }
    return { selectedCount, dupCount, revenueTotal, expenseTotal, hasExpense, hasCartrack, hasFleetVehicle };
  }, [queue, evaluatedByFileId]);

  const activeFile = useMemo(
    () => queue.find((q) => q.id === activeFileId) || queue[0] || null,
    [queue, activeFileId]
  );

  const activePreview = useMemo(
    () => (activeFile ? evaluatedByFileId.get(activeFile.id) || null : null),
    [activeFile, evaluatedByFileId]
  );

  const filteredActiveRows = useMemo(() => {
    if (!activePreview) return [];
    const q = previewSearch.trim().toLowerCase();
    return activePreview.rows.filter((item) => {
      if (previewStatusFilter === 'new' && item.previewStatus !== 'new') return false;
      if (previewStatusFilter === 'duplicate' && item.previewStatus !== 'duplicate') return false;
      if (
        previewStatusFilter === 'issue' &&
        item.previewStatus !== 'unmatched' &&
        item.previewStatus !== 'divergence' &&
        item.previewStatus !== 'outside_week'
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        item.rowObj.recordDate,
        item.matchedVehiclePlate,
        item.rowObj.vehiclePlate,
        item.matchedDriverName,
        item.rowObj.driverName,
        item.rowObj.cardOrIdentifier,
        item.rowObj.stationOrLocation,
        item.note,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activePreview, previewSearch, previewStatusFilter]);

  const processFiles = async (fileList: File[], platformHint?: IntegrationPlatform) => {
    if (fileList.length === 0 || !allowImport) return;
    setParsing(true);
    setLastResults(null);
    setWeekAutoNotice(null);

    try {
      const added: QueuedImportFile[] = [];
      let detectedTvdeWeek: { start: string; end: string; fileName: string } | null = null;
      const warnings: string[] = [];

      for (const file of fileList) {
        const lower = file.name.toLowerCase();
        const isPdfOrImage =
          lower.endsWith('.pdf') ||
          file.type === 'application/pdf' ||
          file.type.startsWith('image/');

        if (isPdfOrImage) {
          const targetPlat = platformHint || 'prio';
          const token = await getIdToken();
          if (!token) throw new Error('Sessão expirada.');
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Erro ao ler "${file.name}".`));
            reader.readAsDataURL(file);
          });
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          const resp = await fetch('/api/integrations/ocr-document', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              platform: targetPlat,
              mimeType: file.type || 'application/pdf',
              fileName: file.name,
              base64,
            }),
          });
          const json = (await resp.json()) as {
            ok?: boolean;
            draft?: {
              invoiceNumber?: string;
              issueDate?: string;
              periodStart?: string;
              periodEnd?: string;
              totalGross?: number;
              missingDetailLines?: boolean;
              rows?: Record<string, unknown>[];
              notes?: string;
            };
            error?: string;
          };
          if (!resp.ok || !json.ok || !json.draft) {
            throw new Error(json.error || `Não foi possível ler "${file.name}".`);
          }
          const draft = json.draft;
          let rows = Array.isArray(draft.rows) ? draft.rows : [];
          let ocrWarning: string | undefined;
          if (draft.missingDetailLines || rows.length === 0) {
            ocrWarning =
              'Resumo OCR sem detalhe individual por matrícula/motorista — será marcado como "Por atribuir".';
            if (rows.length === 0 && (draft.totalGross || 0) > 0) {
              rows = [
                {
                  recordDate: draft.issueDate || periodEnd,
                  externalId: draft.invoiceNumber || file.name,
                  grossAmount: draft.totalGross || 0,
                  netAmount: draft.totalGross || 0,
                  notes: draft.notes || 'Despesa por atribuir (PDF sem detalhe)',
                },
              ];
            }
          }
          const headers = rows[0] ? Object.keys(rows[0]) : [];
          added.push({
            id: `qf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: file.name,
            sourceType: 'pdf',
            platform: targetPlat,
            autoDetected: false,
            companyAccountLabel: globalCompanyLabel || companyName,
            detectedWeekStart: draft.periodStart,
            detectedWeekEnd: draft.periodEnd,
            rawHeaders: headers,
            rawRows: rows,
            colMapping: autoGuessMapping(headers, getSavedMapping(targetPlat)),
            replaceWeek: false,
            filterOnlyTargetWeek: false,
            invoiceNumber: draft.invoiceNumber || '',
            sourceDocUrl: dataUrl.length < 3_500_000 ? dataUrl : undefined,
            sourceDocMime: file.type || 'application/pdf',
            ocrWarning,
            selectedIdxs: new Set(),
            userTouchedSelection: false,
          });
          continue;
        }

        // CSV / XLSX / XLS
        const isCsv = lower.endsWith('.csv');
        let headers: string[] = [];
        let rows: Record<string, unknown>[] = [];
        if (isCsv) {
          const text = await file.text();
          const parsed = parseCsvText(text);
          headers = parsed.headers;
          rows = parsed.rows;
        } else {
          const buffer = await file.arrayBuffer();
          const wb = XLSX.read(buffer, { type: 'array' });
          const firstSheet = wb.SheetNames[0];
          if (!firstSheet) {
            warnings.push(`"${file.name}" não tem folhas válidas.`);
            continue;
          }
          rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], { defval: '' });
          headers = rows[0] ? Object.keys(rows[0]) : [];
        }

        if (rows.length === 0) {
          warnings.push(`"${file.name}" não contém linhas de dados.`);
          continue;
        }

        const detected = detectRealPortalCsvFormat(headers, file.name);
        const platform: IntegrationPlatform = detected || platformHint || 'prio';
        const autoDetected = Boolean(detected);

        let normalizedRows = rows;
        let normalizedHeaders = headers;
        let companyAccountLabel = globalCompanyLabel || companyName;
        let fileWeekStart: string | undefined;
        let fileWeekEnd: string | undefined;

        if (detected === 'uber') {
          const u = parseUberFleetRows(headers, rows, file.name);
          normalizedRows = u.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
          normalizedHeaders = normalizedRows[0] ? Object.keys(normalizedRows[0]) : headers;
          if (u.companyName) companyAccountLabel = u.companyName;
          if (u.periodStart && u.periodEnd) {
            fileWeekStart = u.periodStart;
            fileWeekEnd = u.periodEnd;
            if (!detectedTvdeWeek) {
              detectedTvdeWeek = { start: u.periodStart, end: u.periodEnd, fileName: file.name };
            }
          }
        } else if (detected === 'bolt') {
          const b = parseBoltFleetRows(headers, rows, file.name);
          normalizedRows = b.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
          normalizedHeaders = normalizedRows[0] ? Object.keys(normalizedRows[0]) : headers;
          if (b.companyName) companyAccountLabel = b.companyName;
          if (b.periodStart && b.periodEnd) {
            fileWeekStart = b.periodStart;
            fileWeekEnd = b.periodEnd;
            if (!detectedTvdeWeek) {
              detectedTvdeWeek = { start: b.periodStart, end: b.periodEnd, fileName: file.name };
            }
          }
        } else if (detected === 'prio_electric') {
          const p = parsePrioElectricRows(headers, rows, file.name);
          normalizedRows = p.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
          normalizedHeaders = normalizedRows[0] ? Object.keys(normalizedRows[0]) : headers;
          if (p.companyName) companyAccountLabel = p.companyName;
        }

        if (normalizedRows.length === 0) {
          warnings.push(`"${file.name}" não tinha movimentos de motoristas válidos.`);
          continue;
        }

        const isPreNormalized = detected === 'uber' || detected === 'bolt' || detected === 'prio_electric';
        added.push({
          id: `qf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          sourceType: isCsv ? 'csv' : 'xlsx',
          platform,
          autoDetected,
          companyAccountLabel,
          detectedWeekStart: fileWeekStart,
          detectedWeekEnd: fileWeekEnd,
          rawHeaders: normalizedHeaders,
          rawRows: normalizedRows,
          colMapping: autoGuessMapping(normalizedHeaders, isPreNormalized ? undefined : getSavedMapping(platform)),
          replaceWeek: false,
          filterOnlyTargetWeek: false,
          invoiceNumber: '',
          selectedIdxs: new Set(),
          userTouchedSelection: false,
        });
      }

      if (added.length === 0) {
        onBanner({
          type: 'warn',
          text: warnings.join(' ') || 'Nenhum ficheiro válido encontrado.',
        });
        return;
      }

      // Smart week auto-alignment when Uber/Bolt carries explicit week dates
      if (detectedTvdeWeek) {
        const wk = getIsoWeekRange(detectedTvdeWeek.start);
        if (wk.start !== periodStart || wk.end !== periodEnd) {
          setPeriodStart(wk.start);
          setPeriodEnd(wk.end);
          setWeekAutoNotice(
            `Semana ajustada automaticamente para ${formatPtDate(wk.start)} a ${formatPtDate(wk.end)} (detetada em "${detectedTvdeWeek.fileName}").`
          );
        }
      }

      setQueue((prev) => [...prev, ...added]);
      setActiveFileId(added[0].id);
      setPreviewSearch('');
      setPreviewStatusFilter('all');

      onBanner({
        type: warnings.length > 0 ? 'warn' : 'ok',
        text: `${added.length} ficheiro(s) adicionado(s) à fila (${added
          .map((a) => `${PLATFORM_UI[a.platform].short}: ${a.rawRows.length}`)
          .join(' · ')}).${warnings.length > 0 ? ` ${warnings.join(' ')}` : ''}`,
      });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao processar ficheiros.',
      });
    } finally {
      setParsing(false);
      if (globalFileInputRef.current) globalFileInputRef.current.value = '';
      if (platformFileInputRef.current) platformFileInputRef.current.value = '';
    }
  };

  const handleDropGlobal = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingGlobal(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) void processFiles(files);
  };

  const handleDropPlatform = (e: React.DragEvent, platform: IntegrationPlatform) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingPlatformCard(null);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) void processFiles(files, platform);
  };

  const updateQueuedFile = (id: string, patch: Partial<QueuedImportFile>) => {
    setQueue((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  };

  const removeQueuedFile = (id: string) => {
    setQueue((prev) => {
      const next = prev.filter((q) => q.id !== id);
      if (activeFileId === id) {
        setActiveFileId(next[0]?.id || null);
      }
      return next;
    });
    if (showMappingForId === id) setShowMappingForId(null);
  };

  const toggleRowSelection = (qFile: QueuedImportFile, idx: number) => {
    const ev = evaluatedByFileId.get(qFile.id);
    if (!ev) return;
    const baseSet = qFile.userTouchedSelection
      ? new Set(qFile.selectedIdxs)
      : new Set(ev.selectedRows.map((r) => r.idx));
    if (baseSet.has(idx)) baseSet.delete(idx);
    else baseSet.add(idx);
    updateQueuedFile(qFile.id, { selectedIdxs: baseSet, userTouchedSelection: true });
  };

  const setBulkSelection = (qFile: QueuedImportFile, mode: 'all' | 'matched' | 'none') => {
    const ev = evaluatedByFileId.get(qFile.id);
    if (!ev) return;
    const next = new Set<number>();
    if (mode === 'all') {
      for (const r of ev.rows) {
        if (r.previewStatus !== 'duplicate' && r.previewStatus !== 'outside_week') next.add(r.idx);
      }
    } else if (mode === 'matched') {
      for (const r of ev.rows) {
        if (r.previewStatus === 'new') next.add(r.idx);
      }
    }
    updateQueuedFile(qFile.id, { selectedIdxs: next, userTouchedSelection: true });
  };

  const handleImportAll = async () => {
    if (queue.length === 0 || importing) return;
    const filesToRun = queue.filter((q) => (evaluatedByFileId.get(q.id)?.selectedRows.length || 0) > 0);
    if (filesToRun.length === 0) {
      onBanner({ type: 'warn', text: 'Não existem linhas selecionadas para importar.' });
      return;
    }

    setImporting(true);
    const results: ImportResultEntry[] = [];

    try {
      for (let fIdx = 0; fIdx < filesToRun.length; fIdx++) {
        const qFile = filesToRun[fIdx];
        const ev = evaluatedByFileId.get(qFile.id)!;
        const chosenRowObjs = ev.selectedRows.map((r) => r.rowObj);
        setImportProgress(
          `A importar ${fIdx + 1} de ${filesToRun.length}: ${PLATFORM_UI[qFile.platform].short} (${chosenRowObjs.length} mov.)...`
        );

        await savePlatformMapping(qFile.platform, qFile.colMapping);

        let createdVehicles = 0;
        let linkedTags = 0;
        if (allowVehicleCreate && autoRegisterVehicles && FLEET_VEHICLE_SET.has(qFile.platform)) {
          const fleetRes = await autoRegisterFleetVehiclesFromRows(qFile.platform, chosenRowObjs);
          createdVehicles = fleetRes.createdVehicles;
          linkedTags = fleetRes.linkedTags;
        }

        let importedCount = 0;
        let duplicateCount = 0;
        let replacedCount = 0;
        let unmatchedCount = 0;
        let divergenceCount = 0;

        // Chunk large files cleanly (Firestore batch limit safeguard)
        for (let offset = 0; offset < chosenRowObjs.length; offset += BATCH_CHUNK_SIZE) {
          const chunk = chosenRowObjs.slice(offset, offset + BATCH_CHUNK_SIZE);
          const isFirstChunk = offset === 0;
          const res = await importIntegrationBatch({
            platform: qFile.platform,
            sourceType: qFile.sourceType,
            fileName: qFile.fileName,
            sourceDocumentUrl: qFile.sourceDocUrl || globalPdfUrl,
            sourceDocumentMime: qFile.sourceDocMime || globalPdfMime,
            companyAccountLabel: (qFile.companyAccountLabel || globalCompanyLabel).trim() || undefined,
            supplierInvoiceNumber: (qFile.invoiceNumber || globalInvoiceNumber).trim() || undefined,
            rows: chunk,
            autoPostFinance: EXPENSE_SET.has(qFile.platform) ? autoPostFinance : false,
            autoUpdateOdometer: qFile.platform === 'cartrack' ? autoUpdateOdometer : false,
            replaceExistingInPeriod:
              isFirstChunk && qFile.replaceWeek && periodStart && periodEnd
                ? { periodStart, periodEnd }
                : undefined,
          });
          importedCount += res.importedCount;
          duplicateCount += res.duplicateCount;
          replacedCount += res.replacedCount || 0;
          unmatchedCount += res.unmatchedCount;
          divergenceCount += res.divergenceCount;
        }

        results.push({
          fileName: qFile.fileName,
          platform: qFile.platform,
          importedCount,
          duplicateCount,
          replacedCount,
          unmatchedCount,
          divergenceCount,
          createdVehicles,
          linkedTags,
        });
      }

      setLastResults(results);
      setQueue([]);
      setActiveFileId(null);
      setShowMappingForId(null);
      setGlobalInvoiceNumber('');
      setGlobalPdfUrl(undefined);
      setGlobalPdfMime(undefined);
      setGlobalPdfName('');

      const totalImp = results.reduce((s, r) => s + r.importedCount, 0);
      const totalDup = results.reduce((s, r) => s + r.duplicateCount, 0);
      onBanner({
        type: 'ok',
        text: `Importação concluída (${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)}): ${totalImp} movimento(s) importado(s) em ${results.length} ficheiro(s)${totalDup > 0 ? ` · ${totalDup} duplicado(s) ignorado(s)` : ''}.`,
      });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro durante a importação em lote.',
      });
    } finally {
      setImporting(false);
      setImportProgress('');
    }
  };

  const renderPlatformCard = (platform: IntegrationPlatform, compact = false) => {
    const meta = PLATFORM_UI[platform];
    const Icon = meta.icon;
    const stats = weekPlatformStats[platform];
    const queuedForPlat = queue.filter((q) => q.platform === platform);
    const queuedNewCount = queuedForPlat.reduce(
      (sum, q) => sum + (evaluatedByFileId.get(q.id)?.selectedRows.length || 0),
      0
    );
    const isDragTarget = draggingPlatformCard === platform;
    const isReady = stats.count > 0;
    const hasQueued = queuedForPlat.length > 0;

    return (
      <button
        key={platform}
        type="button"
        disabled={!allowImport || parsing || importing}
        onClick={() => {
          pendingPlatformHintRef.current = platform;
          platformFileInputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDraggingPlatformCard(platform);
        }}
        onDragLeave={() => setDraggingPlatformCard((cur) => (cur === platform ? null : cur))}
        onDrop={(e) => handleDropPlatform(e, platform)}
        className={`group text-left rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
          compact ? 'px-3 py-2.5' : 'p-3.5'
        } ${
          isDragTarget
            ? 'border-[#C6A15B] bg-[#C6A15B]/10'
            : hasQueued
              ? 'border-[#C6A15B] bg-[#C6A15B]/5 dark:bg-[#C6A15B]/10'
              : isReady
                ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20 hover:border-emerald-400'
                : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B]/70'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Icon
              className={`w-4 h-4 shrink-0 ${
                hasQueued
                  ? 'text-[#9A7732] dark:text-[#D4AF37]'
                  : isReady
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-400 group-hover:text-[#C6A15B]'
              }`}
            />
            <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
              {meta.short}
            </span>
          </div>
          <Upload className="w-3.5 h-3.5 text-zinc-300 dark:text-zinc-600 group-hover:text-[#C6A15B] shrink-0" />
        </div>

        <div className="mt-2 text-[11px] tabular-nums leading-snug">
          {hasQueued ? (
            <span className="text-[#9A7732] dark:text-[#D4AF37] font-medium">
              Na fila · {queuedNewCount} mov.
            </span>
          ) : isReady ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>
                {stats.count} mov.
                {stats.total > 0 ? ` · ${formatCurrency(stats.total, language, currency)}` : ''}
              </span>
            </span>
          ) : (
            <span className="text-zinc-500 dark:text-zinc-400">
              {compact ? 'Carregar ficheiro' : `Pendente · ${meta.hint}`}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Hidden file pickers */}
      <input
        ref={globalFileInputRef}
        type="file"
        multiple
        accept=".csv,.xlsx,.xls,.pdf,image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) void processFiles(files);
        }}
        className="hidden"
      />
      <input
        ref={platformFileInputRef}
        type="file"
        multiple
        accept=".csv,.xlsx,.xls,.pdf,image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) void processFiles(files, pendingPlatformHintRef.current);
        }}
        className="hidden"
      />

      {/* 1. Target Closing Week Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const prev = shiftIsoWeekRange(periodStart, -1);
                setPeriodStart(prev.start);
                setPeriodEnd(prev.end);
                setWeekAutoNotice(null);
              }}
              title="Semana anterior"
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="relative flex items-center">
              <Calendar className="w-3.5 h-3.5 text-[#C6A15B] absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Semana de fechamento"
                value={`${getIsoWeekRange(periodStart).start}_${getIsoWeekRange(periodStart).end}`}
                onChange={(e) => {
                  const [s, en] = e.target.value.split('_');
                  if (s && en) {
                    setPeriodStart(s);
                    setPeriodEnd(en);
                    setWeekAutoNotice(null);
                  }
                }}
                className="pl-8 pr-3 py-2 text-xs font-mono font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white cursor-pointer"
              >
                {weekOptions.map((wk) => (
                  <option key={`${wk.start}_${wk.end}`} value={`${wk.start}_${wk.end}`}>
                    {wk.label}
                    {wk.revenue > 0
                      ? ` · ${formatCurrency(wk.revenue, language, currency)}`
                      : wk.count > 0
                        ? ` · ${wk.count} mov.`
                        : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = shiftIsoWeekRange(periodStart, 1);
                setPeriodStart(next.start);
                setPeriodEnd(next.end);
                setWeekAutoNotice(null);
              }}
              title="Semana seguinte"
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {coreReadyCount}/5 plataformas da semana · {companyName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allowDelete && groupDuplicateCount > 0 && onCleanupDuplicates && (
            <button
              type="button"
              onClick={onCleanupDuplicates}
              disabled={cleaningDuplicates}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cleaningDuplicates ? 'animate-spin' : ''}`} />
              <span>Limpar {groupDuplicateCount} duplicado(s)</span>
            </button>
          )}
          {onOpenTvdeWeek && (
            <button
              type="button"
              onClick={() => onOpenTvdeWeek(periodStart, periodEnd)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 hover:border-[#C6A15B] whitespace-nowrap cursor-pointer"
            >
              <span>Abrir Fechamento TVDE</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {weekAutoNotice && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{weekAutoNotice}</span>
        </div>
      )}

      {/* 2. Weekly Platform Checklist (Direct click or drag-and-drop onto any card) */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {CORE_WEEKLY_PLATFORMS.map((p) => renderPlatformCard(p))}
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowSecondaryPlatforms((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            {showSecondaryPlatforms ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>Outras plataformas (Galp, Cartrack, Drive360, Uber Eats)</span>
          </button>
        </div>

        {showSecondaryPlatforms && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {SECONDARY_PLATFORMS.map((p) => renderPlatformCard(p, true))}
          </div>
        )}
      </div>

      {/* 3. Unified Smart Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingGlobal(true);
        }}
        onDragLeave={() => setIsDraggingGlobal(false)}
        onDrop={handleDropGlobal}
        onClick={() => {
          if (!allowImport || parsing || importing) return;
          globalFileInputRef.current?.click();
        }}
        className={`rounded-xl border border-dashed transition-colors cursor-pointer ${
          queue.length > 0 ? 'px-5 py-4' : 'px-6 py-10'
        } ${
          isDraggingGlobal
            ? 'border-[#C6A15B] bg-[#C6A15B]/10'
            : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50/60 dark:bg-zinc-900/40 hover:border-[#C6A15B]'
        }`}
      >
        <div className={`flex ${queue.length > 0 ? 'flex-row items-center justify-between gap-4' : 'flex-col items-center text-center gap-2'}`}>
          <div className={`flex items-center ${queue.length > 0 ? 'gap-3' : 'flex-col gap-2'}`}>
            <div className="w-10 h-10 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
              {parsing ? (
                <RefreshCw className="w-5 h-5 text-[#C6A15B] animate-spin" />
              ) : (
                <FileUp className="w-5 h-5 text-[#C6A15B]" />
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                {parsing
                  ? 'A ler e detetar plataformas...'
                  : queue.length > 0
                    ? 'Adicionar mais ficheiros à fila'
                    : 'Arraste os ficheiros da semana para aqui ou clique para escolher'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Pode largar Uber, Bolt, PRIO Frota, PRIO Elétrico e Via Verde de uma só vez (.CSV, .XLSX, .XLS ou .PDF).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!allowImport || parsing || importing}
            onClick={(e) => {
              e.stopPropagation();
              globalFileInputRef.current?.click();
            }}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            Escolher Ficheiros
          </button>
        </div>
      </div>

      {/* 4. Completion Summary Card (after batch finishes) */}
      {lastResults && lastResults.length > 0 && queue.length === 0 && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-zinc-950 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Importação concluída · {formatPtDate(periodStart)} a {formatPtDate(periodEnd)}
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                  {lastResults.reduce((s, r) => s + r.importedCount, 0)} novos movimentos gravados ·{' '}
                  {lastResults.reduce((s, r) => s + r.duplicateCount, 0)} duplicados ignorados
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenReconcile && (
                <button
                  type="button"
                  onClick={() => onOpenReconcile(lastResults[0].platform)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] whitespace-nowrap cursor-pointer"
                >
                  Ver Reconciliação
                </button>
              )}
              {onOpenTvdeWeek && (
                <button
                  type="button"
                  onClick={() => onOpenTvdeWeek(periodStart, periodEnd)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
                >
                  <span>Abrir Fechamento da Semana</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-900 border-t border-zinc-100 dark:border-zinc-900">
            {lastResults.map((res, idx) => (
              <div
                key={`${res.fileName}_${idx}`}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-900 dark:text-white">
                    {PLATFORM_UI[res.platform].short}
                  </span>
                  <span className="mx-1.5 text-zinc-300 dark:text-zinc-700">·</span>
                  <span className="text-zinc-600 dark:text-zinc-400 truncate">{res.fileName}</span>
                </div>
                <div className="text-zinc-600 dark:text-zinc-400 tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    {res.importedCount} novos
                  </span>
                  {res.duplicateCount > 0 && ` · ${res.duplicateCount} dup.`}
                  {res.replacedCount > 0 && ` · ${res.replacedCount} subst.`}
                  {res.unmatchedCount > 0 && ` · ${res.unmatchedCount} sem corresp.`}
                  {res.createdVehicles > 0 && ` · ${res.createdVehicles} viat. nova(s)`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Queued Files + Primary Import Bar */}
      {queue.length > 0 && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white">
                Fila de Importação ({queue.length} ficheiro{queue.length > 1 ? 's' : ''})
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                {queueTotals.selectedCount} mov. prontos
                {queueTotals.dupCount > 0 && ` · ${queueTotals.dupCount} duplicados ignorados`}
                {queueTotals.revenueTotal > 0 &&
                  ` · Receitas: ${formatCurrency(queueTotals.revenueTotal, language, currency)}`}
                {queueTotals.expenseTotal > 0 &&
                  ` · Despesas: ${formatCurrency(queueTotals.expenseTotal, language, currency)}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowInvoiceOptions((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Fatura / PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setQueue([]);
                  setActiveFileId(null);
                  setShowMappingForId(null);
                }}
                disabled={importing}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 cursor-pointer disabled:opacity-40"
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={handleImportAll}
                disabled={importing || queueTotals.selectedCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                {importing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{importProgress || 'A importar...'}</span>
                  </>
                ) : (
                  <span>Importar Tudo ({queueTotals.selectedCount} mov.)</span>
                )}
              </button>
            </div>
          </div>

          {/* Optional batch options */}
          {(showInvoiceOptions ||
            queueTotals.hasExpense ||
            queueTotals.hasCartrack ||
            (allowVehicleCreate && queueTotals.hasFleetVehicle)) && (
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-900/50 border-b border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="flex flex-wrap items-center gap-5 text-xs">
                {queueTotals.hasExpense && (
                  <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoPostFinance}
                      onChange={(e) => setAutoPostFinance(e.target.checked)}
                      className="accent-[#C6A15B]"
                    />
                    <span>Lançar despesas em Finanças</span>
                  </label>
                )}
                {queueTotals.hasCartrack && (
                  <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoUpdateOdometer}
                      onChange={(e) => setAutoUpdateOdometer(e.target.checked)}
                      className="accent-[#C6A15B]"
                    />
                    <span>Atualizar odómetro</span>
                  </label>
                )}
                {allowVehicleCreate && queueTotals.hasFleetVehicle && (
                  <label className="inline-flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoRegisterVehicles}
                      onChange={(e) => setAutoRegisterVehicles(e.target.checked)}
                      className="accent-[#C6A15B]"
                    />
                    <span>Cadastrar viaturas novas (Via Verde / Cartrack)</span>
                  </label>
                )}
              </div>

              {showInvoiceOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Empresa / Conta
                    </label>
                    <input
                      value={globalCompanyLabel}
                      onChange={(e) => setGlobalCompanyLabel(e.target.value)}
                      placeholder="Ex.: SAF Rent a Car"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Nº Fatura / Extrato (opcional)
                    </label>
                    <input
                      value={globalInvoiceNumber}
                      onChange={(e) => setGlobalInvoiceNumber(e.target.value)}
                      placeholder="Ex.: FT PRIO 2026/104"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Anexar PDF Original (opcional)
                    </label>
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 4_000_000) {
                          onBanner({ type: 'warn', text: 'PDF anexo excede 4 MB.' });
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          setGlobalPdfUrl(String(reader.result || ''));
                          setGlobalPdfMime(file.type || 'application/pdf');
                          setGlobalPdfName(file.name);
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="w-full text-[11px] text-zinc-500 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[11px] file:bg-zinc-200 dark:file:bg-zinc-800 cursor-pointer"
                    />
                    {globalPdfName && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                        Anexado: {globalPdfName}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Queued file rows */}
          <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {queue.map((qFile) => {
              const ev = evaluatedByFileId.get(qFile.id);
              const isActive = activeFile?.id === qFile.id;
              const existingInWeek = activeCompanyWeekCounts[qFile.platform] || 0;
              const isMapOpen = showMappingForId === qFile.id;
              return (
                <div key={qFile.id} className={isActive ? 'bg-[#C6A15B]/5 dark:bg-[#C6A15B]/10' : ''}>
                  <div
                    onClick={() => setActiveFileId(qFile.id)}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <FileSpreadsheet className="w-4 h-4 text-[#C6A15B] shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-950 dark:text-white truncate max-w-[300px]">
                            {qFile.fileName}
                          </span>
                          <select
                            aria-label="Plataforma do ficheiro"
                            value={qFile.platform}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const nextPlat = e.target.value as IntegrationPlatform;
                              updateQueuedFile(qFile.id, {
                                platform: nextPlat,
                                autoDetected: false,
                                colMapping: autoGuessMapping(qFile.rawHeaders, getSavedMapping(nextPlat)),
                              });
                            }}
                            className="px-2 py-0.5 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 cursor-pointer"
                          >
                            {ALL_IMPORT_PLATFORMS.map((p) => (
                              <option key={p} value={p}>
                                {PLATFORM_UI[p].short}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            {ev?.selectedRows.length || 0} selecionados
                          </span>
                          {ev && ev.dupCount > 0 && ` · ${ev.dupCount} dup.`}
                          {ev && ev.unmatchedCount > 0 && (
                            <span className="text-amber-700 dark:text-amber-400">
                              {' '}· {ev.unmatchedCount} sem corresp.
                            </span>
                          )}
                          {ev && ` · ${formatCurrency(ev.selectedTotal, language, currency)}`}
                          {qFile.ocrWarning && (
                            <span className="text-amber-700 dark:text-amber-400"> · {qFile.ocrWarning}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3" onClick={(e) => e.stopPropagation()}>
                      {existingInWeek > 0 && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={qFile.replaceWeek}
                            onChange={(e) => updateQueuedFile(qFile.id, { replaceWeek: e.target.checked })}
                            className="accent-[#C6A15B]"
                          />
                          <span>Substituir semana ({existingInWeek})</span>
                        </label>
                      )}
                      {!WEEKLY_TVDE_SET.has(qFile.platform) && (ev?.outsideWeekCount || 0) > 0 && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={qFile.filterOnlyTargetWeek}
                            onChange={(e) =>
                              updateQueuedFile(qFile.id, { filterOnlyTargetWeek: e.target.checked })
                            }
                            className="accent-[#C6A15B]"
                          />
                          <span>Só esta semana</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowMappingForId(isMapOpen ? null : qFile.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
                      >
                        <Settings2 className="w-3 h-3" />
                        <span>Colunas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQueuedFile(qFile.id)}
                        title="Remover ficheiro da fila"
                        className="p-1.5 rounded text-zinc-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Collapsible column mapper — ONLY visible when user requests it */}
                  {isMapOpen && (
                    <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-900/60 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Ajuste o mapeamento de colunas apenas se algum campo não tiver sido reconhecido automaticamente.
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                        {IMPORT_TARGET_FIELDS.map((field) => (
                          <div key={field.key}>
                            <label className="block text-[11px] text-zinc-600 dark:text-zinc-400 mb-0.5 truncate">
                              {field.label}
                            </label>
                            <select
                              value={qFile.colMapping[field.key] || ''}
                              onChange={(e) =>
                                updateQueuedFile(qFile.id, {
                                  colMapping: {
                                    ...qFile.colMapping,
                                    [field.key]: e.target.value,
                                  },
                                })
                              }
                              className="w-full px-2 py-1 text-[11px] rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                            >
                              <option value="">— Ignorar —</option>
                              {qFile.rawHeaders.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. Active File Preview Table */}
      {activeFile && activePreview && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                {(
                  [
                    { id: 'all', label: `Todas (${activePreview.rows.length})` },
                    { id: 'new', label: `Prontas (${activePreview.newCount})` },
                    {
                      id: 'issue',
                      label: `Alertas (${activePreview.unmatchedCount + activePreview.divergenceCount + activePreview.outsideWeekCount})`,
                    },
                    { id: 'duplicate', label: `Dup. (${activePreview.dupCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPreviewStatusFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      previewStatusFilter === tab.id
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setBulkSelection(activeFile, 'all')}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer whitespace-nowrap"
              >
                Marcar tudo
              </button>
              <button
                type="button"
                onClick={() => setBulkSelection(activeFile, 'matched')}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-200 dark:border-zinc-800 hover:border-emerald-500 cursor-pointer whitespace-nowrap"
              >
                Só prontas
              </button>
              <button
                type="button"
                onClick={() => setBulkSelection(activeFile, 'none')}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 cursor-pointer whitespace-nowrap"
              >
                Limpar
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={previewSearch}
                  onChange={(e) => setPreviewSearch(e.target.value)}
                  placeholder="Procurar matrícula, nome..."
                  className="pl-7 pr-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 w-44"
                />
              </div>
              <select
                value={previewLimit}
                onChange={(e) => setPreviewLimit(Number(e.target.value))}
                className="px-2 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={10000}>Todas</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 sticky top-0 z-10">
                <tr>
                  <th className="px-3 py-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todas"
                      checked={
                        activePreview.selectableCount > 0 &&
                        activePreview.selectedRows.length >= activePreview.selectableCount
                      }
                      onChange={(e) => setBulkSelection(activeFile, e.target.checked ? 'all' : 'none')}
                      className="accent-[#C6A15B] cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Motorista / Matrícula</th>
                  <th className="px-3 py-2">Detalhe</th>
                  <th className="px-3 py-2 text-right">Bruto</th>
                  <th className="px-3 py-2 text-right">Líquido</th>
                  <th className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {filteredActiveRows.slice(0, previewLimit).map((item) => {
                  const isBlocked =
                    item.previewStatus === 'duplicate' || item.previewStatus === 'outside_week';
                  const isChecked = activeFile.userTouchedSelection
                    ? activeFile.selectedIdxs.has(item.idx)
                    : !isBlocked;
                  return (
                    <tr
                      key={item.idx}
                      onClick={() => !isBlocked && toggleRowSelection(activeFile, item.idx)}
                      className={`h-9 transition-colors ${
                        isBlocked
                          ? 'opacity-45'
                          : isChecked
                            ? 'bg-[#C6A15B]/5 hover:bg-[#C6A15B]/10 cursor-pointer'
                            : 'opacity-70 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 cursor-pointer'
                      }`}
                    >
                      <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isBlocked}
                          onChange={() => toggleRowSelection(activeFile, item.idx)}
                          className="accent-[#C6A15B] cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="px-3 py-1.5 font-mono tabular-nums whitespace-nowrap">
                        {formatPtDate(item.rowObj.recordDate)}
                      </td>
                      <td className="px-3 py-1.5">
                        {(item.matchedVehiclePlate || item.rowObj.vehiclePlate) && (
                          <span className="font-mono font-semibold text-[#9A7732] dark:text-[#D4AF37] mr-2">
                            {item.matchedVehiclePlate || item.rowObj.vehiclePlate}
                          </span>
                        )}
                        <span className="text-zinc-800 dark:text-zinc-200">
                          {item.matchedDriverName || item.rowObj.driverName || item.rowObj.cardOrIdentifier || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-zinc-500 dark:text-zinc-400 truncate max-w-[240px]">
                        {item.rowObj.stationOrLocation ||
                          (item.rowObj.electricKwh ? `${item.rowObj.electricKwh} kWh` : '') ||
                          (item.rowObj.fuelLiters ? `${item.rowObj.fuelLiters} L` : '') ||
                          (item.rowObj.odometerKm ? `${item.rowObj.odometerKm} km` : '') ||
                          item.matchedContractNumber ||
                          '—'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(item.rowObj.grossAmount || 0, language, currency)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrency(item.rowObj.netAmount ?? item.rowObj.grossAmount ?? 0, language, currency)}
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium ${
                            item.previewStatus === 'new'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : item.previewStatus === 'duplicate' || item.previewStatus === 'outside_week'
                                ? 'text-zinc-500'
                                : item.previewStatus === 'divergence'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {item.note}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredActiveRows.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-zinc-500">
                Nenhuma linha encontrada com o filtro atual.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
