import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Car,
  ClipboardCheck,
  Contact,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Globe,
  HardDrive,
  History,
  Landmark,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Receipt,
  Scale,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Store,
  Sun,
  Tag,
  TrendingUp,
  Umbrella,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import { computeExecutiveMetrics } from '../lib/analytics';
import { evaluatePartyCompliance, matchesPartySearch } from '../lib/parties';
import { evaluateVehicleAlerts, matchesVehicleSearch } from '../lib/vehicles';
import { isSafeImageSrc } from '../lib/rbac';
import { LanguageCode, ModuleId, WorkspaceTab } from '../types/erp';
import { PWAInstallButton } from './PWAInstallButton';
import { ExecutiveDashboard } from '../modules/ExecutiveDashboard';
import { VehiclesModule } from '../modules/VehiclesModule';
import { PartiesModule } from '../modules/PartiesModule';
import { ClientsModule } from '../modules/ClientsModule';
import { ContractsModule } from '../modules/ContractsModule';
import { InspectionsModule } from '../modules/InspectionsModule';
import { DepositsModule } from '../modules/DepositsModule';
import { FinanceModule } from '../modules/FinanceModule';
import { TreasuryModule } from '../modules/TreasuryModule';
import { TvdeModule } from '../modules/TvdeModule';
import { MaintenanceModule } from '../modules/MaintenanceModule';
import { DocumentsModule } from '../modules/DocumentsModule';
import { CompanyConfigModule } from '../modules/CompanyConfigModule';
import { UsersPermissionsModule } from '../modules/UsersPermissionsModule';
import { InvoicingModule } from '../modules/InvoicingModule';
import { AccountingModule } from '../modules/AccountingModule';
import { DreModule } from '../modules/DreModule';
import { ReportsModule } from '../modules/ReportsModule';
import { PurchasingModule } from '../modules/PurchasingModule';
import { IntegrationsModule } from '../modules/IntegrationsModule';
import { InsuranceModule } from '../modules/InsuranceModule';
import { FinesTollsModule } from '../modules/FinesTollsModule';
import { VehicleSalesModule } from '../modules/VehicleSalesModule';
import { SidaoAiModule } from '../modules/SidaoAiModule';
import { PortalModule } from '../modules/PortalModule';
import { WebsiteModule } from '../modules/WebsiteModule';
import { SecurityBackupModule } from '../modules/SecurityBackupModule';
import { SystemAuditModule } from '../modules/SystemAuditModule';

const DEFAULT_EMBLEM = '/src/assets/images/saf_brand_emblem_1797111068827.jpg';

interface NavItem {
  id: ModuleId;
  labelKey: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', labelKey: 'navDashboard', icon: LayoutDashboard },
  { id: 'vehicles', labelKey: 'navVehicles', icon: Car },
  { id: 'contracts', labelKey: 'navContracts', icon: FileCheck2 },
  { id: 'inspections', labelKey: 'navInspections', icon: ClipboardCheck },
  { id: 'deposits', labelKey: 'navDeposits', icon: ShieldCheck },
  { id: 'parties', labelKey: 'navParties', icon: Contact },
  { id: 'clients', labelKey: 'navClients', icon: Users },
  { id: 'tvde', labelKey: 'navTvde', icon: Smartphone },
  { id: 'invoicing', labelKey: 'navInvoicing', icon: FileSpreadsheet },
  { id: 'finance', labelKey: 'navFinance', icon: Receipt },
  { id: 'treasury', labelKey: 'navTreasury', icon: Landmark },
  { id: 'accounting', labelKey: 'navAccounting', icon: BookOpen },
  { id: 'dre', labelKey: 'navDre', icon: TrendingUp },
  { id: 'reports', labelKey: 'navReports', icon: BarChart3 },
  { id: 'purchasing', labelKey: 'navPurchasing', icon: ShoppingCart },
  { id: 'maintenance', labelKey: 'navMaintenance', icon: Wrench },
  { id: 'insurance', labelKey: 'navInsurance', icon: Umbrella },
  { id: 'fines_tolls', labelKey: 'navFinesTolls', icon: Scale },
  { id: 'vehicle_sales', labelKey: 'navVehicleSales', icon: Tag },
  { id: 'sidao_ai', labelKey: 'navSidaoAi', icon: Bot },
  { id: 'portal', labelKey: 'navPortal', icon: UserCheck },
  { id: 'website', labelKey: 'navWebsite', icon: Store },
  { id: 'integrations', labelKey: 'navIntegrations', icon: Plug },
  { id: 'documents', labelKey: 'navDocuments', icon: FileText },
  { id: 'security_backup', labelKey: 'navSecurityBackup', icon: HardDrive },
  { id: 'users', labelKey: 'navUsers', icon: Users },
  { id: 'roles', labelKey: 'navRoles', icon: Shield },
  { id: 'audit', labelKey: 'navAudit', icon: History },
  { id: 'settings', labelKey: 'navSettings', icon: Settings },
];

