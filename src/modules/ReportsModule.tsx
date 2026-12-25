import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  BarChart3,
  Bookmark,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  Lock,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  REPORT_CATALOG,
  REPORT_DATE_BASIS_LABELS,
  buildReport,
  type ComputedReportResult,
  type ReportDateBasis,
  type ReportFilterState,
  type ReportId,
  type ReportPermissions,
} from '../lib/reportsEngine';
import {
  exportStructuredReportCSV,
  exportStructuredReportExcel,
  exportStructuredReportPDF,
} from '../lib/exportUtils';
import type { ModuleId } from '../types/erp';

interface ReportsModuleProps {
  onNavigateModule?: (moduleId: ModuleId, filterPreset?: Record<string, string>) => void;
  initialPreset?: Record<string, string>;
}

interface SavedReportPreset {
  id: string;
  name: string;
  filters: ReportFilterState;
  savedAt: string;
}

function getDefaultMonthRange(): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  return { start, end };
}

export const ReportsModule: React.FC<ReportsModuleProps> = ({
  onNavigateModule,
  initialPreset,
}) => {
  const erp = useErp();
  const {
    activeCompany,
    activeCompanyId,
    activeBranchId,
    user,
    userProfile,
    hasPermission,
    isSuperAdmin,
    getIdToken,
    logSensitiveAccess,
    logAccessDenied,
  } = erp;

  const defaultRange = useMemo(() => getDefaultMonthRange(), []);

  const [filters, setFilters] = useState<ReportFilterState>(() => ({
    reportId: (initialPreset?.reportId as ReportId) || 'executive',
    startDate: initialPreset?.startDate || defaultRange.start,
    endDate: initialPreset?.endDate || defaultRange.end,
    dateBasis: 'competence',
    companyId: activeCompanyId || 'all',
    branchId: activeBranchId || 'all',
    vehiclePlate: initialPreset?.plate || 'all',
    clientId: 'all',
    supplierId: 'all',
    driverId: 'all',
    modality: 'all',
    status: 'all',
    costCenterId: 'all',
    includePendingValidation: false,
    sortBy: undefined,
    sortDir: 'desc',
  }));

  const [presetStorageKey] = useState(
    () => `saf_report_presets_${activeCompanyId || 'default'}_${user?.uid || 'anon'}`
  );
  const [savedPresets, setSavedPresets] = useState<SavedReportPreset[]>(() => {
    try {
      const raw = localStorage.getItem(
        `saf_report_presets_${activeCompanyId || 'default'}_${user?.uid || 'anon'}`
      );
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [newPresetName, setNewPresetName] = useState('');
  const [showPresetInput, setShowPresetInput] = useState(false);
  const [activeDrilldownKey, setActiveDrilldownKey] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const permissions: ReportPermissions = useMemo(
    () => ({
      canViewReports: isSuperAdmin || hasPermission('reports', 'view'),
      canViewFinancials:
        isSuperAdmin ||
        (hasPermission('reports', 'view_financials') &&
          (hasPermission('finance', 'view_financials') || hasPermission('dre', 'view_financials'))),
      canViewAttachments:
        isSuperAdmin ||
        hasPermission('inspections', 'view_attachments') ||
        hasPermission('vehicles', 'view_attachments'),
      canViewAudit:
        isSuperAdmin ||
        hasPermission('reports', 'view_audit') ||
        hasPermission('audit', 'view_audit'),
      canExport: isSuperAdmin || hasPermission('reports', 'export'),
      allowedCompanyIds: isSuperAdmin ? undefined : userProfile?.allowedCompanyIds,
      allowedBranchIds: isSuperAdmin ? undefined : userProfile?.allowedBranchIds,
    }),
    [hasPermission, isSuperAdmin, userProfile?.allowedBranchIds, userProfile?.allowedCompanyIds]
  );

  const canPrint = isSuperAdmin || hasPermission('reports', 'print');

  const currency = activeCompany?.currency || 'EUR';
  const formatMoney = useMemo(() => {
    const safeCurr = currency === 'BRL' || currency === 'USD' ? currency : 'EUR';
    const locale = safeCurr === 'BRL' ? 'pt-BR' : 'pt-PT';
    const nf = new Intl.NumberFormat(locale, { style: 'currency', currency: safeCurr });
    return (v: number) => nf.format(Number.isFinite(v) ? v : 0);
  }, [currency]);

  const report: ComputedReportResult = useMemo(() => {
    return buildReport(
      {
        company: activeCompany,
        vehicles: erp.vehicles,
        clients: erp.clients,
        suppliers: erp.suppliers,
        parties: erp.parties,
        contracts: erp.contracts,
        inspections: erp.inspections,
        deposits: erp.deposits,
        transactions: erp.transactions,
        bankAccounts: erp.bankAccounts,
        bankStatementLines: erp.bankStatementLines,
        invoices: erp.invoices,
        journalEntries: erp.journalEntries,
        costCenters: erp.costCenters,
        maintenances: erp.maintenances,
        purchaseOrders: erp.purchaseOrders,
        supplierInvoices: erp.supplierInvoices,
        stockParts: erp.stockParts,
        stockMovements: erp.stockMovements,
        tvdeEarnings: erp.tvdeEarnings,
        driverSettlements: erp.driverSettlements,
        insurancePolicies: erp.insurancePolicies,
        insuranceClaims: erp.insuranceClaims,
        trafficFinesTolls: erp.trafficFinesTolls,
        vehicleSales: erp.vehicleSales,
        fleetDocuments: erp.documents,
        integrationConfigs: erp.integrationConfigs,
        integrationSyncLogs: erp.integrationSyncLogs,
        integrationRecords: erp.integrationRecords,
        websiteInquiries: erp.websiteInquiries,
        auditLogs: erp.auditLogs,
      },
      { ...filters, companyId: activeCompanyId || filters.companyId },
      permissions
    );
  }, [activeCompany, activeCompanyId, erp, filters, permissions]);

  const activeCatalog = useMemo(
    () => REPORT_CATALOG.find((c) => c.id === filters.reportId) || REPORT_CATALOG[0],
    [filters.reportId]
  );

  const selectReport = (reportId: ReportId) => {
    const meta = REPORT_CATALOG.find((c) => c.id === reportId);
    setFilters((prev) => ({
      ...prev,
      reportId,
      dateBasis: meta?.defaultDateBasis || prev.dateBasis,
      sortBy: undefined,
    }));
    setActiveDrilldownKey(null);
    setExportNotice(null);
  };

  const applyQuickPeriod = (kind: 'this_month' | 'prev_month' | 'quarter' | 'year' | 'last_30') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
    if (kind === 'this_month') {
      setFilters((p) => ({
        ...p,
        startDate: fmt(new Date(Date.UTC(y, m, 1))),
        endDate: fmt(new Date(Date.UTC(y, m + 1, 0))),
      }));
    } else if (kind === 'prev_month') {
      setFilters((p) => ({
        ...p,
        startDate: fmt(new Date(Date.UTC(y, m - 1, 1))),
        endDate: fmt(new Date(Date.UTC(y, m, 0))),
      }));
    } else if (kind === 'quarter') {
      const qStart = Math.floor(m / 3) * 3;
      setFilters((p) => ({
        ...p,
        startDate: fmt(new Date(Date.UTC(y, qStart, 1))),
        endDate: fmt(new Date(Date.UTC(y, qStart + 3, 0))),
      }));
    } else if (kind === 'year') {
      setFilters((p) => ({ ...p, startDate: `${y}-01-01`, endDate: `${y}-12-31` }));
    } else {
      const end = new Date();
      const start = new Date(end.getTime() - 29 * 86400000);
      setFilters((p) => ({ ...p, startDate: fmt(start), endDate: fmt(end) }));
    }
  };

  const handleSavePreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    const next: SavedReportPreset[] = [
      {
        id: `pre_${Date.now()}`,
        name: trimmed,
        filters: { ...filters },
        savedAt: new Date().toISOString(),
      },
      ...savedPresets.slice(0, 11),
    ];
    setSavedPresets(next);
    try {
      localStorage.setItem(presetStorageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
    setNewPresetName('');
    setShowPresetInput(false);
  };

  const handleDeletePreset = (id: string) => {
    const next = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(next);
    try {
      localStorage.setItem(presetStorageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleToggleSort = (colKey: string) => {
    setFilters((prev) => ({
      ...prev,
      sortBy: colKey,
      sortDir: prev.sortBy === colKey && prev.sortDir === 'desc' ? 'asc' : 'desc',
    }));
  };

  const authorizeAndRunExport = async (format: 'pdf' | 'excel' | 'csv' | 'print') => {
    setExportNotice(null);
    if (format === 'print' && !canPrint) {
      await logAccessDenied({
        module: 'reports',
        actionName: 'print',
        recordId: report.reportId,
        reason: 'Tentativa de impressão de relatório sem permissão.',
      });
      setExportNotice({ type: 'error', text: 'Sem permissão para imprimir este relatório.' });
      return;
    }
    if (format !== 'print' && !permissions.canExport) {
      await logAccessDenied({
        module: 'reports',
        actionName: `export_${format}`,
        recordId: report.reportId,
        reason: 'Tentativa de exportação de relatório sem permissão.',
      });
      setExportNotice({ type: 'error', text: 'Sem permissão para exportar relatórios.' });
      return;
    }

    setExportBusy(true);
    try {
      const token = await getIdToken();
      if (token) {
        const res = await fetch('/api/reports/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            action: format === 'print' ? 'print' : 'export',
            reportId: report.reportId,
            companyId: activeCompanyId,
            branchId: filters.branchId,
            format,
            filtersSummary: report.appliedFiltersSummary.join(' | '),
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          await logAccessDenied({
            module: 'reports',
            actionName: `export_${format}`,
            recordId: report.reportId,
            reason: data.error || 'Bloqueado pelo servidor.',
          });
          setExportNotice({
            type: 'error',
            text: data.error || 'Acesso negado pelo servidor para esta exportação.',
          });
          return;
        }
      }

      const safeFilename = `SAF_Relatorio_${report.reportId}_${report.periodStart}_${report.periodEnd}`;
      if (format === 'pdf') {
        exportStructuredReportPDF(safeFilename, report, activeCompany, formatMoney);
      } else if (format === 'excel') {
        exportStructuredReportExcel(safeFilename, report, activeCompany, formatMoney);
      } else if (format === 'csv') {
        exportStructuredReportCSV(safeFilename, report, formatMoney);
      } else {
        window.print();
      }

      await logSensitiveAccess({
        module: 'reports',
        recordId: report.reportId,
        recordLabel: `${report.title} (${format.toUpperCase()})`,
        details: `Exportação/Impressão ${format.toUpperCase()} · ${report.appliedFiltersSummary.join(' | ')}`,
        vehiclePlate: filters.vehiclePlate !== 'all' ? filters.vehiclePlate : undefined,
      });

      setExportNotice({
        type: 'ok',
        text:
          format === 'print'
            ? 'Vista de impressão preparada e registada em auditoria.'
            : `Ficheiro ${format.toUpperCase()} gerado com os mesmos filtros e totais da tabela e registado em auditoria.`,
      });
    } catch {
      setExportNotice({ type: 'error', text: 'Não foi possível concluir a exportação.' });
    } finally {
      setExportBusy(false);
    }
  };

  const renderFormattedCell = (val: string | number | null | undefined, type: string) => {
    if (val === null || val === undefined) return <span className="text-zinc-400">—</span>;
    if (type === 'money' && typeof val === 'number') {
      return (
        <span className={`font-mono tabular-nums ${val < 0 ? 'text-red-600 dark:text-red-400' : ''}`}>
          {formatMoney(val)}
        </span>
      );
    }
    if (type === 'percent' && typeof val === 'number') {
      return <span className="font-mono tabular-nums">{val.toFixed(1)}%</span>;
    }
    if (type === 'number' && typeof val === 'number') {
      return <span className="font-mono tabular-nums">{val.toLocaleString('pt-PT')}</span>;
    }
    if (type === 'badge') {
      return (
        <span className="inline-flex items-center rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-200">
          {String(val)}
        </span>
      );
    }
    return <span>{String(val)}</span>;
  };

  if (!permissions.canViewReports) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/60 dark:bg-red-950/20 p-6 text-center">
          <Lock className="w-8 h-8 text-red-500 mx-auto mb-3" />
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Acesso Restrito aos Relatórios
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            O seu perfil atual não possui permissão de leitura no módulo Relatórios. Contacte um administrador.
          </p>
        </div>
      </div>
    );
  }

  const financeReportBlocked = filters.reportId === 'finance_dre' && !permissions.canViewFinancials;
  const activeDrilldown = activeDrilldownKey ? report.drilldowns[activeDrilldownKey] : null;
  const driversList = erp.clients.filter((c) => c.type === 'driver' || c.type === 'both');

  return (
    <div className="space-y-5">
      {/* Header & Export Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-[#C6A15B]" />
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Relatórios Inteligentes
            </h1>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Dados consolidados em tempo real com controlo de permissões, conciliação contabilística e exportação auditada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            disabled={exportBusy || !canPrint || financeReportBlocked}
            onClick={() => authorizeAndRunExport('print')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </button>
          <button
            type="button"
            disabled={exportBusy || !permissions.canExport || financeReportBlocked}
            onClick={() => authorizeAndRunExport('pdf')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5 text-red-500" />
            PDF
          </button>
          <button
            type="button"
            disabled={exportBusy || !permissions.canExport || financeReportBlocked}
            onClick={() => authorizeAndRunExport('excel')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            Excel
          </button>
          {activeCatalog.supportsCsv && (
            <button
              type="button"
              disabled={exportBusy || !permissions.canExport || financeReportBlocked}
              onClick={() => authorizeAndRunExport('csv')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          )}
        </div>
      </div>

      {exportNotice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs ${
            exportNotice.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
              : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200'
          }`}
        >
          <span>{exportNotice.text}</span>
          <button type="button" onClick={() => setExportNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Report Selector Grid (10 Reports) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 print:hidden">
        {REPORT_CATALOG.map((item) => {
          const isActive = filters.reportId === item.id;
          const locked = item.id === 'finance_dre' && !permissions.canViewFinancials;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectReport(item.id)}
              className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                isActive
                  ? 'border-[#C6A15B] bg-zinc-900 text-white dark:bg-[#C6A15B]/15 dark:text-zinc-50'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold truncate">{item.shortTitle}</span>
                {locked && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
              </div>
              <p className={`text-[10px] mt-0.5 line-clamp-1 ${isActive ? 'text-zinc-300 dark:text-zinc-400' : 'text-zinc-500'}`}>
                {item.title}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filters & Saved Presets Card */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            <Filter className="w-3.5 h-3.5 text-[#C6A15B]" />
            Filtros & Base de Data
            <span className="font-normal text-zinc-500">
              · Critério ativo: <strong className="text-zinc-700 dark:text-zinc-200">{report.dateBasisLabel}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['this_month', 'Este mês'],
                ['prev_month', 'Mês anterior'],
                ['quarter', 'Trimestre'],
                ['year', 'Ano'],
                ['last_30', '30 dias'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => applyQuickPeriod(k)}
                className="rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {lbl}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowPresetInput((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-[#C6A15B]/50 px-2 py-0.5 text-[11px] font-medium text-[#9a7732] dark:text-[#C6A15B] hover:bg-[#C6A15B]/10"
            >
              <Save className="w-3 h-3" />
              Guardar filtros
            </button>
            <button
              type="button"
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  startDate: defaultRange.start,
                  endDate: defaultRange.end,
                  branchId: 'all',
                  vehiclePlate: 'all',
                  clientId: 'all',
                  supplierId: 'all',
                  driverId: 'all',
                  modality: 'all',
                  status: 'all',
                  costCenterId: 'all',
                  includePendingValidation: false,
                }))
              }
              className="inline-flex items-center gap-1 rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              <RotateCcw className="w-3 h-3" />
              Limpar
            </button>
          </div>
        </div>

        {showPresetInput && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              placeholder="Nome do filtro guardado (ex: DRE Mensal Frota Braga)"
              className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              onClick={handleSavePreset}
              className="rounded-lg bg-zinc-900 dark:bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-950"
            >
              Confirmar
            </button>
          </div>
        )}

        {savedPresets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 flex items-center gap-1">
              <Bookmark className="w-3 h-3" /> Guardados:
            </span>
            {savedPresets.map((preset) => (
              <div
                key={preset.id}
                className="inline-flex items-center gap-1 rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/70 px-2 py-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setFilters(preset.filters)}
                  className="font-medium text-zinc-700 dark:text-zinc-200 hover:text-[#C6A15B]"
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(preset.id)}
                  className="text-zinc-400 hover:text-red-500"
                  title="Eliminar filtro guardado"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Filter Inputs Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Início</label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Fim</label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Base de Data</label>
            <select
              value={filters.dateBasis}
              onChange={(e) => setFilters((p) => ({ ...p, dateBasis: e.target.value as ReportDateBasis }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              {(Object.entries(REPORT_DATE_BASIS_LABELS) as Array<[ReportDateBasis, string]>).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Matrícula</label>
            <select
              value={filters.vehiclePlate || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, vehiclePlate: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todas as matrículas</option>
              {erp.vehicles.map((v) => (
                <option key={v.id} value={v.plate}>
                  {v.plate} — {v.brand} {v.model}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Filial</label>
            <select
              value={filters.branchId || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, branchId: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todas as filiais</option>
              {(activeCompany?.branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Centro de Custo</label>
            <select
              value={filters.costCenterId || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, costCenterId: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos</option>
              {erp.costCenters.map((cc) => (
                <option key={cc.id} value={cc.id}>
                  {cc.code} — {cc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Cliente</label>
            <select
              value={filters.clientId || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, clientId: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os clientes</option>
              {erp.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Fornecedor</label>
            <select
              value={filters.supplierId || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, supplierId: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os fornecedores</option>
              {erp.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Motorista</label>
            <select
              value={filters.driverId || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, driverId: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todos os motoristas</option>
              {driversList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-medium text-zinc-500 mb-1">Modalidade</label>
            <select
              value={filters.modality || 'all'}
              onChange={(e) => setFilters((p) => ({ ...p, modality: e.target.value }))}
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs"
            >
              <option value="all">Todas</option>
              <option value="rental">Aluguer Particular</option>
              <option value="tvde">TVDE</option>
              <option value="slot">SLOT</option>
              <option value="uber_eats">Uber Eats</option>
              <option value="vehicle_sale">Seminovos</option>
            </select>
          </div>
          <div className="col-span-2 flex items-end">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer pb-1.5">
              <input
                type="checkbox"
                checked={Boolean(filters.includePendingValidation)}
                onChange={(e) =>
                  setFilters((p) => ({ ...p, includePendingValidation: e.target.checked }))
                }
                className="rounded border-zinc-300 accent-[#C6A15B]"
              />
              Incluir pendentes de validação nos totais ({report.pendingValidation.count})
            </label>
          </div>
        </div>
      </div>

      {/* Finance Report Block when user lacks financial permission */}
      {financeReportBlocked ? (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-6 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Relatório Financeiro e DRE protegido por permissão financeira
            </h3>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
              O seu perfil não está autorizado a consultar valores financeiros, tesouraria, cauções ou DRE. Pode continuar a consultar relatórios operacionais (Frota, Locações, Oficina ou Integrações) com os campos financeiros ocultados.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Report Context Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {report.title}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {report.periodStart} a {report.periodEnd} · {report.dateBasisLabel} · Gerado em{' '}
                {new Date(report.generatedAt).toLocaleString('pt-PT')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {report.financialDataRestricted && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-amber-800 dark:text-amber-200">
                  <Lock className="w-3 h-3" /> Valores financeiros ocultados pelo perfil
                </span>
              )}
              {report.pendingValidation.count > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="w-3 h-3" /> {report.pendingValidation.label}
                </span>
              )}
            </div>
          </div>

          {/* KPI Strip */}
          {report.kpis.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {report.kpis.map((kpi) => {
                const clickable = Boolean(kpi.drilldownKey || kpi.targetReportId);
                return (
                  <div
                    key={kpi.key}
                    onClick={() => {
                      if (kpi.drilldownKey && report.drilldowns[kpi.drilldownKey]) {
                        setActiveDrilldownKey(kpi.drilldownKey);
                      } else if (kpi.targetReportId) {
                        selectReport(kpi.targetReportId);
                      }
                    }}
                    className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-3.5 ${
                      clickable ? 'cursor-pointer hover:border-[#C6A15B] transition-colors' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        {kpi.label}
                      </span>
                      {clickable && <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400" />}
                    </div>
                    <div className="mt-1.5 text-lg font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                      {kpi.restricted ? (
                        <span className="inline-flex items-center gap-1 text-xs font-sans font-medium text-amber-600">
                          <Lock className="w-3.5 h-3.5" /> Restrito
                        </span>
                      ) : kpi.value === null || kpi.value === undefined ? (
                        '—'
                      ) : kpi.valueType === 'money' && typeof kpi.value === 'number' ? (
                        formatMoney(kpi.value)
                      ) : kpi.valueType === 'percent' && typeof kpi.value === 'number' ? (
                        `${kpi.value.toFixed(1)}%`
                      ) : (
                        String(kpi.value)
                      )}
                    </div>
                    {(kpi.deltaPct !== undefined && kpi.deltaPct !== null && !kpi.restricted) && (
                      <p
                        className={`text-[11px] mt-1 font-mono ${
                          kpi.deltaPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {kpi.deltaPct >= 0 ? '+' : ''}
                        {kpi.deltaPct.toFixed(1)}% vs. período anterior ({report.previousPeriodStart} a{' '}
                        {report.previousPeriodEnd})
                      </p>
                    )}
                    {kpi.helperText && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                        {kpi.helperText}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Special Finance & DRE Panels: Accrual vs Treasury + Refundable Deposits */}
          {report.accrualVsCashSummary && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Separação: DRE (Competência) vs. Tesouraria (Caixa)
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-zinc-100 dark:border-zinc-800 p-2.5">
                    <div className="text-zinc-500">Receita DRE (Competência)</div>
                    <div className="font-mono font-semibold text-sm mt-0.5">
                      {formatMoney(report.accrualVsCashSummary.accrualRevenue || 0)}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      Resultado DRE: {formatMoney(report.accrualVsCashSummary.accrualNetResult || 0)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-zinc-100 dark:border-zinc-800 p-2.5">
                    <div className="text-zinc-500">Tesouraria Realizada (Pagamentos)</div>
                    <div className="font-mono font-semibold text-sm mt-0.5">
                      {formatMoney(report.accrualVsCashSummary.realizedTreasuryNet || 0)}
                    </div>
                    <div className="text-[11px] text-zinc-500 mt-0.5">
                      Recebido: {formatMoney(report.accrualVsCashSummary.realizedTreasuryInflows || 0)} · Pago:{' '}
                      {formatMoney(report.accrualVsCashSummary.realizedTreasuryOutflows || 0)}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 mt-2">
                  Movimentos bancários conciliados: <strong>{report.accrualVsCashSummary.reconciledBankCount}</strong> · Pendentes de conciliação:{' '}
                  <strong>{report.accrualVsCashSummary.pendingBankCount}</strong> (mantidos separados dos documentos liquidados).
                </p>
              </div>

              {report.depositMap && (
                <div className="rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/5 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9a7732] dark:text-[#C6A15B] mb-2">
                    Mapa de Cauções Reembolsáveis (Fora da Faturação)
                  </h3>
                  <div className="grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] text-zinc-500">Recebidas</div>
                      <div className="font-mono font-semibold">{formatMoney(report.depositMap.totalReceived || 0)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-zinc-500">Deduzidas</div>
                      <div className="font-mono font-semibold">{formatMoney(report.depositMap.totalDeducted || 0)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-zinc-500">Devolvidas</div>
                      <div className="font-mono font-semibold">{formatMoney(report.depositMap.totalRefunded || 0)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-zinc-500">Por Devolver</div>
                      <div className="font-mono font-semibold text-[#9a7732] dark:text-[#C6A15B]">
                        {formatMoney(report.depositMap.totalPendingRefund || 0)}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-2">
                    {report.depositMap.excludedFromRevenueNotice}
                  </p>
                </div>
              )}
            </div>
          )}

          {report.inspectionMediaNotice && (
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 px-3.5 py-2 text-xs text-zinc-600 dark:text-zinc-300">
              {report.inspectionMediaNotice}
            </div>
          )}

          {/* Primary Report Table */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/60">
                    {report.columns.map((col) => (
                      <th
                        key={col.key}
                        onClick={() => handleToggleSort(col.key)}
                        className={`px-3 py-2.5 font-semibold text-zinc-600 dark:text-zinc-300 cursor-pointer select-none whitespace-nowrap ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {col.label}
                          <ArrowDownUp className="w-3 h-3 opacity-40" />
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-right font-semibold text-zinc-500 print:hidden">
                      Origem
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {report.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={report.columns.length + 1}
                        className="px-4 py-8 text-center text-zinc-500"
                      >
                        Sem registos reais no período e filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    report.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={`hover:bg-zinc-50 dark:hover:bg-zinc-800/40 ${
                          row.highlight === 'danger'
                            ? 'bg-red-50/40 dark:bg-red-950/15'
                            : row.highlight === 'warning'
                              ? 'bg-amber-50/40 dark:bg-amber-950/15'
                              : row.highlight === 'info'
                                ? 'bg-blue-50/30 dark:bg-blue-950/15'
                                : ''
                        }`}
                      >
                        {report.columns.map((col) => (
                          <td
                            key={col.key}
                            className={`px-3 py-2.5 whitespace-nowrap ${
                              col.align === 'right' ? 'text-right' : 'text-left'
                            }`}
                          >
                            {renderFormattedCell(row.values[col.key], col.type)}
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right whitespace-nowrap print:hidden">
                          {row.drilldownKey && report.drilldowns[row.drilldownKey] ? (
                            <button
                              type="button"
                              onClick={() => setActiveDrilldownKey(row.drilldownKey!)}
                              className="inline-flex items-center gap-1 rounded border border-[#C6A15B]/50 px-2 py-0.5 text-[11px] font-medium text-[#9a7732] dark:text-[#C6A15B] hover:bg-[#C6A15B]/10"
                            >
                              Detalhe
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          ) : row.targetModule && onNavigateModule ? (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateModule(
                                  row.targetModule!,
                                  row.targetRecordId ? { highlightId: row.targetRecordId } : undefined
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              Abrir <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {Object.keys(report.summaryTotals || {}).length > 0 && report.rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950/70 font-semibold">
                      {report.columns.map((col, idx) => (
                        <td
                          key={col.key}
                          className={`px-3 py-2.5 whitespace-nowrap ${
                            col.align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {report.summaryTotals[col.key] !== undefined
                            ? renderFormattedCell(report.summaryTotals[col.key], col.type)
                            : idx === 0
                              ? 'Totais'
                              : ''}
                        </td>
                      ))}
                      <td className="print:hidden" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Sub-Sections (DRE Lines, Deposits Map, Stock Movements, Fines/Tolls, Insurance, Website, Audit) */}
          {report.subSections.map((sub) => (
            <div
              key={sub.id}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {sub.title}
                </h3>
                {sub.subtitle && <p className="text-[11px] text-zinc-500 mt-0.5">{sub.subtitle}</p>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 dark:border-zinc-800">
                      {sub.columns.map((c) => (
                        <th
                          key={c.key}
                          className={`px-3 py-2 font-semibold text-zinc-600 dark:text-zinc-400 whitespace-nowrap ${
                            c.align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                    {sub.rows.length === 0 ? (
                      <tr>
                        <td colSpan={sub.columns.length} className="px-4 py-5 text-center text-zinc-500">
                          Sem registos nesta secção.
                        </td>
                      </tr>
                    ) : (
                      sub.rows.map((r) => (
                        <tr
                          key={r.id}
                          className={
                            r.highlight === 'danger' ? 'bg-red-50/50 dark:bg-red-950/20' : ''
                          }
                        >
                          {sub.columns.map((c) => (
                            <td
                              key={c.key}
                              className={`px-3 py-2 whitespace-nowrap ${
                                c.align === 'right' ? 'text-right' : 'text-left'
                              }`}
                            >
                              {renderFormattedCell(r.values[c.key], c.type)}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {/* Data Coverage Strip */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2.5">
              <Database className="w-3.5 h-3.5 text-[#C6A15B]" />
              Cobertura de Dados por Módulo e Integração
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {report.dataCoverage.map((dc) => (
                <div
                  key={dc.key}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 py-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
                      {dc.label}
                    </span>
                    {dc.hasData ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5 truncate">{dc.note}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Drill-Down Modal (Clickable Totals -> Source Records) */}
      {activeDrilldown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {activeDrilldown.title}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">{activeDrilldown.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDrilldownKey(null)}
                className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              {activeDrilldown.items.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">
                  Nenhum registo de origem associado.
                </p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-left text-zinc-500">
                      <th className="py-2 pr-3">Registo</th>
                      <th className="py-2 pr-3">Data</th>
                      <th className="py-2 pr-3">Entidade</th>
                      <th className="py-2 pr-3">Estado / Nota</th>
                      {permissions.canViewFinancials && (
                        <th className="py-2 pr-3 text-right">Montante</th>
                      )}
                      <th className="py-2 text-right">Abrir</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {activeDrilldown.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 pr-3 font-medium text-zinc-900 dark:text-zinc-100">
                          {item.label}
                        </td>
                        <td className="py-2 pr-3 font-mono text-zinc-500">{item.date || '—'}</td>
                        <td className="py-2 pr-3 text-zinc-700 dark:text-zinc-300">
                          {item.entity || '—'}
                        </td>
                        <td className="py-2 pr-3 text-zinc-500">
                          {[item.status, item.note].filter(Boolean).join(' · ') || '—'}
                        </td>
                        {permissions.canViewFinancials && (
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">
                            {item.amount !== null && item.amount !== undefined
                              ? formatMoney(item.amount)
                              : '—'}
                          </td>
                        )}
                        <td className="py-2 text-right">
                          {onNavigateModule && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveDrilldownKey(null);
                                onNavigateModule(item.moduleId, { highlightId: item.recordId });
                              }}
                              className="inline-flex items-center gap-1 rounded border border-zinc-300 dark:border-zinc-700 px-2 py-0.5 text-[11px] hover:border-[#C6A15B]"
                            >
                              Abrir <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
