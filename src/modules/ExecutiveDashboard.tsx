import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Car,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Printer,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useErp } from '../context/ErpContext';
import { formatCurrency, formatNumber, translations } from '../i18n/translations';
import { PeriodWindow, computeExecutiveMetrics } from '../lib/analytics';
import { exportToExcel, exportToPDF } from '../lib/exportUtils';
import { DrilldownPayload, ForecastHorizon, ModuleId } from '../types/erp';
import { Modal } from '../components/Modal';

interface ExecutiveDashboardProps {
  onNavigateModule: (moduleId: ModuleId, filterPreset?: Record<string, string>, highlightId?: string) => void;
}

export const ExecutiveDashboard: React.FC<ExecutiveDashboardProps> = ({ onNavigateModule }) => {
  const {
    language,
    theme,
    companySettings,
    userProfile,
    customRoles,
    getIdToken,
    vehicles,
    clients,
    contracts,
    bankAccounts,
    transactions,
    tvdeEarnings,
    documents,
    maintenances,
    deposits,
  } = useErp();

  const t = translations[language];
  const cur = companySettings.currency || 'EUR';

  const [period, setPeriod] = useState<PeriodWindow>('month');
  const [drilldown, setDrilldown] = useState<DrilldownPayload | null>(null);
  const [serverForecasts, setServerForecasts] = useState<ForecastHorizon[] | null>(null);

  const metrics = useMemo(
    () =>
      computeExecutiveMetrics({
        period,
        vehicles,
        clients,
        contracts,
        bankAccounts,
        transactions,
        tvdeEarnings,
        documents,
        maintenances,
        deposits,
      }),
    [period, vehicles, clients, contracts, bankAccounts, transactions, tvdeEarnings, documents, maintenances, deposits]
  );

  // Sync 30/60/90-day forecast with authenticated Express backend API /api/analytics/forecast
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token || !active) return;
        const r = await fetch('/api/analytics/forecast', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            currentBankBalance: metrics.bankBalance,
            roleId: userProfile?.role || 'employee',
            customRoles,
            contracts: contracts.map((c) => ({
              id: c.id,
              contractNumber: c.contractNumber,
              status: c.status,
              startDate: c.startDate,
              endDate: c.endDate,
              billingCycle: c.billingCycle,
              rateAmount: c.rateAmount,
              vehiclePlate: c.vehiclePlate,
              clientName: c.clientName,
            })),
            transactions: transactions
              .filter((tx) => tx.category !== 'deposit')
              .map((tx) => ({
                id: tx.id,
                type: tx.type,
                status: tx.status,
                amount: tx.amount,
                dueDate: tx.dueDate,
                description: tx.description,
                category: tx.category,
              })),
          }),
        });
        if (!r.ok || !active) return;
        const json = await r.json();
        if (active && json?.horizons) {
          setServerForecasts(json.horizons);
        }
      } catch {
        // Fallback smoothly to identical local computation
      }
    })();
    return () => {
      active = false;
    };
  }, [metrics.bankBalance, contracts, transactions, getIdToken, userProfile?.role, customRoles]);

  const activeForecasts = serverForecasts || metrics.forecasts;

  const openTxDrilldown = (
    title: string,
    subtitle: string,
    list: typeof transactions,
    filterPreset?: Record<string, string>
  ) => {
    setDrilldown({
      title,
      subtitle,
      targetModule: 'finance',
      targetFilter: filterPreset,
      columns: [
        { key: 'date', label: 'Data' },
        { key: 'reference', label: 'Referência' },
        { key: 'description', label: 'Descrição' },
        { key: 'vehicle', label: 'Matrícula' },
        { key: 'status', label: 'Estado' },
        { key: 'amount', label: 'Valor', align: 'right' },
      ],
      rows: list.map((tx) => ({
        date: tx.date,
        reference: tx.reference,
        description: tx.description,
        vehicle: tx.vehiclePlate || '—',
        status: tx.status,
        amount: formatCurrency(tx.amount, language, cur),
      })),
    });
  };

  const openVehicleDrilldown = (
    title: string,
    subtitle: string,
    list: typeof vehicles,
    statusFilter?: string
  ) => {
    setDrilldown({
      title,
      subtitle,
      targetModule: 'vehicles',
      targetFilter: statusFilter ? { status: statusFilter } : undefined,
      columns: [
        { key: 'plate', label: 'Matrícula' },
        { key: 'model', label: 'Marca / Modelo' },
        { key: 'year', label: 'Ano', align: 'right' },
        { key: 'km', label: 'Quilómetros', align: 'right' },
        { key: 'rate', label: 'Diária', align: 'right' },
      ],
      rows: list.map((v) => ({
        plate: v.plate,
        model: `${v.brand} ${v.model}`,
        year: v.year,
        km: `${formatNumber(v.currentKm, language)} km`,
        rate: formatCurrency(v.dailyRate, language, cur),
      })),
    });
  };

  const openForecastDrilldown = (horizon: ForecastHorizon) => {
    const matchedTx = transactions.filter((tx) => horizon.contributingTxIds.includes(tx.id));
    const matchedContracts = contracts.filter((c) => horizon.contributingContractIds.includes(c.id));
    const rows: Record<string, string | number>[] = [
      ...matchedContracts.map((c) => ({
        source: `Contrato ${c.contractNumber}`,
        entity: `${c.vehiclePlate} · ${c.clientName}`,
        date: `${c.startDate} → ${c.endDate}`,
        direction: 'Entrada Recorrente',
        amount: formatCurrency(c.rateAmount, language, cur) + ` / ${c.billingCycle}`,
      })),
      ...matchedTx.map((tx) => ({
        source: `Movimento ${tx.reference}`,
        entity: tx.description,
        date: tx.dueDate,
        direction: tx.type === 'income' ? 'A Receber' : 'A Pagar',
        amount: formatCurrency(tx.amount, language, cur),
      })),
    ];

    setDrilldown({
      title: `Previsão Financeira — ${horizon.horizonDays} Dias`,
      subtitle: `Saldo Projetado: ${formatCurrency(horizon.projectedBalance, language, cur)} · Entradas: ${formatCurrency(horizon.totalProjectedInflow, language, cur)} · Saídas: ${formatCurrency(horizon.totalProjectedOutflow, language, cur)}`,
      targetModule: 'finance',
      columns: [
        { key: 'source', label: 'Origem' },
        { key: 'entity', label: 'Detalhe' },
        { key: 'date', label: 'Data / Período' },
        { key: 'direction', label: 'Natureza' },
        { key: 'amount', label: 'Montante', align: 'right' },
      ],
      rows,
    });
  };

  const renderDelta = (delta: number | null) => {
    if (delta === null) {
      return <span className="text-xs text-zinc-400 dark:text-zinc-500">Sem base anterior</span>;
    }
    const positive = delta >= 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-xs font-medium tabular-nums ${
          positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
        }`}
      >
        {positive ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
        {positive ? '+' : ''}
        {formatNumber(delta, language, 1)}% {t.vsPrevious}
      </span>
    );
  };

  const exportDashboardSummary = (format: 'excel' | 'pdf') => {
    const summaryRows = [
      { indicator: t.kpiDailyRev, value: formatCurrency(metrics.dailyRevenue, language, cur) },
      { indicator: t.kpiWeeklyRev, value: formatCurrency(metrics.weeklyRevenue, language, cur) },
      { indicator: t.kpiMonthlyRev, value: formatCurrency(metrics.monthlyRevenue, language, cur) },
      { indicator: t.kpiAnnualRev, value: formatCurrency(metrics.annualRevenue, language, cur) },
      { indicator: t.kpiNetProfit, value: formatCurrency(metrics.netProfit, language, cur) },
      { indicator: t.kpiBankBalance, value: formatCurrency(metrics.bankBalance, language, cur) },
      { indicator: t.kpiCashFlow, value: formatCurrency(metrics.cashFlowNet, language, cur) },
      { indicator: t.kpiReceivables, value: formatCurrency(metrics.receivablesTotal, language, cur) },
      { indicator: t.kpiPayables, value: formatCurrency(metrics.payablesTotal, language, cur) },
      { indicator: t.kpiOverdueClients, value: String(metrics.overdueClientsList.length) },
      { indicator: t.kpiOccupancyRate, value: `${formatNumber(metrics.occupancyRate, language, 1)}%` },
      { indicator: t.kpiUberBoltRev, value: formatCurrency(metrics.uberBoltTotal, language, cur) },
      { indicator: t.kpiFuelExpenses, value: formatCurrency(metrics.fuelExpenses, language, cur) },
      { indicator: t.kpiTolls, value: formatCurrency(metrics.tollsExpenses, language, cur) },
      { indicator: t.kpiInsurance, value: formatCurrency(metrics.insuranceExpenses, language, cur) },
      { indicator: t.kpiFinancing, value: formatCurrency(metrics.financingExpenses, language, cur) },
      { indicator: t.kpiPendingDeposits, value: formatCurrency(metrics.pendingDepositsTotal, language, cur) },
      { indicator: t.kpiCostPerKm, value: `${formatCurrency(metrics.averageCostPerKm, language, cur)} / km` },
      ...activeForecasts.map((f) => ({
        indicator: `Previsão ${f.horizonDays} dias`,
        value: formatCurrency(f.projectedBalance, language, cur),
      })),
    ];
    const cols = [
      { key: 'indicator', label: 'Indicador Executivo', getValue: (r: typeof summaryRows[0]) => r.indicator },
      { key: 'value', label: 'Valor Atual', getValue: (r: typeof summaryRows[0]) => r.value },
    ];
    const fname = `SAF_Dashboard_Executivo_${new Date().toISOString().slice(0, 10)}`;
    if (format === 'excel') {
      exportToExcel(fname, 'Dashboard Executivo', summaryRows, cols);
    } else {
      exportToPDF(
        fname,
        t.navDashboard,
        `${companySettings.tradeName} — ${companySettings.companyName}`,
        `${companySettings.city || 'Braga'}, ${companySettings.country || 'Portugal'} · ${new Date().toLocaleDateString('pt-PT')}`,
        summaryRows,
        cols
      );
    }
  };

  const chartAxisColor = theme === 'dark' ? '#71717a' : '#71717a';
  const chartGridColor = theme === 'dark' ? '#27272a' : '#e4e4e7';
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#09090b' : '#ffffff',
    borderColor: theme === 'dark' ? '#27272a' : '#e4e4e7',
    borderRadius: '8px',
    fontSize: '12px',
    color: theme === 'dark' ? '#f4f4f5' : '#18181b',
  };

  const hasAnyData =
    vehicles.length > 0 ||
    clients.length > 0 ||
    contracts.length > 0 ||
    transactions.length > 0 ||
    bankAccounts.length > 0 ||
    tvdeEarnings.length > 0;

  return (
    <div className="space-y-8">
      {/* Header Row with Period Selector and Export Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#9A7732] dark:text-[#D4AF37]">
            {companySettings.companyName} · {companySettings.city || 'Braga'}, {companySettings.country || 'Portugal'}
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white mt-0.5">
            {t.navDashboard}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 no-print">
          {/* Period Segmented Control */}
          <div className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            {(
              [
                ['day', t.periodDay],
                ['week', t.periodWeek],
                ['month', t.periodMonth],
                ['year', t.periodYear],
              ] as [PeriodWindow, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  period === key
                    ? 'bg-white dark:bg-[#0A0A0B] text-zinc-950 dark:text-[#D4AF37] shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportDashboardSummary('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t.exportExcel}</span>
          </button>
          <button
            type="button"
            onClick={() => exportDashboardSummary('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t.exportPDF}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.print}</span>
          </button>
        </div>
      </div>

      {/* Onboarding Quick Action Bar when DB is completely clean (zero fake data) */}
      {!hasAnyData && (
        <div className="p-6 rounded-xl bg-white dark:bg-zinc-950 border border-[#C6A15B]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Base de dados pronta para operação real
            </h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 max-w-2xl">
              Nenhum dado fictício é apresentado neste painel. Comece por registar as contas bancárias, viaturas da frota, clientes/motoristas e movimentos financeiros para atualizar automaticamente todos os indicadores e previsões.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateModule('vehicles')}
              className="px-3.5 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              + Registar Viatura
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule('treasury')}
              className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] transition-colors cursor-pointer"
            >
              + Conta Bancária
            </button>
            <button
              type="button"
              onClick={() => onNavigateModule('finance')}
              className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] transition-colors cursor-pointer"
            >
              + Lançamento Financeiro
            </button>
          </div>
        </div>
      )}

      {/* 1. Primary Revenue & Financial Health Row (4-col) */}
      <section aria-label="Indicadores Financeiros Principais">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Faturação (Diária / Semanal / Mensal / Anual) */}
          <button
            type="button"
            onClick={() =>
              openTxDrilldown(
                'Faturação Recebida',
                'Receitas liquidadas que compõem a faturação diária, semanal, mensal e anual.',
                transactions.filter((tx) => tx.type === 'income' && tx.status === 'paid'),
                { type: 'income', status: 'paid' }
              )
            }
            className="text-left p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors group cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                {period === 'day'
                  ? t.kpiDailyRev
                  : period === 'week'
                    ? t.kpiWeeklyRev
                    : period === 'month'
                      ? t.kpiMonthlyRev
                      : t.kpiAnnualRev}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#C6A15B] transition-colors" />
            </div>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(metrics.periodRevenue, language, cur)}
            </p>
            <div className="mt-2">{renderDelta(metrics.periodRevenueDelta)}</div>
            <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-900 grid grid-cols-3 gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              <div>
                <span className="block text-[10px] font-sans">Dia</span>
                <span className="text-zinc-800 dark:text-zinc-200">{formatCurrency(metrics.dailyRevenue, language, cur)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-sans">Semana</span>
                <span className="text-zinc-800 dark:text-zinc-200">{formatCurrency(metrics.weeklyRevenue, language, cur)}</span>
              </div>
              <div>
                <span className="block text-[10px] font-sans">Ano</span>
                <span className="text-zinc-800 dark:text-zinc-200">{formatCurrency(metrics.annualRevenue, language, cur)}</span>
              </div>
            </div>
          </button>

          {/* Resultado Líquido */}
          <button
            type="button"
            onClick={() =>
              openTxDrilldown(
                t.kpiNetProfit,
                'Receitas liquidadas menos despesas liquidadas no período selecionado.',
                transactions.filter((tx) => tx.status === 'paid'),
                { status: 'paid' }
              )
            }
            className="text-left p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors group cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>{t.kpiNetProfit}</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#C6A15B]" />
            </div>
            <p
              className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                metrics.netProfit >= 0
                  ? 'text-zinc-950 dark:text-white'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(metrics.netProfit, language, cur)}
            </p>
            <div className="mt-2">{renderDelta(metrics.netProfitDelta)}</div>
            <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Despesas período</span>
              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                {formatCurrency(metrics.periodExpenses, language, cur)}
              </span>
            </div>
          </button>

          {/* Saldo Bancário */}
          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiBankBalance,
                subtitle: 'Saldos consolidados de todas as contas bancárias e caixa ativas.',
                targetModule: 'treasury',
                columns: [
                  { key: 'name', label: 'Conta' },
                  { key: 'bank', label: 'Banco' },
                  { key: 'iban', label: 'IBAN' },
                  { key: 'balance', label: 'Saldo Atual', align: 'right' },
                ],
                rows: bankAccounts.map((b) => ({
                  name: b.name,
                  bank: b.bankName,
                  iban: b.iban || '—',
                  balance: formatCurrency(b.currentBalance, language, cur),
                })),
              })
            }
            className="text-left p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors group cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>{t.kpiBankBalance}</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#C6A15B]" />
            </div>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(metrics.bankBalance, language, cur)}
            </p>
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              {bankAccounts.filter((b) => b.active).length} contas ativas
            </p>
            <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>{t.kpiCashFlow}</span>
              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                {formatCurrency(metrics.cashFlowNet, language, cur)}
              </span>
            </div>
          </button>

          {/* Taxa de Ocupação da Frota */}
          <button
            type="button"
            onClick={() =>
              openVehicleDrilldown(
                t.kpiOccupancyRate,
                'Distribuição operacional de todas as viaturas registadas na frota.',
                vehicles
              )
            }
            className="text-left p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors group cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>{t.kpiOccupancyRate}</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#C6A15B]" />
            </div>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
              {formatNumber(metrics.occupancyRate, language, 1)}%
            </p>
            <div className="mt-2.5 h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
              <div
                className="h-full bg-[#C6A15B] transition-all"
                style={{ width: `${Math.min(100, Math.max(0, metrics.occupancyRate))}%` }}
              />
            </div>
            <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-900 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>Total da frota</span>
              <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                {vehicles.length} viaturas
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* 2. Fleet Status Strip (5 clickable indicators) */}
      <section aria-label="Estado da Frota">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Estado Operacional da Frota
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Clique em cada estado para abrir as viaturas
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[
            {
              label: t.kpiFleetAvailable,
              list: metrics.fleetAvailable,
              status: 'available',
              tone: 'text-emerald-600 dark:text-emerald-400',
            },
            {
              label: t.kpiFleetRented,
              list: metrics.fleetRented,
              status: 'rented',
              tone: 'text-[#9A7732] dark:text-[#D4AF37]',
            },
            {
              label: t.kpiFleetReserved,
              list: metrics.fleetReserved,
              status: 'reserved',
              tone: 'text-zinc-900 dark:text-zinc-100',
            },
            {
              label: t.kpiFleetMaintenance,
              list: metrics.fleetMaintenance,
              status: 'maintenance',
              tone: 'text-amber-600 dark:text-amber-400',
            },
            {
              label: t.kpiFleetForSale,
              list: metrics.fleetForSale,
              status: 'for_sale',
              tone: 'text-zinc-600 dark:text-zinc-400',
            },
          ].map((item) => (
            <button
              key={item.status}
              type="button"
              onClick={() => openVehicleDrilldown(item.label, 'Viaturas neste estado operacional.', item.list, item.status)}
              className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
            >
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{item.label}</p>
              <div className="mt-1.5 flex items-baseline justify-between">
                <span className={`text-2xl font-bold font-mono tabular-nums ${item.tone}`}>
                  {item.list.length}
                </span>
                <Car className="w-4 h-4 text-zinc-400" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Receivables, Payables, Overdue, Deposits, Expiring Contracts & Docs, Alerts (8 clickable tiles) */}
      <section aria-label="Controlo Financeiro e Vencimentos">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
          Tesouraria, Cauções, Contratos e Conformidade
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() =>
              openTxDrilldown(t.kpiReceivables, 'Faturas e receitas pendentes ou vencidas.', metrics.receivablesList, {
                type: 'income',
                status: 'pending',
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiReceivables}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatCurrency(metrics.receivablesTotal, language, cur)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {metrics.receivablesList.length} títulos em aberto
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              openTxDrilldown(t.kpiPayables, 'Contas e obrigações por pagar.', metrics.payablesList, {
                type: 'expense',
                status: 'pending',
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiPayables}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {formatCurrency(metrics.payablesTotal, language, cur)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {metrics.payablesList.length} obrigações pendentes
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiOverdueClients,
                subtitle: 'Clientes marcados em atraso ou com faturas vencidas por liquidar.',
                targetModule: 'clients',
                targetFilter: { status: 'overdue' },
                columns: [
                  { key: 'name', label: 'Cliente / Motorista' },
                  { key: 'nif', label: 'NIF' },
                  { key: 'phone', label: 'Telefone' },
                  { key: 'status', label: 'Estado' },
                ],
                rows: metrics.overdueClientsList.map((c) => ({
                  name: c.name,
                  nif: c.nif || '—',
                  phone: c.phone || '—',
                  status: c.status,
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiOverdueClients}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
              {metrics.overdueClientsList.length}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {metrics.overdueReceivablesList.length} cobranças em atraso
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiPendingDeposits,
                subtitle: 'Cauções retidas ou pendentes associadas a contratos.',
                targetModule: 'contracts',
                columns: [
                  { key: 'num', label: 'Contrato' },
                  { key: 'plate', label: 'Matrícula' },
                  { key: 'client', label: 'Cliente' },
                  { key: 'status', label: 'Estado Caução' },
                  { key: 'amount', label: 'Valor', align: 'right' },
                ],
                rows: metrics.pendingDepositsContracts.map((c) => ({
                  num: c.contractNumber,
                  plate: c.vehiclePlate,
                  client: c.clientName,
                  status: c.depositStatus,
                  amount: formatCurrency(c.depositAmount, language, cur),
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiPendingDeposits}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(metrics.pendingDepositsTotal, language, cur)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {metrics.pendingDepositsContracts.length} contratos com caução
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiExpiringContracts,
                subtitle: 'Contratos ativos com término nos próximos 15 dias ou vencidos.',
                targetModule: 'contracts',
                targetFilter: { status: 'active' },
                columns: [
                  { key: 'num', label: 'Contrato' },
                  { key: 'plate', label: 'Matrícula' },
                  { key: 'client', label: 'Cliente' },
                  { key: 'endDate', label: 'Fim Previsto' },
                  { key: 'value', label: 'Valor', align: 'right' },
                ],
                rows: metrics.expiringContracts.map((c) => ({
                  num: c.contractNumber,
                  plate: c.vehiclePlate,
                  client: c.clientName,
                  endDate: c.endDate,
                  value: formatCurrency(c.totalValue, language, cur),
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiExpiringContracts}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {metrics.expiringContracts.length}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Próximos 15 dias</p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiExpiringDocs,
                subtitle: 'IPO, Seguros, IUC, Licenças TVDE e Cartas a vencer nos próximos 30 dias.',
                targetModule: 'documents',
                columns: [
                  { key: 'title', label: 'Documento' },
                  { key: 'entity', label: 'Viatura / Entidade' },
                  { key: 'type', label: 'Tipo' },
                  { key: 'expiry', label: 'Validade' },
                ],
                rows: metrics.expiringDocuments.map((d) => ({
                  title: d.title,
                  entity: d.entityLabel,
                  type: d.docType,
                  expiry: d.expiryDate,
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiExpiringDocs}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {metrics.expiringDocuments.length}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Próximos 30 dias / expirados</p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiUberBoltRev,
                subtitle: `Uber: ${formatCurrency(metrics.uberTotal, language, cur)} · Bolt: ${formatCurrency(metrics.boltTotal, language, cur)}`,
                targetModule: 'tvde',
                columns: [
                  { key: 'platform', label: 'Plataforma' },
                  { key: 'driver', label: 'Motorista' },
                  { key: 'plate', label: 'Matrícula' },
                  { key: 'period', label: 'Período' },
                  { key: 'net', label: 'Líquido', align: 'right' },
                ],
                rows: tvdeEarnings.map((e) => ({
                  platform: e.platform.toUpperCase(),
                  driver: e.driverName,
                  plate: e.vehiclePlate,
                  period: `${e.periodStart} → ${e.periodEnd}`,
                  net: formatCurrency(e.netAmount, language, cur),
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiUberBoltRev}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
              {formatCurrency(metrics.uberBoltTotal, language, cur)}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              Uber {formatCurrency(metrics.uberTotal, language, cur)} · Bolt {formatCurrency(metrics.boltTotal, language, cur)}
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              setDrilldown({
                title: t.kpiCostPerKm,
                subtitle: `Total de ${formatNumber(metrics.totalKmTracked, language)} km acompanhados na frota.`,
                targetModule: 'vehicles',
                columns: [
                  { key: 'plate', label: 'Matrícula' },
                  { key: 'model', label: 'Viatura' },
                  { key: 'km', label: 'Km Percorridos', align: 'right' },
                  { key: 'exp', label: 'Custos Totais', align: 'right' },
                  { key: 'cpk', label: 'Custo / Km', align: 'right' },
                ],
                rows: metrics.profitabilityByPlate.map((p) => ({
                  plate: p.plate,
                  model: p.brandModel,
                  km: `${formatNumber(p.kmDriven, language)} km`,
                  exp: formatCurrency(p.expenses, language, cur),
                  cpk: `${formatCurrency(p.costPerKm, language, cur)}/km`,
                })),
              })
            }
            className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
          >
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{t.kpiCostPerKm}</p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(metrics.averageCostPerKm, language, cur)}/km
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              {formatNumber(metrics.totalKmTracked, language)} km registados
            </p>
          </button>
        </div>
      </section>

      {/* 4. Fleet Cost Centers (Combustível, Portagens, Seguros, Financiamentos) */}
      <section aria-label="Centros de Custo da Frota">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
          Centros de Custo Operacional
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            { label: t.kpiFuelExpenses, val: metrics.fuelExpenses, list: metrics.fuelList, cat: 'fuel' },
            { label: t.kpiTolls, val: metrics.tollsExpenses, list: metrics.tollsList, cat: 'tolls' },
            { label: t.kpiInsurance, val: metrics.insuranceExpenses, list: metrics.insuranceList, cat: 'insurance' },
            { label: t.kpiFinancing, val: metrics.financingExpenses, list: metrics.financingList, cat: 'financing' },
          ].map((c) => (
            <button
              key={c.cat}
              type="button"
              onClick={() => openTxDrilldown(c.label, `Registos financeiros da categoria ${c.label}.`, c.list, { category: c.cat })}
              className="text-left p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                <span>{c.label}</span>
                <span className="font-mono tabular-nums">{c.list.length} reg.</span>
              </div>
              <p className="mt-2 text-lg font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
                {formatCurrency(c.val, language, cur)}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* 5. Financial Forecast 30 / 60 / 90 Days */}
      <section className="p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
          <div>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#C6A15B]" />
              {t.forecastTitle}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t.forecastSubtitle}
            </p>
          </div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Clique num horizonte para ver os registos base
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {activeForecasts.map((f) => (
            <button
              key={f.horizonDays}
              type="button"
              onClick={() => openForecastDrilldown(f)}
              className="text-left p-5 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                  {f.horizonDays === 30 ? t.forecast30 : f.horizonDays === 60 ? t.forecast60 : t.forecast90}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              </div>
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t.projectedBalance}</p>
              <p
                className={`text-2xl font-bold font-mono tabular-nums mt-0.5 ${
                  f.projectedBalance >= 0
                    ? 'text-zinc-950 dark:text-white'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(f.projectedBalance, language, cur)}
              </p>
              <div className="mt-4 pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">{t.inflows}</span>
                  <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    +{formatCurrency(f.totalProjectedInflow, language, cur)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 dark:text-zinc-400">{t.outflows}</span>
                  <span className="font-mono tabular-nums text-red-600 dark:text-red-400">
                    -{formatCurrency(f.totalProjectedOutflow, language, cur)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 6. Interactive Charts Row (Cashflow 6 Months + Profitability by Plate) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                {t.kpiCashFlow} — Últimos 6 Meses
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Entradas vs. Saídas liquidadas
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metrics.cashflowChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="safGoldFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C6A15B" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#C6A15B" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="safSlateFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#71717a" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#71717a" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: chartAxisColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: chartAxisColor }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v) => formatCurrency(Number(v ?? 0), language, cur)}
                />
                <Area
                  type="monotone"
                  dataKey="income"
                  name="Receitas"
                  stroke="#C6A15B"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#safGoldFill)"
                />
                <Area
                  type="monotone"
                  dataKey="expense"
                  name="Despesas"
                  stroke="#71717a"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#safSlateFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                {t.kpiProfitByPlate}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Top viaturas por margem líquida acumulada
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateModule('vehicles')}
              className="text-xs font-medium text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              {t.openModule}
            </button>
          </div>
          {metrics.profitabilityByPlate.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
              Registe viaturas e movimentos associados para visualizar rentabilidade por matrícula.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.profitabilityByPlate.slice(0, 8)}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={chartGridColor} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: chartAxisColor }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="plate"
                    width={72}
                    tick={{ fontSize: 11, fill: chartAxisColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v) => formatCurrency(Number(v ?? 0), language, cur)}
                  />
                  <Bar dataKey="profit" name="Rentabilidade" fill="#C6A15B" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* 7. Bottom Row: Revenue by Driver + Profitability Table + Financial Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Revenue per Driver */}
        <div className="xl:col-span-4 p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              {t.kpiRevPerDriver}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateModule('tvde')}
              className="text-xs font-medium text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
            >
              TVDE
            </button>
          </div>
          {metrics.revenueByDriver.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              Sem registos de receita por motorista.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {metrics.revenueByDriver.slice(0, 6).map((d) => (
                <button
                  key={d.driverId}
                  type="button"
                  onClick={() => onNavigateModule('tvde', undefined, d.driverId)}
                  className="w-full py-3 flex items-center justify-between text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {d.driverName}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      Uber {formatCurrency(d.uberRevenue, language, cur)} · Bolt {formatCurrency(d.boltRevenue, language, cur)}
                    </p>
                  </div>
                  <span className="text-sm font-semibold font-mono tabular-nums text-zinc-950 dark:text-white ml-3 shrink-0">
                    {formatCurrency(d.totalRevenue, language, cur)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Profitability by Plate detailed table */}
        <div className="xl:col-span-4 p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              {t.kpiProfitByPlate} · {t.kpiCostPerKm}
            </h2>
          </div>
          {metrics.profitabilityByPlate.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              Sem viaturas registadas.
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {metrics.profitabilityByPlate.slice(0, 6).map((p) => (
                <button
                  key={p.vehicleId}
                  type="button"
                  onClick={() => onNavigateModule('vehicles', undefined, p.vehicleId)}
                  className="w-full py-3 flex items-center justify-between text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold font-mono text-zinc-950 dark:text-white">
                      {p.plate} <span className="font-sans font-normal text-xs text-zinc-500">· {p.brandModel}</span>
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {formatCurrency(p.costPerKm, language, cur)}/km · {formatNumber(p.kmDriven, language)} km
                    </p>
                  </div>
                  <span
                    className={`text-sm font-semibold font-mono tabular-nums ml-3 shrink-0 ${
                      p.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(p.profit, language, cur)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Financial & Operational Alerts */}
        <div className="xl:col-span-4 p-6 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              {t.kpiFinancialAlerts} ({metrics.alerts.length})
            </h2>
          </div>
          {metrics.alerts.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-8 text-center">
              {t.noAlerts}
            </p>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900 max-h-72 overflow-y-auto">
              {metrics.alerts.slice(0, 8).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onNavigateModule(a.targetModule, a.targetFilter, a.targetRecordId)}
                  className="w-full py-3 flex items-start gap-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/50 px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
                >
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      a.severity === 'critical'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {a.title}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {a.detail}
                    </p>
                  </div>
                  {a.amount !== undefined && (
                    <span className="text-xs font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200 shrink-0">
                      {formatCurrency(a.amount, language, cur)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Drilldown Modal for Clicking Any Indicator */}
      <Modal
        open={Boolean(drilldown)}
        title={drilldown?.title || ''}
        subtitle={drilldown?.subtitle}
        onClose={() => setDrilldown(null)}
        size="xl"
      >
        {drilldown && (
          <div className="space-y-4">
            {drilldown.rows.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400 py-8 text-center">
                {t.emptyTitle}
              </p>
            ) : (
              <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-lg">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                      {drilldown.columns.map((c) => (
                        <th
                          key={c.key}
                          className={`px-3.5 py-2.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 ${
                            c.align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {drilldown.rows.map((r, idx) => (
                      <tr key={idx} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                        {drilldown.columns.map((c) => (
                          <td
                            key={c.key}
                            className={`px-3.5 py-2.5 text-xs text-zinc-800 dark:text-zinc-200 ${
                              c.align === 'right' ? 'text-right font-mono tabular-nums' : 'text-left'
                            }`}
                          >
                            {r[c.key]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDrilldown(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                {t.close}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = drilldown.targetModule;
                  const preset = drilldown.targetFilter;
                  setDrilldown(null);
                  onNavigateModule(target, preset);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
              >
                <span>{t.openModule}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
