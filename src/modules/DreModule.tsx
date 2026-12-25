import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Car,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Info,
  RotateCcw,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { computeSmartDre, getDrePeriodRange } from '../lib/dreEngine';
import { MultiMonthProrationRule } from '../lib/smartFinanceEngine';
import { exportDrePDF, exportToCSV, exportToExcel } from '../lib/exportUtils';
import { DreLineItem, DrePeriodKind, ModuleId, OperationType } from '../types/erp';
import { Modal } from '../components/Modal';

interface Props {
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const PERIOD_LABELS: Array<{ id: DrePeriodKind; label: string }> = [
  { id: 'day', label: 'Dia' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mês' },
  { id: 'quarter', label: 'Trimestre' },
  { id: 'year', label: 'Ano' },
];

const OPERATION_LABELS: Array<{ id: OperationType | 'all'; label: string }> = [
  { id: 'all', label: 'Todos os Tipos de Operação' },
  { id: 'rental', label: 'Aluguer Particular' },
  { id: 'tvde', label: 'TVDE (Uber / Bolt)' },
  { id: 'uber_eats', label: 'Uber Eats / Entregas' },
  { id: 'slot', label: 'SLOT' },
  { id: 'vehicle_sale', label: 'Compra e Venda de Viaturas' },
  { id: 'workshop', label: 'Oficina & Reparações' },
  { id: 'admin', label: 'Administração' },
  { id: 'marketing', label: 'Marketing' },
];

export const DreModule: React.FC<Props> = ({ onNavigateModule }) => {
  const {
    visibleCompanies,
    activeCompany,
    setActiveCompanyId,
    language,
    hasPermission,
    vehicles,
    clients,
    costCenters,
    invoices,
    transactions,
    journalEntries,
    maintenances,
    tvdeEarnings,
    deposits,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const fmt = (v: number) => formatCurrency(v, language, cur);
  const canExport = hasPermission('dre', 'export');

  const today = new Date().toISOString().slice(0, 10);

  // All 12 required DRE filters: Dia/Semana/Mês/Trimestre/Ano + Empresa, Filial, Matrícula, Motorista, Cliente, Centro de Custo, Tipo de Operação
  const [periodKind, setPeriodKind] = useState<DrePeriodKind>('month');
  const [referenceDate, setReferenceDate] = useState<string>(today);
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [vehiclePlateFilter, setVehiclePlateFilter] = useState<string>('all');
  const [driverFilter, setDriverFilter] = useState<string>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [costCenterFilter, setCostCenterFilter] = useState<string>('all');
  const [operationFilter, setOperationFilter] = useState<OperationType | 'all'>('all');
  const [prorationRule, setProrationRule] = useState<MultiMonthProrationRule>(
    activeCompany.financeAccountingRules?.multiMonthRevenueRule || 'prorate_by_days'
  );

  const [drillLine, setDrillLine] = useState<DreLineItem | null>(null);

  const drivers = useMemo(
    () => clients.filter((c) => c.type === 'driver' || c.type === 'both' || Boolean(c.tvdeProfile)),
    [clients]
  );
  const activeBranches = useMemo(
    () => (activeCompany.branches || []).filter((b) => b.active),
    [activeCompany.branches]
  );

  const range = useMemo(
    () => getDrePeriodRange(periodKind, referenceDate),
    [periodKind, referenceDate]
  );

  const report = useMemo(() => {
    return computeSmartDre({
      filters: {
        periodKind,
        referenceDate,
        companyId: activeCompany.id,
        branchId: branchFilter !== 'all' ? branchFilter : undefined,
        vehiclePlate: vehiclePlateFilter !== 'all' ? vehiclePlateFilter : undefined,
        driverId: driverFilter !== 'all' ? driverFilter : undefined,
        clientId: clientFilter !== 'all' ? clientFilter : undefined,
        costCenterId: costCenterFilter !== 'all' ? costCenterFilter : undefined,
        operationType: operationFilter !== 'all' ? operationFilter : undefined,
        prorationRule,
      },
      invoices,
      transactions,
      journalEntries,
      maintenances,
      tvdeEarnings,
      deposits,
      vehicles,
    });
  }, [
    periodKind,
    referenceDate,
    activeCompany.id,
    branchFilter,
    vehiclePlateFilter,
    driverFilter,
    clientFilter,
    costCenterFilter,
    operationFilter,
    prorationRule,
    invoices,
    transactions,
    journalEntries,
    maintenances,
    tvdeEarnings,
    deposits,
    vehicles,
  ]);

  const netRevenue = report.netRevenue;
  const grossMargin = report.grossMargin;
  const ebitda = report.ebitda;
  const netResult = report.netIncome;
  const netMarginPct = report.netMarginPct;

  const chartData = useMemo(
    () => [
      { name: 'Rec. Líquida', value: netRevenue, color: '#C6A15B' },
      { name: 'Margem Bruta', value: grossMargin, color: '#10B981' },
      { name: 'EBITDA', value: ebitda, color: '#3B82F6' },
      {
        name: 'Res. Líquido',
        value: netResult,
        color: netResult >= 0 ? '#059669' : '#DC2626',
      },
      {
        name: 'Caixa Líq.',
        value: report.cashBridge.realizedCashFlowNet,
        color: '#71717A',
      },
    ],
    [netRevenue, grossMargin, ebitda, netResult, report.cashBridge.realizedCashFlowNet]
  );

  const filterSummary = [
    activeCompany.tradeName,
    branchFilter !== 'all' ? `Filial ${branchFilter}` : null,
    vehiclePlateFilter !== 'all' ? `Matrícula ${vehiclePlateFilter}` : null,
    driverFilter !== 'all' ? `Motorista` : null,
    clientFilter !== 'all' ? `Cliente` : null,
    costCenterFilter !== 'all' ? `Centro Custo` : null,
    operationFilter !== 'all' ? `Op. ${operationFilter}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const resetFilters = () => {
    setBranchFilter('all');
    setVehiclePlateFilter('all');
    setDriverFilter('all');
    setClientFilter('all');
    setCostCenterFilter('all');
    setOperationFilter('all');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white tracking-tight">
            DRE Inteligente (Demonstração dos Resultados)
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Regime de competência sem IVA, sem duplicação de movimentos e com separação rigorosa entre Capital e Juros de financiamentos. Clique em qualquer valor para inspecionar a origem.
          </p>
        </div>

        {canExport && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportDrePDF(report, activeCompany, filterSummary, cur)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] text-xs font-semibold hover:bg-[#D4AF37] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar DRE PDF
            </button>
            <button
              type="button"
              onClick={() =>
                exportToExcel(`DRE_${report.periodStart}_${report.periodEnd}`, 'DRE', report.lines, [
                  { key: 'label', label: 'Rubrica DRE', getValue: (l) => l.label },
                  {
                    key: 'val',
                    label: 'Valor',
                    getValue: (l) => (l.isPercentage ? `${l.value.toFixed(2)}%` : l.value),
                  },
                  {
                    key: 'pct',
                    label: '% Rec. Líquida',
                    getValue: (l) =>
                      l.pctOfNetRevenue !== undefined ? `${l.pctOfNetRevenue.toFixed(1)}%` : '',
                  },
                  { key: 'cnt', label: 'Documentos Origem', getValue: (l) => l.sources.length },
                ])
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#C6A15B]" />
              Excel
            </button>
            <button
              type="button"
              onClick={() =>
                exportToCSV(`DRE_${report.periodStart}_${report.periodEnd}`, report.lines, [
                  { key: 'label', label: 'Rubrica DRE', getValue: (l) => l.label },
                  { key: 'val', label: 'Valor', getValue: (l) => l.value },
                  { key: 'cnt', label: 'Registos', getValue: (l) => l.sources.length },
                ])
              }
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium cursor-pointer"
            >
              CSV
            </button>
          </div>
        )}
      </div>

      {/* 12-Dimension Filter Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_LABELS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodKind(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  periodKind === p.id
                    ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B]'
                    : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
            <input
              type="date"
              value={referenceDate}
              onChange={(e) => setReferenceDate(e.target.value)}
              className="ml-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs font-mono"
            />
            <span className="ml-2 text-xs font-medium text-[#9A7732] dark:text-[#D4AF37]">
              Período: {range.start} → {range.end}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={prorationRule}
              onChange={(e) => setProrationRule(e.target.value as MultiMonthProrationRule)}
              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs"
              title="Regra de competência para contratos multi-mês"
            >
              <option value="prorate_by_days">Competência Multi-Mês: Rateio por Dias</option>
              <option value="prorate_equal_months">Competência Multi-Mês: Meses Iguais</option>
              <option value="on_issue">Competência: Data de Emissão</option>
            </select>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Limpar Filtros
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2 text-xs">
          {/* Empresa */}
          <select
            value={activeCompany.id}
            onChange={(e) => setActiveCompanyId(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Empresa"
          >
            {visibleCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                Empresa: {c.tradeName}
              </option>
            ))}
          </select>

          {/* Filial */}
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Filial"
          >
            <option value="all">Todas as Filiais</option>
            {activeBranches.map((b) => (
              <option key={b.id} value={b.id}>
                Filial: {b.name}
              </option>
            ))}
          </select>

          {/* Matrícula */}
          <select
            value={vehiclePlateFilter}
            onChange={(e) => setVehiclePlateFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Matrícula"
          >
            <option value="all">Todas as Matrículas</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.plate}>
                {v.plate} ({v.brand} {v.model})
              </option>
            ))}
          </select>

          {/* Motorista */}
          <select
            value={driverFilter}
            onChange={(e) => setDriverFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Motorista"
          >
            <option value="all">Todos os Motoristas</option>
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                Mot.: {d.name}
              </option>
            ))}
          </select>

          {/* Cliente */}
          <select
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Cliente"
          >
            <option value="all">Todos os Clientes</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                Cli.: {c.name}
              </option>
            ))}
          </select>

          {/* Centro de Custo */}
          <select
            value={costCenterFilter}
            onChange={(e) => setCostCenterFilter(e.target.value)}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Centro de Custo"
          >
            <option value="all">Todos Centros Custo</option>
            {costCenters.map((cc) => (
              <option key={cc.id} value={cc.id}>
                {cc.code} — {cc.name}
              </option>
            ))}
          </select>

          {/* Tipo de Operação */}
          <select
            value={operationFilter}
            onChange={(e) => setOperationFilter(e.target.value as OperationType | 'all')}
            className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            title="Tipo de Operação"
          >
            {OPERATION_LABELS.map((op) => (
              <option key={op.id} value={op.id}>
                {op.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Receita Líquida (sem IVA)</p>
          <p className="text-xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {fmt(netRevenue)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">{report.deduplicatedCount} duplicado(s) filtrados automaticamente</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Margem Bruta</p>
          <p className="text-xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {fmt(grossMargin)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {netRevenue > 0 ? `${((grossMargin / netRevenue) * 100).toFixed(1)}% da receita líquida` : '—'}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">EBITDA</p>
          <p
            className={`text-xl font-mono font-bold tabular-nums mt-1 ${
              ebitda >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {fmt(ebitda)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Antes de depreciações e juros</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Resultado Líquido & Margem</p>
          <p
            className={`text-xl font-mono font-bold tabular-nums mt-1 ${
              netResult >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {fmt(netResult)}
          </p>
          <p className="text-[11px] font-mono text-[#9A7732] dark:text-[#D4AF37] mt-1">
            Margem Líquida: {netMarginPct.toFixed(2)}%
          </p>
        </div>
      </div>

      {/* Main Grid: 27-line DRE Table + Right Panel (Bridge + Chart) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* 27-Line DRE Statement */}
        <div className="xl:col-span-8 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#C6A15B]" />
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Demonstração dos Resultados por Competência
              </h2>
            </div>
            <span className="text-[11px] text-zinc-500">
              Clique numa linha para ver a origem contabilística
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left px-5 py-2.5 font-medium">Rubrica</th>
                  <th className="text-right px-4 py-2.5 font-medium">Valor ({cur})</th>
                  <th className="text-right px-4 py-2.5 font-medium">% Rec. Líq.</th>
                  <th className="text-right px-5 py-2.5 font-medium">Origem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {report.lines.map((line) => {
                  const clickable = line.sources.length > 0;
                  const isHighlight =
                    line.key === 'net_revenue' ||
                    line.key === 'gross_margin' ||
                    line.key === 'ebitda' ||
                    line.key === 'operating_result' ||
                    line.key === 'net_result' ||
                    line.key === 'net_margin_pct';

                  return (
                    <tr
                      key={line.key}
                      onClick={() => clickable && setDrillLine(line)}
                      className={`${
                        isHighlight
                          ? 'bg-zinc-50/90 dark:bg-zinc-900/60 font-semibold'
                          : 'hover:bg-zinc-50/60 dark:hover:bg-zinc-900/40'
                      } ${clickable ? 'cursor-pointer' : ''}`}
                    >
                      <td
                        className={`px-5 py-2.5 ${
                          line.isSubtotal || line.isPercentage
                            ? 'text-zinc-950 dark:text-white'
                            : 'pl-8 text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {line.label}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                          line.isPercentage
                            ? 'text-[#9A7732] dark:text-[#D4AF37]'
                            : line.key === 'net_income' || line.key === 'ebitda'
                              ? line.value >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                              : line.isDeduction && line.value < 0
                                ? 'text-zinc-800 dark:text-zinc-200'
                                : 'text-zinc-950 dark:text-white'
                        }`}
                      >
                        {line.isPercentage ? `${line.value.toFixed(2)}%` : fmt(line.value)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-500">
                        {line.isPercentage
                          ? '—'
                          : line.pctOfNetRevenue !== undefined
                            ? `${line.pctOfNetRevenue.toFixed(1)}%`
                            : '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {clickable ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9A7732] dark:text-[#D4AF37]">
                            {line.sources.length} reg.
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        ) : (
                          <span className="text-[11px] text-zinc-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Side: Cash Flow vs. Accounting Bridge & Visual Summary */}
        <div className="xl:col-span-4 space-y-6">
          {/* Cash Flow vs Accounting Result Bridge */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Fluxo de Caixa vs. Resultado Contabilístico
              </h2>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Diferenciação rigorosa entre competência económica (DRE) e tesouraria realizada.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-900">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  Resultado Líquido Contabilístico (DRE)
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {fmt(report.cashBridge.accountingNetIncome)}
                </span>
              </div>
              <div className="flex justify-between py-1.5 text-zinc-600 dark:text-zinc-400">
                <span>(+) Depreciações (sem saída de caixa)</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{fmt(report.cashBridge.nonCashDepreciation)}
                </span>
              </div>
              <div className="flex justify-between py-1.5 text-zinc-600 dark:text-zinc-400">
                <span>(−) Amortização de Capital de Financiamentos</span>
                <span className="font-mono tabular-nums text-red-600 dark:text-red-400">
                  −{fmt(report.cashBridge.financingPrincipalOutflow)}
                </span>
              </div>
              <div className="flex justify-between py-1.5 text-zinc-600 dark:text-zinc-400">
                <span>(±) Diferença de Competência / Recebimentos</span>
                <span className="font-mono tabular-nums">
                  {fmt(report.cashBridge.accrualTimingDelta)}
                </span>
              </div>
              <div className="flex justify-between pt-2.5 border-t border-zinc-200 dark:border-zinc-800 font-semibold text-sm">
                <span className="text-zinc-950 dark:text-white">Fluxo de Caixa Realizado</span>
                <span
                  className={`font-mono tabular-nums ${
                    report.cashBridge.realizedCashFlowNet >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {fmt(report.cashBridge.realizedCashFlowNet)}
                </span>
              </div>
              <div className="text-[11px] text-zinc-500 pt-1 flex justify-between">
                <span>Entradas: {fmt(report.cashBridge.cashInflowsPaid)}</span>
                <span>Saídas: {fmt(report.cashBridge.cashOutflowsPaid)}</span>
              </div>
            </div>

            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3 text-[11px] text-zinc-600 dark:text-zinc-400 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
                <Info className="w-3.5 h-3.5 text-[#C6A15B]" />
                Regras de Integridade Aplicadas
              </div>
              <p>
                • <strong>Financiamentos:</strong> Apenas os <strong>Juros</strong> entram nos encargos financeiros da DRE; o <strong>Capital amortizado</strong> ({fmt(report.cashBridge.financingPrincipalOutflow)}) abate o passivo e aparece apenas no Fluxo de Caixa.
              </p>
              <p>
                • <strong>Cauções Reembolsáveis:</strong> Excluídas da faturação/DRE ({fmt(report.cashBridge.depositsMovementExcluded)} em garantia).
              </p>
              <p>
                • <strong>Sem Duplicação:</strong> Faturas ligadas ao Financeiro, lançamentos do Diário, Manutenções e TVDE são deduplicados automaticamente por referência de origem.
              </p>
            </div>
          </div>

          {/* Chart */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5">
            <div className="flex items-center gap-2 mb-4">
              <BarChart3 className="w-4 h-4 text-[#C6A15B]" />
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Cascata de Resultados vs. Caixa
              </h2>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.25} />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip
                    formatter={(val) => fmt(Number(val) || 0)}
                    contentStyle={{
                      backgroundColor: '#0A0A0B',
                      border: '1px solid #27272A',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#fff',
                    }}
                  />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* VEHICLE PROFITABILITY TABLE (RENTABILIDADE POR MATRÍCULA) */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Car className="w-4 h-4 text-[#C6A15B]" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Rentabilidade por Matrícula ({report.vehicleProfitability?.length || 0})
              </h2>
              <p className="text-[11px] text-zinc-500">
                Inclui custos diretos, rateios multi-viatura, depreciações e encargos financeiros no período selecionado. Clique numa matrícula para filtrar a DRE completa.
              </p>
            </div>
          </div>
          {vehiclePlateFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setVehiclePlateFilter('all')}
              className="text-xs font-medium text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              Ver todas as matrículas
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Matrícula / Viatura</th>
                <th className="text-right px-3 py-2.5 font-medium">Receita Líq.</th>
                <th className="text-right px-3 py-2.5 font-medium">Custos Diretos</th>
                <th className="text-right px-3 py-2.5 font-medium">Desp. Operac.</th>
                <th className="text-right px-3 py-2.5 font-medium">Depreciação</th>
                <th className="text-right px-3 py-2.5 font-medium">Enc. Financ.</th>
                <th className="text-right px-4 py-2.5 font-medium">Resultado Líq.</th>
                <th className="text-right px-4 py-2.5 font-medium">Margem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {!report.vehicleProfitability || report.vehicleProfitability.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-zinc-500">
                    Sem movimentos associados a matrículas no período e filtros selecionados.
                  </td>
                </tr>
              ) : (
                report.vehicleProfitability.map((row) => (
                  <tr
                    key={row.vehiclePlate}
                    onClick={() =>
                      setVehiclePlateFilter(
                        vehiclePlateFilter === row.vehiclePlate ? 'all' : row.vehiclePlate
                      )
                    }
                    className={`cursor-pointer transition-colors ${
                      vehiclePlateFilter === row.vehiclePlate
                        ? 'bg-[#C6A15B]/15'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <span className="font-mono font-semibold text-zinc-950 dark:text-white">
                        {row.vehiclePlate}
                      </span>
                      {row.vehicleLabel && row.vehicleLabel !== row.vehiclePlate && (
                        <span className="ml-2 text-[11px] text-zinc-500">{row.vehicleLabel}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {fmt(row.revenue)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {fmt(row.directCosts)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {fmt(row.opex)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-500">
                      {fmt(row.depreciation)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-500">
                      {fmt(row.financialExpenses)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                        row.netResult >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {fmt(row.netResult)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
                      {row.marginPct.toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* DRILL-DOWN MODAL (ORIGEM DO VALOR) */}
      <Modal
        open={Boolean(drillLine)}
        onClose={() => setDrillLine(null)}
        title={drillLine ? `Origem dos Valores — ${drillLine.label}` : 'Origem'}
        subtitle={
          drillLine
            ? `Total na rubrica: ${fmt(drillLine.value)} · ${drillLine.sources.length} documento(s) / registo(s)`
            : undefined
        }
        size="xl"
      >
        {drillLine && (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-medium">Data Comp.</th>
                    <th className="text-left px-3 py-2.5 font-medium">Origem</th>
                    <th className="text-left px-3 py-2.5 font-medium">Referência & Descrição</th>
                    <th className="text-left px-3 py-2.5 font-medium">Viatura / Entidade</th>
                    <th className="text-right px-3 py-2.5 font-medium">Valor Líq.</th>
                    <th className="text-right px-3 py-2.5 font-medium">Abrir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {drillLine.sources.map((src) => (
                    <tr key={`${src.sourceType}-${src.id}`} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                      <td className="px-3 py-2 font-mono text-zinc-500 whitespace-nowrap">
                        {src.competenceDate}
                      </td>
                      <td className="px-3 py-2 uppercase text-[10px] font-semibold text-zinc-500">
                        {src.sourceType}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-semibold text-zinc-900 dark:text-white">{src.reference}</p>
                        <p className="text-[11px] text-zinc-500">{src.description}</p>
                      </td>
                      <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">
                        <div>{src.vehiclePlate || '—'}</div>
                        <div className="text-[11px] text-zinc-400">
                          {src.entityName || src.costCenterName || ''}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {fmt(src.netImpact)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {onNavigateModule && (
                          <button
                            type="button"
                            onClick={() => {
                              setDrillLine(null);
                              onNavigateModule(src.targetModule, undefined, src.recordId);
                            }}
                            className="inline-flex items-center gap-1 text-[#9A7732] dark:text-[#D4AF37] font-medium hover:underline cursor-pointer"
                          >
                            Ver <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
