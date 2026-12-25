import type {
  AuditLog,
  BankAccount,
  BankStatementLine,
  Client,
  CompanyConfig,
  Contract,
  CostCenter,
  DepositRecord,
  DriverSettlement,
  FleetDocument,
  InsuranceClaim,
  InsurancePolicy,
  IntegrationConfig,
  IntegrationPlatform,
  IntegrationRecord,
  IntegrationSyncLog,
  InvoiceDocument,
  JournalEntry,
  MaintenanceOrder,
  ModuleId,
  Party,
  PurchaseOrder,
  StockMovement,
  StockPart,
  Supplier,
  SupplierInvoice,
  TrafficFineToll,
  Transaction,
  TvdeEarning,
  Vehicle,
  VehicleInspection,
  VehicleSaleDeal,
  WebsiteInquiry,
} from '../types/erp.ts';
import { computeSmartDre } from './dreEngine.ts';
import {
  getTransactionNetTotal,
  getTransactionOpenBalance,
  getTransactionPaidSoFar,
} from './smartFinanceEngine.ts';
import { computeSeminovosFinancials, normalizeSeminovosState, SEMINOVOS_STATE_META } from './seminovosEngine.ts';
import { WORKSHOP_STATUS_LABELS } from './workshopEngine.ts';

export type ReportId =
  | 'executive'
  | 'fleet_vehicle'
  | 'finance_dre'
  | 'clients_suppliers'
  | 'purchasing_stock'
  | 'vehicle_sales'
  | 'rentals_reservations'
  | 'tvde_drivers'
  | 'workshop_insurance_fines'
  | 'integrations_website_audit';

export type ReportDateBasis =
  | 'competence'
  | 'issue'
  | 'due'
  | 'payment'
  | 'delivery'
  | 'return';

export const REPORT_DATE_BASIS_LABELS: Record<ReportDateBasis, string> = {
  competence: 'Data de competência',
  issue: 'Data de emissão',
  due: 'Data de vencimento',
  payment: 'Data efetiva de pagamento',
  delivery: 'Data de entrega',
  return: 'Data de devolução',
};

export interface ReportCatalogItem {
  id: ReportId;
  title: string;
  shortTitle: string;
  description: string;
  defaultDateBasis: ReportDateBasis;
  requiresFinancialPermissionForTotals?: boolean;
  requiresAuditPermission?: boolean;
  supportsCsv: boolean;
}

export const REPORT_CATALOG: ReportCatalogItem[] = [
  {
    id: 'executive',
    title: 'Painel Executivo',
    shortTitle: 'Executivo',
    description: 'Faturação, resultado do período, tesouraria, atrasos, ocupação da frota, contratos ativos e comparação vs. período anterior.',
    defaultDateBasis: 'competence',
    supportsCsv: true,
  },
  {
    id: 'fleet_vehicle',
    title: 'Frota e Viatura Individual',
    shortTitle: 'Frota & Matrícula',
    description: 'Ficha técnica, ocupação, quilometragem, documentos, vistorias, manutenção, sinistros, custo por km e resultado por matrícula.',
    defaultDateBasis: 'competence',
    supportsCsv: true,
  },
  {
    id: 'finance_dre',
    title: 'Financeiro, Tesouraria e DRE',
    shortTitle: 'Financeiro & DRE',
    description: 'Contas a pagar/receber, extratos, caixa e bancos, mapa de cauções reembolsáveis e DRE por competência separado da tesouraria.',
    defaultDateBasis: 'competence',
    requiresFinancialPermissionForTotals: true,
    supportsCsv: true,
  },
  {
    id: 'clients_suppliers',
    title: 'Clientes e Fornecedores',
    shortTitle: 'Clientes & Fornec.',
    description: 'Extratos de clientes, fornecedores e fichas de perfil duplo (Cliente + Fornecedor) com totais separados e identificados.',
    defaultDateBasis: 'issue',
    supportsCsv: true,
  },
  {
    id: 'purchasing_stock',
    title: 'Compras e Stock',
    shortTitle: 'Compras & Stock',
    description: 'Faturas de fornecedores (QR/OCR/manual), encomendas, receções, movimentos de stock, inventário e peças aplicadas por ordem.',
    defaultDateBasis: 'issue',
    supportsCsv: true,
  },
  {
    id: 'vehicle_sales',
    title: 'Vendas de Viaturas (Seminovos)',
    shortTitle: 'Seminovos',
    description: 'Stock de venda, dias em stock, custo de compra + preparação, preço de venda, descontos, retomas, margem e prestações em aberto.',
    defaultDateBasis: 'issue',
    supportsCsv: true,
  },
  {
    id: 'rentals_reservations',
    title: 'Locações e Reservas',
    shortTitle: 'Locações',
    description: 'Contratos e reservas por modalidade (Particular, TVDE, SLOT, Uber Eats), modelo utilizado, entregas, devoluções, cauções e saldos.',
    defaultDateBasis: 'delivery',
    supportsCsv: true,
  },
  {
    id: 'tvde_drivers',
    title: 'TVDE e Motoristas',
    shortTitle: 'TVDE & Motoristas',
    description: 'Extrato semanal Uber/Bolt/Uber Eats, base bruta vs. líquida, comissões, aluguer, PRIO/GALP/Via Verde e conciliação com Contas a Pagar/Receber.',
    defaultDateBasis: 'competence',
    supportsCsv: true,
  },
  {
    id: 'workshop_insurance_fines',
    title: 'Oficina, Seguros, Multas e Portagens',
    shortTitle: 'Oficina & Sinistros',
    description: 'Ordens de oficina, peças, mão de obra, imobilização, apólices, sinistros, indemnizações e multas/portagens (destacando não associadas).',
    defaultDateBasis: 'issue',
    supportsCsv: true,
  },
  {
    id: 'integrations_website_audit',
    title: 'Integrações, Website e Auditoria',
    shortTitle: 'Integrações & Audit.',
    description: 'Estado das sincronizações Uber/Bolt/PRIO/GALP/Via Verde/Cartrack, pedidos e conversão do Website e trilho de auditoria autorizado.',
    defaultDateBasis: 'issue',
    supportsCsv: true,
  },
];

