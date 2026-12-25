import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Ban,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FileUp,
  Fuel,
  Gauge,
  KeyRound,
  Link2,
  Lock,
  MapPin,
  Pencil,
  Plug,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wrench,
  Zap,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, formatNumber, translations } from '../i18n/translations';
import {
  FleetCardAssignment,
  IntegrationPlatform,
  IntegrationRecord,
  IntegrationSyncLog,
  ModuleId,
} from '../types/erp';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import {
  FLEET_CONNECTORS,
  computeConnectorDedupHash,
  deduplicateOperationalIntegrationRecords,
  getOperationalRecordDate,
  normalizeOccurredAt,
} from '../lib/fleetConnectorsEngine';
import { formatSaveError } from '../lib/firebase';
import {
  detectRealPortalCsvFormat,
  parseBoltFleetRows,
  parseCsvText,
  parsePrioElectricRows,
  parseUberFleetRows,
} from '../lib/realIntegrationParser';
import { RealCsvOnboardingPanel } from '../components/RealCsvOnboardingPanel';
import {
  IntegrationCredentialsModal,
  ServerVaultSummary,
} from '../components/IntegrationCredentialsModal';
import { SmartImportWorkspace } from '../components/SmartImportWorkspace';
import { SialovIntegrationPanel } from '../components/SialovIntegrationPanel';
import { formatPortuguesePlate, normalizePlateKey } from '../lib/checkViaturaEngine';

type HubTab = 'sialov_tvde' | 'connectors' | 'onboarding' | 'import' | 'reconcile' | 'cards' | 'logs';

interface ServerPlatformStatus {
  id: IntegrationPlatform;
  label: string;
  category: string;
  authScheme: string;
  capabilities: string[];
  configured: boolean;
  source?: 'vault' | 'env' | 'none';
  orderingEnabled?: boolean;
  status: 'configured' | 'pending_configuration';
  statusLabel?: string;
  requiredEnv: string[];
  vault?: ServerVaultSummary;
}

const PLATFORM_META: Record<
  IntegrationPlatform,
  {
    label: string;
    short: string;
    category: string;
    targetModule: string;
    portalUrl: string;
    icon: React.FC<{ className?: string }>;
    isTvde?: boolean;
    isFuel?: boolean;
    isTolls?: boolean;
    isTelemetry?: boolean;
    isParts?: boolean;
    isVehicleLookup?: boolean;
  }
> = {
  uber: {
    label: 'Uber Fleet Hub (TVDE)',
    short: 'Uber',
    category: 'TVDE & Mobilidade',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: FLEET_CONNECTORS.find((c) => c.id === 'uber')?.portalUrl || 'https://fleet.uber.com/',
    icon: Smartphone,
    isTvde: true,
  },
  bolt: {
    label: 'Bolt Frotas (TVDE)',
    short: 'Bolt',
    category: 'TVDE & Mobilidade',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: FLEET_CONNECTORS.find((c) => c.id === 'bolt')?.portalUrl || 'https://fleets.bolt.eu/',
    icon: Smartphone,
    isTvde: true,
  },
  prio: {
    label: 'PRIO Frota (Combustível)',
    short: 'PRIO Frota',
    category: 'Combustível & Energia',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: FLEET_CONNECTORS.find((c) => c.id === 'prio')?.portalUrl || 'https://www.prio.pt/empresas/',
    icon: Fuel,
    isFuel: true,
  },
  prio_electric: {
    label: 'PRIO Electric (Carregamentos)',
    short: 'PRIO Electric',
    category: 'Mobilidade Elétrica',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: FLEET_CONNECTORS.find((c) => c.id === 'prio_electric')?.portalUrl || 'https://www.prio.pt/mobilidade-eletrica/',
    icon: Zap,
    isFuel: true,
  },
  galp: {
    label: 'Galp Frota',
    short: 'Galp',
    category: 'Combustível & Energia',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: 'https://www.galpfrota.pt/',
    icon: Fuel,
    isFuel: true,
  },
  via_verde: {
    label: 'Via Verde Empresas',
    short: 'Via Verde',
    category: 'Portagens & Parques',
    targetModule: 'Multas/Portagens, Acertos & Financeiro',
    portalUrl: FLEET_CONNECTORS.find((c) => c.id === 'via_verde')?.portalUrl || 'https://www.viaverde.pt/empresas',
    icon: MapPin,
    isTolls: true,
  },
  cartrack: {
    label: 'Cartrack (GPS & Telemetria)',
    short: 'Cartrack',
    category: 'Telemetria & Frota',
    targetModule: 'Frota & Oficina',
    portalUrl: 'https://fleetweb-pt.cartrack.com/',
    icon: Gauge,
    isTelemetry: true,
  },
  drive360: {
    label: 'Drive360 / Brightmotive (Peças)',
    short: 'Drive360',
    category: 'Oficina & Peças Auto',
    targetModule: 'Compras, Oficina & Stock',
    portalUrl: 'https://www.brightmotive.com/',
    icon: Wrench,
    isParts: true,
  },
  vehicle_lookup: {
    label: 'Consulta de Matrícula (APIVehiculo / CheckViatura)',
    short: 'Consulta Matrícula',
    category: 'Cadastro de Viaturas',
    targetModule: 'Cadastro de Viaturas (Frota)',
    portalUrl: 'https://www.checkviatura.pt/',
    icon: Car,
    isVehicleLookup: true,
  },
  uber_eats: {
    label: 'Uber Eats',
    short: 'Uber Eats',
    category: 'Entregas & Estafetas',
    targetModule: 'Acertos TVDE & Financeiro',
    portalUrl: 'https://supplier.uber.com/',
    icon: Smartphone,
    isTvde: true,
  },
};

const ALL_PLATFORMS: IntegrationPlatform[] = [
  'uber',
  'bolt',
  'prio',
  'prio_electric',
  'galp',
  'via_verde',
  'cartrack',
  'drive360',
  'vehicle_lookup',
  'uber_eats',
];

type TargetFieldKey =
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

const TARGET_FIELDS: { key: TargetFieldKey; label: string; aliases: string[] }[] = [
  { key: 'recordDate', label: 'Data do Registo', aliases: ['recorddate', 'date', 'data', 'dia', 'periodo', 'period_start'] },
  { key: 'occurredAt', label: 'Data e Hora Exata', aliases: ['occurredat', 'datetime', 'data hora', 'data/hora', 'timestamp', 'hora', 'data passagem'] },
  { key: 'vehiclePlate', label: 'Matrícula Viatura', aliases: ['vehicleplate', 'plate', 'matricula', 'matrícula', 'veiculo', 'viatura', 'placa', 'registo'] },
  { key: 'driverName', label: 'Nome Motorista / Entregador', aliases: ['drivername', 'driver', 'motorista', 'condutor', 'entregador', 'nome', 'name'] },
  { key: 'driverExternalCode', label: 'Código / ID Motorista', aliases: ['driverexternalcode', 'driver_id', 'driverid', 'codigo motorista', 'uuid', 'id motorista'] },
  { key: 'externalId', label: 'ID Externo / Nº Fatura', aliases: ['externalid', 'id', 'referencia', 'referência', 'fatura', 'invoice', 'transaction_id', 'trip_id', 'doc'] },
  { key: 'grossAmount', label: 'Valor Bruto', aliases: ['grossamount', 'gross', 'bruto', 'valor bruto', 'faturacao', 'faturação', 'total', 'valor', 'amount', 'montante', 'importancia'] },
  { key: 'feeOrCommission', label: 'Taxa / Comissão', aliases: ['feeorcommission', 'fee', 'commission', 'taxa', 'comissao', 'comissão', 'service_fee'] },
  { key: 'tips', label: 'Gorjetas', aliases: ['tips', 'tip', 'gorjeta', 'gorjetas', 'gratificacao'] },
  { key: 'incentives', label: 'Incentivos / Bónus', aliases: ['incentives', 'bonus', 'bónus', 'incentivo', 'incentivos', 'campanha', 'promo'] },
  { key: 'adjustments', label: 'Ajustes / Estornos', aliases: ['adjustments', 'adjustment', 'ajuste', 'ajustes', 'reembolso'] },
  { key: 'netAmount', label: 'Valor Líquido', aliases: ['netamount', 'net', 'liquido', 'líquido', 'valor liquido', 'payout', 'a receber', 'liquidacao'] },
  { key: 'tripsCount', label: 'Nº Viagens / Entregas', aliases: ['tripscount', 'trips', 'viagens', 'entregas', 'corridas', 'deliveries'] },
  { key: 'fuelLiters', label: 'Litros Combustível', aliases: ['fuelliters', 'liters', 'litros', 'qtd', 'quantidade', 'volume'] },
  { key: 'electricKwh', label: 'Energia Elétrica (kWh)', aliases: ['electrickwh', 'kwh', 'energia', 'eletrica', 'carregamento'] },
  { key: 'cardOrIdentifier', label: 'Cartão Frota / Identificador VV', aliases: ['cardoridentifier', 'card', 'cartao', 'cartão', 'identificador', 'obu', 'dispositivo'] },
  { key: 'stationOrLocation', label: 'Posto / Portagem / Localização', aliases: ['stationorlocation', 'station', 'posto', 'portagem', 'entrada', 'saida', 'local', 'location', 'morada', 'parque'] },
  { key: 'odometerKm', label: 'Odómetro (Km)', aliases: ['odometerkm', 'odometer', 'odometro', 'odómetro', 'km', 'quilometragem', 'mileage'] },
  { key: 'gpsLat', label: 'GPS Latitude', aliases: ['gpslat', 'lat', 'latitude'] },
  { key: 'gpsLng', label: 'GPS Longitude', aliases: ['gpslng', 'lng', 'lon', 'longitude'] },
  { key: 'movementAlert', label: 'Alerta Movimento / Evento', aliases: ['movementalert', 'alert', 'alerta', 'evento', 'event', 'ignicao', 'ignition'] },
  { key: 'notes', label: 'Observações / Detalhes', aliases: ['notes', 'obs', 'observacoes', 'descricao', 'descrição', 'detalhes'] },
];

function parseSmartNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  let str = String(val).trim().replace(/[€$R\s]/g, '');
  if (!str) return undefined;
  // European format 1.234,56 -> 1234.56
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
    // Excel serial date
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
    const fallback = new Date();
    return getIsoWeekRange(fallback.toISOString().slice(0, 10));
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

function formatPtShortDate(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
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

function autoGuessMapping(headers: string[], saved?: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  const headerSet = new Set(headers);
  if (saved) {
    for (const [target, src] of Object.entries(saved)) {
      if (src && headerSet.has(src)) {
        result[target] = src;
      }
    }
  }
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  for (const field of TARGET_FIELDS) {
    if (result[field.key]) continue;
    for (const h of headers) {
      const nh = norm(h);
      const compact = nh.replace(/\s+/g, '');
      if (
        field.aliases.some((alias) => {
          const na = norm(alias);
          return nh === na || compact === na.replace(/\s+/g, '') || nh.includes(na);
        })
      ) {
        result[field.key] = h;
        break;
      }
    }
  }
  return result;
}

const MATCH_STATUS_LABELS: Record<IntegrationRecord['matchStatus'], string> = {
  matched: 'Correspondido',
  unmatched: 'Sem Correspondência',
  divergence: 'Divergência',
  approved: 'Aprovado / Lançado',
  billed: 'Cobrado ao Cliente',
  ignored: 'Ignorado',
};

interface IntegrationsModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (moduleId: ModuleId, filterPreset?: Record<string, string>, highlightId?: string) => void;
}