interface GlobalSearchHit {
  id: string;
  moduleId: ModuleId;
  category: string;
  title: string;
  subtitle: string;
}

export const ErpShell: React.FC = () => {
  const {
    userProfile,
    isSuperAdmin,
    authorizedPanels,
    setActivePanel,
    currentRole,
    hasPermission,
    visibleCompanies,
    activeCompany,
    setActiveCompanyId,
    activeBranchId,
    setActiveBranchId,
    companySettings,
    vehicles,
    parties,
    clients,
    contracts,
    inspections,
    deposits,
    bankAccounts,
    transactions,
    tvdeEarnings,
    documents,
    maintenances,
    invoices,
    journalEntries,
    suppliers,
    purchaseOrders,
    supplierInvoices,
    stockParts,
    insurancePolicies,
    insuranceClaims,
    trafficFinesTolls,
    vehicleSales,
    language,
    setLanguage,
    theme,
    toggleTheme,
    signOut,
  } = useErp();

  const t = translations[language];
  const cur = activeCompany.currency || 'EUR';

  const permittedNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => hasPermission(item.id, 'view')),
    [hasPermission]
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [tabs, setTabs] = useState<WorkspaceTab[]>([
    { id: 'tab-dashboard', moduleId: 'dashboard', labelKey: 'navDashboard' },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-dashboard');

  const [globalQuery, setGlobalQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const alertsRef = useRef<HTMLDivElement>(null);

  // If user does not have permission for current active tab, switch to first permitted module
  useEffect(() => {
    if (permittedNavItems.length === 0) return;
    const current = tabs.find((tb) => tb.id === activeTabId);
    if (!current || !hasPermission(current.moduleId, 'view')) {
      const fallback = permittedNavItems[0];
      const tabId = `tab-${fallback.id}`;
      setTabs([{ id: tabId, moduleId: fallback.id, labelKey: fallback.labelKey }]);
      setActiveTabId(tabId);
    }
  }, [permittedNavItems, tabs, activeTabId, hasPermission]);

  const liveAlerts = useMemo(() => {
    const base = computeExecutiveMetrics({
      period: 'month',
      vehicles,
      clients,
      contracts,
      bankAccounts,
      transactions,
      tvdeEarnings,
      documents,
      maintenances,
      deposits,
    }).alerts;

    const today = new Date().toISOString().slice(0, 10);
    const nowMs = new Date(`${today}T12:00:00`).getTime();
    const extra = [...base];

    for (const pol of insurancePolicies) {
      if (pol.status === 'cancelled' || pol.status === 'suspended') continue;
      const expMs = new Date(`${pol.expiryDate.slice(0, 10)}T12:00:00`).getTime();
      const gcMs = new Date(`${pol.greenCardExpiryDate.slice(0, 10)}T12:00:00`).getTime();
      const remExp = Math.round((expMs - nowMs) / 86400000);
      const remGc = Math.round((gcMs - nowMs) / 86400000);
      const minRem = Math.min(remExp, remGc);
      if (minRem <= 30) {
        extra.push({
          id: `ins-${pol.id}`,
          severity: minRem < 0 ? 'critical' : 'warning',
          category: 'document',
          title:
            minRem < 0
              ? `Seguro/Carta Verde EXPIRADO (${pol.vehiclePlate})`
              : `Seguro a vencer em ${minRem}d (${pol.vehiclePlate})`,
          detail: `Apólice ${pol.policyNumber} · ${pol.insurerName} · Carta Verde ${pol.greenCardExpiryDate}`,
          targetModule: 'insurance',
          targetRecordId: pol.id,
        });
      }
    }

    for (const fine of trafficFinesTolls) {
      if (fine.status === 'charged_to_driver' || fine.status === 'archived' || fine.status === 'cancelled') continue;
      const dueMs = new Date(`${fine.dueDate.slice(0, 10)}T12:00:00`).getTime();
      const remDue = Math.round((dueMs - nowMs) / 86400000);
      if (remDue <= 7) {
        extra.push({
          id: `fine-${fine.id}`,
          severity: remDue < 0 ? 'critical' : 'warning',
          category: 'fleet',
          title:
            remDue < 0
              ? `${fine.recordType === 'toll' ? 'Portagem' : 'Multa'} VENCIDA (${fine.vehiclePlate})`
              : `${fine.recordType === 'toll' ? 'Portagem' : 'Multa'} vence em ${remDue}d (${fine.vehiclePlate})`,
          detail: `${fine.processNumber} · ${fine.authority} · ${fine.identifiedDriverName || 'Condutor por identificar'}`,
          targetModule: 'fines_tolls',
          targetRecordId: fine.id,
        });
      }
    }

    // Pessoas e Empresas — configurable internal alerts (default 30, 15, 7, 0 days before expiry)
    const docAlertDays = activeCompany.documentAlertDays?.length
      ? activeCompany.documentAlertDays
      : [30, 15, 7, 0];
    for (const p of parties) {
      if (p.entityType !== 'individual' || p.status === 'archived') continue;
      const comp = evaluatePartyCompliance(p, today, docAlertDays);
      if (comp.idDocument.status === 'expired' || comp.idDocument.status === 'expiring') {
        extra.push({
          id: `party-id-${p.id}`,
          severity: comp.idDocument.status === 'expired' ? 'critical' : 'warning',
          category: 'document',
          title:
            comp.idDocument.status === 'expired'
              ? `Documento ID VENCIDO (${p.name})`
              : `Documento ID a vencer em ${comp.idDocument.daysUntilExpiry ?? 0}d (${p.name})`,
          detail: `${p.idDocument?.docType || 'ID'} ${p.idDocument?.number || ''} · Validade ${comp.idDocument.expiryDate || '—'}`,
          targetModule: 'parties',
          targetRecordId: p.id,
        });
      }
      if (comp.drivingLicense.status === 'expired' || comp.drivingLicense.status === 'expiring') {
        extra.push({
          id: `party-lic-${p.id}`,
          severity: comp.drivingLicense.status === 'expired' ? 'critical' : 'warning',
          category: 'document',
          title:
            comp.drivingLicense.status === 'expired'
              ? `Carta de Condução VENCIDA (${p.name})`
              : `Carta de Condução a vencer em ${comp.drivingLicense.daysUntilExpiry ?? 0}d (${p.name})`,
          detail: `Carta ${p.drivingLicense?.number || ''} · Validade ${comp.drivingLicense.expiryDate || '—'}`,
          targetModule: 'parties',
          targetRecordId: p.id,
        });
      }
    }

    // Frota — DUA, Seguro, IPO, IUC, TVDE, revisão por data/km e divergências de quilometragem
    for (const v of vehicles) {
      const vAlerts = evaluateVehicleAlerts(v, today, 30);
      for (const va of vAlerts) {
        if (va.kind === 'insurance' || va.kind === 'ipo' || va.kind === 'iuc') {
          // Only push if not already covered by base metrics for the same vehicle+kind
          const dup = extra.some(
            (e) => e.targetModule === 'vehicles' && e.targetRecordId === v.id && e.title.toLowerCase().includes(va.label.toLowerCase())
          );
          if (dup) continue;
        }
        extra.push({
          id: `veh-${va.kind}-${v.id}`,
          severity: va.severity,
          category: va.kind === 'service_km' || va.kind === 'service_date' || va.kind === 'km_discrepancy' ? 'fleet' : 'document',
          title: `${va.label} (${v.plate})`,
          detail: `${v.brand} ${v.model} — ${va.detail}`,
          targetModule: 'vehicles',
          targetRecordId: v.id,
        });
      }
    }

    return extra;
  }, [vehicles, parties, clients, contracts, bankAccounts, transactions, tvdeEarnings, documents, maintenances, deposits, insurancePolicies, trafficFinesTolls, activeCompany.documentAlertDays]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const openModuleTab = (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => {
    if (!hasPermission(moduleId, 'view')) return;
    setMobileMenuOpen(false);
    setSearchOpen(false);
    setAlertsOpen(false);

    const nav = NAV_ITEMS.find((n) => n.id === moduleId);
    const labelKey = nav?.labelKey || 'navDashboard';

    setTabs((prev) => {
      const existing = prev.find((tab) => tab.moduleId === moduleId);
      if (existing) {
        setActiveTabId(existing.id);
        return prev.map((tab) =>
          tab.id === existing.id
            ? { ...tab, filterPreset: filterPreset || tab.filterPreset, highlightId }
            : tab
        );
      }
      const newTab: WorkspaceTab = {
        id: `tab-${moduleId}`,
        moduleId,
        labelKey,
        filterPreset,
        highlightId,
      };
      setActiveTabId(newTab.id);
      return [...prev, newTab];
    });
  };

  const closeTab = (tabId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabs.length === 1) return;
    setTabs((prev) => {
      const next = prev.filter((tb) => tb.id !== tabId);
      if (activeTabId === tabId) {
        setActiveTabId(next[next.length - 1].id);
      }
      return next;
    });
  };

  const searchResults = useMemo<GlobalSearchHit[]>(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    const hits: GlobalSearchHit[] = [];

    if (hasPermission('vehicles', 'view')) {
      for (const v of vehicles) {
        if (matchesVehicleSearch(v, q)) {
          hits.push({
            id: v.id,
            moduleId: 'vehicles',
            category: 'Viatura',
            title: `${v.plate} — ${v.brand} ${v.model}`,
            subtitle: `${v.internalCode ? `${v.internalCode} · ` : ''}${v.year} · ${v.vin || v.status}`,
          });
        }
      }
    }
    if (hasPermission('parties', 'view')) {
      for (const p of parties) {
        if (matchesPartySearch(p, q)) {
          hits.push({
            id: p.id,
            moduleId: 'parties',
            category: p.entityType === 'company' ? 'Empresa' : 'Pessoa',
            title: p.name,
            subtitle: `${p.profiles.join('/')} · ${p.taxId || 'Sem NIF'} · ${p.address?.postalCode || p.phone || ''}`.trim(),
          });
        }
      }
    }
    if (hasPermission('clients', 'view')) {
      for (const c of clients) {
        if (`${c.name} ${c.nif || ''} ${c.email || ''} ${c.phone || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: c.id,
            moduleId: 'clients',
            category: c.type === 'driver' ? 'Motorista' : 'Cliente',
            title: c.name,
            subtitle: `${c.nif ? `${activeCompany.country === 'BR' ? 'CPF/CNPJ' : 'NIF'} ${c.nif}` : ''} ${c.phone || ''}`.trim() || c.status,
          });
        }
      }
    }
    if (hasPermission('contracts', 'view')) {
      for (const ct of contracts) {
        if (`${ct.contractNumber} ${ct.vehiclePlate} ${ct.clientName}`.toLowerCase().includes(q)) {
          hits.push({
            id: ct.id,
            moduleId: 'contracts',
            category: 'Contrato',
            title: `${ct.contractNumber} (${ct.vehiclePlate})`,
            subtitle: `${ct.clientName} · ${ct.startDate} → ${ct.endDate}`,
          });
        }
      }
    }
    if (hasPermission('inspections', 'view')) {
      for (const ins of inspections) {
        if (`${ins.inspectionNumber} ${ins.vehiclePlate} ${ins.clientName || ''} ${ins.contractNumber || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: ins.id,
            moduleId: 'inspections',
            category: 'Vistoria',
            title: `${ins.inspectionNumber} (${ins.vehiclePlate})`,
            subtitle: `${ins.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'} · ${ins.odometerKm} km`,
          });
        }
      }
    }
    if (hasPermission('deposits', 'view')) {
      for (const dep of deposits) {
        if (`${dep.depositNumber} ${dep.clientName} ${dep.vehiclePlate || ''} ${dep.contractNumber || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: dep.id,
            moduleId: 'deposits',
            category: 'Caução',
            title: `${dep.depositNumber} — ${dep.clientName}`,
            subtitle: `${formatCurrency(dep.remainingAmount, language, cur)} · Prev. ${dep.expectedRefundDate}`,
          });
        }
      }
    }
    if (hasPermission('finance', 'view')) {
      for (const tx of transactions) {
        if (`${tx.reference} ${tx.description} ${tx.vehiclePlate || ''} ${tx.clientName || ''} ${tx.supplierName || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: tx.id,
            moduleId: 'finance',
            category: tx.type === 'income' ? 'Receita' : 'Despesa',
            title: `${tx.reference} — ${tx.description}`,
            subtitle: `${tx.date} · ${formatCurrency(tx.amount, language, cur)}`,
          });
        }
      }
    }
    if (hasPermission('documents', 'view')) {
      for (const d of documents) {
        if (`${d.title} ${d.entityLabel} ${d.documentNumber || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: d.id,
            moduleId: 'documents',
            category: 'Documento',
            title: d.title,
            subtitle: `${d.entityLabel} · Validade ${d.expiryDate}`,
          });
        }
      }
    }
    if (hasPermission('treasury', 'view')) {
      for (const b of bankAccounts) {
        if (`${b.name} ${b.bankName} ${b.iban || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: b.id,
            moduleId: 'treasury',
            category: 'Conta Bancária',
            title: b.name,
            subtitle: `${b.bankName} · ${formatCurrency(b.currentBalance, language, cur)}`,
          });
        }
      }
    }

    if (hasPermission('invoicing', 'view')) {
      for (const inv of invoices) {
        if (`${inv.documentNumber} ${inv.clientName} ${inv.clientTaxId || ''} ${inv.atcud || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: inv.id,
            moduleId: 'invoicing',
            category: 'Faturação',
            title: `${inv.documentNumber} — ${inv.clientName}`,
            subtitle: `${inv.issueDate} · ${formatCurrency(inv.totalGross, language, cur)}`,
          });
        }
      }
    }
    if (hasPermission('accounting', 'view')) {
      for (const je of journalEntries) {
        if (`${je.entryNumber} ${je.description} ${je.documentRef || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: je.id,
            moduleId: 'accounting',
            category: 'Contabilidade',
            title: `${je.entryNumber} — ${je.description}`,
            subtitle: `${je.date} · ${formatCurrency(je.totalDebit, language, cur)}`,
          });
        }
      }
    }
    if (hasPermission('purchasing', 'view')) {
      for (const sup of suppliers) {
        if (`${sup.code} ${sup.name} ${sup.nif} ${sup.email || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: sup.id,
            moduleId: 'purchasing',
            category: 'Fornecedor',
            title: `${sup.code} — ${sup.name}`,
            subtitle: `NIF ${sup.nif} · ${sup.city || sup.category}`,
          });
        }
      }
      for (const po of purchaseOrders) {
        if (`${po.orderNumber} ${po.supplierName} ${po.vehiclePlate || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: po.id,
            moduleId: 'purchasing',
            category: 'Ordem Compra',
            title: `${po.orderNumber} — ${po.supplierName}`,
            subtitle: `${po.orderDate} · ${formatCurrency(po.totalGross, language, cur)}`,
          });
        }
      }
      for (const sinv of supplierInvoices) {
        if (`${sinv.documentNumber} ${sinv.supplierName} ${sinv.vehiclePlate || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: sinv.id,
            moduleId: 'purchasing',
            category: 'Fatura Forn.',
            title: `${sinv.documentNumber} — ${sinv.supplierName}`,
            subtitle: `${sinv.issueDate} · ${formatCurrency(sinv.totalGross, language, cur)}`,
          });
        }
      }
    }
    if (hasPermission('maintenance', 'view')) {
      for (const sp of stockParts) {
        if (`${sp.sku} ${sp.name} ${sp.brand || ''} ${sp.externalRef || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: sp.id,
            moduleId: 'maintenance',
            category: 'Stock Peça',
            title: `${sp.sku} — ${sp.name}`,
            subtitle: `Stock: ${sp.currentQty} ${sp.unit} · ${sp.location || 'Armazém'}`,
          });
        }
      }
    }
    if (hasPermission('insurance', 'view')) {
      for (const pol of insurancePolicies) {
        if (`${pol.policyNumber} ${pol.insurerName} ${pol.vehiclePlate} ${pol.greenCardNumber}`.toLowerCase().includes(q)) {
          hits.push({
            id: pol.id,
            moduleId: 'insurance',
            category: 'Apólice Seguro',
            title: `${pol.policyNumber} — ${pol.vehiclePlate}`,
            subtitle: `${pol.insurerName} · Carta Verde até ${pol.greenCardExpiryDate}`,
          });
        }
      }
      for (const clm of insuranceClaims) {
        if (`${clm.claimNumber} ${clm.vehiclePlate} ${clm.insurerName} ${clm.driverOrClientName || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: clm.id,
            moduleId: 'insurance',
            category: 'Sinistro',
            title: `${clm.claimNumber} — ${clm.vehiclePlate}`,
            subtitle: `${clm.insurerName} · ${clm.accidentDateTime.slice(0, 10)}`,
          });
        }
      }
    }
    if (hasPermission('fines_tolls', 'view')) {
      for (const ft of trafficFinesTolls) {
        if (`${ft.processNumber} ${ft.authority} ${ft.vehiclePlate} ${ft.identifiedDriverName || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: ft.id,
            moduleId: 'fines_tolls',
            category: ft.recordType === 'toll' ? 'Portagem' : 'Multa',
            title: `${ft.processNumber} — ${ft.vehiclePlate}`,
            subtitle: `${ft.authority} · ${ft.identifiedDriverName || 'Por identificar'} · ${formatCurrency(ft.amount, language, cur)}`,
          });
        }
      }
    }

    if (hasPermission('vehicle_sales', 'view')) {
      for (const deal of vehicleSales) {
        if (`${deal.dealNumber} ${deal.vehicleLabel} ${deal.vehiclePlate || ''} ${deal.buyerName || ''}`.toLowerCase().includes(q)) {
          hits.push({
            id: deal.id,
            moduleId: 'vehicle_sales',
            category: 'Compra & Venda',
            title: `${deal.dealNumber} — ${deal.vehicleLabel}`,
            subtitle: `${deal.vehiclePlate || 'Sem matrícula'} · ${formatCurrency(deal.agreedSalePrice || deal.askingPrice || deal.totalCost, language, cur)}`,
          });
        }
      }
    }

    return hits.slice(0, 12);
  }, [globalQuery, hasPermission, vehicles, parties, clients, contracts, inspections, deposits, transactions, documents, bankAccounts, invoices, journalEntries, suppliers, purchaseOrders, supplierInvoices, stockParts, insurancePolicies, insuranceClaims, trafficFinesTolls, vehicleSales, language, cur, activeCompany.country]);

  const activeTab = tabs.find((tb) => tb.id === activeTabId) || tabs[0];

  const renderModule = (tab: WorkspaceTab) => {
    switch (tab.moduleId) {
      case 'dashboard':
        return <ExecutiveDashboard onNavigateModule={openModuleTab} />;
      case 'vehicles':
        return (
          <VehiclesModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'contracts':
        return (
          <ContractsModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'inspections':
        return (
          <InspectionsModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'deposits':
        return <DepositsModule initialFilter={tab.filterPreset} highlightId={tab.highlightId} />;
      case 'parties':
        return <PartiesModule />;
      case 'clients':
        return <ClientsModule initialFilter={tab.filterPreset} highlightId={tab.highlightId} />;
      case 'tvde':
        return (
          <TvdeModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'invoicing':
        return <InvoicingModule highlightId={tab.highlightId} />;
      case 'finance':
        return <FinanceModule initialFilter={tab.filterPreset} highlightId={tab.highlightId} onNavigateModule={openModuleTab} />;
      case 'treasury':
        return <TreasuryModule highlightId={tab.highlightId} />;
      case 'accounting':
        return <AccountingModule highlightId={tab.highlightId} />;
      case 'dre':
        return <DreModule onNavigateModule={openModuleTab} />;
      case 'reports':
        return <ReportsModule onNavigateModule={openModuleTab} />;
      case 'purchasing':
        return <PurchasingModule highlightId={tab.highlightId} />;
      case 'maintenance':
        return (
          <MaintenanceModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'insurance':
        return <InsuranceModule highlightId={tab.highlightId} />;
      case 'fines_tolls':
        return <FinesTollsModule highlightId={tab.highlightId} />;
      case 'vehicle_sales':
        return (
          <VehicleSalesModule
            initialFilter={tab.filterPreset}
            highlightId={tab.highlightId}
            onNavigateModule={openModuleTab}
          />
        );
      case 'sidao_ai':
        return <SidaoAiModule />;
      case 'portal':
        return <PortalModule />;
      case 'website':
        return <WebsiteModule onNavigateToPortal={() => openModuleTab('portal')} />;
      case 'integrations':
        return (
          <IntegrationsModule
            highlightId={tab.highlightId}
            initialFilter={tab.filterPreset}
            onNavigateModule={openModuleTab}
          />
        );
      case 'documents':
        return <DocumentsModule highlightId={tab.highlightId} />;
      case 'security_backup':
        return <SecurityBackupModule />;
      case 'users':
        return <UsersPermissionsModule mode="users" />;
      case 'roles':
        return <UsersPermissionsModule mode="roles" />;
      case 'audit':
        return <SystemAuditModule onNavigateModule={openModuleTab} />;
      case 'settings':
        return <CompanyConfigModule />;
      default:
        return <ExecutiveDashboard onNavigateModule={openModuleTab} />;
    }
  };

  const safeLogo =
    companySettings.logoUrl && isSafeImageSrc(companySettings.logoUrl)
      ? companySettings.logoUrl
      : DEFAULT_EMBLEM;

  const activeBranches = useMemo(() => {
    const allActive = (activeCompany.branches || []).filter(
      (b) => b.active !== false && b.status !== 'archived'
    );
    if (isSuperAdmin) return allActive;
    const allowed = userProfile?.allowedBranchIds;
    if (Array.isArray(allowed) && allowed.length > 0) {
      return allActive.filter((b) => allowed.includes(b.id));
    }
    return allActive;
  }, [activeCompany.branches, isSuperAdmin, userProfile?.allowedBranchIds]);

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0A0A0B] text-zinc-200 border-r border-zinc-800/90">
      {/* Brand Lockup */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={safeLogo}
            alt={activeCompany.tradeName}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-lg object-cover border border-[#C6A15B]/40 shrink-0"
          />
          {!sidebarCollapsed && (
            <div className="min-w-0">
              <p className="font-display font-bold text-sm tracking-tight text-white truncate">
                {activeCompany.tradeName}
              </p>
              <p className="text-[11px] text-[#C6A15B] truncate">
                ERP 10.0 · {activeCompany.country} ({activeCompany.currency})
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((p) => !p)}
          className="hidden lg:flex p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
          title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-zinc-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Links (Filtered by RBAC) */}
      <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
        {permittedNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab.moduleId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openModuleTab(item.id)}
              title={sidebarCollapsed ? t[item.labelKey] : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#C6A15B]/15 text-[#D4AF37]'
                  : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#D4AF37]' : 'text-zinc-500'}`} />
              {!sidebarCollapsed && <span className="truncate">{t[item.labelKey]}</span>}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-3 border-t border-zinc-800/80 shrink-0">
        {!sidebarCollapsed && userProfile && (
          <div className="px-2 py-2 mb-1">
            <p className="text-xs font-semibold text-white truncate">{userProfile.displayName}</p>
            <p className="text-[11px] text-zinc-400 truncate">
              {currentRole.name} · {activeCompany.city || (activeCompany.country === 'BR' ? 'Brasil' : 'Braga')}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={signOut}
          title={t.signOut}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-red-400 hover:bg-zinc-900 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span>{t.signOut}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-zinc-50 dark:bg-[#0A0A0B] text-zinc-950 dark:text-zinc-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 no-print ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/60"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-64 h-full">{SidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-white/95 dark:bg-[#0A0A0B]/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800/90 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
              aria-label="Abrir menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Multi-Company Switcher (PT / BR) */}
            <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 shrink-0">
              <Building2 className="w-3.5 h-3.5 text-[#C6A15B]" />
              <select
                value={activeCompany.id}
                onChange={(e) => setActiveCompanyId(e.target.value)}
                aria-label="Empresa ativa"
                className="text-xs font-medium bg-transparent text-zinc-900 dark:text-zinc-100 focus:outline-none cursor-pointer max-w-[170px]"
              >
                {visibleCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.tradeName} ({c.country} · {c.currency})
                  </option>
                ))}
              </select>
            </div>

            {/* Branch Filter whenever at least 1 active branch exists */}
            {activeBranches.length >= 1 && (
              <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 shrink-0">
                <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                <select
                  value={activeBranchId}
                  onChange={(e) => setActiveBranchId(e.target.value)}
                  aria-label="Filial ativa"
                  className="text-xs bg-transparent text-zinc-700 dark:text-zinc-300 focus:outline-none cursor-pointer max-w-[150px]"
                >
                  {(!userProfile?.allowedBranchIds || userProfile.allowedBranchIds.length === 0 || isSuperAdmin) && (
                    <option value="all">Todas as Filiais ({activeBranches.length})</option>
                  )}
                  {activeBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code ? `[${b.code}] ` : ''}{b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Multi-panel Switcher when user has >1 authorized panel */}
            {authorizedPanels.length > 1 && (
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 text-[#9A7732] dark:text-[#D4AF37] text-xs font-medium hover:bg-[#C6A15B]/20 shrink-0 cursor-pointer"
                title="Trocar entre Painel ERP, Portal Cliente e Portal Motorista"
              >
                <span>Painéis ({authorizedPanels.length})</span>
              </button>
            )}

            {/* Intelligent Global Search */}
            <div className="relative flex-1 max-w-md" ref={searchRef}>
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={globalQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setGlobalQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder={t.globalSearchPlaceholder}
                className="w-full pl-9 pr-14 py-2 text-xs sm:text-sm rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#C6A15B]"
              />
              <span className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-zinc-400">
                Ctrl K
              </span>

              {searchOpen && globalQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden z-40">
                  {searchResults.length === 0 ? (
                    <p className="p-4 text-xs text-zinc-500 text-center">{t.noSearchResults}</p>
                  ) : (
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-900 max-h-80 overflow-y-auto">
                      {searchResults.map((hit) => (
                        <button
                          key={`${hit.moduleId}-${hit.id}`}
                          type="button"
                          onClick={() => {
                            setGlobalQuery('');
                            openModuleTab(hit.moduleId, undefined, hit.id);
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                              {hit.title}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {hit.subtitle}
                            </p>
                          </div>
                          <span className="text-[11px] font-medium text-[#9A7732] dark:text-[#D4AF37] shrink-0">
                            {hit.category}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Utility Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:block">
              <PWAInstallButton compact />
            </div>

            {/* Real-time Notifications Drawer */}
            <div className="relative" ref={alertsRef}>
              <button
                type="button"
                onClick={() => setAlertsOpen((p) => !p)}
                className="relative p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
                aria-label={t.notifications}
              >
                <Bell className="w-4 h-4" />
                {liveAlerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {liveAlerts.length > 9 ? '9+' : liveAlerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-950 dark:text-white">
                      {t.notifications} ({liveAlerts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAlertsOpen(false)}
                      className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {liveAlerts.length === 0 ? (
                    <p className="p-6 text-xs text-zinc-500 text-center">{t.noAlerts}</p>
                  ) : (
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-900 max-h-96 overflow-y-auto">
                      {liveAlerts.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => openModuleTab(a.targetModule, a.targetFilter, a.targetRecordId)}
                          className="w-full px-4 py-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900 flex items-start gap-2.5 cursor-pointer"
                        >
                          <AlertCircle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              a.severity === 'critical' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">{a.title}</p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">{a.detail}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Language Selector */}
            <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              <Globe className="w-3.5 h-3.5 text-zinc-400" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="text-xs bg-transparent text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
                aria-label="Idioma"
              >
                <option value="pt-PT">PT-PT</option>
                <option value="pt-BR">PT-BR</option>
                <option value="en">EN</option>
                <option value="fr">FR</option>
              </select>
            </div>

            {/* Light / Dark Mode Switch */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors cursor-pointer"
              aria-label="Alternar tema claro/escuro"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Multi-Module Workspace Tabs Bar */}
        <div className="px-4 sm:px-6 pt-2 bg-zinc-100/70 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800/90 flex items-center gap-1 overflow-x-auto no-print">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab.id;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTabId(tab.id)}
                className={`group flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-t-lg border-t border-x transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-zinc-50 dark:bg-[#0A0A0B] border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-[#D4AF37] -mb-px'
                    : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <span>{t[tab.labelKey] || tab.customTitle}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => closeTab(tab.id, e)}
                    className="p-0.5 rounded hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                    aria-label="Fechar separador"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 print-full-width">
          <div className="max-w-[1440px] mx-auto">{renderModule(activeTab)}</div>
        </main>
      </div>
    </div>
  );
};