export interface ReportFilterState {
  reportId: ReportId;
  startDate: string;
  endDate: string;
  dateBasis: ReportDateBasis;
  companyId?: string;
  branchId?: string;
  vehiclePlate?: string;
  clientId?: string;
  supplierId?: string;
  driverId?: string;
  modality?: string;
  status?: string;
  costCenterId?: string;
  includePendingValidation?: boolean;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

export interface ReportPermissions {
  canViewReports: boolean;
  canViewFinancials: boolean;
  canViewAttachments: boolean;
  canViewAudit: boolean;
  canExport: boolean;
  allowedCompanyIds?: string[];
  allowedBranchIds?: string[];
}

export interface ReportDataBundle {
  company?: CompanyConfig;
  vehicles: Vehicle[];
  clients: Client[];
  suppliers: Supplier[];
  parties: Party[];
  contracts: Contract[];
  inspections: VehicleInspection[];
  deposits: DepositRecord[];
  transactions: Transaction[];
  bankAccounts: BankAccount[];
  bankStatementLines: BankStatementLine[];
  invoices: InvoiceDocument[];
  journalEntries: JournalEntry[];
  costCenters: CostCenter[];
  maintenances: MaintenanceOrder[];
  purchaseOrders: PurchaseOrder[];
  supplierInvoices: SupplierInvoice[];
  stockParts: StockPart[];
  stockMovements: StockMovement[];
  tvdeEarnings: TvdeEarning[];
  driverSettlements: DriverSettlement[];
  insurancePolicies: InsurancePolicy[];
  insuranceClaims: InsuranceClaim[];
  trafficFinesTolls: TrafficFineToll[];
  vehicleSales: VehicleSaleDeal[];
  fleetDocuments: FleetDocument[];
  integrationConfigs: IntegrationConfig[];
  integrationSyncLogs: IntegrationSyncLog[];
  integrationRecords: IntegrationRecord[];
  websiteInquiries: WebsiteInquiry[];
  auditLogs: AuditLog[];
}

export interface ReportDrilldownSource {
  id: string;
  label: string;
  moduleId: ModuleId;
  recordId: string;
  date?: string;
  entity?: string;
  plate?: string;
  status?: string;
  amount?: number | null;
  note?: string;
}

export interface ReportKpiCard {
  key: string;
  label: string;
  value: number | string | null;
  valueType: 'money' | 'number' | 'percent' | 'text';
  previousValue?: number | null;
  deltaPct?: number | null;
  isFinancial?: boolean;
  restricted?: boolean;
  targetReportId?: ReportId;
  drilldownKey?: string;
  helperText?: string;
}

export interface ReportColumnDef {
  key: string;
  label: string;
  type: 'text' | 'money' | 'number' | 'percent' | 'date' | 'badge';
  align?: 'left' | 'right';
  isFinancial?: boolean;
}

export interface ReportRow {
  id: string;
  values: Record<string, string | number | null>;
  drilldownKey?: string;
  targetModule?: ModuleId;
  targetRecordId?: string;
  highlight?: 'warning' | 'danger' | 'info';
  meta?: Record<string, unknown>;
}

export interface ReportSubSection {
  id: string;
  title: string;
  subtitle?: string;
  columns: ReportColumnDef[];
  rows: ReportRow[];
}

export interface PendingValidationSummary {
  count: number;
  includedInTotals: boolean;
  label: string;
  items: Array<{ id: string; source: string; date: string; description: string; amount: number | null }>;
}

export interface DataCoverageEntry {
  key: string;
  label: string;
  hasData: boolean;
  recordCount: number;
  note: string;
}

export interface ComputedReportResult {
  reportId: ReportId;
  title: string;
  subtitle: string;
  periodStart: string;
  periodEnd: string;
  previousPeriodStart: string;
  previousPeriodEnd: string;
  dateBasis: ReportDateBasis;
  dateBasisLabel: string;
  appliedFiltersSummary: string[];
  generatedAt: string;
  financialDataRestricted: boolean;
  kpis: ReportKpiCard[];
  columns: ReportColumnDef[];
  rows: ReportRow[];
  summaryTotals: Record<string, number | string | null>;
  subSections: ReportSubSection[];
  drilldowns: Record<string, { title: string; subtitle: string; items: ReportDrilldownSource[] }>;
  pendingValidation: PendingValidationSummary;
  dataCoverage: DataCoverageEntry[];
  depositMap?: {
    totalReceived: number | null;
    totalHeld: number | null;
    totalDeducted: number | null;
    totalRefunded: number | null;
    totalPendingRefund: number | null;
    excludedFromRevenueNotice: string;
  };
  accrualVsCashSummary?: {
    accrualRevenue: number | null;
    accrualNetResult: number | null;
    realizedTreasuryInflows: number | null;
    realizedTreasuryOutflows: number | null;
    realizedTreasuryNet: number | null;
    projectedTreasuryInflows: number | null;
    projectedTreasuryOutflows: number | null;
    reconciledBankCount: number;
    pendingBankCount: number;
  };
  inspectionMediaNotice?: string;
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function inRange(dateStr: string | undefined, start: string, end: string): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= start && d <= end;
}

export function computePreviousPeriodRange(startDate: string, endDate: string): { start: string; end: string } {
  const s = new Date(`${startDate.slice(0, 10)}T12:00:00Z`);
  const e = new Date(`${endDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return { start: startDate, end: endDate };
  }
  const spanDays = Math.max(1, Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
  const prevEnd = new Date(s.getTime() - 24 * 60 * 60 * 1000);
  const prevStart = new Date(prevEnd.getTime() - (spanDays - 1) * 24 * 60 * 60 * 1000);
  return {
    start: prevStart.toISOString().slice(0, 10),
    end: prevEnd.toISOString().slice(0, 10),
  };
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (Math.abs(previous) < 0.01) return Math.abs(current) < 0.01 ? 0 : null;
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

function pickTxDateByBasis(tx: Transaction, basis: ReportDateBasis): string {
  switch (basis) {
    case 'competence':
      return (tx.competenceDate || tx.date || '').slice(0, 10);
    case 'issue':
      return (tx.date || '').slice(0, 10);
    case 'due':
      return (tx.dueDate || tx.date || '').slice(0, 10);
    case 'payment':
      return (tx.paidDate || tx.partialPayments?.[tx.partialPayments.length - 1]?.date || '').slice(0, 10);
    default:
      return (tx.competenceDate || tx.date || '').slice(0, 10);
  }
}

function getTxCashReceiptsInPeriod(tx: Transaction, start: string, end: string): number {
  if (tx.deletedAt || tx.status === 'cancelled' || tx.category === 'deposit') return 0;
  if (tx.partialPayments && tx.partialPayments.length > 0) {
    return round2(
      tx.partialPayments
        .filter((p) => inRange(p.date, start, end))
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    );
  }
  const effectivePaidDate = tx.paidDate || (tx.status === 'paid' ? tx.date : undefined);
  if (effectivePaidDate && inRange(effectivePaidDate, start, end)) {
    return getTransactionPaidSoFar(tx);
  }
  return 0;
}

function normalizeScopeFilters(
  rec: { companyId?: string; branchId?: string; deletedAt?: string },
  filters: ReportFilterState,
  permissions: ReportPermissions
): boolean {
  if (rec.deletedAt) return false;
  if (permissions.allowedCompanyIds && permissions.allowedCompanyIds.length > 0 && rec.companyId) {
    if (!permissions.allowedCompanyIds.includes(rec.companyId)) return false;
  }
  if (permissions.allowedBranchIds && permissions.allowedBranchIds.length > 0 && rec.branchId) {
    if (!permissions.allowedBranchIds.includes(rec.branchId)) return false;
  }
  if (filters.companyId && filters.companyId !== 'all' && rec.companyId && rec.companyId !== filters.companyId) {
    return false;
  }
  if (filters.branchId && filters.branchId !== 'all' && rec.branchId && rec.branchId !== filters.branchId) {
    return false;
  }
  return true;
}

function sortRows(rows: ReportRow[], sortBy?: string, sortDir: 'asc' | 'desc' = 'desc'): ReportRow[] {
  if (!sortBy) return rows;
  const dir = sortDir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = a.values[sortBy];
    const vb = b.values[sortBy];
    if (va === vb) return 0;
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb), 'pt-PT') * dir;
  });
}

function buildAppliedFiltersSummary(filters: ReportFilterState, bundle: ReportDataBundle): string[] {
  const out: string[] = [
    `Período: ${filters.startDate} a ${filters.endDate}`,
    `Base de data: ${REPORT_DATE_BASIS_LABELS[filters.dateBasis]}`,
  ];
  if (filters.companyId && filters.companyId !== 'all') {
    out.push(`Empresa: ${bundle.company?.tradeName || filters.companyId}`);
  }
  if (filters.branchId && filters.branchId !== 'all') {
    const b = bundle.company?.branches?.find((x) => x.id === filters.branchId);
    out.push(`Filial: ${b?.name || filters.branchId}`);
  }
  if (filters.vehiclePlate && filters.vehiclePlate !== 'all') out.push(`Matrícula: ${filters.vehiclePlate}`);
  if (filters.clientId && filters.clientId !== 'all') {
    const c = bundle.clients.find((x) => x.id === filters.clientId);
    out.push(`Cliente: ${c?.name || filters.clientId}`);
  }
  if (filters.supplierId && filters.supplierId !== 'all') {
    const s = bundle.suppliers.find((x) => x.id === filters.supplierId);
    out.push(`Fornecedor: ${s?.name || filters.supplierId}`);
  }
  if (filters.driverId && filters.driverId !== 'all') {
    const d = bundle.clients.find((x) => x.id === filters.driverId);
    out.push(`Motorista: ${d?.name || filters.driverId}`);
  }
  if (filters.modality && filters.modality !== 'all') out.push(`Modalidade: ${filters.modality}`);
  if (filters.status && filters.status !== 'all') out.push(`Estado: ${filters.status}`);
  if (filters.costCenterId && filters.costCenterId !== 'all') {
    const cc = bundle.costCenters.find((x) => x.id === filters.costCenterId);
    out.push(`Centro de Custo: ${cc?.name || filters.costCenterId}`);
  }
  out.push(
    filters.includePendingValidation
      ? 'Movimentos pendentes de validação: incluídos nos totais'
      : 'Movimentos pendentes de validação: destacados à parte (excluídos dos totais)'
  );
  return out;
}

/**
 * Strips all financial fields, financial KPIs, deposit values, and unauthorized attachment/audit payloads
 * so that users without financial permission cannot obtain restricted values via UI, exports, or API.
 */
export function redactReportForPermissions(
  report: ComputedReportResult,
  permissions: ReportPermissions
): ComputedReportResult {
  if (permissions.canViewFinancials && permissions.canViewAudit && permissions.canViewAttachments) {
    return report;
  }

  const redactedColumns = permissions.canViewFinancials
    ? report.columns
    : report.columns.filter((c) => !c.isFinancial);

  const financialColKeys = new Set(report.columns.filter((c) => c.isFinancial).map((c) => c.key));

  const redactRow = (row: ReportRow, finKeys: Set<string>): ReportRow => {
    if (permissions.canViewFinancials) return row;
    const cleanValues: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(row.values)) {
      if (!finKeys.has(k)) cleanValues[k] = v;
    }
    return { ...row, values: cleanValues };
  };

  const kpis = permissions.canViewFinancials
    ? report.kpis
    : report.kpis.filter((kpi) => !kpi.isFinancial);

  const summaryTotals: Record<string, number | string | null> = {};
  for (const [k, v] of Object.entries(report.summaryTotals)) {
    if (permissions.canViewFinancials || !financialColKeys.has(k)) {
      summaryTotals[k] = v;
    }
  }

  const subSections = report.subSections.map((sub) => {
    const subFinKeys = new Set(sub.columns.filter((c) => c.isFinancial).map((c) => c.key));
    return {
      ...sub,
      columns: permissions.canViewFinancials ? sub.columns : sub.columns.filter((c) => !c.isFinancial),
      rows: sub.rows.map((r) => redactRow(r, subFinKeys)),
    };
  });

  const drilldowns: ComputedReportResult['drilldowns'] = {};
  for (const [key, group] of Object.entries(report.drilldowns)) {
    drilldowns[key] = {
      ...group,
      items: group.items.map((item) => ({
        ...item,
        amount: permissions.canViewFinancials ? item.amount : null,
      })),
    };
  }

  const pendingValidation: PendingValidationSummary = {
    ...report.pendingValidation,
    items: report.pendingValidation.items.map((item) => ({
      ...item,
      amount: permissions.canViewFinancials ? item.amount : null,
    })),
  };

  return {
    ...report,
    financialDataRestricted: !permissions.canViewFinancials,
    kpis,
    columns: redactedColumns,
    rows: report.rows.map((r) => redactRow(r, financialColKeys)),
    summaryTotals,
    subSections,
    drilldowns,
    pendingValidation,
    depositMap: permissions.canViewFinancials ? report.depositMap : undefined,
    accrualVsCashSummary: permissions.canViewFinancials ? report.accrualVsCashSummary : undefined,
    inspectionMediaNotice: permissions.canViewAttachments
      ? report.inspectionMediaNotice
      : 'Fotos e vídeos de vistorias ocultados (sem permissão view_attachments).',
  };
}

export function buildReport(
  bundle: ReportDataBundle,
  filters: ReportFilterState,
  permissions: ReportPermissions,
  generatedAtIso?: string
): ComputedReportResult {
  const generatedAt = generatedAtIso || new Date().toISOString();
  const start = filters.startDate.slice(0, 10);
  const end = filters.endDate.slice(0, 10);
  const prev = computePreviousPeriodRange(start, end);
  const includePending = Boolean(filters.includePendingValidation);
  const today = generatedAt.slice(0, 10);

  // Scoped datasets (never include deleted records or out-of-scope company/branch)
  const vehicles = bundle.vehicles.filter((v) => normalizeScopeFilters(v, filters, permissions));
  const clients = bundle.clients.filter((c) => normalizeScopeFilters(c, filters, permissions));
  const suppliers = bundle.suppliers.filter((s) => normalizeScopeFilters(s, filters, permissions));
  const parties = bundle.parties.filter((p) => normalizeScopeFilters(p, filters, permissions));
  const contracts = bundle.contracts.filter((c) => normalizeScopeFilters(c, filters, permissions));
  const inspections = bundle.inspections.filter((i) => normalizeScopeFilters(i, filters, permissions));
  const deposits = bundle.deposits.filter((d) => normalizeScopeFilters(d, filters, permissions));
  const transactions = bundle.transactions.filter((t) => normalizeScopeFilters(t, filters, permissions));
  const bankAccounts = bundle.bankAccounts.filter((b) => normalizeScopeFilters(b, filters, permissions));
  const bankLines = bundle.bankStatementLines.filter((l) => normalizeScopeFilters(l, filters, permissions));
  const invoices = bundle.invoices.filter((i) => normalizeScopeFilters(i, filters, permissions));
  const journalEntries = bundle.journalEntries.filter((j) => normalizeScopeFilters(j, filters, permissions));
  const maintenances = bundle.maintenances.filter((m) => normalizeScopeFilters(m, filters, permissions));
  const purchaseOrders = bundle.purchaseOrders.filter((p) => normalizeScopeFilters(p, filters, permissions));
  const supplierInvoices = bundle.supplierInvoices.filter((s) => normalizeScopeFilters(s, filters, permissions));
  const stockParts = bundle.stockParts.filter((s) => normalizeScopeFilters(s, filters, permissions));
  const stockMovements = bundle.stockMovements.filter((s) => normalizeScopeFilters(s, filters, permissions));
  const tvdeEarnings = bundle.tvdeEarnings.filter((e) => normalizeScopeFilters(e, filters, permissions));
  const driverSettlements = bundle.driverSettlements.filter((s) => normalizeScopeFilters(s, filters, permissions));
  const policies = bundle.insurancePolicies.filter((p) => normalizeScopeFilters(p, filters, permissions));
  const claims = bundle.insuranceClaims.filter((c) => normalizeScopeFilters(c, filters, permissions));
  const finesTolls = bundle.trafficFinesTolls.filter((f) => normalizeScopeFilters(f, filters, permissions));
  const vehicleSales = bundle.vehicleSales.filter((d) => normalizeScopeFilters(d, filters, permissions));
  const fleetDocuments = bundle.fleetDocuments.filter((d) => normalizeScopeFilters(d, filters, permissions));
  const integrationRecords = bundle.integrationRecords.filter((r) => normalizeScopeFilters(r, filters, permissions));
  const integrationSyncLogs = bundle.integrationSyncLogs.filter((l) => normalizeScopeFilters(l, filters, permissions));
  const websiteInquiries = bundle.websiteInquiries.filter((w) => normalizeScopeFilters(w, filters, permissions));
  const auditLogs = permissions.canViewAudit
    ? bundle.auditLogs.filter((a) => {
        if (filters.companyId && filters.companyId !== 'all' && a.companyId && a.companyId !== filters.companyId) return false;
        if (filters.branchId && filters.branchId !== 'all' && a.branchId && a.branchId !== filters.branchId) return false;
        return true;
      })
    : [];

  // Pending validation items across integrations & draft supplier invoices
  const pendingItems: PendingValidationSummary['items'] = [];
  for (const ir of integrationRecords) {
    if (ir.matchStatus === 'unmatched' || ir.matchStatus === 'divergence') {
      if (inRange(ir.recordDate, start, end)) {
        pendingItems.push({
          id: ir.id,
          source: `Integração ${ir.platform.toUpperCase()}`,
          date: ir.recordDate,
          description: `${ir.vehiclePlate || 'Sem matrícula'} · ${ir.divergenceReason || 'Pendente de associação'}`,
          amount: ir.netAmount,
        });
      }
    }
  }
  for (const si of supplierInvoices) {
    if (si.status === 'draft' && inRange(si.issueDate, start, end)) {
      pendingItems.push({
        id: si.id,
        source: 'Compra em Rascunho',
        date: si.issueDate,
        description: `${si.supplierName} · Doc ${si.documentNumber}`,
        amount: si.totalGross,
      });
    }
  }

  const pendingValidation: PendingValidationSummary = {
    count: pendingItems.length,
    includedInTotals: includePending,
    label:
      pendingItems.length === 0
        ? 'Sem movimentos pendentes de validação no período.'
        : includePending
          ? `${pendingItems.length} movimento(s) pendente(s) de validação incluído(s) nos totais.`
          : `${pendingItems.length} movimento(s) pendente(s) de validação destacado(s) e excluído(s) dos totais.`,
    items: pendingItems,
  };

  // Explicit data coverage across ERP modules & integrations
  const allPlatforms: IntegrationPlatform[] = ['uber', 'bolt', 'prio', 'galp', 'via_verde', 'cartrack'];
  const dataCoverage: DataCoverageEntry[] = [
    { key: 'vehicles', label: 'Frota', hasData: vehicles.length > 0, recordCount: vehicles.length, note: vehicles.length > 0 ? 'Ativo' : 'Sem viaturas registadas' },
    { key: 'contracts', label: 'Contratos', hasData: contracts.length > 0, recordCount: contracts.length, note: contracts.length > 0 ? 'Ativo' : 'Sem contratos registados' },
    { key: 'transactions', label: 'Financeiro', hasData: transactions.length > 0, recordCount: transactions.length, note: transactions.length > 0 ? 'Ativo' : 'Sem lançamentos financeiros' },
    { key: 'maintenances', label: 'Oficina', hasData: maintenances.length > 0, recordCount: maintenances.length, note: maintenances.length > 0 ? 'Ativo' : 'Sem ordens de oficina' },
    { key: 'purchasing', label: 'Compras/Stock', hasData: supplierInvoices.length + stockParts.length > 0, recordCount: supplierInvoices.length + stockParts.length, note: supplierInvoices.length + stockParts.length > 0 ? 'Ativo' : 'Sem faturas ou peças' },
    ...allPlatforms.map((plat) => {
      const count = integrationRecords.filter((r) => r.platform === plat).length;
      const syncs = integrationSyncLogs.filter((l) => l.platform === plat).length;
      return {
        key: `int_${plat}`,
        label: plat.toUpperCase().replace('_', ' '),
        hasData: count > 0 || syncs > 0,
        recordCount: count,
        note: count > 0 ? `${count} movimento(s)` : 'Sem dados sincronizados',
      };
    }),
  ];

  // Shared helper: compute DRE for an exact date window by passing custom month/year range
  // We reuse computeSmartDre when period is a calendar month/year, and also compute exact window accrual
  const computePeriodAccrualSummary = (pStart: string, pEnd: string) => {
    // Detect if exact calendar month or year so computeSmartDre aligns natively
    const isExactMonth =
      pStart.slice(0, 7) === pEnd.slice(0, 7) &&
      pStart.endsWith('-01') &&
      Number(pEnd.slice(8, 10)) >= 28;
    const isExactYear = pStart.endsWith('-01-01') && pEnd.endsWith('-12-31') && pStart.slice(0, 4) === pEnd.slice(0, 4);

    if (isExactMonth || isExactYear) {
      const dre = computeSmartDre({
        filters: {
          periodKind: isExactYear ? 'year' : 'month',
          referenceDate: pStart,
          companyId: filters.companyId,
          branchId: filters.branchId,
          vehiclePlate: filters.vehiclePlate,
          driverId: filters.driverId,
          clientId: filters.clientId,
          costCenterId: filters.costCenterId,
          operationType: filters.modality && filters.modality !== 'all' ? (filters.modality as never) : 'all',
        },
        invoices,
        transactions,
        journalEntries,
        maintenances,
        tvdeEarnings,
        deposits,
        vehicles,
      });
      return {
        netRevenue: dre.netRevenue,
        netIncome: dre.netIncome,
        ebitda: dre.ebitda,
        grossMargin: dre.grossMargin,
        dre,
      };
    }

    // Custom date span accrual (strictly excluding refundable deposits and cancelled docs, avoiding double counting)
    const revSources: Transaction[] = [];
    const expSources: Transaction[] = [];
    const invoicedTxIds = new Set<string>();
    let invRevenue = 0;

    for (const inv of invoices) {
      if (inv.status === 'draft' || inv.status === 'cancelled') continue;
      if (!['invoice', 'invoice_receipt', 'debit_note', 'credit_note'].includes(inv.docType)) continue;
      const comp = inv.competenceDate || inv.issueDate;
      if (!inRange(comp, pStart, pEnd)) continue;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && inv.vehiclePlate !== filters.vehiclePlate) continue;
      if (filters.clientId && filters.clientId !== 'all' && inv.clientId !== filters.clientId) continue;
      if (filters.costCenterId && filters.costCenterId !== 'all' && inv.costCenterId !== filters.costCenterId) continue;
      const sign = inv.docType === 'credit_note' ? -1 : 1;
      invRevenue += sign * (Number(inv.subtotalNet) || 0);
      if (inv.linkedTransactionId) invoicedTxIds.add(inv.linkedTransactionId);
    }

    let txRevenue = 0;
    let txExpenses = 0;
    for (const tx of transactions) {
      if (tx.status === 'cancelled' || tx.category === 'deposit') continue;
      if (invoicedTxIds.has(tx.id)) continue;
      const comp = tx.competenceDate || tx.date;
      if (!inRange(comp, pStart, pEnd)) continue;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && tx.vehiclePlate !== filters.vehiclePlate) continue;
      if (filters.clientId && filters.clientId !== 'all' && tx.clientId !== filters.clientId) continue;
      if (filters.supplierId && filters.supplierId !== 'all' && tx.supplierId !== filters.supplierId) continue;
      if (filters.costCenterId && filters.costCenterId !== 'all' && tx.costCenterId !== filters.costCenterId) continue;

      const net = typeof tx.netAmount === 'number' ? tx.netAmount : getTransactionNetTotal(tx);
      if (tx.type === 'income') {
        txRevenue += net;
        revSources.push(tx);
      } else {
        txExpenses += net;
        expSources.push(tx);
      }
    }

    const netRevenue = round2(invRevenue + txRevenue);
    const netIncome = round2(netRevenue - txExpenses);
    return {
      netRevenue,
      netIncome,
      ebitda: netIncome,
      grossMargin: netIncome,
      dre: undefined,
    };
  };

  const catalogMeta = REPORT_CATALOG.find((c) => c.id === filters.reportId) || REPORT_CATALOG[0];
  const baseResult: ComputedReportResult = {
    reportId: filters.reportId,
    title: catalogMeta.title,
    subtitle: catalogMeta.description,
    periodStart: start,
    periodEnd: end,
    previousPeriodStart: prev.start,
    previousPeriodEnd: prev.end,
    dateBasis: filters.dateBasis,
    dateBasisLabel: REPORT_DATE_BASIS_LABELS[filters.dateBasis],
    appliedFiltersSummary: buildAppliedFiltersSummary(filters, bundle),
    generatedAt,
    financialDataRestricted: false,
    kpis: [],
    columns: [],
    rows: [],
    summaryTotals: {},
    subSections: [],
    drilldowns: {},
    pendingValidation,
    dataCoverage,
  };

  // ==================== 1. PAINEL EXECUTIVO ====================
  if (filters.reportId === 'executive') {
    const currAccrual = computePeriodAccrualSummary(start, end);
    const prevAccrual = computePeriodAccrualSummary(prev.start, prev.end);

    const totalTreasuryBalance = round2(
      bankAccounts.filter((a) => a.active).reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0)
    );
    const overdueTxs = transactions.filter(
      (t) =>
        t.status !== 'paid' &&
        t.status !== 'cancelled' &&
        t.category !== 'deposit' &&
        (t.dueDate || '').slice(0, 10) < today &&
        getTransactionOpenBalance(t) > 0.01
    );
    const overdueReceivables = round2(
      overdueTxs.filter((t) => t.type === 'income').reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );
    const overduePayables = round2(
      overdueTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );

    const operationalFleet = vehicles.filter((v) => v.status !== 'sold' && v.status !== 'inactive');
    const rentedVehicles = operationalFleet.filter((v) =>
      ['rented', 'tvde', 'uber_eats', 'slot'].includes(v.status)
    );
    const maintenanceVehicles = operationalFleet.filter(
      (v) => v.status === 'maintenance' || v.status === 'damaged'
    );
    const occupancyPct =
      operationalFleet.length > 0 ? round2((rentedVehicles.length / operationalFleet.length) * 100) : 0;
    const activeContracts = contracts.filter((c) => c.status === 'active');

    baseResult.kpis = [
      {
        key: 'revenue',
        label: 'Faturação (Competência)',
        value: currAccrual.netRevenue,
        previousValue: prevAccrual.netRevenue,
        deltaPct: computeDeltaPct(currAccrual.netRevenue, prevAccrual.netRevenue),
        valueType: 'money',
        isFinancial: true,
        targetReportId: 'finance_dre',
        drilldownKey: 'exec_revenue',
      },
      {
        key: 'result',
        label: 'Resultado do Período',
        value: currAccrual.netIncome,
        previousValue: prevAccrual.netIncome,
        deltaPct: computeDeltaPct(currAccrual.netIncome, prevAccrual.netIncome),
        valueType: 'money',
        isFinancial: true,
        targetReportId: 'finance_dre',
      },
      {
        key: 'treasury',
        label: 'Tesouraria (Caixa + Bancos)',
        value: totalTreasuryBalance,
        valueType: 'money',
        isFinancial: true,
        targetReportId: 'finance_dre',
      },
      {
        key: 'overdue_ar',
        label: 'Contas a Receber em Atraso',
        value: overdueReceivables,
        valueType: 'money',
        isFinancial: true,
        targetReportId: 'finance_dre',
        drilldownKey: 'exec_overdue',
        helperText: `A pagar em atraso: ${overduePayables.toFixed(2)} €`,
      },
      {
        key: 'occupancy',
        label: 'Ocupação da Frota',
        value: occupancyPct,
        valueType: 'percent',
        targetReportId: 'fleet_vehicle',
        helperText: `${rentedVehicles.length} / ${operationalFleet.length} viaturas ativas`,
      },
      {
        key: 'active_contracts',
        label: 'Contratos Ativos',
        value: activeContracts.length,
        valueType: 'number',
        targetReportId: 'rentals_reservations',
        drilldownKey: 'exec_contracts',
      },
      {
        key: 'in_maintenance',
        label: 'Viaturas em Manutenção',
        value: maintenanceVehicles.length,
        valueType: 'number',
        targetReportId: 'workshop_insurance_fines',
        drilldownKey: 'exec_maintenance',
      },
    ];

    baseResult.columns = [
      { key: 'area', label: 'Área / Indicador', type: 'text' },
      { key: 'currentPeriod', label: 'Período Atual', type: 'money', align: 'right', isFinancial: true },
      { key: 'previousPeriod', label: 'Período Anterior', type: 'money', align: 'right', isFinancial: true },
      { key: 'deltaPct', label: 'Variação %', type: 'percent', align: 'right', isFinancial: true },
      { key: 'operationalMetric', label: 'Indicador Operacional', type: 'text' },
    ];

    baseResult.rows = [
      {
        id: 'exec-row-rev',
        values: {
          area: 'Faturação Líquida (DRE Competência)',
          currentPeriod: currAccrual.netRevenue,
          previousPeriod: prevAccrual.netRevenue,
          deltaPct: computeDeltaPct(currAccrual.netRevenue, prevAccrual.netRevenue),
          operationalMetric: `${invoices.filter((i) => inRange(i.competenceDate || i.issueDate, start, end) && i.status !== 'cancelled').length} documentos fiscais`,
        },
        drilldownKey: 'exec_revenue',
      },
      {
        id: 'exec-row-res',
        values: {
          area: 'Resultado Líquido do Período',
          currentPeriod: currAccrual.netIncome,
          previousPeriod: prevAccrual.netIncome,
          deltaPct: computeDeltaPct(currAccrual.netIncome, prevAccrual.netIncome),
          operationalMetric: `${activeContracts.length} contratos ativos`,
        },
      },
      {
        id: 'exec-row-overdue',
        values: {
          area: 'Contas a Receber Vencidas',
          currentPeriod: overdueReceivables,
          previousPeriod: null,
          deltaPct: null,
          operationalMetric: `${overdueTxs.filter((t) => t.type === 'income').length} títulos em atraso`,
        },
        drilldownKey: 'exec_overdue',
        highlight: overdueReceivables > 0 ? 'danger' : undefined,
      },
      {
        id: 'exec-row-fleet',
        values: {
          area: 'Ocupação e Manutenção da Frota',
          currentPeriod: null,
          previousPeriod: null,
          deltaPct: null,
          operationalMetric: `${occupancyPct}% ocupação · ${maintenanceVehicles.length} em oficina`,
        },
        drilldownKey: 'exec_maintenance',
      },
    ];

    baseResult.drilldowns = {
      exec_revenue: {
        title: 'Documentos e Lançamentos de Receita do Período',
        subtitle: `Competência entre ${start} e ${end}`,
        items: [
          ...invoices
            .filter((i) => i.status !== 'draft' && i.status !== 'cancelled' && inRange(i.competenceDate || i.issueDate, start, end))
            .map((i) => ({
              id: i.id,
              label: i.documentNumber,
              moduleId: 'invoicing' as ModuleId,
              recordId: i.id,
              date: i.competenceDate || i.issueDate,
              entity: i.clientName,
              plate: i.vehiclePlate,
              status: i.status,
              amount: i.subtotalNet,
            })),
          ...transactions
            .filter((t) => t.type === 'income' && t.category !== 'deposit' && t.status !== 'cancelled' && inRange(t.competenceDate || t.date, start, end))
            .map((t) => ({
              id: t.id,
              label: t.reference,
              moduleId: 'finance' as ModuleId,
              recordId: t.id,
              date: t.competenceDate || t.date,
              entity: t.clientName,
              plate: t.vehiclePlate,
              status: t.status,
              amount: getTransactionNetTotal(t),
            })),
        ],
      },
      exec_overdue: {
        title: 'Contas em Atraso',
        subtitle: `Vencimento anterior a ${today}`,
        items: overdueTxs.map((t) => ({
          id: t.id,
          label: t.reference,
          moduleId: 'finance' as ModuleId,
          recordId: t.id,
          date: t.dueDate,
          entity: t.clientName || t.supplierName,
          plate: t.vehiclePlate,
          status: t.type === 'income' ? 'A Receber' : 'A Pagar',
          amount: getTransactionOpenBalance(t),
        })),
      },
      exec_contracts: {
        title: 'Contratos Ativos',
        subtitle: 'Locações em curso na frota',
        items: activeContracts.map((c) => ({
          id: c.id,
          label: c.contractNumber,
          moduleId: 'contracts' as ModuleId,
          recordId: c.id,
          date: c.startDate,
          entity: c.clientName,
          plate: c.vehiclePlate,
          status: c.type,
          amount: c.totalValue,
        })),
      },
      exec_maintenance: {
        title: 'Viaturas em Oficina / Manutenção',
        subtitle: 'Ordens de oficina em aberto',
        items: maintenances
          .filter((m) => m.status !== 'completed' && m.status !== 'cancelled')
          .map((m) => ({
            id: m.id,
            label: m.orderNumber || m.id,
            moduleId: 'maintenance' as ModuleId,
            recordId: m.id,
            date: m.entryDate,
            entity: m.workshop || m.supplierName || 'Oficina Interna',
            plate: m.vehiclePlate,
            status: WORKSHOP_STATUS_LABELS[m.status] || m.status,
            amount: m.cost,
          })),
      },
    };
  }

  // ==================== 2. FROTA E VIATURA INDIVIDUAL ====================
  if (filters.reportId === 'fleet_vehicle') {
    const filteredVehicles = vehicles.filter((v) => {
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && v.plate !== filters.vehiclePlate) return false;
      if (filters.status && filters.status !== 'all' && v.status !== filters.status) return false;
      return true;
    });

    const periodDays = Math.max(
      1,
      Math.round(
        (new Date(`${end}T12:00:00Z`).getTime() - new Date(`${start}T12:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24)
      ) + 1
    );

    baseResult.columns = [
      { key: 'plate', label: 'Matrícula', type: 'text' },
      { key: 'vehicle', label: 'Viatura', type: 'text' },
      { key: 'status', label: 'Situação', type: 'badge' },
      { key: 'currentKm', label: 'Km Atual', type: 'number', align: 'right' },
      { key: 'rentedDays', label: 'Dias Alug.', type: 'number', align: 'right' },
      { key: 'occupancyPct', label: 'Ocupação', type: 'percent', align: 'right' },
      { key: 'downtimeDays', label: 'Imob. (d)', type: 'number', align: 'right' },
      { key: 'expiryAlerts', label: 'Alertas Doc.', type: 'text' },
      { key: 'purchasePrice', label: 'Valor Compra', type: 'money', align: 'right', isFinancial: true },
      { key: 'revenue', label: 'Receitas', type: 'money', align: 'right', isFinancial: true },
      { key: 'fuelTolls', label: 'Comb.+Port.', type: 'money', align: 'right', isFinancial: true },
      { key: 'workshopCost', label: 'Oficina', type: 'money', align: 'right', isFinancial: true },
      { key: 'insuranceCost', label: 'Seguros', type: 'money', align: 'right', isFinancial: true },
      { key: 'costPerKm', label: 'Custo/Km', type: 'money', align: 'right', isFinancial: true },
      { key: 'netResult', label: 'Resultado', type: 'money', align: 'right', isFinancial: true },
    ];

    let totalRevenue = 0;
    let totalCosts = 0;
    let totalRentedDays = 0;
    let totalDowntime = 0;
    const mediaPhotosCount = inspections.reduce((acc, i) => acc + (i.viewPhotos?.length || 0), 0);
    const mediaVideosCount = inspections.reduce((acc, i) => acc + (i.walkaroundVideos?.length || 0), 0);

    for (const v of filteredVehicles) {
      const vContracts = contracts.filter(
        (c) => c.vehicleId === v.id && c.status !== 'cancelled' && c.startDate <= end && c.endDate >= start
      );
      let rentedDays = 0;
      for (const c of vContracts) {
        const cStart = c.startDate > start ? c.startDate : start;
        const cEnd = c.endDate < end ? c.endDate : end;
        const days = Math.max(
          0,
          Math.round(
            (new Date(`${cEnd}T12:00:00Z`).getTime() - new Date(`${cStart}T12:00:00Z`).getTime()) /
              (1000 * 60 * 60 * 24)
          ) + 1
        );
        rentedDays += days;
      }
      rentedDays = Math.min(periodDays, rentedDays);

      const vMaint = maintenances.filter(
        (m) => m.vehicleId === v.id && m.status !== 'cancelled' && inRange(m.entryDate, start, end)
      );
      const downtimeDays = round2(
        vMaint.reduce(
          (sum, m) =>
            sum +
            (typeof m.downtimeMinutes === 'number'
              ? m.downtimeMinutes / (60 * 24)
              : Number(m.downtimeDays) || 0),
          0
        )
      );

      const availableDays = Math.max(1, periodDays - Math.round(downtimeDays));
      const occupancyPct = round2(Math.min(100, (rentedDays / availableDays) * 100));

      const vTxs = transactions.filter(
        (t) =>
          t.status !== 'cancelled' &&
          t.category !== 'deposit' &&
          (t.vehicleId === v.id || t.vehiclePlate === v.plate) &&
          inRange(pickTxDateByBasis(t, filters.dateBasis), start, end)
      );
      const vSupplierInvoices = supplierInvoices.filter(
        (si) =>
          si.status !== 'cancelled' &&
          (includePending || si.status !== 'draft') &&
          (si.vehicleId === v.id || si.vehiclePlate === v.plate) &&
          inRange(si.issueDate, start, end)
      );

      const revenue = round2(
        vTxs.filter((t) => t.type === 'income').reduce((s, t) => s + getTransactionNetTotal(t), 0)
      );
      const fuelTolls = round2(
        vTxs
          .filter((t) => t.type === 'expense' && (t.category === 'fuel' || t.category === 'tolls'))
          .reduce((s, t) => s + getTransactionNetTotal(t), 0)
      );

      // Avoid double counting workshop cost between maintenance order and linked transaction/supplier invoice
      const maintLinkedTxIds = new Set(vMaint.map((m) => m.linkedTransactionId).filter(Boolean) as string[]);
      const maintLinkedInvIds = new Set(vMaint.map((m) => m.linkedSupplierInvoiceId).filter(Boolean) as string[]);
      const workshopFromOrders = vMaint.reduce((s, m) => s + (Number(m.cost) || 0), 0);
      const workshopFromUnlinkedTxs = vTxs
        .filter(
          (t) =>
            t.type === 'expense' &&
            (t.category === 'maintenance' || t.category === 'tires' || t.category === 'parts') &&
            !maintLinkedTxIds.has(t.id) &&
            !(t.supplierInvoiceId && maintLinkedInvIds.has(t.supplierInvoiceId))
        )
        .reduce((s, t) => s + getTransactionNetTotal(t), 0);
      const workshopCost = round2(workshopFromOrders + workshopFromUnlinkedTxs);

      const insuranceCost = round2(
        vTxs
          .filter((t) => t.type === 'expense' && t.category === 'insurance')
          .reduce((s, t) => s + getTransactionNetTotal(t), 0)
      );

      const totalVehicleCost = round2(fuelTolls + workshopCost + insuranceCost);
      const kmDriven = Math.max(0, (Number(v.currentKm) || 0) - (Number(v.initialKm) || 0));
      const costPerKm = kmDriven > 0 ? round2(totalVehicleCost / kmDriven) : 0;
      const netResult = round2(revenue - totalVehicleCost);

      // Document expiry alerts
      const alerts: string[] = [];
      const checkExpiry = (label: string, dt?: string) => {
        if (!dt) return;
        const diff = Math.round(
          (new Date(`${dt.slice(0, 10)}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) /
            (1000 * 60 * 60 * 24)
        );
        if (diff < 0) alerts.push(`${label} vencido`);
        else if (diff <= 30) alerts.push(`${label} em ${diff}d`);
      };
      checkExpiry('Seguro', v.insuranceExpiry);
      checkExpiry('IPO', v.inspectionExpiry);
      checkExpiry('IUC', v.iucExpiry);
      checkExpiry('TVDE', v.tvdeLicenseExpiry);

      totalRevenue = round2(totalRevenue + revenue);
      totalCosts = round2(totalCosts + totalVehicleCost);
      totalRentedDays += rentedDays;
      totalDowntime = round2(totalDowntime + downtimeDays);

      const ddKey = `plate_${v.id}`;
      const vInspections = inspections.filter((i) => i.vehicleId === v.id);
      const vClaims = claims.filter((c) => c.vehicleId === v.id);

      baseResult.drilldowns[ddKey] = {
        title: `Origem dos Totais — Viatura ${v.plate} (${v.brand} ${v.model})`,
        subtitle: `Contratos, faturas de manutenção, ordens de oficina, vistorias (${vInspections.length}) e sinistros (${vClaims.length})`,
        items: [
          ...vContracts.map((c) => ({
            id: `ct_${c.id}`,
            label: `Contrato ${c.contractNumber}`,
            moduleId: 'contracts' as ModuleId,
            recordId: c.id,
            date: c.startDate,
            entity: c.clientName,
            plate: v.plate,
            status: c.status,
            amount: c.totalValue,
            note: `${c.startDate} a ${c.endDate}`,
          })),
          ...vMaint.map((m) => ({
            id: `mt_${m.id}`,
            label: `Ordem Oficina ${m.orderNumber || m.id}`,
            moduleId: 'maintenance' as ModuleId,
            recordId: m.id,
            date: m.entryDate,
            entity: m.workshop || m.supplierName || 'Oficina Interna',
            plate: v.plate,
            status: WORKSHOP_STATUS_LABELS[m.status] || m.status,
            amount: m.cost,
            note: m.description,
          })),
          ...vSupplierInvoices.map((si) => ({
            id: `si_${si.id}`,
            label: `Fatura Fornecedor ${si.documentNumber}`,
            moduleId: 'purchasing' as ModuleId,
            recordId: si.id,
            date: si.issueDate,
            entity: si.supplierName,
            plate: v.plate,
            status: si.status,
            amount: si.totalGross,
            note: `Origem: ${(si.entryMode || 'manual').toUpperCase()}`,
          })),
          ...vTxs.map((t) => ({
            id: `tx_${t.id}`,
            label: `Lançamento ${t.reference}`,
            moduleId: 'finance' as ModuleId,
            recordId: t.id,
            date: t.competenceDate || t.date,
            entity: t.clientName || t.supplierName,
            plate: v.plate,
            status: t.status,
            amount: getTransactionNetTotal(t),
            note: t.description,
          })),
          ...vInspections.map((ins) => ({
            id: `ins_${ins.id}`,
            label: `Vistoria ${ins.inspectionNumber} (${ins.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'})`,
            moduleId: 'inspections' as ModuleId,
            recordId: ins.id,
            date: ins.dateTime.slice(0, 10),
            entity: ins.clientName || ins.staffName,
            plate: v.plate,
            status: `${ins.damageMarkers.length} dano(s)`,
            amount: null,
            note: permissions.canViewAttachments
              ? `${ins.viewPhotos?.length || 0} fotos · ${ins.walkaroundVideos?.length || 0} vídeos disponíveis na ficha`
              : 'Anexos restritos pelo perfil',
          })),
        ],
      };

      baseResult.rows.push({
        id: v.id,
        values: {
          plate: v.plate,
          vehicle: `${v.brand} ${v.model} (${v.year})`,
          status: v.status,
          currentKm: v.currentKm,
          rentedDays,
          occupancyPct,
          downtimeDays,
          expiryAlerts: alerts.length > 0 ? alerts.join(' · ') : 'Conforme',
          purchasePrice: v.purchasePrice ?? 0,
          revenue,
          fuelTolls,
          workshopCost,
          insuranceCost,
          costPerKm,
          netResult,
        },
        drilldownKey: ddKey,
        targetModule: 'vehicles',
        targetRecordId: v.id,
        highlight: alerts.some((a) => a.includes('vencido')) ? 'danger' : alerts.length > 0 ? 'warning' : undefined,
      });
    }

    baseResult.kpis = [
      { key: 'fleet_count', label: 'Viaturas Analisadas', value: filteredVehicles.length, valueType: 'number' },
      { key: 'rented_days', label: 'Total Dias Alugados', value: totalRentedDays, valueType: 'number' },
      { key: 'downtime', label: 'Dias de Imobilização', value: totalDowntime, valueType: 'number' },
      { key: 'fleet_rev', label: 'Receita da Frota', value: totalRevenue, valueType: 'money', isFinancial: true },
      { key: 'fleet_cost', label: 'Custos Operacionais', value: totalCosts, valueType: 'money', isFinancial: true },
      { key: 'fleet_res', label: 'Resultado por Frota', value: round2(totalRevenue - totalCosts), valueType: 'money', isFinancial: true },
    ];
    baseResult.summaryTotals = {
      plate: `Total (${filteredVehicles.length})`,
      rentedDays: totalRentedDays,
      downtimeDays: totalDowntime,
      revenue: totalRevenue,
      netResult: round2(totalRevenue - totalCosts),
    };
    baseResult.inspectionMediaNotice = permissions.canViewAttachments
      ? `Fotos (${mediaPhotosCount}) e vídeos (${mediaVideosCount}) de vistorias disponíveis mediante acesso na ficha da vistoria.`
      : 'Fotos e vídeos de vistorias ocultados por permissão.';
  }

  // ==================== 3. FINANCEIRO E DRE ====================
  if (filters.reportId === 'finance_dre') {
    const accrual = computePeriodAccrualSummary(start, end);

    const scopedTxs = transactions.filter((t) => {
      if (t.status === 'cancelled' || t.category === 'deposit') return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && t.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.clientId && filters.clientId !== 'all' && t.clientId !== filters.clientId) return false;
      if (filters.supplierId && filters.supplierId !== 'all' && t.supplierId !== filters.supplierId) return false;
      if (filters.costCenterId && filters.costCenterId !== 'all' && t.costCenterId !== filters.costCenterId) return false;
      if (filters.modality && filters.modality !== 'all' && t.operationType !== filters.modality) return false;
      return true;
    });

    const periodTxs = scopedTxs.filter((t) => inRange(pickTxDateByBasis(t, filters.dateBasis), start, end));

    // Realized Treasury (strictly by effective payment date in period — NEVER mixes accrual with cash)
    let realizedInflows = 0;
    let realizedOutflows = 0;
    for (const tx of scopedTxs) {
      const cashAmt = getTxCashReceiptsInPeriod(tx, start, end);
      if (cashAmt > 0) {
        if (tx.type === 'income') realizedInflows = round2(realizedInflows + cashAmt);
        else realizedOutflows = round2(realizedOutflows + cashAmt);
      }
    }

    // Projected Treasury (open balances due in period)
    const projectedInflows = round2(
      scopedTxs
        .filter((t) => t.type === 'income' && t.status !== 'paid' && inRange(t.dueDate, start, end))
        .reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );
    const projectedOutflows = round2(
      scopedTxs
        .filter((t) => t.type === 'expense' && t.status !== 'paid' && inRange(t.dueDate, start, end))
        .reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );

    const openReceivables = round2(
      scopedTxs.filter((t) => t.type === 'income').reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );
    const openPayables = round2(
      scopedTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );
    const overdueTotal = round2(
      scopedTxs
        .filter((t) => t.status !== 'paid' && (t.dueDate || '').slice(0, 10) < today)
        .reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    );

    // Refundable Deposits Map (strictly segregated from revenue!)
    const scopedDeposits = deposits.filter((d) => {
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && d.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.clientId && filters.clientId !== 'all' && d.clientId !== filters.clientId) return false;
      return true;
    });
    const depReceived = round2(scopedDeposits.reduce((s, d) => s + (Number(d.amount) || 0), 0));
    const depRefunded = round2(scopedDeposits.reduce((s, d) => s + (Number(d.refundedAmount) || 0), 0));
    const depDeducted = round2(scopedDeposits.reduce((s, d) => s + (Number(d.deductedAmount) || 0), 0));
    const depPending = round2(scopedDeposits.reduce((s, d) => s + (Number(d.remainingAmount) || 0), 0));

    baseResult.depositMap = {
      totalReceived: depReceived,
      totalHeld: depPending,
      totalDeducted: depDeducted,
      totalRefunded: depRefunded,
      totalPendingRefund: depPending,
      excludedFromRevenueNotice:
        'Cauções reembolsáveis apresentadas em mapa próprio de garantias — rigorosamente excluídas da faturação e da DRE.',
    };

    const reconciledBankCount = bankLines.filter((l) => l.status === 'matched' && inRange(l.date, start, end)).length;
    const pendingBankCount = bankLines.filter((l) => l.status === 'unmatched' && inRange(l.date, start, end)).length;

    baseResult.accrualVsCashSummary = {
      accrualRevenue: accrual.netRevenue,
      accrualNetResult: accrual.netIncome,
      realizedTreasuryInflows: realizedInflows,
      realizedTreasuryOutflows: realizedOutflows,
      realizedTreasuryNet: round2(realizedInflows - realizedOutflows),
      projectedTreasuryInflows: projectedInflows,
      projectedTreasuryOutflows: projectedOutflows,
      reconciledBankCount,
      pendingBankCount,
    };

    baseResult.kpis = [
      { key: 'dre_rev', label: 'Receita DRE (Competência)', value: accrual.netRevenue, valueType: 'money', isFinancial: true },
      { key: 'dre_res', label: 'Resultado DRE (Competência)', value: accrual.netIncome, valueType: 'money', isFinancial: true },
      { key: 'cash_in', label: 'Tesouraria Recebida (Caixa)', value: realizedInflows, valueType: 'money', isFinancial: true },
      { key: 'cash_out', label: 'Tesouraria Paga (Caixa)', value: realizedOutflows, valueType: 'money', isFinancial: true },
      { key: 'open_ar', label: 'A Receber em Aberto', value: openReceivables, valueType: 'money', isFinancial: true },
      { key: 'open_ap', label: 'A Pagar em Aberto', value: openPayables, valueType: 'money', isFinancial: true },
      { key: 'overdue', label: 'Valores Vencidos', value: overdueTotal, valueType: 'money', isFinancial: true },
      { key: 'dep_pending', label: 'Cauções por Devolver (Fora DRE)', value: depPending, valueType: 'money', isFinancial: true },
    ];

    baseResult.columns = [
      { key: 'reference', label: 'Ref.', type: 'text' },
      { key: 'typeLabel', label: 'Natureza', type: 'badge' },
      { key: 'entity', label: 'Entidade', type: 'text' },
      { key: 'plate', label: 'Matrícula', type: 'text' },
      { key: 'competenceDate', label: 'Competência', type: 'date' },
      { key: 'dueDate', label: 'Vencimento', type: 'date' },
      { key: 'paidDate', label: 'Data Pag.', type: 'date' },
      { key: 'totalAmount', label: 'Total', type: 'money', align: 'right', isFinancial: true },
      { key: 'paidAmount', label: 'Liquidado', type: 'money', align: 'right', isFinancial: true },
      { key: 'openBalance', label: 'Em Aberto', type: 'money', align: 'right', isFinancial: true },
      { key: 'status', label: 'Estado', type: 'badge' },
    ];

    for (const tx of periodTxs) {
      const total = getTransactionNetTotal(tx);
      const paid = getTransactionPaidSoFar(tx);
      const open = getTransactionOpenBalance(tx);
      const isOverdue = tx.status !== 'paid' && (tx.dueDate || '').slice(0, 10) < today && open > 0.01;
      baseResult.rows.push({
        id: tx.id,
        values: {
          reference: tx.reference,
          typeLabel: tx.type === 'income' ? 'A Receber' : 'A Pagar',
          entity: tx.clientName || tx.supplierName || tx.driverName || '—',
          plate: tx.vehiclePlate || '—',
          competenceDate: tx.competenceDate || tx.date,
          dueDate: tx.dueDate,
          paidDate: tx.paidDate || (tx.partialPayments?.length ? tx.partialPayments[tx.partialPayments.length - 1].date : '—'),
          totalAmount: total,
          paidAmount: paid,
          openBalance: open,
          status: isOverdue ? 'Vencido' : tx.status === 'paid' ? 'Liquidado' : paid > 0 ? 'Parcial' : 'Em aberto',
        },
        targetModule: 'finance',
        targetRecordId: tx.id,
        highlight: isOverdue ? 'danger' : undefined,
      });
    }

    baseResult.summaryTotals = {
      reference: `Total (${periodTxs.length})`,
      totalAmount: round2(periodTxs.reduce((s, t) => s + getTransactionNetTotal(t), 0)),
      paidAmount: round2(periodTxs.reduce((s, t) => s + getTransactionPaidSoFar(t), 0)),
      openBalance: round2(periodTxs.reduce((s, t) => s + getTransactionOpenBalance(t), 0)),
    };

    // Sub-section: DRE Lines + Sub-section: Refundable Deposits Map
    if (accrual.dre) {
      baseResult.subSections.push({
        id: 'dre_lines',
        title: 'Demonstração dos Resultados (DRE por Competência)',
        subtitle: `Regime de competência (${start} a ${end}) — separado do fluxo de caixa/tesouraria`,
        columns: [
          { key: 'label', label: 'Rubrica DRE', type: 'text' },
          { key: 'value', label: 'Montante Líquido', type: 'money', align: 'right', isFinancial: true },
          { key: 'pct', label: '% Rec. Líq.', type: 'percent', align: 'right', isFinancial: true },
          { key: 'sourcesCount', label: 'Registos', type: 'number', align: 'right' },
        ],
        rows: accrual.dre.lines.map((ln) => ({
          id: ln.key,
          values: {
            label: ln.label,
            value: ln.value,
            pct: ln.pctOfNetRevenue,
            sourcesCount: ln.sources.length,
          },
        })),
      });
    }

    baseResult.subSections.push({
      id: 'deposits_map',
      title: 'Mapa de Cauções Reembolsáveis (Separado da Faturação)',
      subtitle: 'Cauções recebidas, deduzidas, devolvidas e por devolver',
      columns: [
        { key: 'depositNumber', label: 'N.º Caução', type: 'text' },
        { key: 'clientName', label: 'Cliente', type: 'text' },
        { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
        { key: 'receivedDate', label: 'Recebida em', type: 'date' },
        { key: 'amount', label: 'Recebida', type: 'money', align: 'right', isFinancial: true },
        { key: 'deductedAmount', label: 'Deduzida', type: 'money', align: 'right', isFinancial: true },
        { key: 'refundedAmount', label: 'Devolvida', type: 'money', align: 'right', isFinancial: true },
        { key: 'remainingAmount', label: 'Por Devolver', type: 'money', align: 'right', isFinancial: true },
        { key: 'status', label: 'Estado', type: 'badge' },
      ],
      rows: scopedDeposits.map((d) => ({
        id: d.id,
        values: {
          depositNumber: d.depositNumber,
          clientName: d.clientName,
          vehiclePlate: d.vehiclePlate || '—',
          receivedDate: d.receivedDate,
          amount: d.amount,
          deductedAmount: d.deductedAmount,
          refundedAmount: d.refundedAmount,
          remainingAmount: d.remainingAmount,
          status: d.status,
        },
        targetModule: 'deposits',
        targetRecordId: d.id,
      })),
    });
  }

  // ==================== 4. CLIENTES E FORNECEDORES (INCLUDING DUAL-PROFILE) ====================
  if (filters.reportId === 'clients_suppliers') {
    baseResult.columns = [
      { key: 'name', label: 'Entidade', type: 'text' },
      { key: 'taxId', label: 'NIF/NIPC', type: 'text' },
      { key: 'profileLabel', label: 'Perfil', type: 'badge' },
      { key: 'clientContracts', label: 'Contratos (Cli.)', type: 'number', align: 'right' },
      { key: 'clientBilled', label: 'Faturado Cliente', type: 'money', align: 'right', isFinancial: true },
      { key: 'clientOpenOverdue', label: 'Atraso Cliente', type: 'money', align: 'right', isFinancial: true },
      { key: 'clientDepositsHeld', label: 'Cauções Retidas', type: 'money', align: 'right', isFinancial: true },
      { key: 'supplierDocs', label: 'Compras (Forn.)', type: 'number', align: 'right' },
      { key: 'supplierTotal', label: 'Total Compras', type: 'money', align: 'right', isFinancial: true },
      { key: 'supplierPayable', label: 'A Pagar Fornec.', type: 'money', align: 'right', isFinancial: true },
    ];

    // Build unified entities from Parties, plus any standalone Clients/Suppliers not yet linked to a Party
    const seenClientIds = new Set<string>();
    const seenSupplierIds = new Set<string>();

    interface UnifiedEntity {
      id: string;
      name: string;
      taxId: string;
      isClient: boolean;
      isSupplier: boolean;
      clientId?: string;
      supplierId?: string;
      partyId?: string;
    }
    const entities: UnifiedEntity[] = [];

    for (const p of parties) {
      const isClient = p.profiles.includes('client') || p.profiles.includes('driver');
      const isSupplier = p.profiles.includes('supplier');
      if (p.linkedClientId) seenClientIds.add(p.linkedClientId);
      if (p.linkedSupplierId) seenSupplierIds.add(p.linkedSupplierId);
      entities.push({
        id: `party_${p.id}`,
        name: p.name,
        taxId: p.taxId || '—',
        isClient,
        isSupplier,
        clientId: p.linkedClientId,
        supplierId: p.linkedSupplierId,
        partyId: p.id,
      });
    }

    for (const c of clients) {
      if (seenClientIds.has(c.id)) continue;
      // Match supplier by NIF if dual-profile exists in legacy collections
      const matchingSup = c.nif
        ? suppliers.find((s) => !seenSupplierIds.has(s.id) && s.nif && s.nif.replace(/\D/g, '') === c.nif!.replace(/\D/g, ''))
        : undefined;
      if (matchingSup) seenSupplierIds.add(matchingSup.id);
      entities.push({
        id: `cli_${c.id}`,
        name: c.name,
        taxId: c.nif || c.cpfCnpj || '—',
        isClient: true,
        isSupplier: Boolean(matchingSup),
        clientId: c.id,
        supplierId: matchingSup?.id,
      });
    }

    for (const s of suppliers) {
      if (seenSupplierIds.has(s.id)) continue;
      entities.push({
        id: `sup_${s.id}`,
        name: s.name,
        taxId: s.nif || '—',
        isClient: false,
        isSupplier: true,
        supplierId: s.id,
      });
    }

    let dualCount = 0;
    let sumClientOpen = 0;
    let sumSupplierPayable = 0;

    for (const ent of entities) {
      if (filters.clientId && filters.clientId !== 'all' && ent.clientId !== filters.clientId) continue;
      if (filters.supplierId && filters.supplierId !== 'all' && ent.supplierId !== filters.supplierId) continue;

      const entContracts = ent.clientId ? contracts.filter((c) => c.clientId === ent.clientId && c.status !== 'cancelled') : [];
      const entClientTxs = ent.clientId
        ? transactions.filter((t) => t.clientId === ent.clientId && t.type === 'income' && t.category !== 'deposit' && t.status !== 'cancelled')
        : [];
      const entDeposits = ent.clientId ? deposits.filter((d) => d.clientId === ent.clientId) : [];

      const entSupplierInvs = ent.supplierId
        ? supplierInvoices.filter((si) => si.supplierId === ent.supplierId && si.status !== 'cancelled')
        : [];
      const entSupplierTxs = ent.supplierId
        ? transactions.filter((t) => t.supplierId === ent.supplierId && t.type === 'expense' && t.status !== 'cancelled')
        : [];

      const clientBilled = round2(entClientTxs.reduce((s, t) => s + getTransactionNetTotal(t), 0));
      const clientOpenOverdue = round2(
        entClientTxs
          .filter((t) => t.status !== 'paid' && (t.dueDate || '').slice(0, 10) < today)
          .reduce((s, t) => s + getTransactionOpenBalance(t), 0)
      );
      const clientDepositsHeld = round2(entDeposits.reduce((s, d) => s + (Number(d.remainingAmount) || 0), 0));

      const supplierTotal = round2(
        entSupplierInvs.reduce((s, si) => s + (si.docType === 'credit_note' || si.docType === 'return_note' ? -si.totalGross : si.totalGross), 0)
      );
      const supplierPayable = round2(entSupplierTxs.reduce((s, t) => s + getTransactionOpenBalance(t), 0));

      if (ent.isClient && ent.isSupplier) dualCount += 1;
      sumClientOpen = round2(sumClientOpen + clientOpenOverdue);
      sumSupplierPayable = round2(sumSupplierPayable + supplierPayable);

      const profileLabel =
        ent.isClient && ent.isSupplier ? 'Cliente + Fornecedor' : ent.isClient ? 'Cliente' : 'Fornecedor';

      const ddKey = `ent_${ent.id}`;
      baseResult.drilldowns[ddKey] = {
        title: `Extrato Unificado — ${ent.name} (${profileLabel})`,
        subtitle:
          ent.isClient && ent.isSupplier
            ? 'Perfil duplo: totais de Cliente (faturação/cauções) e de Fornecedor (compras/pagamentos) apresentados separadamente.'
            : 'Movimentos associados à entidade.',
        items: [
          ...entClientTxs.map((t) => ({
            id: `c_${t.id}`,
            label: `[CLIENTE] ${t.reference}`,
            moduleId: 'finance' as ModuleId,
            recordId: t.id,
            date: t.date,
            entity: ent.name,
            plate: t.vehiclePlate,
            status: t.status,
            amount: getTransactionNetTotal(t),
            note: t.description,
          })),
          ...entSupplierInvs.map((si) => ({
            id: `s_${si.id}`,
            label: `[FORNECEDOR] ${si.documentNumber}`,
            moduleId: 'purchasing' as ModuleId,
            recordId: si.id,
            date: si.issueDate,
            entity: ent.name,
            plate: si.vehiclePlate,
            status: si.status,
            amount: si.totalGross,
            note: si.docType === 'credit_note' ? 'Nota de Crédito' : si.docType === 'return_note' ? 'Devolução' : 'Fatura Compra',
          })),
        ],
      };

      baseResult.rows.push({
        id: ent.id,
        values: {
          name: ent.name,
          taxId: ent.taxId,
          profileLabel,
          clientContracts: entContracts.length,
          clientBilled,
          clientOpenOverdue,
          clientDepositsHeld,
          supplierDocs: entSupplierInvs.length,
          supplierTotal,
          supplierPayable,
        },
        drilldownKey: ddKey,
        targetModule: ent.partyId ? 'parties' : ent.isClient ? 'clients' : 'purchasing',
        targetRecordId: ent.partyId || ent.clientId || ent.supplierId,
        highlight: ent.isClient && ent.isSupplier ? 'info' : clientOpenOverdue > 0 ? 'warning' : undefined,
      });
    }

    baseResult.kpis = [
      { key: 'ent_total', label: 'Entidades Listadas', value: baseResult.rows.length, valueType: 'number' },
      { key: 'ent_dual', label: 'Perfis Duplos (Cli+Forn)', value: dualCount, valueType: 'number' },
      { key: 'cli_overdue', label: 'Saldo em Atraso Clientes', value: sumClientOpen, valueType: 'money', isFinancial: true },
      { key: 'sup_payable', label: 'Saldo a Pagar Fornecedores', value: sumSupplierPayable, valueType: 'money', isFinancial: true },
    ];
  }

  // ==================== 5. COMPRAS E STOCK ====================
  if (filters.reportId === 'purchasing_stock') {
    const filteredSupInvs = supplierInvoices.filter((si) => {
      if (si.status === 'cancelled') return false;
      if (!includePending && si.status === 'draft') return false;
      if (!inRange(si.issueDate, start, end)) return false;
      if (filters.supplierId && filters.supplierId !== 'all' && si.supplierId !== filters.supplierId) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && si.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.costCenterId && filters.costCenterId !== 'all' && si.costCenterId !== filters.costCenterId) return false;
      return true;
    });

    const totalPurchasesGross = round2(
      filteredSupInvs.reduce((s, si) => s + (si.docType === 'credit_note' || si.docType === 'return_note' ? -si.totalGross : si.totalGross), 0)
    );
    const stockValuation = round2(
      stockParts.filter((p) => p.active).reduce((s, p) => s + (Number(p.currentQty) || 0) * (Number(p.avgUnitCost) || 0), 0)
    );
    const periodMovements = stockMovements.filter((m) => inRange(m.date, start, end));

    baseResult.kpis = [
      { key: 'purch_docs', label: 'Faturas de Compra', value: filteredSupInvs.length, valueType: 'number' },
      { key: 'purch_total', label: 'Total Compras (c/ IVA)', value: totalPurchasesGross, valueType: 'money', isFinancial: true },
      { key: 'po_open', label: 'Encomendas Ativas', value: purchaseOrders.filter((p) => p.status !== 'received' && p.status !== 'cancelled').length, valueType: 'number' },
      { key: 'stock_val', label: 'Valorização do Stock', value: stockValuation, valueType: 'money', isFinancial: true },
      { key: 'stock_movs', label: 'Movimentos de Stock', value: periodMovements.length, valueType: 'number' },
    ];

    baseResult.columns = [
      { key: 'documentNumber', label: 'Documento', type: 'text' },
      { key: 'issueDate', label: 'Emissão', type: 'date' },
      { key: 'supplierName', label: 'Fornecedor', type: 'text' },
      { key: 'entryMode', label: 'Entrada', type: 'badge' },
      { key: 'vehiclePlate', label: 'Matrícula / OS', type: 'text' },
      { key: 'subtotalNet', label: 'Base s/ IVA', type: 'money', align: 'right', isFinancial: true },
      { key: 'totalVat', label: 'IVA', type: 'money', align: 'right', isFinancial: true },
      { key: 'totalGross', label: 'Total', type: 'money', align: 'right', isFinancial: true },
      { key: 'linkedFinance', label: 'Financeiro', type: 'text' },
      { key: 'status', label: 'Estado', type: 'badge' },
    ];

    baseResult.rows = filteredSupInvs.map((si) => ({
      id: si.id,
      values: {
        documentNumber: si.documentNumber,
        issueDate: si.issueDate,
        supplierName: si.supplierName,
        entryMode: (si.entryMode || 'manual').toUpperCase(),
        vehiclePlate: [si.vehiclePlate, si.workOrderNumber].filter(Boolean).join(' · ') || '—',
        subtotalNet: si.subtotalNet,
        totalVat: si.totalVat,
        totalGross: si.totalGross,
        linkedFinance: si.linkedTransactionId ? 'Ligado (AP único)' : 'Pendente',
        status: si.status,
      },
      targetModule: 'purchasing',
      targetRecordId: si.id,
    }));

    baseResult.summaryTotals = {
      documentNumber: `Total (${filteredSupInvs.length})`,
      totalGross: totalPurchasesGross,
    };

    baseResult.subSections.push({
      id: 'stock_movements',
      title: 'Movimentos de Stock e Peças Aplicadas por Ordem de Oficina',
      columns: [
        { key: 'date', label: 'Data', type: 'date' },
        { key: 'partSku', label: 'SKU', type: 'text' },
        { key: 'partName', label: 'Peça', type: 'text' },
        { key: 'movementType', label: 'Tipo', type: 'badge' },
        { key: 'quantity', label: 'Qtd', type: 'number', align: 'right' },
        { key: 'totalCost', label: 'Custo Total', type: 'money', align: 'right', isFinancial: true },
        { key: 'referenceLabel', label: 'Ordem / Doc.', type: 'text' },
        { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
      ],
      rows: periodMovements.map((m) => ({
        id: m.id,
        values: {
          date: m.date,
          partSku: m.partSku,
          partName: m.partName,
          movementType: m.movementType === 'in' ? 'Entrada' : m.movementType === 'out' ? 'Saída/Aplicação' : 'Ajuste',
          quantity: m.quantity,
          totalCost: m.totalCost,
          referenceLabel: m.referenceLabel || '—',
          vehiclePlate: m.vehiclePlate || '—',
        },
        targetModule: m.referenceType === 'work_order' ? 'maintenance' : 'purchasing',
        targetRecordId: m.referenceId,
      })),
    });
  }

  // ==================== 6. VENDAS DE VIATURAS (SEMINOVOS) ====================
  if (filters.reportId === 'vehicle_sales') {
    const filteredDeals = vehicleSales.filter((d) => {
      if (d.status === 'cancelled' || d.returnedToFleetAt) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && d.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.status && filters.status !== 'all' && normalizeSeminovosState(d.status) !== filters.status) return false;
      return true;
    });

    baseResult.columns = [
      { key: 'dealNumber', label: 'Ficha', type: 'text' },
      { key: 'plate', label: 'Matrícula', type: 'text' },
      { key: 'vehicleLabel', label: 'Viatura', type: 'text' },
      { key: 'stateLabel', label: 'Estado', type: 'badge' },
      { key: 'daysInStock', label: 'Dias Stock', type: 'number', align: 'right' },
      { key: 'purchasePrice', label: 'Compra', type: 'money', align: 'right', isFinancial: true },
      { key: 'prepCost', label: 'Preparação', type: 'money', align: 'right', isFinancial: true },
      { key: 'effectiveSale', label: 'Preço Venda', type: 'money', align: 'right', isFinancial: true },
      { key: 'tradeIn', label: 'Retoma', type: 'money', align: 'right', isFinancial: true },
      { key: 'margin', label: 'Margem Est.', type: 'money', align: 'right', isFinancial: true },
      { key: 'openInst', label: 'Prestações Aberto', type: 'money', align: 'right', isFinancial: true },
    ];

    let sumMargin = 0;
    let sumSales = 0;
    let inStockCount = 0;

    for (const deal of filteredDeals) {
      const vehicle = vehicles.find((v) => v.id === deal.vehicleId);
      const fin = computeSeminovosFinancials({
        vehicle,
        deal,
        maintenances,
        transactions,
        supplierInvoices,
        canViewFinancials: true, // redacted afterwards by redactReportForPermissions
        asOfDate: today,
      });
      const state = normalizeSeminovosState(deal.status);
      if (state !== 'sold') inStockCount += 1;
      else sumSales = round2(sumSales + fin.effectiveSalePrice);
      sumMargin = round2(sumMargin + (fin.estimatedMargin || 0));

      baseResult.rows.push({
        id: deal.id,
        values: {
          dealNumber: deal.dealNumber,
          plate: deal.vehiclePlate,
          vehicleLabel: deal.vehicleLabel,
          stateLabel: SEMINOVOS_STATE_META[state].label,
          daysInStock: fin.daysInStock,
          purchasePrice: fin.purchasePrice ?? 0,
          prepCost: fin.totalPreparationCost ?? 0,
          effectiveSale: fin.effectiveSalePrice,
          tradeIn: fin.tradeInValue,
          margin: fin.estimatedMargin ?? 0,
          openInst: fin.openInstallmentsAmount,
        },
        targetModule: 'vehicle_sales',
        targetRecordId: deal.id,
      });
    }

    baseResult.kpis = [
      { key: 'semi_stock', label: 'Viaturas em Stock Seminovos', value: inStockCount, valueType: 'number' },
      { key: 'semi_sold_val', label: 'Volume de Vendas Concluídas', value: sumSales, valueType: 'money', isFinancial: true },
      { key: 'semi_margin', label: 'Margem Total Estimada', value: sumMargin, valueType: 'money', isFinancial: true },
    ];
  }

  // ==================== 7. LOCAÇÕES E RESERVAS ====================
  if (filters.reportId === 'rentals_reservations') {
    const filteredContracts = contracts.filter((c) => {
      const refDate =
        filters.dateBasis === 'return' ? c.endDate : filters.dateBasis === 'delivery' ? c.startDate : c.startDate;
      if (!inRange(refDate, start, end) && !(c.startDate <= end && c.endDate >= start)) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && c.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.clientId && filters.clientId !== 'all' && c.clientId !== filters.clientId) return false;
      if (filters.modality && filters.modality !== 'all' && c.type !== filters.modality) return false;
      if (filters.status && filters.status !== 'all' && c.status !== filters.status) return false;
      return true;
    });

    const sumBilled = round2(filteredContracts.reduce((s, c) => s + (Number(c.totalValue) || 0), 0));
    const sumPaid = round2(filteredContracts.reduce((s, c) => s + (Number(c.amountPaid) || 0), 0));
    const sumOpen = round2(
      filteredContracts.reduce((s, c) => s + Math.max(0, (Number(c.totalValue) || 0) - (Number(c.amountPaid) || 0)), 0)
    );

    baseResult.kpis = [
      { key: 'rent_total', label: 'Contratos / Reservas', value: filteredContracts.length, valueType: 'number' },
      { key: 'rent_active', label: 'Ativos', value: filteredContracts.filter((c) => c.status === 'active').length, valueType: 'number' },
      { key: 'rent_reserved', label: 'Reservas Confirmadas', value: filteredContracts.filter((c) => c.status === 'reserved').length, valueType: 'number' },
      { key: 'rent_cancelled', label: 'Cancelados', value: filteredContracts.filter((c) => c.status === 'cancelled').length, valueType: 'number' },
      { key: 'rent_billed', label: 'Total Faturado', value: sumBilled, valueType: 'money', isFinancial: true },
      { key: 'rent_open', label: 'Saldo em Aberto', value: sumOpen, valueType: 'money', isFinancial: true },
    ];

    baseResult.columns = [
      { key: 'contractNumber', label: 'Contrato', type: 'text' },
      { key: 'modality', label: 'Modalidade', type: 'badge' },
      { key: 'templateName', label: 'Modelo Utilizado', type: 'text' },
      { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
      { key: 'clientName', label: 'Cliente', type: 'text' },
      { key: 'period', label: 'Entrega → Devolução', type: 'text' },
      { key: 'rateAmount', label: 'Diária/Taxa', type: 'money', align: 'right', isFinancial: true },
      { key: 'extrasTotal', label: 'Extras', type: 'money', align: 'right', isFinancial: true },
      { key: 'depositAmount', label: 'Caução', type: 'money', align: 'right', isFinancial: true },
      { key: 'totalValue', label: 'Faturado', type: 'money', align: 'right', isFinancial: true },
      { key: 'amountPaid', label: 'Pago', type: 'money', align: 'right', isFinancial: true },
      { key: 'openBalance', label: 'Em Aberto', type: 'money', align: 'right', isFinancial: true },
      { key: 'status', label: 'Estado', type: 'badge' },
    ];

    baseResult.rows = filteredContracts.map((c) => {
      const open = round2(Math.max(0, (Number(c.totalValue) || 0) - (Number(c.amountPaid) || 0)));
      const delayed = c.status === 'active' && c.endDate < today;
      return {
        id: c.id,
        values: {
          contractNumber: c.contractNumber,
          modality: c.type.toUpperCase(),
          templateName: c.templateName || c.signedTemplateName || 'Padrão',
          vehiclePlate: c.vehiclePlate,
          clientName: c.clientName,
          period: `${c.startDate} → ${c.endDate}`,
          rateAmount: c.rateAmount,
          extrasTotal: c.extrasTotal || 0,
          depositAmount: c.depositAmount,
          totalValue: c.totalValue,
          amountPaid: c.amountPaid || 0,
          openBalance: open,
          status: delayed ? 'Atraso na Devolução' : c.status,
        },
        targetModule: 'contracts',
        targetRecordId: c.id,
        highlight: delayed ? 'danger' : undefined,
      };
    });

    baseResult.summaryTotals = {
      contractNumber: `Total (${filteredContracts.length})`,
      totalValue: sumBilled,
      amountPaid: sumPaid,
      openBalance: sumOpen,
    };
  }

  // ==================== 8. TVDE E MOTORISTAS ====================
  if (filters.reportId === 'tvde_drivers') {
    const filteredSettlements = driverSettlements.filter((s) => {
      if (!(s.periodStart <= end && s.periodEnd >= start)) return false;
      if (filters.driverId && filters.driverId !== 'all' && s.driverId !== filters.driverId) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && s.vehiclePlate !== filters.vehiclePlate) return false;
      if (filters.status && filters.status !== 'all' && s.status !== filters.status) return false;
      return true;
    });

    baseResult.columns = [
      { key: 'settlementNumber', label: 'Acerto', type: 'text' },
      { key: 'period', label: 'Semana', type: 'text' },
      { key: 'driverName', label: 'Motorista', type: 'text' },
      { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
      { key: 'importBase', label: 'Base Importada', type: 'badge' },
      { key: 'platformsTotal', label: 'Uber+Bolt+Eats', type: 'money', align: 'right', isFinancial: true },
      { key: 'tipsIncentives', label: 'Gorj.+Inc.', type: 'money', align: 'right', isFinancial: true },
      { key: 'platformFees', label: 'Com. Plat.', type: 'money', align: 'right', isFinancial: true },
      { key: 'companyShare', label: 'Com. SAF', type: 'money', align: 'right', isFinancial: true },
      { key: 'weeklyRent', label: 'Aluguer', type: 'money', align: 'right', isFinancial: true },
      { key: 'fuelTolls', label: 'Comb.+VV', type: 'money', align: 'right', isFinancial: true },
      { key: 'advancesAdj', label: 'Adiant./Aj.', type: 'money', align: 'right', isFinancial: true },
      { key: 'netSettlement', label: 'Líquido Acerto', type: 'money', align: 'right', isFinancial: true },
      { key: 'financeReconcile', label: 'Concil. AP/AR', type: 'text' },
      { key: 'status', label: 'Estado', type: 'badge' },
    ];

    let sumNetSettlement = 0;
    let sumLinkedFinance = 0;
    let reconciledCount = 0;

    for (const s of filteredSettlements) {
      const linkedTx = transactions.find(
        (t) =>
          t.status !== 'cancelled' &&
          (t.id === s.linkedTransactionId || t.linkedSettlementId === s.id)
      );
      const expectedAbs = round2(Math.abs(s.netSettlement));
      const txAbs = linkedTx ? getTransactionNetTotal(linkedTx) : 0;
      const isReconciled = Boolean(linkedTx && Math.abs(expectedAbs - txAbs) < 0.02);
      if (isReconciled) reconciledCount += 1;

      sumNetSettlement = round2(sumNetSettlement + s.netSettlement);
      if (linkedTx) {
        sumLinkedFinance = round2(
          sumLinkedFinance + (linkedTx.type === 'expense' ? txAbs : -txAbs)
        );
      }

      const ddKey = `tvde_${s.id}`;
      baseResult.drilldowns[ddKey] = {
        title: `Conciliação Acerto Semanal ${s.settlementNumber || s.id} — ${s.driverName}`,
        subtitle: s.platformCommissionAlreadyDeducted
          ? 'Base importada já LÍQUIDA das comissões Uber/Bolt (sem duplo desconto).'
          : 'Base importada BRUTA (comissões da plataforma deduzidas no cálculo).',
        items: [
          {
            id: `stl_${s.id}`,
            label: `Acerto ${s.settlementNumber || s.id}`,
            moduleId: 'tvde',
            recordId: s.id,
            date: s.periodEnd,
            entity: s.driverName,
            plate: s.vehiclePlate,
            status: `${s.approvalStatus || 'pending'} / ${s.status}`,
            amount: s.netSettlement,
            note: s.netSettlement >= 0 ? 'A pagar ao motorista' : 'A receber do motorista',
          },
          ...(linkedTx
            ? [
                {
                  id: `tx_${linkedTx.id}`,
                  label: `Lançamento Financeiro ${linkedTx.reference}`,
                  moduleId: 'finance' as ModuleId,
                  recordId: linkedTx.id,
                  date: linkedTx.dueDate,
                  entity: linkedTx.driverName || linkedTx.clientName || linkedTx.supplierName,
                  plate: linkedTx.vehiclePlate,
                  status: linkedTx.type === 'expense' ? 'Conta a Pagar' : 'Conta a Receber',
                  amount: getTransactionNetTotal(linkedTx),
                  note: isReconciled ? 'Valor 100% conciliado com o acerto' : `Divergência: ${(expectedAbs - txAbs).toFixed(2)} €`,
                },
              ]
            : []),
        ],
      };

      baseResult.rows.push({
        id: s.id,
        values: {
          settlementNumber: s.settlementNumber || s.id,
          period: `${s.periodStart} a ${s.periodEnd}`,
          driverName: s.driverName,
          vehiclePlate: s.vehiclePlate || '—',
          importBase: s.platformCommissionAlreadyDeducted === false ? 'Bruta (deduz plat.)' : 'Líquida (s/ duplo desc.)',
          platformsTotal: round2((s.uberGross || 0) + (s.boltGross || 0) + (s.uberEatsGross || 0)),
          tipsIncentives: round2((s.tips || 0) + (s.incentives || 0)),
          platformFees: s.platformFeesTotal || 0,
          companyShare: s.companyShare || 0,
          weeklyRent: s.weeklyRent || 0,
          fuelTolls: round2((s.fuelCost || 0) + (s.tollsCost || 0)),
          advancesAdj: round2((s.advances || 0) - (s.otherAdjustments || 0)),
          netSettlement: s.netSettlement,
          financeReconcile: linkedTx
            ? isReconciled
              ? `Conciliado (${linkedTx.reference})`
              : `Divergente (${linkedTx.reference})`
            : 'Sem lançamento AP/AR',
          status: `${s.approvalStatus === 'approved' ? 'Aprovado' : 'Pendente'} · ${s.status === 'settled' ? 'Liquidado' : 'Aberto'}`,
        },
        drilldownKey: ddKey,
        targetModule: 'tvde',
        targetRecordId: s.id,
        highlight: !isReconciled ? 'warning' : undefined,
      });
    }

    baseResult.kpis = [
      { key: 'tvde_count', label: 'Acertos Semanais', value: filteredSettlements.length, valueType: 'number' },
      { key: 'tvde_net', label: 'Líquido Total Acertos', value: sumNetSettlement, valueType: 'money', isFinancial: true },
      { key: 'tvde_fin', label: 'Total Lançado em AP/AR', value: sumLinkedFinance, valueType: 'money', isFinancial: true },
      {
        key: 'tvde_rec',
        label: 'Conciliados c/ Financeiro',
        value: `${reconciledCount} / ${filteredSettlements.length}`,
        valueType: 'text',
      },
    ];
    baseResult.summaryTotals = {
      settlementNumber: `Total (${filteredSettlements.length})`,
      netSettlement: sumNetSettlement,
    };
  }

  // ==================== 9. OFICINA, SEGUROS, MULTAS E PORTAGENS ====================
  if (filters.reportId === 'workshop_insurance_fines') {
    const filteredMaint = maintenances.filter((m) => {
      if (m.status === 'cancelled') return false;
      if (!inRange(m.entryDate, start, end)) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && m.vehiclePlate !== filters.vehiclePlate) return false;
      return true;
    });
    const filteredFines = finesTolls.filter((f) => {
      if (f.status === 'cancelled') return false;
      if (!inRange(f.infractionDateTime.slice(0, 10), start, end)) return false;
      if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && f.vehiclePlate !== filters.vehiclePlate) return false;
      return true;
    });
    const unassociatedFines = filteredFines.filter((f) => !f.identifiedDriverId && !f.contractId);
    const pendingIndemnities = round2(
      claims
        .filter((c) => c.status !== 'indemnified' && c.status !== 'closed' && c.status !== 'rejected')
        .reduce((s, c) => s + Math.max(0, (Number(c.estimatedRepairCost) || 0) - (Number(c.approvedIndemnity) || 0)), 0)
    );

    baseResult.kpis = [
      { key: 'wo_count', label: 'Ordens de Oficina', value: filteredMaint.length, valueType: 'number' },
      { key: 'wo_cost', label: 'Custo Total Oficina', value: round2(filteredMaint.reduce((s, m) => s + (Number(m.cost) || 0), 0)), valueType: 'money', isFinancial: true },
      { key: 'ins_policies', label: 'Apólices Ativas', value: policies.filter((p) => p.status === 'active' || p.status === 'expiring').length, valueType: 'number' },
      { key: 'claims_indem', label: 'Indemnizações Pendentes', value: pendingIndemnities, valueType: 'money', isFinancial: true },
      { key: 'fines_unassoc', label: 'Multas/Port. Não Associadas', value: unassociatedFines.length, valueType: 'number' },
    ];

    baseResult.columns = [
      { key: 'orderNumber', label: 'Ordem', type: 'text' },
      { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
      { key: 'entryDate', label: 'Entrada', type: 'date' },
      { key: 'workshop', label: 'Oficina / Fornecedor', type: 'text' },
      { key: 'downtime', label: 'Imobilização', type: 'text' },
      { key: 'partsCost', label: 'Peças', type: 'money', align: 'right', isFinancial: true },
      { key: 'laborCost', label: 'Mão Obra / Serv.', type: 'money', align: 'right', isFinancial: true },
      { key: 'cost', label: 'Custo Total', type: 'money', align: 'right', isFinancial: true },
      { key: 'status', label: 'Estado', type: 'badge' },
    ];

    baseResult.rows = filteredMaint.map((m) => ({
      id: m.id,
      values: {
        orderNumber: m.orderNumber || m.id,
        vehiclePlate: m.vehiclePlate,
        entryDate: m.entryDate,
        workshop: m.workshop || m.supplierName || 'Oficina Interna',
        downtime:
          typeof m.downtimeMinutes === 'number'
            ? `${Math.floor(m.downtimeMinutes / 60)}h${String(m.downtimeMinutes % 60).padStart(2, '0')}`
            : `${m.downtimeDays || 0}d`,
        partsCost: m.partsCost || 0,
        laborCost: round2((m.laborCost || 0) + (m.externalServicesCost || 0)),
        cost: m.cost,
        status: WORKSHOP_STATUS_LABELS[m.status] || m.status,
      },
      targetModule: 'maintenance',
      targetRecordId: m.id,
    }));

    baseResult.subSections.push({
      id: 'fines_tolls_section',
      title: 'Multas e Portagens (Destacando Movimentos Não Associados)',
      columns: [
        { key: 'processNumber', label: 'Processo', type: 'text' },
        { key: 'recordType', label: 'Tipo', type: 'badge' },
        { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
        { key: 'date', label: 'Data/Hora', type: 'date' },
        { key: 'driverOrContract', label: 'Condutor / Contrato', type: 'text' },
        { key: 'amount', label: 'Valor', type: 'money', align: 'right', isFinancial: true },
        { key: 'status', label: 'Estado', type: 'badge' },
      ],
      rows: filteredFines.map((f) => {
        const unassoc = !f.identifiedDriverId && !f.contractId;
        return {
          id: f.id,
          values: {
            processNumber: f.processNumber,
            recordType: f.recordType === 'fine' ? 'Multa' : 'Portagem',
            vehiclePlate: f.vehiclePlate,
            date: f.infractionDateTime.slice(0, 16).replace('T', ' '),
            driverOrContract: unassoc
              ? 'NÃO ASSOCIADO (Requer revisão)'
              : [f.identifiedDriverName, f.contractNumber].filter(Boolean).join(' · '),
            amount: f.totalToCharge ?? f.amount,
            status: f.status,
          },
          targetModule: 'fines_tolls',
          targetRecordId: f.id,
          highlight: unassoc ? 'danger' : undefined,
        };
      }),
    });

    baseResult.subSections.push({
      id: 'insurance_section',
      title: 'Seguros, Vencimentos e Sinistros',
      columns: [
        { key: 'ref', label: 'Apólice / Sinistro', type: 'text' },
        { key: 'vehiclePlate', label: 'Matrícula', type: 'text' },
        { key: 'insurer', label: 'Seguradora', type: 'text' },
        { key: 'date', label: 'Vencimento / Data', type: 'date' },
        { key: 'amount', label: 'Prémio / Indem. Pend.', type: 'money', align: 'right', isFinancial: true },
        { key: 'status', label: 'Estado', type: 'badge' },
      ],
      rows: [
        ...policies.map((p) => ({
          id: `pol_${p.id}`,
          values: {
            ref: `Apólice ${p.policyNumber}`,
            vehiclePlate: p.vehiclePlate,
            insurer: p.insurerName,
            date: p.expiryDate,
            amount: p.premiumAmount,
            status: p.status,
          },
          targetModule: 'insurance' as ModuleId,
          targetRecordId: p.id,
        })),
        ...claims.map((c) => ({
          id: `clm_${c.id}`,
          values: {
            ref: `Sinistro ${c.claimNumber}`,
            vehiclePlate: c.vehiclePlate,
            insurer: c.insurerName,
            date: c.accidentDateTime.slice(0, 10),
            amount: Math.max(0, (c.estimatedRepairCost || 0) - (c.approvedIndemnity || 0)),
            status: c.status,
          },
          targetModule: 'insurance' as ModuleId,
          targetRecordId: c.id,
        })),
      ],
    });
  }

  // ==================== 10. INTEGRAÇÕES, WEBSITE E AUDITORIA ====================
  if (filters.reportId === 'integrations_website_audit') {
    const platforms: IntegrationPlatform[] = ['uber', 'bolt', 'prio', 'galp', 'via_verde', 'cartrack'];
    baseResult.columns = [
      { key: 'platform', label: 'Integração', type: 'text' },
      { key: 'lastSync', label: 'Última Sincronização', type: 'text' },
      { key: 'importedRows', label: 'Registos Importados', type: 'number', align: 'right' },
      { key: 'errors', label: 'Erros', type: 'number', align: 'right' },
      { key: 'divergences', label: 'Divergências', type: 'number', align: 'right' },
      { key: 'toReconcile', label: 'Por Conciliar', type: 'number', align: 'right' },
      { key: 'availability', label: 'Disponibilidade de Dados', type: 'badge' },
    ];

    baseResult.rows = platforms.map((plat) => {
      const cfg = bundle.integrationConfigs.find((c) => c.platform === plat);
      const logs = integrationSyncLogs
        .filter((l) => l.platform === plat)
        .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
      const recs = integrationRecords.filter((r) => r.platform === plat && inRange(r.recordDate, start, end));
      const errors = logs.reduce((s, l) => s + (l.errorCount || 0), 0);
      const divergences = recs.filter((r) => r.matchStatus === 'divergence').length;
      const toReconcile = recs.filter((r) => r.matchStatus === 'unmatched' || r.matchStatus === 'divergence').length;
      const hasData = recs.length > 0 || logs.length > 0;
      return {
        id: plat,
        values: {
          platform: plat.toUpperCase().replace('_', ' '),
          lastSync: cfg?.lastSyncAt?.slice(0, 16).replace('T', ' ') || logs[0]?.completedAt?.slice(0, 16).replace('T', ' ') || 'Nunca sincronizada',
          importedRows: recs.length,
          errors,
          divergences,
          toReconcile,
          availability: hasData ? 'Com dados' : 'Sem dados ainda',
        },
        targetModule: 'integrations',
        highlight: errors > 0 || divergences > 0 ? 'warning' : undefined,
      };
    });

    const periodInquiries = websiteInquiries.filter((w) =>
      inRange(typeof w.createdAt === 'string' ? w.createdAt : w.consentTimestamp, start, end)
    );
    const convertedInquiries = periodInquiries.filter((w) => w.status === 'converted').length;
    const conversionRate =
      periodInquiries.length > 0 ? round2((convertedInquiries / periodInquiries.length) * 100) : 0;

    baseResult.kpis = [
      {
        key: 'int_active',
        label: 'Integrações c/ Dados',
        value: `${baseResult.rows.filter((r) => r.values.availability === 'Com dados').length} / ${platforms.length}`,
        valueType: 'text',
      },
      { key: 'web_inquiries', label: 'Pedidos Website', value: periodInquiries.length, valueType: 'number' },
      { key: 'web_conv', label: 'Taxa de Conversão Website', value: conversionRate, valueType: 'percent' },
      {
        key: 'audit_events',
        label: 'Eventos de Auditoria',
        value: permissions.canViewAudit ? auditLogs.length : 'Restrito',
        valueType: permissions.canViewAudit ? 'number' : 'text',
      },
    ];

    baseResult.subSections.push({
      id: 'website_section',
      title: 'Website Comercial — Pedidos de Reserva e Orçamento',
      columns: [
        { key: 'date', label: 'Data', type: 'date' },
        { key: 'customerName', label: 'Cliente', type: 'text' },
        { key: 'modality', label: 'Modalidade', type: 'badge' },
        { key: 'vehicleLabel', label: 'Viatura', type: 'text' },
        { key: 'status', label: 'Estado', type: 'badge' },
      ],
      rows: periodInquiries.map((w) => ({
        id: w.id,
        values: {
          date: (w.consentTimestamp || '').slice(0, 10),
          customerName: w.customerName,
          modality: (w.modality || w.inquiryType).toUpperCase(),
          vehicleLabel: w.vehicleLabel || w.vehiclePlate || 'Geral',
          status: w.status,
        },
        targetModule: 'website',
        targetRecordId: w.id,
      })),
    });

    baseResult.subSections.push({
      id: 'audit_section',
      title: permissions.canViewAudit
        ? 'Auditoria do Sistema (Ações Registadas no Período)'
        : 'Auditoria do Sistema (Acesso Restrito pelo Perfil)',
      columns: [
        { key: 'timestamp', label: 'Data/Hora', type: 'text' },
        { key: 'actorName', label: 'Utilizador', type: 'text' },
        { key: 'module', label: 'Módulo', type: 'badge' },
        { key: 'action', label: 'Ação', type: 'badge' },
        { key: 'recordLabel', label: 'Registo Afetado', type: 'text' },
        { key: 'changedFields', label: 'Campos Alterados', type: 'text' },
      ],
      rows: permissions.canViewAudit
        ? auditLogs
            .filter((a) => inRange(a.utcTimestamp || (typeof a.createdAt === 'string' ? a.createdAt : today), start, end))
            .slice(0, 100)
            .map((a) => ({
              id: a.id,
              values: {
                timestamp: (a.utcTimestamp || '').slice(0, 19).replace('T', ' '),
                actorName: a.actorName,
                module: a.module,
                action: a.action,
                recordLabel: a.recordLabel,
                changedFields: (a.changedFields || []).join(', ') || a.details || '—',
              },
              targetModule: 'audit',
              targetRecordId: a.id,
            }))
        : [],
    });
  }

  // Apply deterministic sorting BEFORE redaction so Screen, PDF, Excel, and CSV match 100%
  baseResult.rows = sortRows(baseResult.rows, filters.sortBy, filters.sortDir || 'desc');

  // Strictly redact restricted financial/attachment/audit fields
  return redactReportForPermissions(baseResult, permissions);
}