export const IntegrationsModule: React.FC<IntegrationsModuleProps> = ({
  initialFilter,
  highlightId,
  onNavigateModule,
}) => {
  const {
    integrationConfigs,
    integrationSyncLogs,
    integrationRecords,
    groupIntegrationRecords,
    fleetCardAssignments,
    groupFleetCardAssignments,
    vehicles,
    groupVehicles,
    clients,
    groupClients,
    contracts,
    groupContracts,
    hasPermission,
    canWrite,
    saveIntegrationConfig,
    importIntegrationBatch,
    cleanupDuplicateIntegrationRecords,
    updateIntegrationRecord,
    postIntegrationRecordToErp,
    deleteIntegrationRecord,
    deleteIntegrationSyncLog,
    resetCompanyIntegrations,
    saveFleetCardAssignment,
    deleteFleetCardAssignment,
    saveVehicle,
    getIdToken,
    userProfile,
    activeCompany,
    visibleCompanies,
    setActiveCompanyId,
    language,
    companySettings,
  } = useErp();

  const t = translations[language];
  const cur = companySettings.currency || 'EUR';

  const allowImport = canWrite && (hasPermission('integrations', 'import') || hasPermission('integrations', 'create'));
  const allowEdit = canWrite && hasPermission('integrations', 'edit');
  const allowDelete = canWrite && hasPermission('integrations', 'delete');
  const allowApprove = canWrite && hasPermission('integrations', 'approve');

  const [activeTab, setActiveTab] = useState<HubTab>('sialov_tvde');
  const [connectorCategoryFilter, setConnectorCategoryFilter] = useState<
    'all' | 'ganhos' | 'combustivel' | 'eletrico' | 'portagens' | 'telemetria'
  >('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [highlightedPlatform, setHighlightedPlatform] = useState<IntegrationPlatform | null>(null);

  useEffect(() => {
    if (!initialFilter) return;
    if (initialFilter.tab && ['connectors', 'onboarding', 'import', 'reconcile', 'cards', 'logs'].includes(initialFilter.tab)) {
      setActiveTab(initialFilter.tab as HubTab);
    }
    if (initialFilter.platform && ALL_PLATFORMS.includes(initialFilter.platform as IntegrationPlatform)) {
      const p = initialFilter.platform as IntegrationPlatform;
      setHighlightedPlatform(p);
      setImportPlatform(p);
      setPlatformFilter(p);
    }
    if (initialFilter.periodStart && initialFilter.periodStart.length >= 10) {
      const wk = getIsoWeekRange(initialFilter.periodStart);
      setImportPeriodStart(initialFilter.periodStart.slice(0, 10));
      setImportPeriodEnd(
        initialFilter.periodEnd && initialFilter.periodEnd.length >= 10
          ? initialFilter.periodEnd.slice(0, 10)
          : wk.end
      );
    }
  }, [initialFilter]);

  // ==================== SERVER CONNECTOR STATUS ====================
  const [serverPlatforms, setServerPlatforms] = useState<ServerPlatformStatus[]>([]);
  const [canManageCredentials, setCanManageCredentials] = useState(false);
  const [credModalPlatform, setCredModalPlatform] = useState<IntegrationPlatform | null>(null);
  const [busyPlatform, setBusyPlatform] = useState<string | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetClearCredentials, setResetClearCredentials] = useState(true);
  const [resetClearConfigs, setResetClearConfigs] = useState(true);
  const [resetClearRecords, setResetClearRecords] = useState(true);
  const [resetClearSyncLogs, setResetClearSyncLogs] = useState(true);
  const [resetClearFleetCards, setResetClearFleetCards] = useState(true);

  const canConfigureKeys =
    canManageCredentials ||
    userProfile?.role === 'superadmin' ||
    userProfile?.role === 'admin';

  const reloadServerStatus = useCallback(async () => {
    try {
      const token = await getIdToken();
      if (!token) return;
      const qs = activeCompany?.id ? `?companyId=${encodeURIComponent(activeCompany.id)}` : '';
      const resp = await fetch(`/api/integrations/status${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        canManageCredentials?: boolean;
        platforms?: ServerPlatformStatus[];
      };
      if (typeof data.canManageCredentials === 'boolean') {
        setCanManageCredentials(data.canManageCredentials);
      }
      if (Array.isArray(data.platforms)) {
        setServerPlatforms(data.platforms);
      }
    } catch {
      // Silent fallback
    }
  }, [getIdToken, activeCompany?.id]);

  useEffect(() => {
    void reloadServerStatus();
  }, [reloadServerStatus]);

  const getConfigFor = (platform: IntegrationPlatform) =>
    integrationConfigs.find((c) => c.platform === platform);

  const handleConfirmResetCompanyIntegrations = async () => {
    setResetBusy(true);
    setFeedback(null);
    try {
      let deletedVaultCreds = 0;
      if (resetClearCredentials) {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada. Volte a iniciar sessão.');
        const resp = await fetch(
          `/api/integrations/credentials?companyId=${encodeURIComponent(activeCompany.id)}&includeDefault=true`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          deletedCount?: number;
          error?: string;
        };
        if (!resp.ok || data.ok === false) {
          throw new Error(data.error || 'Não foi possível limpar as credenciais no cofre.');
        }
        deletedVaultCreds = Number(data.deletedCount || 0);
      }

      const res = await resetCompanyIntegrations({
        companyId: activeCompany.id,
        clearConfigs: resetClearConfigs,
        clearRecords: resetClearRecords,
        clearSyncLogs: resetClearSyncLogs,
        clearFleetCards: resetClearFleetCards,
      });
      if (!res.ok) {
        throw new Error(res.error || 'Erro ao limpar dados de integrações.');
      }

      await reloadServerStatus();
      setResetModalOpen(false);
      setFeedback({
        type: 'ok',
        text: `Integrações de ${activeCompany.tradeName || activeCompany.companyName} zeradas com sucesso (${deletedVaultCreds} credencial(is) API, ${res.deletedConfigs} config(s), ${res.deletedRecords} registo(s), ${res.deletedSyncLogs} lote(s)${resetClearFleetCards ? `, ${res.deletedFleetCards} cartão(ões)` : ''}). Pode voltar a guardar as integrações de raiz.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao limpar integrações da empresa.',
      });
    } finally {
      setResetBusy(false);
    }
  };

  const handleTestConnection = async (platform: IntegrationPlatform) => {
    setBusyPlatform(`test_${platform}`);
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/integrations/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ platform, companyId: activeCompany.id }),
      });
      const json = (await resp.json()) as { ok?: boolean; status?: string; message?: string };
      await saveIntegrationConfig(platform, {
        lastTestAt: new Date().toISOString(),
        lastTestOk: Boolean(json.ok),
        lastTestMessage: json.message || (json.ok ? 'Conexão confirmada.' : 'Pendente de configuração.'),
      });
      setFeedback({
        type: json.ok ? 'ok' : json.status === 'pending_config' ? 'warn' : 'err',
        text: json.message || 'Teste concluído.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao testar ligação.' });
    } finally {
      setBusyPlatform(null);
    }
  };

  const allowVehicleCreate = canWrite && hasPermission('vehicles', 'create');
  const [autoRegisterVehicles, setAutoRegisterVehicles] = useState(true);
  const [fleetSyncModalOpen, setFleetSyncModalOpen] = useState(false);
  const [selectedMissingPlates, setSelectedMissingPlates] = useState<Set<string>>(new Set());
  const [missingPlateMetaEdits, setMissingPlateMetaEdits] = useState<
    Record<string, { brand: string; model: string }>
  >({});
  const [registeringFleetVehicles, setRegisteringFleetVehicles] = useState(false);

  // Helper: register missing vehicles & link Via Verde OBU / Cartrack GPS automatically
  const autoRegisterFleetVehiclesFromRows = useCallback(
    async (
      platform: IntegrationPlatform,
      rows: Array<{
        recordDate?: string;
        vehiclePlate?: string;
        externalId?: string;
        cardOrIdentifier?: string;
        stationOrLocation?: string;
        odometerKm?: number;
        gpsLat?: number;
        gpsLng?: number;
        notes?: string;
        brand?: string;
        model?: string;
        year?: number;
      }>
    ): Promise<{ createdVehicles: number; enrichedVehicles: number; linkedTags: number }> => {
      if (platform !== 'via_verde' && platform !== 'cartrack') {
        return { createdVehicles: 0, enrichedVehicles: 0, linkedTags: 0 };
      }

      const existingByKey = new Map<string, (typeof vehicles)[number]>();
      for (const v of vehicles) {
        if (v.deletedAt) continue;
        const k = normalizePlateKey(v.plate);
        if (k) existingByKey.set(k, v);
      }

      const existingVvTags = new Set(
        fleetCardAssignments
          .filter((a) => !a.deletedAt && a.provider === 'via_verde' && a.active)
          .map((a) => a.cardOrIdentifier.trim().toUpperCase())
      );

      // Group rows by normalized plate
      const grouped = new Map<
        string,
        {
          plate: string;
          odometerKm?: number;
          gpsLat?: number;
          gpsLng?: number;
          location?: string;
          cartrackId?: string;
          viaVerdeTag?: string;
          brand?: string;
          model?: string;
          year?: number;
          firstDate?: string;
        }
      >();

      for (const row of rows) {
        const rawPlate = String(row.vehiclePlate || '').trim();
        const key = normalizePlateKey(rawPlate);
        if (!key || key.length < 5) continue;
        const formatted = formatPortuguesePlate(rawPlate) || rawPlate.toUpperCase();
        const curEntry = grouped.get(key) || { plate: formatted };
        if (row.odometerKm && row.odometerKm > (curEntry.odometerKm || 0)) {
          curEntry.odometerKm = Math.round(row.odometerKm);
        }
        if (typeof row.gpsLat === 'number' && typeof row.gpsLng === 'number') {
          curEntry.gpsLat = row.gpsLat;
          curEntry.gpsLng = row.gpsLng;
        }
        if (row.stationOrLocation && !curEntry.location) {
          curEntry.location = row.stationOrLocation;
        }
        if (platform === 'cartrack' && row.externalId && !curEntry.cartrackId) {
          curEntry.cartrackId = row.externalId;
        }
        if (platform === 'via_verde' && row.cardOrIdentifier && !curEntry.viaVerdeTag) {
          curEntry.viaVerdeTag = row.cardOrIdentifier.trim();
        }
        if (row.brand && !curEntry.brand) curEntry.brand = row.brand;
        if (row.model && !curEntry.model) curEntry.model = row.model;
        if (row.year && !curEntry.year) curEntry.year = row.year;
        if (row.recordDate && (!curEntry.firstDate || row.recordDate < curEntry.firstDate)) {
          curEntry.firstDate = row.recordDate;
        }
        grouped.set(key, curEntry);
      }

      let createdVehicles = 0;
      let enrichedVehicles = 0;
      let linkedTags = 0;
      const nowIso = new Date().toISOString();

      for (const [key, item] of grouped.entries()) {
        let matchedVehicle = existingByKey.get(key);
        let vehicleId = matchedVehicle?.id;

        if (!matchedVehicle && allowVehicleCreate) {
          const sourceLabel = platform === 'cartrack' ? 'Cartrack GPS' : 'Via Verde';
          vehicleId = await saveVehicle({
            plate: item.plate,
            plateCountry: 'PT',
            brand: item.brand || 'Por completar',
            model: item.model || `Viatura ${sourceLabel}`,
            year: item.year || new Date().getFullYear(),
            fuelType: 'diesel',
            status: 'available',
            currentKm: item.odometerKm || 0,
            dailyRate: 35,
            gpsLocation:
              item.gpsLat !== undefined && item.gpsLng !== undefined
                ? {
                    address: item.location,
                    lat: item.gpsLat,
                    lng: item.gpsLng,
                    provider: platform === 'cartrack' ? 'Cartrack' : 'Via Verde',
                    updatedAt: nowIso,
                  }
                : undefined,
            externalRefs: {
              cartrackId: item.cartrackId,
              lastLookupSource: sourceLabel,
              lastLookupAt: nowIso,
            },
            notes: `Viatura cadastrada automaticamente via ${sourceLabel}${
              item.viaVerdeTag ? ` · Identificador Via Verde: ${item.viaVerdeTag}` : ''
            }. Complete marca/modelo ou importe DUA/CheckViatura.`,
          });
          createdVehicles += 1;
        } else if (matchedVehicle && platform === 'cartrack' && allowEdit) {
          const needsCartrackId = Boolean(item.cartrackId && !matchedVehicle.externalRefs?.cartrackId);
          const needsGps =
            item.gpsLat !== undefined &&
            item.gpsLng !== undefined &&
            (matchedVehicle.gpsLocation?.lat !== item.gpsLat ||
              matchedVehicle.gpsLocation?.lng !== item.gpsLng);
          if (needsCartrackId || needsGps) {
            const { id: _id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = matchedVehicle;
            await saveVehicle(
              {
                ...rest,
                gpsLocation:
                  item.gpsLat !== undefined && item.gpsLng !== undefined
                    ? {
                        address: item.location || matchedVehicle.gpsLocation?.address,
                        lat: item.gpsLat,
                        lng: item.gpsLng,
                        provider: 'Cartrack',
                        updatedAt: nowIso,
                      }
                    : matchedVehicle.gpsLocation,
                externalRefs: {
                  ...matchedVehicle.externalRefs,
                  cartrackId: item.cartrackId || matchedVehicle.externalRefs?.cartrackId,
                  lastLookupSource: matchedVehicle.externalRefs?.lastLookupSource || 'Cartrack GPS',
                  lastLookupAt: nowIso,
                },
              },
              matchedVehicle.id
            );
            enrichedVehicles += 1;
          }
        }

        // Link Via Verde tag / OBU identifier automatically if missing
        if (
          platform === 'via_verde' &&
          item.viaVerdeTag &&
          vehicleId &&
          !existingVvTags.has(item.viaVerdeTag.toUpperCase())
        ) {
          await saveFleetCardAssignment({
            provider: 'via_verde',
            cardOrIdentifier: item.viaVerdeTag,
            vehicleId,
            vehiclePlate: item.plate,
            startDateTime: `${item.firstDate || nowIso.slice(0, 10)}T00:00`,
            active: true,
            notes: 'Identificador Via Verde vinculado automaticamente',
          });
          existingVvTags.add(item.viaVerdeTag.toUpperCase());
          linkedTags += 1;
        }
      }

      return { createdVehicles, enrichedVehicles, linkedTags };
    },
    [vehicles, fleetCardAssignments, allowVehicleCreate, allowEdit, saveVehicle, saveFleetCardAssignment]
  );

  // Detect already-imported Via Verde / Cartrack vehicles missing from Frota & Viaturas
  const detectedFleetVehicles = useMemo(() => {
    const existingKeys = new Set(
      vehicles
        .filter((v) => !v.deletedAt)
        .map((v) => normalizePlateKey(v.plate))
        .filter(Boolean)
    );
    const existingByKey = new Map<string, (typeof vehicles)[number]>();
    for (const v of vehicles) {
      if (v.deletedAt) continue;
      const k = normalizePlateKey(v.plate);
      if (k) existingByKey.set(k, v);
    }
    const existingVvTags = new Set(
      fleetCardAssignments
        .filter((a) => !a.deletedAt && a.provider === 'via_verde' && a.active)
        .map((a) => a.cardOrIdentifier.trim().toUpperCase())
    );

    type MissingVehicleItem = {
      plateKey: string;
      plate: string;
      sources: Array<'via_verde' | 'cartrack'>;
      viaVerdeTag?: string;
      cartrackId?: string;
      odometerKm?: number;
      gpsLat?: number;
      gpsLng?: number;
      location?: string;
      recordsCount: number;
      lastSeenDate?: string;
      recordIds: string[];
    };

    const missingMap = new Map<string, MissingVehicleItem>();
    const unlinkedTags: Array<{
      tag: string;
      vehicleId: string;
      vehiclePlate: string;
      firstDate: string;
    }> = [];
    const seenUnlinkedTags = new Set<string>();

    for (const r of integrationRecords) {
      if (r.deletedAt) continue;
      if (r.platform !== 'via_verde' && r.platform !== 'cartrack') continue;
      const rawPlate = String(r.vehiclePlate || '').trim();
      const key = normalizePlateKey(rawPlate);
      if (!key || key.length < 5) continue;
      const formatted = formatPortuguesePlate(rawPlate) || rawPlate.toUpperCase();

      if (existingKeys.has(key)) {
        // Vehicle exists, check if it has an unlinked Via Verde OBU tag
        if (r.platform === 'via_verde' && r.cardOrIdentifier) {
          const tagNorm = r.cardOrIdentifier.trim().toUpperCase();
          if (tagNorm && !existingVvTags.has(tagNorm) && !seenUnlinkedTags.has(tagNorm)) {
            const existingVeh = existingByKey.get(key);
            if (existingVeh) {
              seenUnlinkedTags.add(tagNorm);
              unlinkedTags.push({
                tag: r.cardOrIdentifier.trim(),
                vehicleId: existingVeh.id,
                vehiclePlate: existingVeh.plate,
                firstDate: r.recordDate || new Date().toISOString().slice(0, 10),
              });
            }
          }
        }
        continue;
      }

      const curItem = missingMap.get(key) || {
        plateKey: key,
        plate: formatted,
        sources: [],
        recordsCount: 0,
        recordIds: [],
      };
      if (!curItem.sources.includes(r.platform)) curItem.sources.push(r.platform);
      curItem.recordsCount += 1;
      curItem.recordIds.push(r.id);
      if (r.platform === 'via_verde' && r.cardOrIdentifier && !curItem.viaVerdeTag) {
        curItem.viaVerdeTag = r.cardOrIdentifier.trim();
      }
      if (r.platform === 'cartrack' && r.externalId && !curItem.cartrackId) {
        curItem.cartrackId = r.externalId;
      }
      if (r.odometerKm && r.odometerKm > (curItem.odometerKm || 0)) {
        curItem.odometerKm = Math.round(r.odometerKm);
      }
      if (typeof r.gpsLat === 'number' && typeof r.gpsLng === 'number') {
        curItem.gpsLat = r.gpsLat;
        curItem.gpsLng = r.gpsLng;
      }
      if (r.stationOrLocation && !curItem.location) {
        curItem.location = r.stationOrLocation;
      }
      if (r.recordDate && (!curItem.lastSeenDate || r.recordDate > curItem.lastSeenDate)) {
        curItem.lastSeenDate = r.recordDate;
      }
      missingMap.set(key, curItem);
    }

    // Also inspect Via Verde fleet card assignments that have a vehiclePlate but no vehicle in Frota
    for (const card of fleetCardAssignments) {
      if (card.deletedAt || card.provider !== 'via_verde') continue;
      const rawPlate = String(card.vehiclePlate || '').trim();
      const key = normalizePlateKey(rawPlate);
      if (!key || key.length < 5 || existingKeys.has(key)) continue;
      const formatted = formatPortuguesePlate(rawPlate) || rawPlate.toUpperCase();
      const curItem = missingMap.get(key) || {
        plateKey: key,
        plate: formatted,
        sources: ['via_verde'],
        recordsCount: 0,
        recordIds: [],
      };
      if (!curItem.sources.includes('via_verde')) curItem.sources.push('via_verde');
      if (card.cardOrIdentifier && !curItem.viaVerdeTag) {
        curItem.viaVerdeTag = card.cardOrIdentifier.trim();
      }
      missingMap.set(key, curItem);
    }

    return {
      missingVehicles: Array.from(missingMap.values()).sort((a, b) => a.plate.localeCompare(b.plate)),
      unlinkedTags,
    };
  }, [vehicles, integrationRecords, fleetCardAssignments]);

  const openFleetSyncModal = () => {
    setSelectedMissingPlates(new Set(detectedFleetVehicles.missingVehicles.map((m) => m.plateKey)));
    setFleetSyncModalOpen(true);
  };

  const handleBulkRegisterDetectedVehicles = async () => {
    const chosen = detectedFleetVehicles.missingVehicles.filter((m) =>
      selectedMissingPlates.has(m.plateKey)
    );
    if (chosen.length === 0 && detectedFleetVehicles.unlinkedTags.length === 0) return;

    setRegisteringFleetVehicles(true);
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const existingVvTags = new Set(
        fleetCardAssignments
          .filter((a) => !a.deletedAt && a.provider === 'via_verde' && a.active)
          .map((a) => a.cardOrIdentifier.trim().toUpperCase())
      );

      let createdCount = 0;
      let linkedTagsCount = 0;
      let reconciledRecordsCount = 0;

      for (const item of chosen) {
        const edits = missingPlateMetaEdits[item.plateKey];
        const sourceLabel = item.sources
          .map((s) => (s === 'cartrack' ? 'Cartrack GPS' : 'Via Verde'))
          .join(' + ');

        const newVehicleId = await saveVehicle({
          plate: item.plate,
          plateCountry: 'PT',
          brand: edits?.brand?.trim() || 'Por completar',
          model: edits?.model?.trim() || `Viatura ${sourceLabel}`,
          year: new Date().getFullYear(),
          fuelType: 'diesel',
          status: 'available',
          currentKm: item.odometerKm || 0,
          dailyRate: 35,
          gpsLocation:
            item.gpsLat !== undefined && item.gpsLng !== undefined
              ? {
                  address: item.location,
                  lat: item.gpsLat,
                  lng: item.gpsLng,
                  provider: item.sources.includes('cartrack') ? 'Cartrack' : 'Via Verde',
                  updatedAt: nowIso,
                }
              : undefined,
          externalRefs: {
            cartrackId: item.cartrackId,
            lastLookupSource: sourceLabel,
            lastLookupAt: nowIso,
          },
          notes: `Viatura cadastrada a partir de ${sourceLabel}${
            item.viaVerdeTag ? ` · Tag Via Verde: ${item.viaVerdeTag}` : ''
          }.`,
        });
        createdCount += 1;

        if (item.viaVerdeTag && !existingVvTags.has(item.viaVerdeTag.toUpperCase())) {
          await saveFleetCardAssignment({
            provider: 'via_verde',
            cardOrIdentifier: item.viaVerdeTag,
            vehicleId: newVehicleId,
            vehiclePlate: item.plate,
            startDateTime: `${item.lastSeenDate || nowIso.slice(0, 10)}T00:00`,
            active: true,
            notes: 'Identificador Via Verde vinculado automaticamente no cadastro em lote',
          });
          existingVvTags.add(item.viaVerdeTag.toUpperCase());
          linkedTagsCount += 1;
        }

        // Link existing unmatched records for this plate to the new vehicle
        for (const recId of item.recordIds) {
          const rec = integrationRecords.find((r) => r.id === recId);
          if (rec && !rec.matchedVehicleId) {
            await updateIntegrationRecord(recId, {
              matchedVehicleId: newVehicleId,
              vehiclePlate: item.plate,
              matchStatus: rec.matchedDriverId ? 'matched' : rec.matchStatus,
            });
            reconciledRecordsCount += 1;
          }
        }
      }

      // Also link any unlinked Via Verde tags for already-registered vehicles
      for (const ut of detectedFleetVehicles.unlinkedTags) {
        if (!existingVvTags.has(ut.tag.toUpperCase())) {
          await saveFleetCardAssignment({
            provider: 'via_verde',
            cardOrIdentifier: ut.tag,
            vehicleId: ut.vehicleId,
            vehiclePlate: ut.vehiclePlate,
            startDateTime: `${ut.firstDate}T00:00`,
            active: true,
            notes: 'Identificador Via Verde vinculado automaticamente a viatura existente',
          });
          existingVvTags.add(ut.tag.toUpperCase());
          linkedTagsCount += 1;
        }
      }

      setFleetSyncModalOpen(false);
      setFeedback({
        type: 'ok',
        text: `Cadastro Via Verde / Cartrack concluído: ${createdCount} viatura(s) criada(s) em Frota & Viaturas, ${linkedTagsCount} tag(s) Via Verde vinculada(s) e ${reconciledRecordsCount} registo(s) associados.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatSaveError(err, 'Erro ao cadastrar viaturas da Via Verde / Cartrack.'),
      });
    } finally {
      setRegisteringFleetVehicles(false);
    }
  };

  const handleApiSync = async (platform: IntegrationPlatform) => {
    setBusyPlatform(`sync_${platform}`);
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/integrations/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ platform, companyId: activeCompany.id }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        status?: string;
        rows?: Record<string, unknown>[];
        message?: string;
        error?: string;
      };
      if (!json.ok) {
        setFeedback({
          type: json.status === 'pending_config' ? 'warn' : 'err',
          text: json.message || json.error || 'Sincronização API pendente de configuração no servidor.',
        });
        return;
      }
      const cfg = getConfigFor(platform);
      const rows = (json.rows || []).map((r) => ({
        recordDate: normalizeIsoDate(r.recordDate || r.date || r.timestamp),
        vehiclePlate: String(r.vehiclePlate || r.plate || r.registration || '').trim().toUpperCase() || undefined,
        driverName: String(r.driverName || r.driver || '').trim() || undefined,
        driverExternalCode: String(r.driverExternalCode || r.driver_id || '').trim() || undefined,
        externalId: String(r.externalId || r.externalReference || r.id || '').trim() || undefined,
        grossAmount: parseSmartNumber(r.grossAmount ?? r.gross ?? r.amount) ?? 0,
        feeOrCommission: parseSmartNumber(r.feeOrCommission ?? r.fee ?? r.commission),
        tips: parseSmartNumber(r.tips),
        incentives: parseSmartNumber(r.incentives ?? r.bonus),
        adjustments: parseSmartNumber(r.adjustments),
        netAmount: parseSmartNumber(r.netAmount ?? r.net ?? r.amount) ?? 0,
        tripsCount: parseSmartNumber(r.tripsCount ?? r.trips),
        fuelLiters: parseSmartNumber(r.fuelLiters ?? r.liters),
        electricKwh: parseSmartNumber(r.electricKwh ?? r.kwh),
        cardOrIdentifier: String(r.cardOrIdentifier || r.card || r.obu || r.tag || '').trim() || undefined,
        stationOrLocation: String(r.stationOrLocation || r.location || r.description || '').trim() || undefined,
        odometerKm: parseSmartNumber(r.odometerKm ?? r.odometer ?? r.km),
        gpsLat: parseSmartNumber(r.gpsLat ?? r.latitude ?? r.lat),
        gpsLng: parseSmartNumber(r.gpsLng ?? r.longitude ?? r.lng),
        notes: String(r.notes || r.description || '').trim() || undefined,
        brand: String(r.brand || r.make || r.vehicle_make || '').trim() || undefined,
        model: String(r.model || r.vehicle_model || '').trim() || undefined,
        year: parseSmartNumber(r.year ?? r.vehicle_year),
      }));

      // Auto-register missing Via Verde / Cartrack vehicles & link OBU tags before batch import
      const fleetRes =
        platform === 'cartrack' || platform === 'via_verde'
          ? await autoRegisterFleetVehiclesFromRows(platform, rows)
          : { createdVehicles: 0, enrichedVehicles: 0, linkedTags: 0 };

      const summary = await importIntegrationBatch({
        platform,
        sourceType: 'api',
        rows,
        autoPostFinance: cfg?.autoCreateFinance,
        autoUpdateOdometer: cfg?.autoUpdateOdometer ?? platform === 'cartrack',
      });
      const fleetNote =
        fleetRes.createdVehicles > 0 || fleetRes.linkedTags > 0 || fleetRes.enrichedVehicles > 0
          ? ` · Frota: ${fleetRes.createdVehicles} viatura(s) cadastrada(s), ${fleetRes.enrichedVehicles} atualizada(s), ${fleetRes.linkedTags} tag(s) Via Verde vinculada(s).`
          : '';
      setFeedback({
        type: 'ok',
        text: `API ${PLATFORM_META[platform].short}: ${summary.importedCount} importados, ${summary.duplicateCount} duplicados ignorados, ${summary.unmatchedCount} sem correspondência.${fleetNote}`,
      });
      setActiveTab('reconcile');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro na sincronização API.' });
    } finally {
      setBusyPlatform(null);
    }
  };

  // ==================== UNIVERSAL FILE IMPORTER (CSV / EXCEL / PDF + ORIGINAL ATTACHMENT) ====================
  const fileInputRef = useRef<HTMLInputElement>(null);
  const defaultWeek = useMemo(() => getIsoWeekRange(), []);
  const [importPlatform, setImportPlatform] = useState<IntegrationPlatform>('uber');
  const [importSourceType, setImportSourceType] = useState<'csv' | 'xlsx' | 'pdf'>('csv');
  const [importFileName, setImportFileName] = useState('');
  const [importCompanyAccount, setImportCompanyAccount] = useState(activeCompany?.tradeName || activeCompany?.companyName || '');
  const [importPeriodStart, setImportPeriodStart] = useState(defaultWeek.start);
  const [importPeriodEnd, setImportPeriodEnd] = useState(defaultWeek.end);
  const [filterOnlyTargetWeek, setFilterOnlyTargetWeek] = useState(false);
  const [replaceExistingWeek, setReplaceExistingWeek] = useState(false);
  const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
  const [importInvoiceNumber, setImportInvoiceNumber] = useState('');
  const [importSourceDocUrl, setImportSourceDocUrl] = useState<string | undefined>(undefined);
  const [importSourceDocMime, setImportSourceDocMime] = useState<string | undefined>(undefined);
  const [ocrMissingDetailsBanner, setOcrMissingDetailsBanner] = useState<string | null>(null);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [colMapping, setColMapping] = useState<Record<string, string>>({});
  const [parsingFile, setParsingFile] = useState(false);
  const [importingBatch, setImportingBatch] = useState(false);
  const [autoPostFinance, setAutoPostFinance] = useState(false);
  const [autoUpdateOdometer, setAutoUpdateOdometer] = useState(true);
  const [loadedFileNames, setLoadedFileNames] = useState<string[]>([]);
  const [selectedRowIdxs, setSelectedRowIdxs] = useState<Set<number>>(new Set());
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewLimit, setPreviewLimit] = useState<number>(50);

  const importWeekOptions = useMemo(() => {
    const list: Array<{ start: string; end: string; label: string }> = [];
    const seen = new Set<string>();
    const pushWeek = (startIso: string) => {
      const wk = getIsoWeekRange(startIso);
      const key = `${wk.start}_${wk.end}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        start: wk.start,
        end: wk.end,
        label: `${formatPtShortDate(wk.start)} a ${formatPtShortDate(wk.end)}`,
      });
    };
    if (importPeriodStart) pushWeek(importPeriodStart);
    const curMon = getIsoWeekRange().start;
    for (let w = 2; w >= -24; w--) {
      pushWeek(shiftIsoWeekRange(curMon, w).start);
    }
    return list.sort((a, b) => b.start.localeCompare(a.start));
  }, [importPeriodStart]);

  const groupDuplicateInfo = useMemo(
    () => deduplicateOperationalIntegrationRecords(groupIntegrationRecords),
    [groupIntegrationRecords]
  );

  const existingPlatformCountInTargetWeek = useMemo(() => {
    if (!importPeriodStart || !importPeriodEnd) return 0;
    return integrationRecords.filter((r) => {
      if (r.deletedAt || r.platform !== importPlatform) return false;
      const opDate = getOperationalRecordDate(r);
      return Boolean(opDate && opDate >= importPeriodStart && opDate <= importPeriodEnd);
    }).length;
  }, [integrationRecords, importPlatform, importPeriodStart, importPeriodEnd]);

  const handleCleanupDuplicates = async () => {
    if (cleaningDuplicates || groupDuplicateInfo.duplicateIds.length === 0) return;
    setCleaningDuplicates(true);
    try {
      const res = await cleanupDuplicateIntegrationRecords({ scope: 'group' });
      setFeedback({
        type: 'ok',
        text:
          res.removedCount > 0
            ? `Limpeza concluída: ${res.removedCount} registo(s) duplicado(s) removido(s) com segurança. Os acertos TVDE e totais foram atualizados.`
            : 'Não foram encontrados registos duplicados para remover.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatSaveError(err, 'Erro ao limpar registos duplicados.'),
      });
    } finally {
      setCleaningDuplicates(false);
    }
  };

  const resetImporter = () => {
    setImportFileName('');
    setLoadedFileNames([]);
    setImportSourceDocUrl(undefined);
    setImportSourceDocMime(undefined);
    setOcrMissingDetailsBanner(null);
    setRawHeaders([]);
    setRawRows([]);
    setColMapping({});
    setSelectedRowIdxs(new Set());
    setPreviewSearch('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAttachOriginalPdf = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4_000_000) {
      setFeedback({ type: 'warn', text: 'Documento anexo excede 4 MB. Comprima o PDF antes de anexar.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImportSourceDocUrl(String(reader.result || ''));
      setImportSourceDocMime(file.type || 'application/pdf');
      if (!importFileName) setImportFileName(file.name);
      setFeedback({ type: 'ok', text: `Documento original "${file.name}" anexado ao lote.` });
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length === 0) return;
    const primaryFile = fileList[0];
    setParsingFile(true);
    setFeedback(null);
    setOcrMissingDetailsBanner(null);
    setLoadedFileNames(fileList.map((f) => f.name));
    setImportFileName(
      fileList.length === 1
        ? primaryFile.name
        : `${fileList.length} ficheiros (${fileList.map((f) => f.name).slice(0, 2).join(', ')}${fileList.length > 2 ? '…' : ''})`
    );

    try {
      const lower = primaryFile.name.toLowerCase();
      const savedMap = getConfigFor(importPlatform)?.savedColumnMappings;

      if (
        fileList.length === 1 &&
        (lower.endsWith('.pdf') || primaryFile.type === 'application/pdf' || primaryFile.type.startsWith('image/'))
      ) {
        const file = primaryFile;
        setImportSourceType('pdf');
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Erro ao ler ficheiro PDF/imagem.'));
          reader.readAsDataURL(file);
        });
        if (dataUrl.length < 3_500_000) {
          setImportSourceDocUrl(dataUrl);
          setImportSourceDocMime(file.type || 'application/pdf');
        }
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        const resp = await fetch('/api/integrations/ocr-document', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            platform: importPlatform,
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
          throw new Error(json.error || 'Não foi possível extrair linhas deste PDF.');
        }
        const draft = json.draft;
        if (draft.invoiceNumber) setImportInvoiceNumber(draft.invoiceNumber);
        if (draft.periodStart) setImportPeriodStart(draft.periodStart);
        if (draft.periodEnd) setImportPeriodEnd(draft.periodEnd);
        let rows = Array.isArray(draft.rows) ? draft.rows : [];
        if (draft.missingDetailLines || rows.length === 0) {
          setOcrMissingDetailsBanner(
            'Despesa por atribuir: este PDF contém apenas o resumo/fatura sem detalhe por matrícula ou motorista. Pode importar o rascunho como "Despesa por atribuir" ou anexar o detalhe CSV/Excel do portal.'
          );
          if (rows.length === 0 && (draft.totalGross || 0) > 0) {
            rows = [
              {
                recordDate: draft.issueDate || new Date().toISOString().slice(0, 10),
                externalId: draft.invoiceNumber || file.name,
                grossAmount: draft.totalGross || 0,
                netAmount: draft.totalGross || 0,
                notes: draft.notes || 'Despesa por atribuir (PDF sem linhas de detalhe)',
              },
            ];
          }
        }
        const headers = rows[0] ? Object.keys(rows[0]) : [];
        setRawHeaders(headers);
        setRawRows(rows);
        setColMapping(autoGuessMapping(headers, savedMap));
        setFeedback({
          type: draft.missingDetailLines ? 'warn' : 'ok',
          text: draft.missingDetailLines
            ? `Rascunho OCR gerado para "${file.name}" sem detalhe individual — marcado como "Despesa por atribuir".`
            : `Documento PDF lido por OCR: ${rows.length} movimento(s) detetado(s). Escolha abaixo tudo ou apenas as linhas que pretende importar.`,
        });
      } else {
        const combinedRows: Record<string, unknown>[] = [];
        let combinedHeaders: string[] = [];
        let detectedPortalName: IntegrationPlatform | null = null;
        let detectedSummary: string[] = [];
        let allCsv = true;

        for (const file of fileList) {
          const fLower = file.name.toLowerCase();
          if (fLower.endsWith('.pdf') || file.type === 'application/pdf' || file.type.startsWith('image/')) {
            throw new Error(`Para extratos PDF/imagem ("${file.name}"), carregue 1 ficheiro de cada vez para análise OCR.`);
          }
          const isCsv = fLower.endsWith('.csv');
          if (!isCsv) allCsv = false;
          let rows: Record<string, unknown>[] = [];
          let headers: string[] = [];

          if (isCsv) {
            const text = await file.text();
            const parsedCsv = parseCsvText(text);
            headers = parsedCsv.headers;
            rows = parsedCsv.rows;
          } else {
            const buffer = await file.arrayBuffer();
            const workbook = XLSX.read(buffer, { type: 'array' });
            const firstSheet = workbook.SheetNames[0];
            if (!firstSheet) throw new Error(`Ficheiro "${file.name}" sem folhas válidas.`);
            const sheet = workbook.Sheets[firstSheet];
            rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
            headers = rows[0] ? Object.keys(rows[0]) : [];
          }

          if (rows.length === 0) continue;

          const detectedPortal = detectRealPortalCsvFormat(headers);
          if (detectedPortal === 'uber') {
            const u = parseUberFleetRows(headers, rows, file.name);
            detectedPortalName = 'uber';
            setImportPlatform('uber');
            if (u.periodStart) setImportPeriodStart(u.periodStart);
            if (u.periodEnd) setImportPeriodEnd(u.periodEnd);
            if (u.companyName) setImportCompanyAccount(u.companyName);
            const normRows = u.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
            combinedRows.push(...normRows);
            if (normRows[0]) combinedHeaders = Array.from(new Set([...combinedHeaders, ...Object.keys(normRows[0])]));
            detectedSummary.push(`Uber (${u.companyName}: ${u.drivers.length} mot.)`);
          } else if (detectedPortal === 'bolt') {
            const b = parseBoltFleetRows(headers, rows, file.name);
            detectedPortalName = 'bolt';
            setImportPlatform('bolt');
            if (b.periodStart) setImportPeriodStart(b.periodStart);
            if (b.periodEnd) setImportPeriodEnd(b.periodEnd);
            if (b.companyName) setImportCompanyAccount(b.companyName);
            const normRows = b.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
            combinedRows.push(...normRows);
            if (normRows[0]) combinedHeaders = Array.from(new Set([...combinedHeaders, ...Object.keys(normRows[0])]));
            detectedSummary.push(`Bolt (${b.companyName}: ${b.drivers.length} mot.)`);
          } else if (detectedPortal === 'prio_electric') {
            const p = parsePrioElectricRows(headers, rows, file.name);
            detectedPortalName = 'prio_electric';
            setImportPlatform('prio_electric');
            if (p.companyName) setImportCompanyAccount(p.companyName);
            const normRows = p.records.map((rec) => ({ ...rec })) as Record<string, unknown>[];
            combinedRows.push(...normRows);
            if (normRows[0]) combinedHeaders = Array.from(new Set([...combinedHeaders, ...Object.keys(normRows[0])]));
            detectedSummary.push(`PRIO Elétrico (${p.companyName}: ${p.records.length} sessões)`);
          } else {
            combinedRows.push(...rows);
            combinedHeaders = Array.from(new Set([...combinedHeaders, ...headers]));
            detectedSummary.push(`${file.name} (${rows.length} linhas)`);
          }
        }

        if (combinedRows.length === 0) {
          throw new Error('Os ficheiros selecionados não contêm linhas de dados.');
        }

        setImportSourceType(allCsv ? 'csv' : 'xlsx');
        setRawHeaders(combinedHeaders);
        setRawRows(combinedRows);
        setColMapping(autoGuessMapping(combinedHeaders, detectedPortalName ? undefined : savedMap));
        setFeedback({
          type: 'ok',
          text: `${fileList.length} ficheiro(s) carregado(s) — ${combinedRows.length} linha(s) prontas (${detectedSummary.join(' · ')}). Escolha abaixo se pretende importar TUDO ou apenas as linhas selecionadas.`,
        });
      }
    } catch (err) {
      resetImporter();
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao processar ficheiro.' });
    } finally {
      setParsingFile(false);
    }
  };

  // Live Normalized Preview with Duplicate, Target-Week & Auto-Match Check
  const previewData = useMemo(() => {
    const normPlate = (p?: string) => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const normCodeLocal = (v?: string) => (v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const normNameLocal = (v?: string) =>
      (v || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const isWeeklyTvdePlatform =
      importPlatform === 'uber' || importPlatform === 'bolt' || importPlatform === 'uber_eats';
    const hasTargetWeek = Boolean(importPeriodStart && importPeriodEnd && importPeriodStart <= importPeriodEnd);

    const existingForDedup = groupIntegrationRecords.filter((r) => {
      if (r.deletedAt || r.platform !== importPlatform) return false;
      if (replaceExistingWeek && hasTargetWeek) {
        const isActiveCompanyRecord = integrationRecords.some((ir) => ir.id === r.id);
        const opDate = getOperationalRecordDate(r);
        if (isActiveCompanyRecord && opDate && opDate >= importPeriodStart && opDate <= importPeriodEnd) {
          return false;
        }
      }
      return true;
    });

    const existingHashes = new Set(existingForDedup.map((r) => r.externalHash).filter(Boolean));
    const buildTvdeKeys = (
      dateIso: string,
      pStart: string | undefined,
      pEnd: string | undefined,
      drvCode: string | undefined,
      drvName: string | undefined,
      gross: number,
      net: number
    ): string[] => {
      if (!isWeeklyTvdePlatform) return [];
      const opDate = getOperationalRecordDate({
        platform: importPlatform,
        recordDate: dateIso,
        periodStart: pStart,
        periodEnd: pEnd,
        sourceDocumentName: importFileName,
      });
      const wk = getIsoWeekRange(opDate || importPeriodStart || undefined).start;
      if (!wk) return [];
      const gKey = (Math.round(gross * 100) / 100).toFixed(2);
      const nKey = (Math.round(net * 100) / 100).toFixed(2);
      const keys: string[] = [];
      const cKey = normCodeLocal(drvCode);
      const nNorm = normNameLocal(drvName)
        .split(' ')
        .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t))
        .map((t) => t.replace(/z/g, 's').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/([bcdfghjklmnpqrstvwx])\1+/g, '$1').replace(/^felipe$/, 'filipe'))
        .join(' ');
      if (cKey) keys.push(`${importPlatform}|${wk}|c:${cKey}|${gKey}|${nKey}`);
      if (nNorm) keys.push(`${importPlatform}|${wk}|n:${nNorm}|${gKey}|${nKey}`);
      return keys;
    };

    const existingTvdeKeys = new Set(
      existingForDedup.flatMap((r) =>
        buildTvdeKeys(
          r.recordDate,
          r.periodStart,
          r.periodEnd,
          r.driverExternalCode,
          r.driverName,
          Number(r.grossAmount) || 0,
          Number(r.netAmount ?? r.grossAmount) || 0
        )
      )
    );

    const seenInFile = new Set<string>();
    const seenTvdeInFile = new Set<string>();
    const allMatchVehicles = vehicles.length > 0 ? [...vehicles, ...groupVehicles.filter((gv) => !vehicles.some((v) => v.id === gv.id))] : groupVehicles;
    const allMatchClients = clients.length > 0 ? [...clients, ...groupClients.filter((gc) => !clients.some((c) => c.id === gc.id))] : groupClients;
    const allMatchContracts = contracts.length > 0 ? [...contracts, ...groupContracts.filter((gct) => !contracts.some((ct) => ct.id === gct.id))] : groupContracts;

    const normalized = rawRows.map((raw, idx) => {
      const getVal = (key: TargetFieldKey) => {
        const mappedCol = colMapping[key];
        return mappedCol ? raw[mappedCol] : undefined;
      };
      const gross = parseSmartNumber(getVal('grossAmount')) ?? 0;
      const netVal = parseSmartNumber(getVal('netAmount'));
      const net = netVal !== undefined ? netVal : gross;
      const plate = String(getVal('vehiclePlate') || '').trim().toUpperCase() || undefined;
      const driverName = String(getVal('driverName') || '').trim() || undefined;
      const driverCode = String(getVal('driverExternalCode') || '').trim() || undefined;
      const rawDateVal = getVal('recordDate') || getVal('occurredAt');
      const parsedDate = normalizeIsoDate(rawDateVal, hasTargetWeek ? importPeriodEnd : undefined);
      const rawOccurredAt = String(getVal('occurredAt') || '').trim() || undefined;
      const odometerKm = parseSmartNumber(getVal('odometerKm'));
      const stationOrLocation = String(getVal('stationOrLocation') || '').trim() || undefined;
      const externalId = String(getVal('externalId') || '').trim() || undefined;

      // For TVDE weekly summary statements (Uber/Bolt/Eats), align every row cleanly to the chosen target week
      // so the closing sums land in the exact Mon-Sun week selected by the user.
      const rowPeriodStart = isWeeklyTvdePlatform && hasTargetWeek
        ? importPeriodStart
        : typeof raw.periodStart === 'string' && raw.periodStart.trim()
          ? raw.periodStart.trim().slice(0, 10)
          : importPeriodStart || undefined;
      const rowPeriodEnd = isWeeklyTvdePlatform && hasTargetWeek
        ? importPeriodEnd
        : typeof raw.periodEnd === 'string' && raw.periodEnd.trim()
          ? raw.periodEnd.trim().slice(0, 10)
          : importPeriodEnd || undefined;
      const recordDate = isWeeklyTvdePlatform && hasTargetWeek ? importPeriodEnd : parsedDate;

      const rowObj: Partial<IntegrationRecord> = {
        recordDate,
        occurredAt: isWeeklyTvdePlatform ? undefined : rawOccurredAt,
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
        !isWeeklyTvdePlatform &&
        hasTargetWeek &&
        Boolean(recordDate && (recordDate < importPeriodStart || recordDate > importPeriodEnd));

      const hash = computeClientHash(importPlatform, rowObj, importInvoiceNumber.trim() || undefined);
      const tvdeKeys = buildTvdeKeys(recordDate, rowPeriodStart, rowPeriodEnd, driverCode, driverName, gross, net);
      const isDuplicate =
        existingHashes.has(hash) ||
        seenInFile.has(hash) ||
        tvdeKeys.some((k) => existingTvdeKeys.has(k) || seenTvdeInFile.has(k));
      seenInFile.add(hash);
      for (const k of tvdeKeys) seenTvdeInFile.add(k);

      const matchedVehicle = plate ? allMatchVehicles.find((v) => normPlate(v.plate) === normPlate(plate)) : undefined;
      const drvCodeLower = (driverCode || '').toLowerCase();
      const drvNameNorm = normNameLocal(driverName);
      const drvTokens = drvNameNorm
        .split(' ')
        .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t));
      const matchedDriver =
        allMatchClients.find((c) => {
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
          if (!drvNameNorm) return false;
          const cNorm = normNameLocal(c.name);
          if (cNorm === drvNameNorm) return true;
          const cTokens = cNorm
            .split(' ')
            .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t));
          if (
            drvTokens.length >= 2 &&
            cTokens.length >= 2 &&
            drvTokens[0] === cTokens[0] &&
            drvTokens[drvTokens.length - 1] === cTokens[cTokens.length - 1]
          ) {
            return true;
          }
          return false;
        }) || undefined;

      const matchedContract = !isWeeklyTvdePlatform && matchedVehicle
        ? allMatchContracts.find(
            (ct) =>
              ct.vehicleId === matchedVehicle.id &&
              ct.status !== 'cancelled' &&
              ct.startDate <= recordDate &&
              (!ct.endDate || ct.endDate >= recordDate)
          )
        : undefined;

      const meta = PLATFORM_META[importPlatform];
      let previewStatus: 'new' | 'duplicate' | 'unmatched' | 'divergence' | 'outside_week' = 'new';
      let note = '';
      if (isDuplicate) {
        previewStatus = 'duplicate';
        note = 'Já importado (duplicado)';
      } else if (filterOnlyTargetWeek && isOutsideWeek) {
        previewStatus = 'outside_week';
        note = `Fora da semana (${formatPtShortDate(importPeriodStart)} a ${formatPtShortDate(importPeriodEnd)})`;
      } else if ((meta.isFuel || meta.isTolls || meta.isTelemetry) && !matchedVehicle) {
        previewStatus = 'unmatched';
        note = plate ? `Matrícula ${plate} não encontrada` : 'Sem matrícula';
      } else if (meta.isTvde && !matchedDriver) {
        previewStatus = 'unmatched';
        note = 'Motorista sem correspondência';
      } else if (importPlatform === 'cartrack' && matchedVehicle && odometerKm && odometerKm < matchedVehicle.currentKm) {
        previewStatus = 'divergence';
        note = `Km (${odometerKm}) < atual (${matchedVehicle.currentKm})`;
      } else if (importPlatform === 'via_verde' && matchedVehicle && !matchedContract) {
        previewStatus = 'divergence';
        note = 'Sem contrato ativo na data';
      } else if (isOutsideWeek) {
        note = `Data fora da semana alvo (${formatPtShortDate(recordDate)})`;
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

    return {
      rows: normalized,
      newCount: normalized.filter((r) => r.previewStatus !== 'duplicate' && r.previewStatus !== 'outside_week').length,
      dupCount: normalized.filter((r) => r.previewStatus === 'duplicate').length,
      outsideWeekCount: normalized.filter((r) => r.isOutsideWeek).length,
      unmatchedCount: normalized.filter((r) => r.previewStatus === 'unmatched').length,
      divergenceCount: normalized.filter((r) => r.previewStatus === 'divergence').length,
    };
  }, [
    rawRows,
    colMapping,
    importPlatform,
    importFileName,
    importInvoiceNumber,
    importPeriodStart,
    importPeriodEnd,
    filterOnlyTargetWeek,
    replaceExistingWeek,
    integrationRecords,
    groupIntegrationRecords,
    vehicles,
    groupVehicles,
    clients,
    groupClients,
    contracts,
    groupContracts,
  ]);

  // Default selection to all non-duplicate, in-week rows whenever previewData updates
  useEffect(() => {
    const next = new Set<number>();
    for (const item of previewData.rows) {
      if (item.previewStatus !== 'duplicate' && item.previewStatus !== 'outside_week') {
        next.add(item.idx);
      }
    }
    setSelectedRowIdxs(next);
  }, [previewData.rows]);

  const filteredPreviewRows = useMemo(() => {
    const q = previewSearch.trim().toLowerCase();
    if (!q) return previewData.rows;
    return previewData.rows.filter((item) => {
      const hay = [
        item.rowObj.recordDate,
        item.matchedVehiclePlate,
        item.rowObj.vehiclePlate,
        item.matchedDriverName,
        item.rowObj.driverName,
        item.rowObj.stationOrLocation,
        item.note,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [previewData.rows, previewSearch]);

  const selectedPreviewRows = useMemo(
    () => previewData.rows.filter((item) => selectedRowIdxs.has(item.idx)),
    [previewData.rows, selectedRowIdxs]
  );

  const selectedNetTotal = useMemo(
    () => selectedPreviewRows.reduce((sum, item) => sum + (item.rowObj.netAmount || 0), 0),
    [selectedPreviewRows]
  );

  const togglePreviewRow = (idx: number) => {
    setSelectedRowIdxs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectAllNonDuplicates = () => {
    const next = new Set<number>();
    for (const item of previewData.rows) {
      if (item.previewStatus !== 'duplicate') next.add(item.idx);
    }
    setSelectedRowIdxs(next);
  };

  const deselectAllPreviewRows = () => {
    setSelectedRowIdxs(new Set());
  };

  const selectOnlyMatchedRows = () => {
    const next = new Set<number>();
    for (const item of previewData.rows) {
      if (item.previewStatus === 'new') next.add(item.idx);
    }
    setSelectedRowIdxs(next);
  };

  const invertPreviewSelection = () => {
    setSelectedRowIdxs((prev) => {
      const next = new Set<number>();
      for (const item of previewData.rows) {
        if (item.previewStatus === 'duplicate') continue;
        if (!prev.has(item.idx)) next.add(item.idx);
      }
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (previewData.rows.length === 0) return;
    const chosenRows = previewData.rows.filter((item) => selectedRowIdxs.has(item.idx));
    if (chosenRows.length === 0) {
      setFeedback({ type: 'warn', text: 'Nenhuma linha selecionada. Marque pelo menos uma linha ou clique em "Selecionar Tudo".' });
      return;
    }
    setImportingBatch(true);
    setFeedback(null);
    try {
      // Save column mapping preferences for future imports of this platform
      await saveIntegrationConfig(importPlatform, { savedColumnMappings: colMapping });
      const chosenRowObjs = chosenRows.map((item) => item.rowObj);

      // Auto-register missing vehicles & link Via Verde OBU tags before batch import
      const fleetRes =
        autoRegisterVehicles && (importPlatform === 'via_verde' || importPlatform === 'cartrack')
          ? await autoRegisterFleetVehiclesFromRows(importPlatform, chosenRowObjs)
          : { createdVehicles: 0, enrichedVehicles: 0, linkedTags: 0 };

      const res = await importIntegrationBatch({
        platform: importPlatform,
        sourceType: importSourceType,
        fileName: importFileName,
        sourceDocumentUrl: importSourceDocUrl,
        sourceDocumentMime: importSourceDocMime,
        companyAccountLabel: importCompanyAccount.trim() || undefined,
        supplierInvoiceNumber: importInvoiceNumber.trim() || undefined,
        rows: chosenRowObjs,
        autoPostFinance,
        autoUpdateOdometer,
        replaceExistingInPeriod:
          replaceExistingWeek && importPeriodStart && importPeriodEnd
            ? { periodStart: importPeriodStart, periodEnd: importPeriodEnd }
            : undefined,
      });
      const fleetNote =
        fleetRes.createdVehicles > 0 || fleetRes.linkedTags > 0 || fleetRes.enrichedVehicles > 0
          ? ` Frota atualizada: ${fleetRes.createdVehicles} viatura(s) cadastrada(s), ${fleetRes.linkedTags} tag(s) Via Verde vinculada(s).`
          : '';
      const replaceNote =
        res.replacedCount && res.replacedCount > 0
          ? ` (${res.replacedCount} registo(s) anterior(es) da semana substituído(s))`
          : '';
      setFeedback({
        type: res.unmatchedCount > 0 || res.divergenceCount > 0 ? 'warn' : 'ok',
        text: `Importação concluída (${PLATFORM_META[importPlatform].short} · semana ${formatPtShortDate(importPeriodStart)} a ${formatPtShortDate(importPeriodEnd)} · ${chosenRows.length} de ${previewData.rows.length} linhas): ${res.importedCount} novos, ${res.duplicateCount} duplicados ignorados${replaceNote}, ${res.unmatchedCount} sem correspondência e ${res.divergenceCount} divergência(s).${fleetNote}`,
      });
      setReplaceExistingWeek(false);
      resetImporter();
      setPlatformFilter(importPlatform);
      setActiveTab('reconcile');
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Erro ao gravar importação na base de dados.') });
    } finally {
      setImportingBatch(false);
    }
  };

  // ==================== RECONCILIATION FILTERS & MODAL ====================
  const [platformFilter, setPlatformFilter] = useState<'all' | IntegrationPlatform>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | IntegrationRecord['matchStatus'] | 'unattributed'>('all');
  const [editingRecord, setEditingRecord] = useState<IntegrationRecord | null>(null);
  const [creatingRecord, setCreatingRecord] = useState(false);
  const [sideBySideRecord, setSideBySideRecord] = useState<IntegrationRecord | null>(null);
  const [recForm, setRecForm] = useState({
    platform: 'via_verde' as IntegrationPlatform,
    recordDate: new Date().toISOString().slice(0, 10),
    vehiclePlate: '',
    cardOrIdentifier: '',
    stationOrLocation: '',
    grossAmount: '',
    netAmount: '',
    feeOrCommission: '',
    fuelLiters: '',
    electricKwh: '',
    matchedVehicleId: '',
    matchedDriverId: '',
    matchedContractId: '',
    matchStatus: 'matched' as IntegrationRecord['matchStatus'],
    costBearer: 'driver' as NonNullable<IntegrationRecord['costBearer']>,
    notes: '',
  });
  const [savingRec, setSavingRec] = useState(false);

  // ==================== FLEET CARD / VIA VERDE ASSIGNMENT HISTORY ====================
  const [cardScope, setCardScope] = useState<'group' | 'active'>('group');
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [cardForm, setCardForm] = useState({
    provider: 'prio' as FleetCardAssignment['provider'],
    cardOrIdentifier: '',
    vehicleId: '',
    driverId: '',
    contractId: '',
    startDateTime: `${new Date().toISOString().slice(0, 10)}T00:00`,
    endDateTime: '',
    active: true,
    notes: '',
  });
  const [savingCard, setSavingCard] = useState(false);

  const companyNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of visibleCompanies) {
      map.set(c.id, c.tradeName || c.companyName || c.id);
    }
    return map;
  }, [visibleCompanies]);

  const getCompanyLabel = useCallback(
    (companyId?: string) => {
      if (!companyId) return activeCompany.tradeName || activeCompany.companyName;
      return companyNameById.get(companyId) || activeCompany.tradeName || activeCompany.companyName;
    },
    [companyNameById, activeCompany]
  );

  // Drivers grouped by accessible company (active company first) so fleet cards can be assigned to drivers across all group companies
  const groupedDriversByCompany = useMemo(() => {
    const orderedCompanies = [
      activeCompany,
      ...visibleCompanies.filter((c) => c.id !== activeCompany.id),
    ];
    const usedIds = new Set<string>();
    const groups: { companyId: string; companyLabel: string; drivers: typeof groupClients }[] = [];
    for (const comp of orderedCompanies) {
      const list = groupClients.filter((cl) => {
        if (usedIds.has(cl.id)) return false;
        const belongsHere =
          cl.companyId === comp.id || (!cl.companyId && comp.id === activeCompany.id);
        return belongsHere;
      });
      list.forEach((cl) => usedIds.add(cl.id));
      if (list.length > 0) {
        groups.push({
          companyId: comp.id,
          companyLabel: comp.tradeName || comp.companyName,
          drivers: list,
        });
      }
    }
    const leftovers = groupClients.filter((cl) => !usedIds.has(cl.id));
    if (leftovers.length > 0) {
      groups.push({
        companyId: 'other',
        companyLabel: 'Outras Empresas do Grupo',
        drivers: leftovers,
      });
    }
    return groups;
  }, [groupClients, visibleCompanies, activeCompany]);

  const groupedActiveContracts = useMemo(() => {
    const valid = groupContracts.filter((ct) => !ct.deletedAt && ct.status !== 'cancelled');
    const orderedCompanies = [
      activeCompany,
      ...visibleCompanies.filter((c) => c.id !== activeCompany.id),
    ];
    const usedIds = new Set<string>();
    const groups: { companyId: string; companyLabel: string; contracts: typeof groupContracts }[] = [];
    for (const comp of orderedCompanies) {
      const list = valid.filter((ct) => {
        if (usedIds.has(ct.id)) return false;
        return ct.companyId === comp.id || (!ct.companyId && comp.id === activeCompany.id);
      });
      list.forEach((ct) => usedIds.add(ct.id));
      if (list.length > 0) {
        groups.push({
          companyId: comp.id,
          companyLabel: comp.tradeName || comp.companyName,
          contracts: list,
        });
      }
    }
    const leftovers = valid.filter((ct) => !usedIds.has(ct.id));
    if (leftovers.length > 0) {
      groups.push({
        companyId: 'other',
        companyLabel: 'Outras Empresas do Grupo',
        contracts: leftovers,
      });
    }
    return groups;
  }, [groupContracts, visibleCompanies, activeCompany]);

  const visibleFleetCards = useMemo(() => {
    if (visibleCompanies.length <= 1 || cardScope === 'active') {
      return fleetCardAssignments;
    }
    return groupFleetCardAssignments;
  }, [visibleCompanies.length, cardScope, fleetCardAssignments, groupFleetCardAssignments]);

  const openCardModal = (card?: FleetCardAssignment) => {
    if (card) {
      setEditingCardId(card.id);
      setCardForm({
        provider: card.provider,
        cardOrIdentifier: card.cardOrIdentifier,
        vehicleId: card.vehicleId || '',
        driverId: card.driverId || '',
        contractId: card.contractId || '',
        startDateTime: card.startDateTime.slice(0, 16),
        endDateTime: card.endDateTime ? card.endDateTime.slice(0, 16) : '',
        active: card.active,
        notes: card.notes || '',
      });
    } else {
      setEditingCardId(null);
      setCardForm({
        provider: 'prio',
        cardOrIdentifier: '',
        vehicleId: '',
        driverId: '',
        contractId: '',
        startDateTime: `${new Date().toISOString().slice(0, 10)}T00:00`,
        endDateTime: '',
        active: true,
        notes: '',
      });
    }
    setCardModalOpen(true);
  };

  const handleSaveCardAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardForm.cardOrIdentifier.trim()) return;
    setSavingCard(true);
    try {
      const isViaVerde = cardForm.provider === 'via_verde';
      const existingCard = editingCardId
        ? groupFleetCardAssignments.find((c) => c.id === editingCardId)
        : undefined;
      const veh = isViaVerde ? groupVehicles.find((v) => v.id === cardForm.vehicleId) : undefined;
      const ct = groupContracts.find((c) => c.id === cardForm.contractId);
      const drv = groupClients.find((c) => c.id === (cardForm.driverId || ct?.clientId));
      await saveFleetCardAssignment(
        {
          companyId: existingCard?.companyId,
          provider: cardForm.provider,
          cardOrIdentifier: cardForm.cardOrIdentifier.trim(),
          label: existingCard?.label,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          driverId: drv?.id,
          driverName: drv?.name,
          contractId: ct?.id,
          contractNumber: ct?.contractNumber,
          startDateTime: cardForm.startDateTime,
          endDateTime: cardForm.endDateTime || undefined,
          active: cardForm.active,
          notes: cardForm.notes.trim() || undefined,
        },
        editingCardId || undefined
      );
      setCardModalOpen(false);
      setFeedback({ type: 'ok', text: 'Histórico de cartão/identificador guardado com sucesso.' });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Erro ao guardar cartão/identificador.') });
    } finally {
      setSavingCard(false);
    }
  };

  const filteredRecords = useMemo(
    () =>
      integrationRecords.filter((r) => {
        if (platformFilter !== 'all' && r.platform !== platformFilter) return false;
        if (statusFilter === 'unattributed') {
          return r.attributionStatus === 'unattributed' || !r.matchedDriverId;
        }
        if (statusFilter !== 'all' && r.matchStatus !== statusFilter) return false;
        return true;
      }),
    [integrationRecords, platformFilter, statusFilter]
  );

  const openCreateRecordModal = (defaultPlatform?: IntegrationPlatform) => {
    const plat: IntegrationPlatform =
      defaultPlatform || (platformFilter !== 'all' ? platformFilter : 'via_verde');
    setEditingRecord(null);
    setCreatingRecord(true);
    setRecForm({
      platform: plat,
      recordDate: new Date().toISOString().slice(0, 10),
      vehiclePlate: '',
      cardOrIdentifier: '',
      stationOrLocation: '',
      grossAmount: '',
      netAmount: '',
      feeOrCommission: '',
      fuelLiters: '',
      electricKwh: '',
      matchedVehicleId: '',
      matchedDriverId: '',
      matchedContractId: '',
      matchStatus: 'matched',
      costBearer: 'driver',
      notes: '',
    });
  };

  const openAssociateModal = (rec: IntegrationRecord) => {
    setCreatingRecord(false);
    setEditingRecord(rec);
    setRecForm({
      platform: rec.platform,
      recordDate: (rec.recordDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
      vehiclePlate: rec.vehiclePlate || '',
      cardOrIdentifier: rec.cardOrIdentifier || '',
      stationOrLocation: rec.stationOrLocation || '',
      grossAmount: String(rec.grossAmount ?? ''),
      netAmount: String(rec.netAmount ?? ''),
      feeOrCommission: rec.feeOrCommission !== undefined ? String(rec.feeOrCommission) : '',
      fuelLiters: rec.fuelLiters !== undefined ? String(rec.fuelLiters) : '',
      electricKwh: rec.electricKwh !== undefined ? String(rec.electricKwh) : '',
      matchedVehicleId: rec.matchedVehicleId || '',
      matchedDriverId: rec.matchedDriverId || '',
      matchedContractId: rec.matchedContractId || '',
      matchStatus: rec.matchStatus === 'unmatched' ? 'matched' : rec.matchStatus,
      costBearer: rec.costBearer || 'driver',
      notes: rec.notes || '',
    });
  };

  const handleCancelOrRestoreRecord = async (rec: IntegrationRecord) => {
    const isCanceled = rec.matchStatus === 'ignored';
    setFeedback(null);
    try {
      const nextStatus: IntegrationRecord['matchStatus'] = isCanceled
        ? rec.matchedDriverId || rec.matchedVehicleId
          ? 'matched'
          : 'unmatched'
        : 'ignored';
      await updateIntegrationRecord(rec.id, {
        matchStatus: nextStatus,
        notes: isCanceled
          ? (rec.notes || '').replace(/\s*\[Cancelado manualmente\]/g, '').trim() || undefined
          : `${(rec.notes || '').trim()} [Cancelado manualmente]`.trim(),
      });
      setFeedback({
        type: 'ok',
        text: isCanceled
          ? 'Registo de integração reativado com sucesso.'
          : 'Registo de integração cancelado/ignorado (não entrará nos fechos).',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Erro ao atualizar estado do registo.') });
    }
  };

  const handleSaveAssociation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord && !creatingRecord) return;
    setSavingRec(true);
    try {
      const v = groupVehicles.find((item) => item.id === recForm.matchedVehicleId);
      const d = groupClients.find((item) => item.id === recForm.matchedDriverId);
      const ct = groupContracts.find((item) => item.id === recForm.matchedContractId);

      const parseNum = (raw: string, fallback = 0) => {
        const cleaned = String(raw || '').replace(',', '.').trim();
        if (!cleaned) return fallback;
        const n = Number(cleaned);
        return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
      };
      const parseOptNum = (raw: string) => {
        const cleaned = String(raw || '').replace(',', '.').trim();
        if (!cleaned) return undefined;
        const n = Number(cleaned);
        return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
      };

      const grossVal = parseNum(recForm.grossAmount, 0);
      const netVal = recForm.netAmount.trim() !== '' ? parseNum(recForm.netAmount, grossVal) : grossVal;
      const feeVal = parseOptNum(recForm.feeOrCommission);
      const litersVal = parseOptNum(recForm.fuelLiters);
      const kwhVal = parseOptNum(recForm.electricKwh);
      const cleanPlate = (v?.plate || recForm.vehiclePlate.trim().toUpperCase()) || undefined;
      const cleanDate = (recForm.recordDate || new Date().toISOString().slice(0, 10)).slice(0, 10);

      if (creatingRecord) {
        const manualId = `MANUAL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const res = await importIntegrationBatch({
          platform: recForm.platform,
          sourceType: 'csv',
          fileName: 'Inclusão manual',
          rows: [
            {
              externalId: manualId,
              recordDate: cleanDate,
              periodStart: cleanDate,
              periodEnd: cleanDate,
              matchedVehicleId: v?.id,
              vehiclePlate: cleanPlate,
              matchedDriverId: d?.id,
              driverName: d?.name,
              matchedContractId: ct?.id,
              matchedContractNumber: ct?.contractNumber,
              clientId: ct?.clientId || d?.id,
              clientName: ct?.clientName || d?.name,
              cardOrIdentifier: recForm.cardOrIdentifier.trim() || undefined,
              stationOrLocation: recForm.stationOrLocation.trim() || undefined,
              grossAmount: grossVal,
              netAmount: netVal,
              feeOrCommission: feeVal,
              fuelLiters: litersVal,
              electricKwh: kwhVal,
              matchStatus: recForm.matchStatus,
              attributionStatus: d ? 'attributed' : 'unattributed',
              attributionReason: d
                ? `Incluído manualmente por ${userProfile?.displayName || 'Equipa SAF'}`
                : 'Incluído manualmente (sem motorista)',
              costBearer: recForm.costBearer,
              notes: recForm.notes.trim() || 'Incluído manualmente',
            },
          ],
          notes: 'Registo incluído manualmente',
        });
        setCreatingRecord(false);
        setFeedback({
          type: 'ok',
          text:
            res.importedCount > 0
              ? `Registo de ${PLATFORM_META[recForm.platform].short} incluído com sucesso.`
              : 'Registo já existente (duplicado ignorado).',
        });
      } else if (editingRecord) {
        await updateIntegrationRecord(editingRecord.id, {
          recordDate: cleanDate,
          matchedVehicleId: v?.id,
          vehiclePlate: cleanPlate,
          matchedDriverId: d?.id,
          driverName: d?.name || editingRecord.driverName,
          matchedContractId: ct?.id,
          matchedContractNumber: ct?.contractNumber,
          clientId: ct?.clientId || d?.id,
          clientName: ct?.clientName || d?.name,
          cardOrIdentifier: recForm.cardOrIdentifier.trim() || undefined,
          stationOrLocation: recForm.stationOrLocation.trim() || undefined,
          grossAmount: grossVal,
          netAmount: netVal,
          feeOrCommission: feeVal,
          fuelLiters: litersVal,
          electricKwh: kwhVal,
          matchStatus: recForm.matchStatus,
          attributionStatus: d ? 'attributed' : 'unattributed',
          attributionReason: d
            ? `Editado manualmente por ${userProfile?.displayName || 'Equipa SAF'}`
            : 'Por atribuir (sem motorista selecionado)',
          costBearer: recForm.costBearer,
          divergenceReason:
            recForm.matchStatus === 'approved' || recForm.matchStatus === 'matched' ? '' : editingRecord.divergenceReason,
          approvedBy: recForm.matchStatus === 'approved' ? userProfile?.displayName || 'Aprovado' : editingRecord.approvedBy,
          approvedAt: recForm.matchStatus === 'approved' ? new Date().toISOString() : editingRecord.approvedAt,
          notes: recForm.notes.trim() || undefined,
        });
        setEditingRecord(null);
        setFeedback({ type: 'ok', text: 'Registo de integração atualizado com sucesso.' });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Erro ao guardar registo.') });
    } finally {
      setSavingRec(false);
    }
  };

  const handlePostToErp = async (
    rec: IntegrationRecord,
    mode: 'finance' | 'tvde' | 'bill_client' | 'update_km'
  ) => {
    setFeedback(null);
    const res = await postIntegrationRecordToErp(rec, mode);
    setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
  };

  // ==================== KPIs ====================
  const kpis = useMemo(() => {
    const connectedApis = serverPlatforms.filter((p) => p.configured).length;
    const unmatched = integrationRecords.filter((r) => r.matchStatus === 'unmatched').length;
    const divergences = integrationRecords.filter((r) => r.matchStatus === 'divergence').length;
    const tvdeTotal = integrationRecords
      .filter((r) => r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats')
      .reduce((acc, r) => acc + (Number(r.netAmount) || 0), 0);
    const fleetCostsTotal = integrationRecords
      .filter((r) => r.platform === 'prio' || r.platform === 'prio_electric' || r.platform === 'galp' || r.platform === 'via_verde')
      .reduce((acc, r) => acc + Math.abs(Number(r.netAmount || r.grossAmount) || 0), 0);
    return {
      connectedApis,
      totalRecords: integrationRecords.length,
      unmatched,
      divergences,
      tvdeTotal: Math.round(tvdeTotal * 100) / 100,
      fleetCostsTotal: Math.round(fleetCostsTotal * 100) / 100,
    };
  }, [serverPlatforms, integrationRecords]);

  // ==================== TABLE COLUMNS ====================
  const recordColumns: ColumnDef<IntegrationRecord>[] = [
    {
      key: 'recordDate',
      label: 'Data / Plataforma',
      exportValue: (r) => `${r.recordDate} ${PLATFORM_META[r.platform]?.short || r.platform}`,
      render: (r) => (
        <div>
          <p className="text-xs font-semibold text-zinc-950 dark:text-white">
            {PLATFORM_META[r.platform]?.short || r.platform}
          </p>
          <p className="font-mono text-[11px] text-zinc-500">
            {r.recordDate} · {r.sourceType.toUpperCase()}
          </p>
        </div>
      ),
    },
    {
      key: 'vehiclePlate',
      label: 'Viatura / Motorista / Contrato',
      exportValue: (r) => `${r.vehiclePlate || ''} ${r.driverName || ''} ${r.matchedContractNumber || ''}`,
      render: (r) => (
        <div>
          {r.vehiclePlate && (
            <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">
              {r.vehiclePlate}
            </span>
          )}
          {r.driverName && <p className="text-xs text-zinc-800 dark:text-zinc-200">{r.driverName}</p>}
          {r.matchedContractNumber && (
            <p className="font-mono text-[10px] text-zinc-500">
              Contrato {r.matchedContractNumber} {r.clientName ? `(${r.clientName})` : ''}
            </p>
          )}
          {!r.vehiclePlate && !r.driverName && <span className="text-xs text-zinc-400">Não associado</span>}
        </div>
      ),
    },
    {
      key: 'details',
      label: 'Detalhes Operacionais',
      exportValue: (r) => `${r.stationOrLocation || ''} ${r.cardOrIdentifier || ''} ${r.odometerKm || ''}`,
      render: (r) => (
        <div className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5 max-w-xs">
          {r.stationOrLocation && <p className="truncate">{r.stationOrLocation}</p>}
          {r.tripsCount ? <p className="font-mono">{r.tripsCount} viagens · Gorj. {formatCurrency(r.tips || 0, language, cur)}</p> : null}
          {r.fuelLiters ? <p className="font-mono">{formatNumber(r.fuelLiters, language)} L combustível</p> : null}
          {r.electricKwh ? <p className="font-mono">{formatNumber(r.electricKwh, language)} kWh elétrico</p> : null}
          {r.odometerKm ? <p className="font-mono">Odómetro: {formatNumber(r.odometerKm, language)} km</p> : null}
          {r.cardOrIdentifier && <p className="font-mono text-[10px]">ID: {r.cardOrIdentifier}</p>}
          {r.movementAlert && <p className="text-amber-600 dark:text-amber-400">{r.movementAlert}</p>}
        </div>
      ),
    },
    {
      key: 'netAmount',
      label: 'Bruto / Líquido',
      align: 'right',
      sortValue: (r) => r.netAmount,
      exportValue: (r) => r.netAmount,
      render: (r) => (
        <div className="text-right font-mono text-xs">
          <p className="font-semibold text-zinc-950 dark:text-white">
            {formatCurrency(r.netAmount || r.grossAmount, language, cur)}
          </p>
          {r.grossAmount !== r.netAmount && (
            <p className="text-[10px] text-zinc-500">
              Bruto {formatCurrency(r.grossAmount, language, cur)}
              {r.feeOrCommission ? ` · Taxa ${formatCurrency(r.feeOrCommission, language, cur)}` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'matchStatus',
      label: 'Reconciliação',
      exportValue: (r) => MATCH_STATUS_LABELS[r.matchStatus] || r.matchStatus,
      render: (r) => (
        <div className="space-y-0.5">
          <span
            className={`text-xs font-semibold ${
              r.matchStatus === 'approved' || r.matchStatus === 'billed'
                ? 'text-emerald-600 dark:text-emerald-400'
                : r.matchStatus === 'matched'
                  ? 'text-[#9A7732] dark:text-[#D4AF37]'
                  : r.matchStatus === 'divergence'
                    ? 'text-amber-600 dark:text-amber-400'
                    : r.matchStatus === 'unmatched'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-zinc-500'
            }`}
          >
            {MATCH_STATUS_LABELS[r.matchStatus] || r.matchStatus}
          </span>
          {r.attributionStatus === 'unattributed' && (
            <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
              Por atribuir
            </p>
          )}
          {r.costBearer && (
            <p className="text-[10px] text-zinc-500">
              Custo: {r.costBearer === 'saf' ? 'SAF' : 'Motorista'}
            </p>
          )}
          {r.divergenceReason && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 max-w-[200px] truncate" title={r.divergenceReason}>
              {r.divergenceReason}
            </p>
          )}
        </div>
      ),
    },
  ];

  const logColumns: ColumnDef<IntegrationSyncLog>[] = [
    {
      key: 'startedAt',
      label: 'Data / Hora',
      exportValue: (l) => l.startedAt,
      render: (l) => <span className="font-mono text-xs">{l.startedAt.replace('T', ' ').slice(0, 16)}</span>,
    },
    {
      key: 'platform',
      label: 'Plataforma / Origem',
      exportValue: (l) => `${PLATFORM_META[l.platform]?.short || l.platform} ${l.sourceType}`,
      render: (l) => (
        <div>
          <p className="text-xs font-semibold text-zinc-950 dark:text-white">
            {PLATFORM_META[l.platform]?.short || l.platform}
          </p>
          <p className="font-mono text-[10px] text-zinc-500">
            {l.sourceType.toUpperCase()} {l.fileName ? `· ${l.fileName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'importedCount',
      label: 'Importados / Total',
      align: 'right',
      sortValue: (l) => l.importedCount,
      exportValue: (l) => l.importedCount,
      render: (l) => (
        <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {l.importedCount} / {l.totalRows}
        </span>
      ),
    },
    {
      key: 'duplicateCount',
      label: 'Duplicados',
      align: 'right',
      sortValue: (l) => l.duplicateCount,
      exportValue: (l) => l.duplicateCount,
      render: (l) => <span className="font-mono text-xs">{l.duplicateCount}</span>,
    },
    {
      key: 'unmatchedCount',
      label: 'Sem Corresp. / Diverg.',
      align: 'right',
      sortValue: (l) => l.unmatchedCount + l.divergenceCount,
      exportValue: (l) => `${l.unmatchedCount} / ${l.divergenceCount}`,
      render: (l) => (
        <span className="font-mono text-xs text-amber-600 dark:text-amber-400">
          {l.unmatchedCount} / {l.divergenceCount}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Estado / Utilizador',
      exportValue: (l) => `${l.status} ${l.actorName}`,
      render: (l) => (
        <div>
          <span
            className={`text-xs font-semibold ${
              l.status === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : l.status === 'partial'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-red-600 dark:text-red-400'
            }`}
          >
            {l.status === 'success' ? 'Concluído' : l.status === 'partial' ? 'Parcial' : l.status === 'pending_config' ? 'Pendente Config.' : 'Erro'}
          </span>
          <p className="text-[10px] text-zinc-500">{l.actorName}</p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
            {t.navIntegrations} · {activeCompany.tradeName}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ponto único para Uber, Bolt, PRIO Frota, PRIO Electric, Galp, Via Verde, Cartrack, Drive360 e Consulta de Matrícula — segredos no servidor, importação CSV/Excel/PDF ativa e reconciliação anti-duplicados por empresa.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {allowImport && (
            <button
              type="button"
              onClick={() => setActiveTab('onboarding')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 whitespace-nowrap cursor-pointer"
            >
              <Car className="w-3.5 h-3.5" />
              <span>Análise & Cadastro Uber / Bolt / PRIO</span>
            </button>
          )}
          {allowImport && (
            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Importar Extrato CSV / Excel / PDF</span>
            </button>
          )}
          {allowDelete && groupDuplicateInfo.duplicateIds.length > 0 && (
            <button
              type="button"
              disabled={cleaningDuplicates}
              onClick={handleCleanupDuplicates}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${cleaningDuplicates ? 'animate-spin' : ''}`} />
              <span>
                {cleaningDuplicates
                  ? 'A limpar duplicados...'
                  : `Limpar Duplicados (${groupDuplicateInfo.duplicateIds.length})`}
              </span>
            </button>
          )}
          {canConfigureKeys && (
            <button
              type="button"
              onClick={() => {
                setResetClearCredentials(true);
                setResetClearConfigs(true);
                setResetClearRecords(true);
                setResetClearSyncLogs(true);
                setResetClearFleetCards(true);
                setResetModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Zerar Integrações</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              : feedback.type === 'warn'
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[11px] underline cursor-pointer shrink-0">
            Fechar
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>APIs Oficiais Configuradas</span>
            <Plug className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {kpis.connectedApis} / {ALL_PLATFORMS.length}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">Importação oficial CSV/Excel/PDF 100% ativa</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Registos Sincronizados</span>
            <FileSpreadsheet className="w-4 h-4 text-zinc-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {kpis.totalRecords}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">{integrationSyncLogs.length} lote(s) no histórico</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Receitas TVDE / Custos Frota</span>
            <Receipt className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-zinc-950 dark:text-white tabular-nums">
            {formatCurrency(kpis.tvdeTotal, language, cur)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Combust./Energia/Portagens: <span className="font-mono">{formatCurrency(kpis.fleetCostsTotal, language, cur)}</span>
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Pendentes de Reconciliação</span>
            <AlertTriangle className={`w-4 h-4 ${kpis.unmatched + kpis.divergences > 0 ? 'text-amber-500' : 'text-emerald-500'}`} />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 dark:text-white tabular-nums">
            {kpis.unmatched + kpis.divergences}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {kpis.unmatched} sem corresp. · {kpis.divergences} por atribuir / diverg.
          </p>
        </div>
      </div>

      {/* Auto-Detected Vehicles from Via Verde & Cartrack Banner */}
      {allowVehicleCreate &&
        (detectedFleetVehicles.missingVehicles.length > 0 ||
          detectedFleetVehicles.unlinkedTags.length > 0 ||
          serverPlatforms.some((p) => (p.id === 'cartrack' || p.id === 'via_verde') && p.configured)) && (
          <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <Car className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-zinc-950 dark:text-white">
                  Cadastro Automático de Viaturas — Via Verde &amp; Cartrack
                </p>
                <p className="text-zinc-600 dark:text-zinc-300 mt-0.5">
                  {detectedFleetVehicles.missingVehicles.length > 0 ? (
                    <>
                      Detetadas{' '}
                      <strong className="text-amber-700 dark:text-amber-300">
                        {detectedFleetVehicles.missingVehicles.length} matrícula(s)
                      </strong>{' '}
                      em registos da Via Verde / Cartrack ainda não cadastradas em{' '}
                      <strong>Frota &amp; Viaturas</strong>
                      {detectedFleetVehicles.unlinkedTags.length > 0
                        ? ` e ${detectedFleetVehicles.unlinkedTags.length} tag(s) Via Verde por vincular`
                        : ''}
                      .
                    </>
                  ) : detectedFleetVehicles.unlinkedTags.length > 0 ? (
                    <>
                      Existem{' '}
                      <strong className="text-amber-700 dark:text-amber-300">
                        {detectedFleetVehicles.unlinkedTags.length} identificador(es) Via Verde
                      </strong>{' '}
                      prontos a vincular automaticamente às viaturas existentes.
                    </>
                  ) : (
                    <>
                      Ao sincronizar a API da Cartrack ou importar extratos da Via Verde / Cartrack, todas as viaturas novas são cadastradas automaticamente com GPS, odómetro e identificador Via Verde.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {serverPlatforms.some((p) => p.id === 'cartrack' && p.configured) && (
                <button
                  type="button"
                  onClick={() => handleApiSync('cartrack')}
                  disabled={busyPlatform === 'sync_cartrack'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-600/40 bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyPlatform === 'sync_cartrack' ? 'animate-spin' : ''}`} />
                  {busyPlatform === 'sync_cartrack' ? 'A puxar Cartrack...' : 'Puxar & Cadastrar Cartrack'}
                </button>
              )}
              {(detectedFleetVehicles.missingVehicles.length > 0 ||
                detectedFleetVehicles.unlinkedTags.length > 0) && (
                <button
                  type="button"
                  onClick={openFleetSyncModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cadastrar Viaturas Detetadas ({detectedFleetVehicles.missingVehicles.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setImportPlatform('via_verde');
                  setActiveTab('import');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                Importar Via Verde
              </button>
            </div>
          </div>
        )}

      {/* Sub-navigation Tabs */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'sialov_tvde' as const, label: 'Importar & API (TVDE)' },
          { id: 'connectors' as const, label: `Conectores API (${ALL_PLATFORMS.length})` },
          { id: 'import' as const, label: 'Importação Avançada (Colunas)' },
          { id: 'onboarding' as const, label: 'Análise & Cadastro' },
          { id: 'reconcile' as const, label: `Reconciliação (${integrationRecords.length})` },
          { id: 'cards' as const, label: `Cartões PRIO & VV (${visibleFleetCards.length})` },
          { id: 'logs' as const, label: `Histórico (${integrationSyncLogs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#C6A15B] text-zinc-950 dark:text-[#D4AF37]'
                : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ==================== TAB 0: SIALOV 3-STEP TVDE IMPORT & OFFICIAL API ==================== */}
      {activeTab === 'sialov_tvde' && (
        <SialovIntegrationPanel
          initialPeriodEnd={importPeriodEnd}
          autoRegisterFleetVehiclesFromRows={autoRegisterFleetVehiclesFromRows}
          onOpenAdvanced={() => setActiveTab('import')}
          onOpenTvdeWeek={
            onNavigateModule
              ? (start, end) =>
                  onNavigateModule('tvde', {
                    periodStart: start,
                    periodEnd: end,
                  })
              : undefined
          }
        />
      )}

      {/* ==================== TAB 1B: REAL CSV ANALYSIS & AUTO-REGISTRATION ==================== */}
      {activeTab === 'onboarding' && (
        <RealCsvOnboardingPanel onImportDone={() => setActiveTab('reconcile')} />
      )}

      {/* ==================== TAB 1: OFFICIAL CONNECTORS (ORGANIZED BY OPERATIONAL CATEGORY) ==================== */}
      {activeTab === 'connectors' && (
        <div className="space-y-5">
          <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#C6A15B] shrink-0 mt-0.5" />
            <div>
              <strong className="text-zinc-950 dark:text-white">Ponto Único de Integrações &amp; Cofre de Credenciais:</strong>{' '}
              Todas as plataformas TVDE, Combustível, Carregamento Elétrico, Portagens e Frota estão centralizadas aqui. Guarde chaves de API, utilizador e senha no cofre encriptado do servidor ou carregue ficheiros CSV / Excel / PDF com escolha individual ou total.
            </div>
          </div>

          {/* Operational Category Filter Strip */}
          {(() => {
            const CONNECTOR_GROUPS: Array<{
              id: 'ganhos' | 'combustivel' | 'eletrico' | 'portagens' | 'telemetria';
              title: string;
              subtitle: string;
              platforms: IntegrationPlatform[];
            }> = [
              {
                id: 'ganhos',
                title: 'Plataformas de Ganhos',
                subtitle: 'Uber Fleet, Bolt Frotas e Uber Eats — receitas semanais e identificação de motoristas',
                platforms: ['uber', 'bolt', 'uber_eats'],
              },
              {
                id: 'combustivel',
                title: 'Combustível',
                subtitle: 'PRIO Frota e Galp Frota — abastecimentos, litros e cartões por matrícula',
                platforms: ['prio', 'galp'],
              },
              {
                id: 'eletrico',
                title: 'Carregamento Elétrico',
                subtitle: 'PRIO Electric / Miio — sessões de carregamento, kWh e cartões elétricos',
                platforms: ['prio_electric'],
              },
              {
                id: 'portagens',
                title: 'Portagens',
                subtitle: 'Via Verde Empresas — passagens automáticas imputadas a motorista ou contrato',
                platforms: ['via_verde'],
              },
              {
                id: 'telemetria',
                title: 'Telemetria, Oficina & Frota',
                subtitle: 'Cartrack GPS, Drive360 / Brightmotive Peças e Consulta de Matrícula PT',
                platforms: ['cartrack', 'drive360', 'vehicle_lookup'],
              },
            ];

            const visibleGroups =
              connectorCategoryFilter === 'all'
                ? CONNECTOR_GROUPS
                : CONNECTOR_GROUPS.filter((g) => g.id === connectorCategoryFilter);

            return (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConnectorCategoryFilter('all')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      connectorCategoryFilter === 'all'
                        ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                        : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    Todas ({ALL_PLATFORMS.length})
                  </button>
                  {CONNECTOR_GROUPS.map((grp) => (
                    <button
                      key={grp.id}
                      type="button"
                      onClick={() => setConnectorCategoryFilter(grp.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        connectorCategoryFilter === grp.id
                          ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                          : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                      }`}
                    >
                      {grp.title} ({grp.platforms.length})
                    </button>
                  ))}
                </div>

                <div className="space-y-6">
                  {visibleGroups.map((grp) => (
                    <section key={grp.id} className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-2">
                        <h2 className="text-sm font-bold text-zinc-950 dark:text-white tracking-tight">
                          {grp.title}
                        </h2>
                        <p className="text-[11px] text-zinc-500">{grp.subtitle}</p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {grp.platforms.map((platform) => {
                          const meta = PLATFORM_META[platform];
                          const Icon = meta.icon;
                          const srv = serverPlatforms.find((p) => p.id === platform);
                          const cfg = getConfigFor(platform);
                          const configured = Boolean(srv?.configured);
                          const count = integrationRecords.filter((r) => r.platform === platform).length;

                          return (
                            <div
                              key={platform}
                              className={`p-4 rounded-xl bg-white dark:bg-zinc-950 border flex flex-col justify-between gap-4 ${
                                highlightedPlatform === platform
                                  ? 'border-[#C6A15B] ring-1 ring-[#C6A15B]/40'
                                  : 'border-zinc-200 dark:border-zinc-800'
                              }`}
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center">
                                      <Icon className="w-4 h-4 text-[#C6A15B]" />
                                    </div>
                                    <div>
                                      <h3 className="text-sm font-bold text-zinc-950 dark:text-white">{meta.label}</h3>
                                      <p className="text-[11px] text-zinc-500">
                                        {meta.category} · Destino:{' '}
                                        <span className="text-zinc-700 dark:text-zinc-300 font-medium">{meta.targetModule}</span>
                                      </p>
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                                      configured
                                        ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30'
                                        : 'border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30'
                                    }`}
                                  >
                                    {configured ? 'API Ativa' : srv?.statusLabel || 'A aguardar acesso técnico'}
                                  </span>
                                </div>

                                {srv?.capabilities && (
                                  <ul className="text-[11px] text-zinc-600 dark:text-zinc-400 space-y-0.5 pl-1">
                                    {srv.capabilities.map((cap) => (
                                      <li key={cap}>· {cap}</li>
                                    ))}
                                  </ul>
                                )}

                                {srv?.source === 'vault' && srv.vault && (
                                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-between gap-2 text-[10px]">
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                                      <Lock className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        Salvo permanente ·{' '}
                                        {srv.vault.maskedApiKey ||
                                          (srv.vault.hasPassword
                                            ? `${srv.vault.username || 'Utilizador'} (${srv.vault.maskedPassword || 'Senha salva'})`
                                            : srv.vault.hasClientSecret
                                              ? `${srv.vault.clientId ? `${srv.vault.clientId.slice(0, 10)}… · ` : ''}Secret ${srv.vault.maskedClientSecret || 'salvo'}`
                                              : srv.vault.clientId || srv.vault.username || 'Guardado')}
                                      </span>
                                    </span>
                                    {srv.vault.updatedAt && (
                                      <span className="font-mono text-emerald-600/80 dark:text-emerald-400/70 shrink-0">
                                        {srv.vault.updatedAt.slice(0, 10)}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {srv?.source !== 'vault' && srv?.requiredEnv && (
                                  <p className="font-mono text-[10px] text-zinc-400 break-all">
                                    Servidor: {srv.requiredEnv.join(' + ')}
                                  </p>
                                )}

                                {allowEdit && (
                                  <div className="pt-2 border-t border-zinc-100 dark:border-zinc-900 grid grid-cols-2 gap-2 text-[11px]">
                                    <div>
                                      <label className="block text-zinc-500 mb-0.5">Sincronização</label>
                                      <select
                                        value={cfg?.syncMode || 'manual'}
                                        onChange={(e) =>
                                          saveIntegrationConfig(platform, {
                                            syncMode: e.target.value as 'manual' | 'automatic',
                                          })
                                        }
                                        className="w-full px-2 py-1 text-xs rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                                      >
                                        <option value="manual">Manual</option>
                                        <option value="automatic">Automática</option>
                                      </select>
                                    </div>
                                    <div>
                                      <label className="block text-zinc-500 mb-0.5">Intervalo (h)</label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={168}
                                        value={cfg?.autoSyncIntervalHours ?? 24}
                                        onChange={(e) =>
                                          saveIntegrationConfig(platform, {
                                            autoSyncIntervalHours: Number(e.target.value) || 24,
                                          })
                                        }
                                        className="w-full px-2 py-1 text-xs font-mono rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="text-[11px] text-zinc-500 flex items-center justify-between pt-1">
                                  <span>
                                    Registos:{' '}
                                    <strong className="font-mono text-zinc-900 dark:text-zinc-200">{count}</strong>
                                  </span>
                                  {cfg?.lastSyncAt ? (
                                    <span className="font-mono text-[10px]">Últ. sync: {cfg.lastSyncAt.slice(0, 10)}</span>
                                  ) : (
                                    <span className="text-[10px]">Sem sync ainda</span>
                                  )}
                                </div>

                                {cfg?.lastTestMessage && (
                                  <p
                                    className={`text-[10px] ${
                                      cfg.lastTestOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                                    }`}
                                  >
                                    {cfg.lastTestMessage}
                                  </p>
                                )}
                              </div>

                              {/* Connector Action Buttons */}
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-900">
                                <a
                                  href={meta.portalUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B]"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Portal</span>
                                </a>
                                {allowImport && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setImportPlatform(platform);
                                      resetImporter();
                                      setActiveTab('import');
                                    }}
                                    className="flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                                  >
                                    Importar ficheiro
                                  </button>
                                )}
                                {(allowImport || allowEdit) && (
                                  <button
                                    type="button"
                                    onClick={() => openCreateRecordModal(platform)}
                                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] hover:text-[#9A7732] dark:hover:text-[#D4AF37] cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Incluir registo manual</span>
                                  </button>
                                )}
                                {canConfigureKeys && (
                                  <button
                                    type="button"
                                    onClick={() => setCredModalPlatform(platform)}
                                    className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                                      srv?.source === 'vault' || configured
                                        ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300 hover:border-emerald-500'
                                        : 'border-[#C6A15B]/70 bg-[#C6A15B]/10 text-zinc-900 dark:text-[#D4AF37] hover:bg-[#C6A15B]/20'
                                    }`}
                                  >
                                    <KeyRound className="w-3.5 h-3.5" />
                                    <span>
                                      {srv?.source === 'vault' || configured
                                        ? 'Editar / Cancelar Chaves API'
                                        : 'Incluir Chaves & Senha API'}
                                    </span>
                                  </button>
                                )}
                                {configured && (
                                  <button
                                    type="button"
                                    onClick={() => handleApiSync(platform)}
                                    disabled={busyPlatform !== null || !allowImport}
                                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
                                  >
                                    <RefreshCw className={`w-3 h-3 ${busyPlatform === `sync_${platform}` ? 'animate-spin' : ''}`} />
                                    <span>Sincronizar agora (API)</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleTestConnection(platform)}
                                  disabled={busyPlatform !== null}
                                  className="w-full px-2.5 py-1 text-[11px] font-medium rounded-lg bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white disabled:opacity-40 cursor-pointer"
                                >
                                  {busyPlatform === `test_${platform}` ? 'A verificar acesso...' : 'Verificar estado técnico no servidor'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* ==================== TAB 2: SMART WEEKLY FILE IMPORTER ==================== */}
      {activeTab === 'import' && (
        <SmartImportWorkspace
          initialPlatform={importPlatform}
          initialPeriodStart={importPeriodStart}
          initialPeriodEnd={importPeriodEnd}
          companyName={activeCompany?.tradeName || activeCompany?.companyName || 'SAF Rent a Car'}
          currency={cur}
          language={language}
          allowImport={allowImport}
          allowVehicleCreate={allowVehicleCreate}
          allowDelete={allowDelete}
          integrationRecords={integrationRecords}
          groupIntegrationRecords={groupIntegrationRecords}
          vehicles={vehicles}
          groupVehicles={groupVehicles}
          clients={clients}
          groupClients={groupClients}
          contracts={contracts}
          groupContracts={groupContracts}
          getSavedMapping={(plat) => getConfigFor(plat)?.savedColumnMappings}
          savePlatformMapping={async (plat, mapping) => {
            await saveIntegrationConfig(plat, { savedColumnMappings: mapping });
          }}
          getIdToken={getIdToken}
          autoRegisterFleetVehiclesFromRows={autoRegisterFleetVehiclesFromRows}
          importIntegrationBatch={importIntegrationBatch}
          onCleanupDuplicates={handleCleanupDuplicates}
          cleaningDuplicates={cleaningDuplicates}
          groupDuplicateCount={groupDuplicateInfo.duplicateIds.length}
          onOpenReconcile={(plat) => {
            if (plat) setPlatformFilter(plat);
            setActiveTab('reconcile');
          }}
          onOpenTvdeWeek={
            onNavigateModule
              ? (start, end) =>
                  onNavigateModule('tvde', {
                    periodStart: start,
                    periodEnd: end,
                  })
              : undefined
          }
          onBanner={setFeedback}
        />
      )}

      {/* ==================== TAB 3: RECONCILIATION & ERP ACTIONS ==================== */}
      {activeTab === 'reconcile' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlatformFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  platformFilter === 'all'
                    ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                    : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Todas ({integrationRecords.length})
              </button>
              {ALL_PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatformFilter(p)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    platformFilter === p
                      ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                      : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {PLATFORM_META[p].short}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(allowImport || allowEdit) && (
                <button
                  type="button"
                  onClick={() => openCreateRecordModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Incluir Registo</span>
                </button>
              )}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">Todos os Estados</option>
                <option value="unattributed">Por atribuir (revisão pendente)</option>
                <option value="matched">Correspondidos</option>
                <option value="unmatched">Sem Correspondência</option>
                <option value="divergence">Divergências</option>
                <option value="approved">Aprovados / Lançados</option>
                <option value="billed">Cobrados ao Cliente</option>
                <option value="ignored">Cancelados / Ignorados</option>
              </select>
            </div>
          </div>

          <DataTable
            tableId="integrations_records"
            title="Registos Importados & Reconciliação Operacional"
            data={filteredRecords}
            columns={recordColumns}
            searchKeys={(r) =>
              `${r.platform} ${r.vehiclePlate || ''} ${r.driverName || ''} ${r.matchedContractNumber || ''} ${r.stationOrLocation || ''} ${r.cardOrIdentifier || ''} ${r.externalId || ''}`
            }
            highlightId={highlightId}
            rowActions={
              allowEdit || allowApprove || allowDelete
                ? (r) => {
                    const meta = PLATFORM_META[r.platform];
                    return (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSideBySideRecord(r)}
                          title="Ver documento original e movimentos associados lado a lado"
                          className="p-1.5 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {allowEdit && (
                          <button
                            type="button"
                            onClick={() => openAssociateModal(r)}
                            title="Editar / Associar Registo"
                            className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {allowEdit && (
                          <button
                            type="button"
                            onClick={() => handleCancelOrRestoreRecord(r)}
                            title={
                              r.matchStatus === 'ignored'
                                ? 'Reativar registo cancelado'
                                : 'Cancelar / Anular registo (ignorar nos fechos)'
                            }
                            className={`p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer ${
                              r.matchStatus === 'ignored'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {r.matchStatus === 'ignored' ? (
                              <RefreshCw className="w-3.5 h-3.5" />
                            ) : (
                              <Ban className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {allowApprove && meta.isTvde && !r.linkedTvdeId && (
                          <button
                            type="button"
                            onClick={() => handlePostToErp(r, 'tvde')}
                            title="Lançar no módulo TVDE"
                            className="p-1.5 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {allowApprove && !meta.isTelemetry && !r.linkedTransactionId && (
                          <button
                            type="button"
                            onClick={() => handlePostToErp(r, 'finance')}
                            title="Lançar em Finanças (Receita/Despesa)"
                            className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {allowApprove && (meta.isTolls || meta.isFuel) && !r.billedToClientTxId && (
                          <button
                            type="button"
                            onClick={() => handlePostToErp(r, 'bill_client')}
                            title="Cobrar ao Cliente / Motorista em Contas a Receber"
                            className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {allowApprove && meta.isTelemetry && r.odometerKm && (
                          <button
                            type="button"
                            onClick={() => handlePostToErp(r, 'update_km')}
                            title="Atualizar Odómetro da Viatura"
                            className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                          >
                            <Car className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {allowDelete && (
                          <button
                            type="button"
                            onClick={() => deleteIntegrationRecord(r.id)}
                            title="Eliminar registo"
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  }
                : undefined
            }
          />
        </div>
      )}

      {/* ==================== TAB 4: PRIO CARDS & VIA VERDE IDENTIFIERS ==================== */}
      {activeTab === 'cards' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-start gap-2.5">
              <CreditCard className="w-4 h-4 text-[#C6A15B] mt-0.5 shrink-0" />
              <div>
                <h2 className="text-sm font-bold text-zinc-950 dark:text-white">
                  Histórico de Cartões PRIO &amp; Identificadores Via Verde
                </h2>
                <p className="text-xs text-zinc-500">
                  Registe quem utilizou cada cartão combustível, cartão elétrico ou identificador Via Verde. Motoristas de todas as empresas do grupo ({visibleCompanies.length}) podem ser vinculados a qualquer cartão frota.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {visibleCompanies.length > 1 && (
                <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCardScope('group')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      cardScope === 'group'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    Todas as empresas ({groupFleetCardAssignments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardScope('active')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      cardScope === 'active'
                        ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                    }`}
                  >
                    Só empresa ativa ({fleetCardAssignments.length})
                  </button>
                </div>
              )}
              {allowEdit && (
                <button
                  type="button"
                  onClick={() => openCardModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Associar Cartão / Identificador</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2.5">Fornecedor</th>
                  <th className="px-3 py-2.5">Cartão / Identificador</th>
                  <th className="px-3 py-2.5">Motorista &amp; Contrato</th>
                  <th className="px-3 py-2.5">Matrícula (Via Verde)</th>
                  <th className="px-3 py-2.5">Início</th>
                  <th className="px-3 py-2.5">Fim</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-3 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {visibleFleetCards.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                      Sem cartões PRIO/Galp ou identificadores Via Verde registados. Cartões de combustão/elétricos são anexados ao contrato no motorista; a Via Verde é vinculada à matrícula.
                    </td>
                  </tr>
                ) : (
                  visibleFleetCards.map((card) => {
                    const cardCompanyLabel = getCompanyLabel(card.companyId);
                    const matchedDriverObj = card.driverId
                      ? groupClients.find((c) => c.id === card.driverId)
                      : undefined;
                    const driverCompanyId = matchedDriverObj?.companyId;
                    const isCrossCompanyDriver =
                      Boolean(driverCompanyId && card.companyId && driverCompanyId !== card.companyId);
                    return (
                      <tr key={card.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-zinc-950 dark:text-white">
                            {card.provider === 'prio'
                              ? 'PRIO Frota'
                              : card.provider === 'galp'
                                ? 'Galp Frota'
                                : card.provider === 'prio_electric'
                                  ? 'PRIO Electric'
                                  : 'Via Verde'}
                          </div>
                          {visibleCompanies.length > 1 && (
                            <div className="text-[10px] text-zinc-500 truncate max-w-[170px]" title={cardCompanyLabel}>
                              {cardCompanyLabel}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[#9A7732] dark:text-[#D4AF37] font-semibold">
                          {card.cardOrIdentifier}
                        </td>
                        <td className="px-3 py-2.5">
                          {card.driverName ? (
                            <div>
                              <span className="font-semibold text-zinc-900 dark:text-white">{card.driverName}</span>
                              {card.contractNumber && (
                                <span className="ml-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                                  {card.contractNumber}
                                </span>
                              )}
                              {isCrossCompanyDriver && driverCompanyId && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                                  Motorista de: {getCompanyLabel(driverCompanyId)}
                                </div>
                              )}
                            </div>
                          ) : card.provider === 'via_verde' ? (
                            <span className="text-zinc-500">Por turno da matrícula</span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400">Anexar no contrato/motorista</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {card.provider === 'via_verde' ? card.vehiclePlate || '—' : '— (no motorista)'}
                        </td>
                        <td className="px-3 py-2.5 font-mono">{card.startDateTime.replace('T', ' ').slice(0, 16)}</td>
                        <td className="px-3 py-2.5 font-mono">
                          {card.endDateTime ? card.endDateTime.replace('T', ' ').slice(0, 16) : 'Em vigor'}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={card.active ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-zinc-500'}>
                            {card.active ? 'Ativo' : 'Encerrado'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {allowEdit && (
                              <button
                                type="button"
                                onClick={() => openCardModal(card)}
                                className="px-2 py-1 text-[11px] rounded border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer"
                              >
                                Editar
                              </button>
                            )}
                            {allowDelete && (
                              <button
                                type="button"
                                onClick={() => deleteFleetCardAssignment(card.id)}
                                className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: SYNC HISTORY & ERROR LOGS ==================== */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <DataTable
            tableId="integrations_sync_logs"
            title="Histórico de Sincronizações, Importações & Registo de Erros"
            data={integrationSyncLogs}
            columns={logColumns}
            searchKeys={(l) => `${l.platform} ${l.sourceType} ${l.fileName || ''} ${l.actorName} ${l.status}`}
            rowActions={
              allowDelete
                ? (l) => (
                    <button
                      type="button"
                      onClick={() => deleteIntegrationSyncLog(l.id)}
                      title="Eliminar registo de sincronização"
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )
                : undefined
            }
          />
        </div>
      )}

      {/* ==================== MODAL: INCLUIR / EDITAR REGISTO DE INTEGRAÇÃO ==================== */}
      <Modal
        open={Boolean(editingRecord) || creatingRecord}
        title={
          creatingRecord
            ? 'Incluir Novo Registo de Integração'
            : editingRecord
              ? `Editar Registo · ${PLATFORM_META[editingRecord.platform].short} (${editingRecord.recordDate})`
              : 'Editar Registo'
        }
        onClose={() => {
          setEditingRecord(null);
          setCreatingRecord(false);
        }}
        size="lg"
      >
        {(editingRecord || creatingRecord) && (
          <form onSubmit={handleSaveAssociation} className="space-y-4">
            {editingRecord?.divergenceReason && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                <strong>Motivo detetado:</strong> {editingRecord.divergenceReason}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Plataforma</label>
                <select
                  disabled={!creatingRecord}
                  value={recForm.platform}
                  onChange={(e) => setRecForm({ ...recForm, platform: e.target.value as IntegrationPlatform })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                >
                  {ALL_PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {PLATFORM_META[p].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Data do Movimento *</label>
                <input
                  required
                  type="date"
                  value={recForm.recordDate}
                  onChange={(e) => setRecForm({ ...recForm, recordDate: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Matrícula (opcional)</label>
                <input
                  value={recForm.vehiclePlate}
                  onChange={(e) => setRecForm({ ...recForm, vehiclePlate: e.target.value.toUpperCase() })}
                  placeholder="Ex.: BB-78-UT"
                  className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Valor Bruto ({cur}) *</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  value={recForm.grossAmount}
                  onChange={(e) => setRecForm({ ...recForm, grossAmount: e.target.value })}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Valor Líquido / c/ IVA ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  value={recForm.netAmount}
                  onChange={(e) => setRecForm({ ...recForm, netAmount: e.target.value })}
                  placeholder="Igual ao bruto se vazio"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Taxa / Comissão ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  value={recForm.feeOrCommission}
                  onChange={(e) => setRecForm({ ...recForm, feeOrCommission: e.target.value })}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Cartão / Identificador OBU</label>
                <input
                  value={recForm.cardOrIdentifier}
                  onChange={(e) => setRecForm({ ...recForm, cardOrIdentifier: e.target.value })}
                  placeholder="Ex.: PTPRIO6087... ou Tag Via Verde"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Posto / Portagem / Local</label>
                <input
                  value={recForm.stationOrLocation}
                  onChange={(e) => setRecForm({ ...recForm, stationOrLocation: e.target.value })}
                  placeholder="Ex.: A1 Braga Sul · Posto PRIO"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Associar Viatura</label>
                <select
                  value={recForm.matchedVehicleId}
                  onChange={(e) => {
                    const nextVid = e.target.value;
                    const veh = groupVehicles.find((item) => item.id === nextVid);
                    setRecForm({
                      ...recForm,
                      matchedVehicleId: nextVid,
                      vehiclePlate: veh?.plate || recForm.vehiclePlate,
                    });
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem viatura associada</option>
                  {groupVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model}
                      {visibleCompanies.length > 1 && v.companyId && v.companyId !== activeCompany.id
                        ? ` (${getCompanyLabel(v.companyId)})`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Associar Motorista / Cliente (Todas as Empresas)</label>
                <select
                  value={recForm.matchedDriverId}
                  onChange={(e) => setRecForm({ ...recForm, matchedDriverId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem motorista/cliente associado</option>
                  {groupedDriversByCompany.map((grp) => (
                    <optgroup key={grp.companyId} label={grp.companyLabel}>
                      {grp.drivers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.nif ? `(${c.nif})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Associar Contrato</label>
                <select
                  value={recForm.matchedContractId}
                  onChange={(e) => setRecForm({ ...recForm, matchedContractId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem contrato associado</option>
                  {groupedActiveContracts.map((grp) => (
                    <optgroup key={grp.companyId} label={grp.companyLabel}>
                      {grp.contracts.map((ct) => (
                        <option key={ct.id} value={ct.id}>
                          {ct.contractNumber} · {ct.vehiclePlate} ({ct.clientName})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Estado de Reconciliação</label>
                <select
                  value={recForm.matchStatus}
                  onChange={(e) =>
                    setRecForm({ ...recForm, matchStatus: e.target.value as IntegrationRecord['matchStatus'] })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="matched">Correspondido</option>
                  <option value="approved">Aprovado (Divergência Resolvida)</option>
                  <option value="unmatched">Sem Correspondência</option>
                  <option value="divergence">Divergência</option>
                  <option value="ignored">Cancelado / Ignorado</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Responsável pelo Custo (Acerto TVDE)</label>
              <select
                value={recForm.costBearer}
                onChange={(e) =>
                  setRecForm({
                    ...recForm,
                    costBearer: e.target.value as NonNullable<IntegrationRecord['costBearer']>,
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="driver">Repassado ao Motorista (descontado no acerto)</option>
                <option value="saf">Suportado pela SAF (não desconta ao motorista)</option>
                <option value="unassigned">Por definir / Por atribuir</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Notas / Descrição</label>
              <input
                value={recForm.notes}
                onChange={(e) => setRecForm({ ...recForm, notes: e.target.value })}
                placeholder="Justificação, referência de fatura ou observação"
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <div>
                {editingRecord && editingRecord.matchStatus !== 'ignored' && (
                  <button
                    type="button"
                    disabled={savingRec}
                    onClick={async () => {
                      await handleCancelOrRestoreRecord(editingRecord);
                      setEditingRecord(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Cancelar Registo</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingRecord(null);
                    setCreatingRecord(false);
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingRec}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {savingRec ? 'A guardar...' : creatingRecord ? 'Incluir Registo' : t.save}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL: SIDE-BY-SIDE ORIGINAL DOCUMENT & MOVEMENTS ==================== */}
      <Modal
        open={Boolean(sideBySideRecord)}
        title={
          sideBySideRecord
            ? `Documento Original & Movimentos Associados · ${PLATFORM_META[sideBySideRecord.platform].short}`
            : 'Documento Original'
        }
        onClose={() => setSideBySideRecord(null)}
        size="xl"
      >
        {sideBySideRecord && (() => {
          const siblingMovements = integrationRecords.filter(
            (r) =>
              (sideBySideRecord.syncLogId && r.syncLogId === sideBySideRecord.syncLogId) ||
              (sideBySideRecord.supplierInvoiceNumber &&
                r.supplierInvoiceNumber === sideBySideRecord.supplierInvoiceNumber)
          );
          return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-white">
                    <FileText className="w-4 h-4 text-[#C6A15B]" />
                    <span>{sideBySideRecord.sourceDocumentName || 'Sem PDF anexado'}</span>
                  </div>
                  {sideBySideRecord.sourceDocumentUrl && (
                    <a
                      href={sideBySideRecord.sourceDocumentUrl}
                      download={sideBySideRecord.sourceDocumentName || 'documento-original.pdf'}
                      className="text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37] underline"
                    >
                      Descarregar
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500">
                  Origem: <strong>{sideBySideRecord.sourceType.toUpperCase()}</strong> · Importado por{' '}
                  <strong>{sideBySideRecord.importedBy || sideBySideRecord.updatedByName || 'Equipa SAF'}</strong>{' '}
                  {sideBySideRecord.importedAt ? `em ${sideBySideRecord.importedAt.replace('T', ' ').slice(0, 16)}` : ''}
                </p>
                {sideBySideRecord.sourceDocumentUrl ? (
                  sideBySideRecord.sourceDocumentMime?.startsWith('image/') ? (
                    <img
                      src={sideBySideRecord.sourceDocumentUrl}
                      alt="Documento original"
                      className="w-full max-h-[420px] object-contain rounded-lg border border-zinc-200 dark:border-zinc-800"
                    />
                  ) : (
                    <iframe
                      title="Documento Original"
                      src={sideBySideRecord.sourceDocumentUrl}
                      className="w-full h-[420px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white"
                    />
                  )
                ) : (
                  <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-zinc-500 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-lg p-4">
                    <FileText className="w-7 h-7 text-zinc-400 mb-2" />
                    <p>Este lote foi importado a partir de ficheiro tabular ({sideBySideRecord.sourceType.toUpperCase()}) sem PDF original anexado.</p>
                    {sideBySideRecord.supplierInvoiceNumber && (
                      <p className="font-mono mt-1 text-zinc-700 dark:text-zinc-300">
                        Ref. Fatura: {sideBySideRecord.supplierInvoiceNumber}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2 max-h-[480px] overflow-y-auto">
                <h3 className="text-xs font-bold text-zinc-950 dark:text-white">
                  Movimentos Associados ({siblingMovements.length})
                </h3>
                <div className="space-y-2">
                  {siblingMovements.map((mv) => (
                    <div
                      key={mv.id}
                      className={`p-3 rounded-lg border text-xs ${
                        mv.id === sideBySideRecord.id
                          ? 'border-[#C6A15B] bg-amber-50/40 dark:bg-amber-950/10'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-zinc-900 dark:text-white">
                          {(mv.occurredAt || mv.recordDate).replace('T', ' ').slice(0, 16)} · {mv.vehiclePlate || 'Sem matrícula'}
                        </span>
                        <span className="font-mono font-bold text-zinc-950 dark:text-white">
                          {formatCurrency(mv.netAmount || mv.grossAmount, language, cur)}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1">
                        Motorista: <strong>{mv.driverName || 'Por atribuir'}</strong> ·{' '}
                        {mv.stationOrLocation || mv.cardOrIdentifier || mv.notes || 'Sem detalhe adicional'}
                      </p>
                      {mv.attributionReason && (
                        <p className="text-[10px] text-zinc-500 mt-0.5">{mv.attributionReason}</p>
                      )}
                      {allowEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setSideBySideRecord(null);
                            openAssociateModal(mv);
                          }}
                          className="mt-1.5 text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37] underline cursor-pointer"
                        >
                          Alterar motorista / responsável pelo custo
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ==================== MODAL: FLEET CARD / VIA VERDE ASSIGNMENT ==================== */}
      <Modal
        open={cardModalOpen}
        title={editingCardId ? 'Editar Cartão / Identificador' : 'Associar Cartão PRIO ou Identificador Via Verde'}
        onClose={() => setCardModalOpen(false)}
      >
        <form onSubmit={handleSaveCardAssignment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Fornecedor</label>
              <select
                value={cardForm.provider}
                onChange={(e) => setCardForm({ ...cardForm, provider: e.target.value as FleetCardAssignment['provider'] })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="prio">PRIO Frota (Combustível — no Motorista/Contrato)</option>
                <option value="galp">Galp Frota (Combustível — no Motorista/Contrato)</option>
                <option value="prio_electric">PRIO Electric (Elétrico — no Motorista/Contrato)</option>
                <option value="via_verde">Via Verde Empresas (Identificador — na Viatura)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Nº Cartão / Identificador *</label>
              <input
                required
                value={cardForm.cardOrIdentifier}
                onChange={(e) => setCardForm({ ...cardForm, cardOrIdentifier: e.target.value })}
                placeholder={cardForm.provider === 'via_verde' ? 'Ex.: 323030734939' : 'Ex.: PTPRI06087131... ou ptgalp7082...'}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {cardForm.provider === 'via_verde' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Viatura Associada (Matrícula) *
                </label>
                <select
                  value={cardForm.vehicleId}
                  onChange={(e) => setCardForm({ ...cardForm, vehicleId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">— Selecionar viatura —</option>
                  {groupVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model}
                      {visibleCompanies.length > 1 && v.companyId && v.companyId !== activeCompany.id
                        ? ` (${getCompanyLabel(v.companyId)})`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Motorista Fixo (opcional · todas as empresas)
                </label>
                <select
                  value={cardForm.driverId}
                  onChange={(e) => setCardForm({ ...cardForm, driverId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">— Resolver pelo turno da matrícula —</option>
                  {groupedDriversByCompany.map((grp) => (
                    <optgroup key={grp.companyId} label={grp.companyLabel}>
                      {grp.drivers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 text-[11px] text-amber-800 dark:text-amber-200">
                Cartões de <strong>combustão e elétricos</strong> ficam vinculados ao <strong>contrato no motorista</strong> (não por matrícula), acompanhando o motorista mesmo em trocas de viatura. Motoristas de <strong>todas as empresas do grupo ({visibleCompanies.length})</strong> estão disponíveis abaixo.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Motorista Titular * {visibleCompanies.length > 1 ? `(${groupClients.length} no grupo)` : ''}
                  </label>
                  <select
                    value={cardForm.driverId}
                    onChange={(e) => setCardForm({ ...cardForm, driverId: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">— Selecionar motorista —</option>
                    {groupedDriversByCompany.map((grp) => (
                      <optgroup key={grp.companyId} label={grp.companyLabel}>
                        {grp.drivers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Contrato Anexado
                  </label>
                  <select
                    value={cardForm.contractId}
                    onChange={(e) => {
                      const nextCtId = e.target.value;
                      const foundCt = groupContracts.find((ct) => ct.id === nextCtId);
                      setCardForm({
                        ...cardForm,
                        contractId: nextCtId,
                        driverId: foundCt?.clientId || cardForm.driverId,
                      });
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">— Selecionar contrato (opcional) —</option>
                    {groupedActiveContracts.map((grp) => (
                      <optgroup key={grp.companyId} label={grp.companyLabel}>
                        {grp.contracts.map((ct) => (
                          <option key={ct.id} value={ct.id}>
                            {ct.contractNumber} · {ct.clientName}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Data e Hora de Início *</label>
              <input
                type="datetime-local"
                required
                value={cardForm.startDateTime}
                onChange={(e) => setCardForm({ ...cardForm, startDateTime: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Data e Hora de Fim (se devolvido)</label>
              <input
                type="datetime-local"
                value={cardForm.endDateTime}
                onChange={(e) => setCardForm({ ...cardForm, endDateTime: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={cardForm.active}
              onChange={(e) => setCardForm({ ...cardForm, active: e.target.checked })}
              className="accent-[#C6A15B]"
            />
            <span>Vínculo ativo</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCardModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingCard}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {savingCard ? 'A guardar...' : 'Guardar Vínculo'}
            </button>
          </div>
        </form>
      </Modal>

      {credModalPlatform && (
        <IntegrationCredentialsModal
          open={Boolean(credModalPlatform)}
          platform={credModalPlatform}
          platformLabel={PLATFORM_META[credModalPlatform].label}
          companyId={activeCompany.id}
          companyLabel={activeCompany.tradeName || activeCompany.companyName}
          companies={visibleCompanies.map((c) => ({
            id: c.id,
            label: `${c.tradeName || c.companyName}${c.taxId ? ` (${c.taxId})` : ''}`,
          }))}
          onSwitchCompany={(nextId) => setActiveCompanyId(nextId)}
          vault={serverPlatforms.find((p) => p.id === credModalPlatform)?.vault}
          getIdToken={getIdToken}
          onClose={() => setCredModalPlatform(null)}
          onSaved={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            await reloadServerStatus();
          }}
        />
      )}

      {/* ==================== MODAL: CADASTRAR VIATURAS VIA VERDE & CARTRACK ==================== */}
      <Modal
        open={fleetSyncModalOpen}
        title="Cadastrar Viaturas — Via Verde & Cartrack"
        onClose={() => setFleetSyncModalOpen(false)}
        size="xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Selecione as matrículas detetadas na <strong>Via Verde</strong> e/ou <strong>Cartrack</strong> que deseja cadastrar em{' '}
            <strong>Frota &amp; Viaturas</strong>. Os identificadores OBU da Via Verde, coordenadas GPS e odómetros serão vinculados automaticamente.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedMissingPlates(
                    new Set(detectedFleetVehicles.missingVehicles.map((m) => m.plateKey))
                  )
                }
                className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
              >
                Selecionar Tudo ({detectedFleetVehicles.missingVehicles.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedMissingPlates(new Set())}
                className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-200 cursor-pointer"
              >
                Desmarcar Tudo (0)
              </button>
            </div>
            <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              {selectedMissingPlates.size} de {detectedFleetVehicles.missingVehicles.length} selecionada(s)
            </span>
          </div>

          {detectedFleetVehicles.missingVehicles.length > 0 && (
            <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl max-h-[380px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 uppercase sticky top-0">
                  <tr>
                    <th className="px-3 py-2 w-8"></th>
                    <th className="px-3 py-2">Matrícula</th>
                    <th className="px-3 py-2">Origem</th>
                    <th className="px-3 py-2">Tag Via Verde / Cartrack</th>
                    <th className="px-3 py-2">Odómetro</th>
                    <th className="px-3 py-2">Marca (opcional)</th>
                    <th className="px-3 py-2">Modelo (opcional)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {detectedFleetVehicles.missingVehicles.map((item) => {
                    const checked = selectedMissingPlates.has(item.plateKey);
                    const edit = missingPlateMetaEdits[item.plateKey] || { brand: '', model: '' };
                    return (
                      <tr
                        key={item.plateKey}
                        className={checked ? 'bg-[#C6A15B]/5' : 'opacity-65'}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedMissingPlates((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.plateKey)) next.delete(item.plateKey);
                                else next.add(item.plateKey);
                                return next;
                              })
                            }
                            className="accent-[#C6A15B] cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-zinc-950 dark:text-white">
                          {item.plate}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {item.sources.includes('via_verde') && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                                Via Verde
                              </span>
                            )}
                            {item.sources.includes('cartrack') && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-[10px] font-semibold">
                                Cartrack
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                          {item.viaVerdeTag || item.cartrackId || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-zinc-700 dark:text-zinc-300">
                          {item.odometerKm ? `${formatNumber(item.odometerKm, language)} km` : '—'}
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            placeholder="Ex: Toyota"
                            value={edit.brand}
                            onChange={(e) =>
                              setMissingPlateMetaEdits((prev) => ({
                                ...prev,
                                [item.plateKey]: { ...edit, brand: e.target.value },
                              }))
                            }
                            className="w-28 px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            placeholder="Ex: Yaris"
                            value={edit.model}
                            onChange={(e) =>
                              setMissingPlateMetaEdits((prev) => ({
                                ...prev,
                                [item.plateKey]: { ...edit, model: e.target.value },
                              }))
                            }
                            className="w-28 px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {detectedFleetVehicles.unlinkedTags.length > 0 && (
            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 text-xs text-emerald-800 dark:text-emerald-200">
              <strong>+ {detectedFleetVehicles.unlinkedTags.length} Tag(s) Via Verde</strong> serão vinculadas automaticamente às viaturas já existentes na frota.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFleetSyncModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleBulkRegisterDetectedVehicles}
              disabled={
                registeringFleetVehicles ||
                (selectedMissingPlates.size === 0 && detectedFleetVehicles.unlinkedTags.length === 0)
              }
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {registeringFleetVehicles
                ? 'A cadastrar viaturas...'
                : `Cadastrar ${selectedMissingPlates.size} Viatura(s) & Vincular Tags`}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Reset / Wipe All Integrations for Active Company */}
      <Modal
        open={resetModalOpen}
        onClose={() => {
          if (!resetBusy) setResetModalOpen(false);
        }}
        title={`Limpar e Zerar Integrações — ${activeCompany.tradeName || activeCompany.companyName}`}
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
            <div>
              <p className="font-semibold">
                Esta ação limpa permanentemente os dados selecionados de integrações apenas para{' '}
                <strong>{activeCompany.companyName || activeCompany.tradeName}</strong>.
              </p>
              <p className="mt-1 text-[11px] opacity-90">
                Viaturas, motoristas, clientes, contratos, faturas, finanças e as restantes empresas do grupo permanecem intactos.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={resetClearCredentials}
                  onChange={(e) => setResetClearCredentials(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-white">Chaves &amp; Credenciais API (Cofre)</p>
                  <p className="text-[11px] text-zinc-500">Remove senhas, tokens e URLs guardados para esta empresa</p>
                </div>
              </div>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                {kpis.connectedApis} / {ALL_PLATFORMS.length}
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={resetClearConfigs}
                  onChange={(e) => setResetClearConfigs(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-white">Configurações de Conectores</p>
                  <p className="text-[11px] text-zinc-500">Limpa estados, notas e ligações guardadas nos conectores</p>
                </div>
              </div>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                {integrationConfigs.length}
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={resetClearRecords}
                  onChange={(e) => setResetClearRecords(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-white">Registos Sincronizados / Importados</p>
                  <p className="text-[11px] text-zinc-500">Uber, Bolt, PRIO, Galp, Via Verde e Cartrack (permite reimportar sem duplicados)</p>
                </div>
              </div>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                {integrationRecords.length}
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={resetClearSyncLogs}
                  onChange={(e) => setResetClearSyncLogs(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-white">Histórico de Lotes &amp; Sincronizações</p>
                  <p className="text-[11px] text-zinc-500">Zera os lotes importados e registos de erro anteriores</p>
                </div>
              </div>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                {integrationSyncLogs.length}
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={resetClearFleetCards}
                  onChange={(e) => setResetClearFleetCards(e.target.checked)}
                  className="rounded accent-red-600"
                />
                <div>
                  <p className="font-semibold text-zinc-900 dark:text-white">Cartões PRIO &amp; Identificadores Via Verde desta empresa</p>
                  <p className="text-[11px] text-zinc-500">Desmarque se quiser manter os cartões de frota já cadastrados</p>
                </div>
              </div>
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                {fleetCardAssignments.length}
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              disabled={resetBusy}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmResetCompanyIntegrations}
              disabled={
                resetBusy ||
                (!resetClearCredentials &&
                  !resetClearConfigs &&
                  !resetClearRecords &&
                  !resetClearSyncLogs &&
                  !resetClearFleetCards)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{resetBusy ? 'A limpar integrações...' : 'Confirmar e Zerar Tudo'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
