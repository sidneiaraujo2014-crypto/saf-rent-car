import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRightLeft,
  Building2,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Coins,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FileText,
  FileUp,
  Info,
  Link2,
  Pencil,
  PlusCircle,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Table2,
  Unlink,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import {
  Client,
  DriverSettlement,
  IntegrationRecord,
  PaymentMethod,
  TvdeDriverCategory,
} from '../types/erp';
import {
  Frota360SettlementGridRow,
  TvdeFleetRuleDefaults,
  buildFrota360SettlementGrid,
  computeWeeklyDriverSettlementFromRecords,
  deduplicateOperationalIntegrationRecords,
  getOperationalRecordDate,
} from '../lib/fleetConnectorsEngine';
import { exportWeeklyDriverReceiptPDF } from '../lib/exportUtils';
import { Modal } from './Modal';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function formatIsoToPt(iso: string): string {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function getMondayAndSunday(ref = new Date()): { start: string; end: string } {
  const d = new Date(ref);
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return { start: mon.toISOString().slice(0, 10), end: sun.toISOString().slice(0, 10) };
}

function shiftWeek(periodStart: string, deltaWeeks: number): { start: string; end: string } {
  const base = new Date(`${periodStart}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return getMondayAndSunday();
  base.setUTCDate(base.getUTCDate() + deltaWeeks * 7);
  const end = new Date(base);
  end.setUTCDate(base.getUTCDate() + 6);
  return { start: base.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const TvdePaymentsBoard: React.FC<{
  drivers: Client[];
  onBanner: (banner: { kind: 'ok' | 'err'; msg: string }) => void;
  onImportWeek?: (periodStart: string, periodEnd: string) => void;
  initialPeriodStart?: string;
  initialPeriodEnd?: string;
}> = ({ drivers, onBanner, onImportWeek, initialPeriodStart, initialPeriodEnd }) => {
  const {
    integrationRecords,
    groupIntegrationRecords,
    groupClients,
    groupDriverSettlements,
    contracts,
    groupContracts,
    fleetCardAssignments,
    groupFleetCardAssignments,
    trafficFinesTolls,
    groupTrafficFinesTolls,
    transactions,
    groupTransactions,
    driverSettlements,
    driverAssignments,
    groupDriverAssignments,
    vehicles,
    bankAccounts,
    visibleCompanies,
    canWrite,
    hasPermission,
    saveClient,
    saveCompanySettings,
    saveDriverSettlement,
    approveDriverSettlement,
    recordDriverSettlementPayment,
    closeDriverSettlementWeek,
    updateIntegrationRecord,
    cleanupDuplicateIntegrationRecords,
    activeCompany,
    language,
    userProfile,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const canApprove = hasPermission('tvde', 'approve');
  const defaultWeek = useMemo(() => getMondayAndSunday(), []);

  // Period & View Mode
  const [periodStart, setPeriodStart] = useState(
    initialPeriodStart && initialPeriodStart.length >= 10 ? initialPeriodStart.slice(0, 10) : defaultWeek.start
  );
  const [periodEnd, setPeriodEnd] = useState(
    initialPeriodEnd && initialPeriodEnd.length >= 10 ? initialPeriodEnd.slice(0, 10) : defaultWeek.end
  );
  useEffect(() => {
    if (initialPeriodStart && initialPeriodStart.length >= 10) {
      const s = initialPeriodStart.slice(0, 10);
      setPeriodStart(s);
      setPeriodEnd(
        initialPeriodEnd && initialPeriodEnd.length >= 10
          ? initialPeriodEnd.slice(0, 10)
          : getMondayAndSunday(new Date(`${s}T12:00:00Z`)).end
      );
    }
  }, [initialPeriodStart, initialPeriodEnd]);
  const [viewMode, setViewMode] = useState<'payments' | 'matrix'>('payments');
  const [includeCrossCompanyExpenses, setIncludeCrossCompanyExpenses] = useState(true);
  const [consolidateGroupDrivers, setConsolidateGroupDrivers] = useState(false);

  // Frota360 Filters & Sub-tabs
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'slot' | 'locatario' | 'no_integration'>('all');
  const [confirmFilter, setConfirmFilter] = useState<'all' | 'unconfirmed' | 'confirmed' | 'negative'>('all');
  const [bucketTab, setBucketTab] = useState<'pending' | 'paid' | 'no_movement'>('pending');
  const [pageSize, setPageSize] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Interactive Row & Modal State
  const [expandedDriverId, setExpandedDriverId] = useState<string | null>(null);
  const [docViewerRecord, setDocViewerRecord] = useState<IntegrationRecord | null>(null);
  const [splitTarget, setSplitTarget] = useState<{
    record: IntegrationRecord;
    fromDriverId: string;
    fromDriverName: string;
  } | null>(null);
  const [splitMode, setSplitMode] = useState<'new' | 'existing' | 'unassign'>('new');
  const [splitExistingDriverId, setSplitExistingDriverId] = useState('');
  const [splitNewName, setSplitNewName] = useState('');
  const [splitNewEmail, setSplitNewEmail] = useState('');
  const [splitNewPlate, setSplitNewPlate] = useState('');
  const [splitBusy, setSplitBusy] = useState(false);
  const [infoRow, setInfoRow] = useState<Frota360SettlementGridRow | null>(null);
  const [busyDriverId, setBusyDriverId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState<'negatives' | 'zeros' | 'discover' | 'recalc' | 'dedup' | null>(null);
  const [batchConfirmModal, setBatchConfirmModal] = useState<'negatives' | 'zeros' | null>(null);

  // Driver Expense Search & Attribution Modal
  const [expenseSearchDriverId, setExpenseSearchDriverId] = useState<string | null>(null);
  const [expenseSearchQuery, setExpenseSearchQuery] = useState('');
  const [expensePlatformFilter, setExpensePlatformFilter] = useState<
    'all' | 'via_verde' | 'prio' | 'prio_electric' | 'galp'
  >('all');
  const [expenseWideDates, setExpenseWideDates] = useState(false);
  const [assigningRecordId, setAssigningRecordId] = useState<string | null>(null);

  // Fleet Global Rules Modal
  const [fleetRulesOpen, setFleetRulesOpen] = useState(false);
  const [fleetVatPct, setFleetVatPct] = useState<string>(
    String(
      activeCompany.rentalRules?.tvdeDefaultVatPct ??
        (activeCompany.country === 'BR' ? 0 : 6)
    )
  );
  const [fleetTenantFeePct, setFleetTenantFeePct] = useState<string>(
    String(activeCompany.rentalRules?.tvdeDefaultTenantFeePct ?? 0)
  );
  const [fleetSlotWeeklyFee, setFleetSlotWeeklyFee] = useState<string>(
    String(activeCompany.rentalRules?.tvdeDefaultSlotWeeklyFee ?? 0)
  );
  const [recalcOpenOnGlobalSave, setRecalcOpenOnGlobalSave] = useState(true);
  const [savingFleetRules, setSavingFleetRules] = useState(false);

  // Driver Rule Edit Modal (SLOT / LOCATÁRIO / IVA / Aluguer / Comissão)
  const [ruleModalDriver, setRuleModalDriver] = useState<Client | null>(null);
  const [ruleForm, setRuleForm] = useState<{
    tvdeCategory: TvdeDriverCategory;
    tvdeVatPct: string;
    slotWeeklyFee: string;
    weeklyRent: string;
    companyPct: string;
    tenantAdminFeePct: string;
    uberCode: string;
    boltCode: string;
    currentVehiclePlate: string;
    customRulesEnabled: boolean;
  }>({
    tvdeCategory: 'locatario',
    tvdeVatPct: '6',
    slotWeeklyFee: '37.50',
    weeklyRent: '250',
    companyPct: '0',
    tenantAdminFeePct: '0',
    uberCode: '',
    boltCode: '',
    currentVehiclePlate: '',
    customRulesEnabled: true,
  });
  const [savingDriverRule, setSavingDriverRule] = useState(false);

  // Quick Adjustment / Loan / Bonus Modal
  const [adjustRow, setAdjustRow] = useState<Frota360SettlementGridRow | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    advances: '0',
    bonusOrCredit: '0',
    extraDiscount: '0',
    previousBalance: '0',
    note: '',
  });
  const [savingAdjust, setSavingAdjust] = useState(false);

  // Quick Payment / Mark Paid Modal
  const [payRow, setPayRow] = useState<Frota360SettlementGridRow | null>(null);
  const [payForm, setPayForm] = useState<{
    date: string;
    amount: string;
    method: PaymentMethod;
    bankAccountId: string;
    reference: string;
    notes: string;
  }>({
    date: new Date().toISOString().slice(0, 10),
    amount: '0',
    method: 'bank_transfer',
    bankAccountId: '',
    reference: '',
    notes: '',
  });
  const [savingPayment, setSavingPayment] = useState(false);

  // Searchable Week Dropdown Selector (like quick week switcher)
  const [weekDropdownOpen, setWeekDropdownOpen] = useState(false);
  const [weekSearchQuery, setWeekSearchQuery] = useState('');

  // Complete Driver Weekly Closing Modal ("Fechamento Semanal do Motorista")
  const [closingDriverId, setClosingDriverId] = useState<string | null>(null);
  const [closingForm, setClosingForm] = useState({
    vehiclePlate: '',
    uber: '0.00',
    bolt: '0.00',
    otherCredits: '0.00',
    locacao: '0.00',
    txAdmPct: '6',
    txAdm: '0.00',
    cartao: '0.00',
    via: '0.00',
    cau: '0.00',
    avaria: '0.00',
    emprestimo: '0.00',
    outrosDebitos: '0.00',
    previousBalance: '0.00',
    note: '',
  });
  const [savingClosing, setSavingClosing] = useState<'draft' | 'confirm' | null>(null);

  // Fleet global defaults read from activeCompany.rentalRules (default 6% IVA TVDE in Portugal when unset)
  const fleetDefaults: TvdeFleetRuleDefaults = useMemo(() => {
    const rawVat = activeCompany.rentalRules?.tvdeDefaultVatPct;
    const vatPct =
      rawVat !== undefined
        ? Math.max(0, Number(rawVat) || 0)
        : activeCompany.country === 'BR'
          ? 0
          : 6;
    return {
      vatPct,
      tenantFeePct: Number(activeCompany.rentalRules?.tvdeDefaultTenantFeePct) || 0,
      slotWeeklyFee: Number(activeCompany.rentalRules?.tvdeDefaultSlotWeeklyFee) || 0,
    };
  }, [activeCompany.rentalRules, activeCompany.country]);

  const companyNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of visibleCompanies) {
      map.set(c.id, c.tradeName || c.companyName);
    }
    return map;
  }, [visibleCompanies]);

  const effectiveSettlements = useMemo(
    () => (consolidateGroupDrivers && visibleCompanies.length > 1 ? groupDriverSettlements : driverSettlements),
    [consolidateGroupDrivers, visibleCompanies.length, groupDriverSettlements, driverSettlements]
  );

  const effectiveDrivers = useMemo(() => {
    if (consolidateGroupDrivers && visibleCompanies.length > 1) {
      const candidates = groupClients.filter(
        (c) => !c.deletedAt && (c.type === 'driver' || c.type === 'both' || Boolean(c.tvdeProfile))
      );
      const normKey = (name?: string) =>
        (name || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/\(\s*\d+\s*%\s*\)/g, ' ')
          .replace(/-\s*\d+\s*$/g, ' ')
          .replace(/[^a-z0-9\s]+/g, ' ')
          .trim()
          .split(/\s+/)
          .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t))
          .map((t) =>
            t
              .replace(/z/g, 's')
              .replace(/ph/g, 'f')
              .replace(/y/g, 'i')
              .replace(/([bcdfghjklmnpqrstvwx])\1+/g, '$1')
              .replace(/^felipe$/, 'filipe')
          )
          .join(' ');
      const weekSettlementDriverIds = new Set(
        effectiveSettlements
          .filter((s) => !s.deletedAt && s.periodStart === periodStart && s.periodEnd === periodEnd)
          .map((s) => s.driverId)
      );
      const chosen = new Map<string, Client>();
      for (const c of candidates) {
        const key = normKey(c.name) || c.id;
        const prev = chosen.get(key);
        if (!prev) {
          chosen.set(key, c);
          continue;
        }
        const prevScore =
          (weekSettlementDriverIds.has(prev.id) ? 4 : 0) +
          (prev.companyId === activeCompany.id ? 2 : 0) +
          (prev.tvdeProfile?.uberCode || prev.tvdeProfile?.boltCode ? 1 : 0);
        const curScore =
          (weekSettlementDriverIds.has(c.id) ? 4 : 0) +
          (c.companyId === activeCompany.id ? 2 : 0) +
          (c.tvdeProfile?.uberCode || c.tvdeProfile?.boltCode ? 1 : 0);
        if (curScore > prevScore) {
          chosen.set(key, c);
        }
      }
      return Array.from(chosen.values());
    }
    return drivers;
  }, [
    consolidateGroupDrivers,
    visibleCompanies.length,
    groupClients,
    drivers,
    effectiveSettlements,
    periodStart,
    periodEnd,
    activeCompany.id,
  ]);

  const effectiveRecords = useMemo(
    () => (includeCrossCompanyExpenses ? groupIntegrationRecords : integrationRecords),
    [includeCrossCompanyExpenses, groupIntegrationRecords, integrationRecords]
  );
  const effectiveContracts = useMemo(
    () => (includeCrossCompanyExpenses ? groupContracts : contracts),
    [includeCrossCompanyExpenses, groupContracts, contracts]
  );
  const effectiveDriverAssignments = useMemo(
    () => (includeCrossCompanyExpenses ? groupDriverAssignments : driverAssignments),
    [includeCrossCompanyExpenses, groupDriverAssignments, driverAssignments]
  );
  const effectiveFleetCardAssignments = useMemo(
    () => (includeCrossCompanyExpenses ? groupFleetCardAssignments : fleetCardAssignments),
    [includeCrossCompanyExpenses, groupFleetCardAssignments, fleetCardAssignments]
  );
  const effectiveFinesTolls = useMemo(
    () => (includeCrossCompanyExpenses ? groupTrafficFinesTolls : trafficFinesTolls),
    [includeCrossCompanyExpenses, groupTrafficFinesTolls, trafficFinesTolls]
  );
  const effectiveTransactions = useMemo(
    () => (includeCrossCompanyExpenses ? groupTransactions : transactions),
    [includeCrossCompanyExpenses, groupTransactions, transactions]
  );

  const dedupedEffectiveRecords = useMemo(
    () => deduplicateOperationalIntegrationRecords(effectiveRecords),
    [effectiveRecords]
  );

  const selectedWeekDuplicateCount = useMemo(() => {
    const inWeek = effectiveRecords.filter((r) => {
      if (r.deletedAt || r.matchStatus === 'ignored') return false;
      const opDate = getOperationalRecordDate(r);
      return Boolean(opDate && opDate >= periodStart && opDate <= periodEnd);
    });
    return deduplicateOperationalIntegrationRecords(inWeek).duplicateIds.length;
  }, [effectiveRecords, periodStart, periodEnd]);

  // Detect weeks with imported Uber / Bolt / PRIO / Via Verde movements so the user can jump in 1 click
  const availableWeeks = useMemo(() => {
    const weekMap = new Map<
      string,
      { start: string; end: string; count: number; platformRevenue: number; expensesTotal: number }
    >();
    for (const r of dedupedEffectiveRecords.unique) {
      if (r.deletedAt || r.matchStatus === 'ignored') continue;
      const opDate = getOperationalRecordDate(r);
      if (!opDate || opDate.length < 10) continue;
      const dt = new Date(`${opDate}T12:00:00Z`);
      if (Number.isNaN(dt.getTime())) continue;
      const wk = getMondayAndSunday(dt);
      const key = `${wk.start}_${wk.end}`;
      const curWk = weekMap.get(key) || {
        start: wk.start,
        end: wk.end,
        count: 0,
        platformRevenue: 0,
        expensesTotal: 0,
      };
      curWk.count += 1;
      if (r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats') {
        curWk.platformRevenue = round2(curWk.platformRevenue + (Number(r.netAmount ?? r.grossAmount) || 0));
      } else if (['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform)) {
        curWk.expensesTotal = round2(curWk.expensesTotal + Math.abs(Number(r.netAmount || r.grossAmount) || 0));
      }
      weekMap.set(key, curWk);
    }
    return Array.from(weekMap.values()).sort((a, b) => b.start.localeCompare(a.start));
  }, [dedupedEffectiveRecords.unique]);

  // Combined searchable week selector options (recent 24 weeks + all weeks with movements or saved settlements)
  const weekDropdownOptions = useMemo(() => {
    const map = new Map<
      string,
      {
        start: string;
        end: string;
        label: string;
        shortLabel: string;
        hasData: boolean;
        count: number;
        platformRevenue: number;
      }
    >();
    const addWeek = (start: string, end: string, count = 0, platformRevenue = 0) => {
      if (!start || !end) return;
      const key = `${start}_${end}`;
      const prev = map.get(key);
      const startPt = formatIsoToPt(start);
      const endPt = formatIsoToPt(end);
      const shortStart = startPt.slice(0, 5);
      map.set(key, {
        start,
        end,
        label: `${shortStart} a ${endPt}`,
        shortLabel: `${shortStart} - ${endPt}`,
        hasData: Boolean(prev?.hasData || count > 0 || platformRevenue > 0.009),
        count: Math.max(prev?.count || 0, count),
        platformRevenue: Math.max(prev?.platformRevenue || 0, platformRevenue),
      });
    };

    // Always include current selected week & recent 24 Monday-Sunday weeks
    addWeek(periodStart, periodEnd);
    for (let i = 1; i >= -24; i -= 1) {
      const wk = shiftWeek(defaultWeek.start, i);
      addWeek(wk.start, wk.end);
    }
    for (const aw of availableWeeks) {
      addWeek(aw.start, aw.end, aw.count, aw.platformRevenue);
    }
    for (const s of effectiveSettlements) {
      if (!s.deletedAt && s.periodStart && s.periodEnd) {
        addWeek(s.periodStart, s.periodEnd, 1, s.totalGross || 0);
      }
    }

    const q = weekSearchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .sort((a, b) => b.start.localeCompare(a.start))
      .filter((w) => {
        if (!q) return true;
        return (
          w.label.toLowerCase().includes(q) ||
          w.shortLabel.toLowerCase().includes(q) ||
          w.start.includes(q) ||
          w.end.includes(q)
        );
      });
  }, [availableWeeks, effectiveSettlements, defaultWeek.start, periodStart, periodEnd, weekSearchQuery]);

  // Compute all driver rows for the selected week
  const gridRows = useMemo(
    () =>
      buildFrota360SettlementGrid({
        drivers: effectiveDrivers,
        records: effectiveRecords,
        existingSettlements: effectiveSettlements,
        periodStart,
        periodEnd,
        fleetDefaults,
        contracts: effectiveContracts,
        driverAssignments: effectiveDriverAssignments,
        fleetCardAssignments: effectiveFleetCardAssignments,
        trafficFinesTolls: effectiveFinesTolls,
        transactions: effectiveTransactions,
      }),
    [
      effectiveDrivers,
      effectiveRecords,
      effectiveSettlements,
      periodStart,
      periodEnd,
      fleetDefaults,
      effectiveContracts,
      effectiveDriverAssignments,
      effectiveFleetCardAssignments,
      effectiveFinesTolls,
      effectiveTransactions,
    ]
  );

  const staleOpenRows = useMemo(() => gridRows.filter((r) => r.hasLiveRecalcDiff), [gridRows]);
  const selectedWeekHasPlatformRevenue = useMemo(
    () => gridRows.some((r) => Math.abs(r.totalEarnings) > 0.009),
    [gridRows]
  );
  const suggestedDataWeek = useMemo(() => {
    const otherWeeks = availableWeeks.filter((w) => w.start !== periodStart || w.end !== periodEnd);
    return (
      otherWeeks.find((w) => w.platformRevenue > 0.009) ||
      otherWeeks.find((w) => w.expensesTotal > 0.009) ||
      null
    );
  }, [availableWeeks, periodStart, periodEnd]);

  const expenseSearchRow = useMemo(
    () => (expenseSearchDriverId ? gridRows.find((r) => r.driverId === expenseSearchDriverId) || null : null),
    [expenseSearchDriverId, gridRows]
  );

  // Summary counts for top operational bar & sub-tabs
  const counts = useMemo(() => {
    let pending = 0;
    let paid = 0;
    let noMovement = 0;
    let negative = 0;
    let unconfirmed = 0;
    let customDrivers = 0;
    let noIntegration = 0;
    let zeroToClose = 0;

    for (const r of gridRows) {
      if (r.paymentBucket === 'pending') pending += 1;
      else if (r.paymentBucket === 'paid') paid += 1;
      else noMovement += 1;

      if (r.isNegative && r.paymentBucket === 'pending') negative += 1;
      if (r.isUnconfirmed && r.paymentBucket === 'pending') unconfirmed += 1;
      if (r.isCustomRule) customDrivers += 1;
      if (!r.hasIntegration) noIntegration += 1;
      if (r.paymentBucket === 'no_movement' && r.statusKey !== 'closed') zeroToClose += 1;
    }

    return {
      pending,
      paid,
      noMovement,
      negative,
      unconfirmed,
      customDrivers,
      noIntegration,
      zeroToClose,
    };
  }, [gridRows]);

  // Apply search, dropdowns, and sub-tab filter
  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return gridRows.filter((row) => {
      if (row.paymentBucket !== bucketTab) return false;
      if (typeFilter === 'slot' && row.tvdeCategory !== 'slot') return false;
      if (typeFilter === 'locatario' && row.tvdeCategory !== 'locatario') return false;
      if (typeFilter === 'no_integration' && row.hasIntegration) return false;
      if (confirmFilter === 'unconfirmed' && !row.isUnconfirmed) return false;
      if (confirmFilter === 'confirmed' && row.isUnconfirmed) return false;
      if (confirmFilter === 'negative' && !row.isNegative) return false;
      if (q) {
        const hay = `${row.driverName} ${row.driverEmail || ''} ${row.vehiclePlate || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [gridRows, bucketTab, typeFilter, confirmFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize;
    return filteredRows.slice(startIdx, startIdx + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const totals = useMemo(() => {
    const acc = filteredRows.reduce(
      (sum, r) => ({
        uber: sum.uber + r.uber + r.uberEats,
        bolt: sum.bolt + r.bolt,
        totalEarnings: sum.totalEarnings + r.totalEarnings,
        totalCredits: sum.totalCredits + r.totalCredits,
        rentAndSlot: sum.rentAndSlot + r.rentAndSlotTotal,
        adminAndCommission: sum.adminAndCommission + r.adminAndCommissionTotal,
        vatAmount: sum.vatAmount + r.vatAmount,
        txAdm: sum.txAdm + r.txAdmTotal,
        prioFrota: sum.prioFrota + r.prioFrota,
        prioElectric: sum.prioElectric + r.prioElectric,
        fuelAndEv: sum.fuelAndEv + r.prioFrota + r.prioElectric,
        viaVerde: sum.viaVerde + r.viaVerde,
        cau: sum.cau + r.depositDeduction,
        avaria: sum.avaria + r.damageCost,
        advances: sum.advances + r.advances,
        otherDebits: sum.otherDebits + r.otherDebitsTotal,
        finesAndDebits:
          sum.finesAndDebits + r.approvedFinesCost + r.otherExpenses + r.advances + r.extraDebits,
        otherExpenses: sum.otherExpenses + r.otherExpenses + r.approvedFinesCost,
        previousBalance: sum.previousBalance + r.previousBalance,
        rentAndSaf: sum.rentAndSaf + r.rentAndSafCommission + r.vatAmount,
        totalDeductions: sum.totalDeductions + r.totalDeductions,
        finalBalance: sum.finalBalance + r.finalBalance,
      }),
      {
        uber: 0,
        bolt: 0,
        totalEarnings: 0,
        totalCredits: 0,
        rentAndSlot: 0,
        adminAndCommission: 0,
        vatAmount: 0,
        txAdm: 0,
        prioFrota: 0,
        prioElectric: 0,
        fuelAndEv: 0,
        viaVerde: 0,
        cau: 0,
        avaria: 0,
        advances: 0,
        otherDebits: 0,
        finesAndDebits: 0,
        otherExpenses: 0,
        previousBalance: 0,
        rentAndSaf: 0,
        totalDeductions: 0,
        finalBalance: 0,
      }
    );
    return {
      uber: round2(acc.uber),
      bolt: round2(acc.bolt),
      totalEarnings: round2(acc.totalEarnings),
      totalCredits: round2(acc.totalCredits),
      rentAndSlot: round2(acc.rentAndSlot),
      adminAndCommission: round2(acc.adminAndCommission),
      vatAmount: round2(acc.vatAmount),
      txAdm: round2(acc.txAdm),
      prioFrota: round2(acc.prioFrota),
      prioElectric: round2(acc.prioElectric),
      fuelAndEv: round2(acc.fuelAndEv),
      viaVerde: round2(acc.viaVerde),
      cau: round2(acc.cau),
      avaria: round2(acc.avaria),
      advances: round2(acc.advances),
      otherDebits: round2(acc.otherDebits),
      finesAndDebits: round2(acc.finesAndDebits),
      otherExpenses: round2(acc.otherExpenses),
      previousBalance: round2(acc.previousBalance),
      rentAndSaf: round2(acc.rentAndSaf),
      totalDeductions: round2(acc.totalDeductions),
      finalBalance: round2(acc.finalBalance),
    };
  }, [filteredRows]);

  // Build standardized settlement payload for Firestore persistence
  const buildSettlementPayload = (
    driver: Client,
    row: Frota360SettlementGridRow,
    overrides?: {
      advances?: number;
      discounts?: number;
      otherAdjustments?: number;
      previousBalance?: number;
      adjustmentsNote?: string;
      status?: 'open' | 'settled';
      approvalStatus?: 'pending' | 'approved';
      weekClosed?: boolean;
      notes?: string;
    }
  ): Omit<DriverSettlement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => {
    const existing = row.settlement;
    const calc = computeWeeklyDriverSettlementFromRecords({
      driver,
      records: effectiveRecords,
      contracts: effectiveContracts,
      driverAssignments: effectiveDriverAssignments,
      fleetCardAssignments: effectiveFleetCardAssignments,
      trafficFinesTolls: effectiveFinesTolls,
      transactions: effectiveTransactions,
      periodStart,
      periodEnd,
      advances: overrides?.advances ?? existing?.advances,
      approvedFinesCost: existing?.approvedFinesCost,
      discounts: overrides?.discounts ?? existing?.discounts,
      otherAdjustments: overrides?.otherAdjustments ?? existing?.otherAdjustments,
      previousBalance: overrides?.previousBalance ?? existing?.previousBalance,
      fleetDefaults,
    });
    const activeVeh = vehicles.find((v) => v.plate === row.vehiclePlate);
    const unattributedTotal =
      Math.round(
        calc.unattributedMovements.reduce(
          (s, u) => s + Math.abs(Number(u.netAmount || u.grossAmount) || 0),
          0
        ) * 100
      ) / 100;
    const totalFuel = Math.round((calc.prioFuelDriverCost + calc.prioElectricDriverCost) * 100) / 100;
    const paymentsMade = existing?.paymentsMade || 0;
    const previousBalance = overrides?.previousBalance ?? existing?.previousBalance ?? 0;
    const companyShareCombined =
      Math.round((calc.safCommissionAmount + calc.slotWeeklyFee + calc.tenantAdminFeeAmount) * 100) /
      100;
    const extraDiscountsOnly = Math.round((overrides?.discounts ?? existing?.discounts ?? 0) * 100) / 100;

    return {
      settlementNumber:
        existing?.settlementNumber ||
        `AC-${periodStart.replace(/-/g, '').slice(2)}-${driver.name.slice(0, 3).toUpperCase()}`,
      driverId: driver.id,
      driverName: driver.name,
      vehicleId: activeVeh?.id || driver.tvdeProfile?.currentVehicleId,
      vehiclePlate: row.vehiclePlate !== '—' ? row.vehiclePlate : driver.tvdeProfile?.currentVehiclePlate,
      periodStart,
      periodEnd,
      billingModel:
        calc.tvdeCategory === 'slot'
          ? 'rent'
          : driver.tvdeProfile?.billingModel || (calc.weeklyRent > 0 ? 'rent' : 'commission'),
      uberGross: calc.uberNet,
      boltGross: calc.boltNet,
      uberEatsGross: calc.uberEatsNet,
      platformFeesTotal: calc.platformFeesInformational,
      platformCommissionAlreadyDeducted: calc.platformCommissionAlreadyDeducted,
      totalGross: calc.totalPlatformRevenue,
      netPlatformRevenue: calc.totalPlatformRevenue,
      commissionPct: driver.tvdeProfile?.commissionPct ?? 100,
      companyPct: driver.tvdeProfile?.companyPct ?? 0,
      driverShare: Math.round((calc.totalPlatformRevenue - companyShareCombined) * 100) / 100,
      companyShare: companyShareCombined,
      weeklyRent: calc.weeklyRent,
      fuelPrioCost: calc.prioFuelDriverCost,
      electricChargingCost: calc.prioElectricDriverCost,
      fuelCost: totalFuel,
      viaVerdeCost: calc.viaVerdeDriverCost,
      tollsCost: calc.viaVerdeDriverCost,
      advances: calc.advances,
      approvedFinesCost: calc.approvedFinesCost,
      otherAdjustments: calc.otherAdjustments,
      adjustmentsNote: overrides?.adjustmentsNote ?? existing?.adjustmentsNote,
      discounts: extraDiscountsOnly,
      previousBalance,
      paymentsMade,
      netSettlement: calc.finalBalance,
      newBalance: Math.round((calc.finalBalance - paymentsMade) * 100) / 100,
      status: overrides?.status ?? existing?.status ?? 'open',
      approvalStatus: overrides?.approvalStatus ?? existing?.approvalStatus ?? 'pending',
      weekClosed: overrides?.weekClosed ?? existing?.weekClosed,
      settlementAccountType: calc.settlementAccountType,
      safBorneExpensesTotal: calc.safBorneExpensesTotal,
      driverRechargedExpensesTotal: calc.driverRechargedExpensesTotal,
      unattributedCount: calc.unattributedMovements.length,
      unattributedTotal,
      unattributedItems: calc.unattributedMovements.map((u) => ({
        id: u.id,
        date: u.recordDate,
        platform: u.platform,
        description: u.stationOrLocation || u.notes || `${u.platform} (${u.vehiclePlate || 'sem matrícula'})`,
        amount: Math.abs(Number(u.netAmount || u.grossAmount) || 0),
        reason: u.attributionReason || u.divergenceReason || 'Por atribuir',
      })),
      paymentHistory: existing?.paymentHistory || [],
      notes:
        overrides?.notes ??
        existing?.notes ??
        `Calculado (${calc.tvdeCategory.toUpperCase()}${calc.vatPct ? ` · IVA ${calc.vatPct}%` : ''}) de ${periodStart} a ${periodEnd}.`,
    };
  };

  const handleGenerateOrUpdateSettlement = async (row: Frota360SettlementGridRow): Promise<string | null> => {
    const driver = effectiveDrivers.find((d) => d.id === row.driverId);
    if (!driver) return null;
    setBusyDriverId(row.driverId);
    try {
      const payload = buildSettlementPayload(driver, row);
      const savedId = await saveDriverSettlement(payload, row.settlement?.id);
      onBanner({
        kind: 'ok',
        msg: `Acerto de ${driver.name} atualizado (${formatCurrency(payload.netSettlement, language, cur)}).`,
      });
      return savedId;
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao atualizar acerto.' });
      return null;
    } finally {
      setBusyDriverId(null);
    }
  };

  const handleConfirmOrOpenPay = async (row: Frota360SettlementGridRow) => {
    if (!canWrite) return;
    // If not yet generated or not approved -> generate & approve in one click
    if (!row.settlement || row.statusKey === 'draft' || row.statusKey === 'pending') {
      const driver = effectiveDrivers.find((d) => d.id === row.driverId);
      if (!driver) return;
      setBusyDriverId(row.driverId);
      try {
        let sid = row.settlement?.id;
        if (!sid || row.hasLiveRecalcDiff) {
          const payload = buildSettlementPayload(driver, row, {
            approvalStatus: canApprove ? 'approved' : 'pending',
          });
          sid = await saveDriverSettlement(payload, sid);
        }
        if (canApprove && sid) {
          await approveDriverSettlement(sid);
          onBanner({
            kind: 'ok',
            msg: `Acerto de ${driver.name} confirmado (${userProfile?.displayName || 'Admin'}). Clique novamente no visto para registar pagamento.`,
          });
        } else {
          onBanner({ kind: 'ok', msg: `Acerto de ${driver.name} gerado e em revisão.` });
        }
      } catch (err) {
        onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao confirmar acerto.' });
      } finally {
        setBusyDriverId(null);
      }
      return;
    }

    // Already confirmed -> open quick payment modal
    setPayForm({
      date: new Date().toISOString().slice(0, 10),
      amount: String(Math.abs(row.finalBalance).toFixed(2)),
      method: 'bank_transfer',
      bankAccountId: bankAccounts[0]?.id || '',
      reference: `PAG-${periodStart.replace(/-/g, '')}-${row.driverName.slice(0, 4).toUpperCase()}`,
      notes: `Liquidação semanal TVDE (${periodStart} a ${periodEnd})`,
    });
    setPayRow(row);
  };

  const handleSubmitQuickPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payRow) return;
    const driver = effectiveDrivers.find((d) => d.id === payRow.driverId);
    if (!driver) return;
    const amt = Math.round(Math.max(0, Number(payForm.amount) || 0) * 100) / 100;
    if (amt <= 0) {
      onBanner({ kind: 'err', msg: 'Indique um valor superior a 0,00 €.' });
      return;
    }
    setSavingPayment(true);
    try {
      let settlement = payRow.settlement;
      if (!settlement) {
        const payload = buildSettlementPayload(driver, payRow, { approvalStatus: 'approved' });
        const newId = await saveDriverSettlement(payload);
        settlement = {
          ...payload,
          id: newId,
          ownerId: driver.ownerId || '',
        } as DriverSettlement;
      }
      await recordDriverSettlementPayment(settlement, {
        date: payForm.date,
        amount: amt,
        direction: payRow.finalBalance >= 0 ? 'paid_to_driver' : 'received_from_driver',
        method: payForm.method,
        bankAccountId: payForm.bankAccountId || undefined,
        reference: payForm.reference.trim() || undefined,
        notes: payForm.notes.trim() || undefined,
      });
      onBanner({
        kind: 'ok',
        msg: `Pagamento de ${formatCurrency(amt, language, cur)} registado para ${payRow.driverName}.`,
      });
      setPayRow(null);
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao registar pagamento.' });
    } finally {
      setSavingPayment(false);
    }
  };

  const openDriverRulesModal = (row: Frota360SettlementGridRow) => {
    const driver = effectiveDrivers.find((d) => d.id === row.driverId);
    if (!driver) return;
    const tp = driver.tvdeProfile || {};
    setRuleForm({
      tvdeCategory: row.tvdeCategory,
      tvdeVatPct: String(tp.tvdeVatPct ?? fleetDefaults.vatPct ?? 6),
      slotWeeklyFee: String(tp.slotWeeklyFee ?? fleetDefaults.slotWeeklyFee ?? 37.5),
      weeklyRent: String(tp.weeklyRent ?? 0),
      companyPct: String(tp.companyPct ?? 0),
      tenantAdminFeePct: String(tp.tenantAdminFeePct ?? fleetDefaults.tenantFeePct ?? 0),
      uberCode: tp.uberCode || '',
      boltCode: tp.boltCode || '',
      currentVehiclePlate: tp.currentVehiclePlate || '',
      customRulesEnabled: true,
    });
    setRuleModalDriver(driver);
  };

  const handleSaveDriverRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleModalDriver) return;
    setSavingDriverRule(true);
    try {
      const cat = ruleForm.tvdeCategory;
      const vatPct = Math.max(0, Math.min(30, Number(ruleForm.tvdeVatPct) || 0));
      const slotFee = Math.max(0, Number(ruleForm.slotWeeklyFee) || 0);
      const rent = Math.max(0, Number(ruleForm.weeklyRent) || 0);
      const compPct = Math.max(0, Math.min(100, Number(ruleForm.companyPct) || 0));
      const adminPct = Math.max(0, Math.min(50, Number(ruleForm.tenantAdminFeePct) || 0));
      const matchedVeh = vehicles.find(
        (v) => v.plate.toUpperCase() === ruleForm.currentVehiclePlate.trim().toUpperCase()
      );

      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = ruleModalDriver;
      await saveClient(
        {
          ...rest,
          tvdeProfile: {
            ...(ruleModalDriver.tvdeProfile || {}),
            tvdeCategory: cat,
            tvdeVatPct: vatPct,
            slotWeeklyFee: cat === 'slot' ? slotFee : 0,
            weeklyRent: cat === 'locatario' ? rent : 0,
            companyPct: cat === 'locatario' ? compPct : 0,
            commissionPct: cat === 'locatario' ? Math.max(0, 100 - compPct) : 100,
            tenantAdminFeePct: cat === 'locatario' ? adminPct : 0,
            billingModel:
              cat === 'slot'
                ? 'rent'
                : rent > 0 && compPct > 0
                  ? 'hybrid'
                  : rent > 0
                    ? 'rent'
                    : 'commission',
            uberCode: ruleForm.uberCode.trim() || undefined,
            boltCode: ruleForm.boltCode.trim() || undefined,
            currentVehiclePlate: ruleForm.currentVehiclePlate.trim().toUpperCase() || undefined,
            currentVehicleId: matchedVeh?.id || ruleModalDriver.tvdeProfile?.currentVehicleId,
            customRulesEnabled: ruleForm.customRulesEnabled,
          },
        },
        id
      );
      onBanner({
        kind: 'ok',
        msg: `Regras TVDE de ${ruleModalDriver.name} atualizadas (${cat.toUpperCase()} · IVA ${vatPct}%).`,
      });
      setRuleModalDriver(null);
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao guardar regras do motorista.' });
    } finally {
      setSavingDriverRule(false);
    }
  };

  const openAdjustModal = (row: Frota360SettlementGridRow) => {
    setAdjustForm({
      advances: String(row.advances || 0),
      bonusOrCredit: String(row.otherAdjustments > 0 ? row.otherAdjustments : 0),
      extraDiscount: String(
        (row.settlement?.discounts || 0) +
          (row.otherAdjustments < 0 ? Math.abs(row.otherAdjustments) : 0)
      ),
      previousBalance: String(row.previousBalance || 0),
      note: row.settlement?.adjustmentsNote || '',
    });
    setAdjustRow(row);
  };

  const handleSaveAdjustments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustRow) return;
    const driver = effectiveDrivers.find((d) => d.id === adjustRow.driverId);
    if (!driver) return;
    setSavingAdjust(true);
    try {
      const advances = Math.max(0, Number(adjustForm.advances) || 0);
      const bonus = Math.max(0, Number(adjustForm.bonusOrCredit) || 0);
      const extraDisc = Math.max(0, Number(adjustForm.extraDiscount) || 0);
      const prevBal = Number(adjustForm.previousBalance) || 0;
      const payload = buildSettlementPayload(driver, adjustRow, {
        advances,
        discounts: extraDisc,
        otherAdjustments: bonus,
        previousBalance: prevBal,
        adjustmentsNote: adjustForm.note.trim() || undefined,
      });
      await saveDriverSettlement(payload, adjustRow.settlement?.id);
      onBanner({
        kind: 'ok',
        msg: `Lançamento guardado para ${driver.name} (Líquido: ${formatCurrency(payload.netSettlement, language, cur)}).`,
      });
      setAdjustRow(null);
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao guardar lançamento.' });
    } finally {
      setSavingAdjust(false);
    }
  };

  // ==================== COMPLETE DRIVER WEEKLY CLOSING ("FECHAMENTO SEMANAL DO MOTORISTA") ====================
  const closingRow = useMemo(
    () => (closingDriverId ? gridRows.find((r) => r.driverId === closingDriverId) || null : null),
    [closingDriverId, gridRows]
  );

  const hydrateClosingFormFromRow = (row: Frota360SettlementGridRow, fromLiveCalc = false) => {
    const uberVal = fromLiveCalc ? round2(row.calc.uberNet + row.calc.uberEatsNet) : round2(row.uber + row.uberEats);
    const boltVal = fromLiveCalc ? round2(row.calc.boltNet) : round2(row.bolt);
    const creditsVal = fromLiveCalc
      ? round2(row.calc.otherAdjustments > 0 ? row.calc.otherAdjustments : 0)
      : round2(row.totalCredits);
    const locacaoVal = fromLiveCalc
      ? round2(row.calc.weeklyRent + row.calc.slotWeeklyFee)
      : round2(row.rentAndSlotTotal);
    const txPct = row.vatPct || fleetDefaults.vatPct || 6;
    const txAdmVal = fromLiveCalc
      ? round2(row.calc.vatAmount + row.calc.safCommissionAmount + row.calc.tenantAdminFeeAmount)
      : round2(row.txAdmTotal);
    const cartaoVal = fromLiveCalc
      ? round2(row.calc.prioFuelDriverCost + row.calc.prioElectricDriverCost)
      : round2(row.prioFrota + row.prioElectric);
    const viaVal = fromLiveCalc ? round2(row.calc.viaVerdeDriverCost) : round2(row.viaVerde);
    const cauVal = fromLiveCalc ? 0 : round2(row.depositDeduction);
    const avariaVal = fromLiveCalc ? 0 : round2(row.damageCost);
    const empVal = fromLiveCalc ? round2(row.calc.advances) : round2(row.advances);
    const outrosDebVal = fromLiveCalc
      ? round2(row.calc.approvedFinesCost + row.calc.otherDriverExpensesTotal + row.calc.discounts)
      : round2(row.otherDebitsTotal);
    const prevBalVal = round2(row.previousBalance);

    setClosingForm({
      vehiclePlate: row.vehiclePlate !== '—' ? row.vehiclePlate : '',
      uber: uberVal.toFixed(2),
      bolt: boltVal.toFixed(2),
      otherCredits: creditsVal.toFixed(2),
      locacao: locacaoVal.toFixed(2),
      txAdmPct: String(txPct),
      txAdm: txAdmVal.toFixed(2),
      cartao: cartaoVal.toFixed(2),
      via: viaVal.toFixed(2),
      cau: cauVal.toFixed(2),
      avaria: avariaVal.toFixed(2),
      emprestimo: empVal.toFixed(2),
      outrosDebitos: outrosDebVal.toFixed(2),
      previousBalance: prevBalVal.toFixed(2),
      note: row.settlement?.adjustmentsNote || '',
    });
  };

  const openDriverClosingModal = (row?: Frota360SettlementGridRow) => {
    const target = row || filteredRows[0] || gridRows[0];
    if (!target) {
      onBanner({ kind: 'err', msg: 'Não existem motoristas disponíveis para fechar nesta semana.' });
      return;
    }
    setClosingDriverId(target.driverId);
    hydrateClosingFormFromRow(target, false);
  };

  const parseNum = (raw: string) => {
    const normalized = String(raw || '').replace(',', '.').trim();
    const n = Number(normalized);
    return Number.isFinite(n) ? round2(n) : 0;
  };

  const closingComputed = useMemo(() => {
    const uber = Math.max(0, parseNum(closingForm.uber));
    const bolt = Math.max(0, parseNum(closingForm.bolt));
    const otherCredits = Math.max(0, parseNum(closingForm.otherCredits));
    const locacao = Math.max(0, parseNum(closingForm.locacao));
    const txAdm = Math.max(0, parseNum(closingForm.txAdm));
    const cartao = Math.max(0, parseNum(closingForm.cartao));
    const via = Math.max(0, parseNum(closingForm.via));
    const cau = Math.max(0, parseNum(closingForm.cau));
    const avaria = Math.max(0, parseNum(closingForm.avaria));
    const emprestimo = Math.max(0, parseNum(closingForm.emprestimo));
    const outrosDebitos = Math.max(0, parseNum(closingForm.outrosDebitos));
    const previousBalance = parseNum(closingForm.previousBalance);

    const totalGanhos = round2(uber + bolt + otherCredits);
    const totalDeducoes = round2(locacao + txAdm + cartao + via + cau + avaria + emprestimo + outrosDebitos);
    const totalFechamento = round2(totalGanhos - totalDeducoes + previousBalance);

    return {
      uber,
      bolt,
      otherCredits,
      locacao,
      txAdm,
      cartao,
      via,
      cau,
      avaria,
      emprestimo,
      outrosDebitos,
      previousBalance,
      totalGanhos,
      totalDeducoes,
      totalFechamento,
    };
  }, [closingForm]);

  const handleApplyClosingTxAdmPct = (pctOverride?: number) => {
    const pct = pctOverride !== undefined ? pctOverride : Math.max(0, parseNum(closingForm.txAdmPct));
    const base = round2(Math.max(0, parseNum(closingForm.uber)) + Math.max(0, parseNum(closingForm.bolt)));
    const computed = round2(base * (pct / 100));
    setClosingForm((f) => ({
      ...f,
      txAdmPct: String(pct),
      txAdm: computed.toFixed(2),
    }));
  };

  const handleSaveDriverClosing = async (mode: 'draft' | 'confirm') => {
    if (!closingRow || !canWrite) return;
    const driver = effectiveDrivers.find((d) => d.id === closingRow.driverId);
    if (!driver) return;
    if (closingRow.settlement?.weekClosed) {
      onBanner({
        kind: 'err',
        msg: 'Esta semana já foi fechada para este motorista. Reabra primeiro para editar.',
      });
      return;
    }

    setSavingClosing(mode);
    try {
      const c = closingComputed;
      const existing = closingRow.settlement;
      const paymentsMade = existing?.paymentsMade || 0;
      const basePayload = buildSettlementPayload(driver, closingRow, {
        approvalStatus:
          mode === 'confirm' && canApprove
            ? 'approved'
            : existing?.approvalStatus === 'approved'
              ? 'approved'
              : 'pending',
      });

      const plateClean = closingForm.vehiclePlate.trim().toUpperCase();
      const matchedVeh = plateClean
        ? vehicles.find((v) => v.plate.toUpperCase() === plateClean)
        : undefined;

      // Preserve existing PRIO/EV fuel split if user didn't change the Cartão total
      const origFuelSum = round2(closingRow.prioFrota + closingRow.prioElectric);
      const keepSplit = Math.abs(c.cartao - origFuelSum) < 0.01;
      const fuelPrioCost = keepSplit ? closingRow.prioFrota : c.cartao;
      const electricChargingCost = keepSplit ? closingRow.prioElectric : 0;

      const totalGrossPlatforms = round2(c.uber + c.bolt);
      const payload: Omit<DriverSettlement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        ...basePayload,
        vehicleId: matchedVeh?.id || basePayload.vehicleId,
        vehiclePlate: plateClean || basePayload.vehiclePlate,
        uberGross: c.uber,
        boltGross: c.bolt,
        uberEatsGross: 0,
        totalGross: totalGrossPlatforms,
        netPlatformRevenue: totalGrossPlatforms,
        otherCredits: c.otherCredits,
        otherAdjustments: c.otherCredits,
        weeklyRent: c.locacao,
        adminFeeAmount: c.txAdm,
        companyShare: c.txAdm,
        driverShare: round2(totalGrossPlatforms - c.txAdm),
        fuelPrioCost,
        electricChargingCost,
        fuelCost: c.cartao,
        viaVerdeCost: c.via,
        tollsCost: c.via,
        depositDeduction: c.cau,
        damageCost: c.avaria,
        advances: c.emprestimo,
        otherDebits: c.outrosDebitos,
        discounts: c.outrosDebitos,
        approvedFinesCost: 0,
        driverRechargedExpensesTotal: round2(c.cartao + c.via),
        previousBalance: c.previousBalance,
        netSettlement: c.totalFechamento,
        newBalance: round2(c.totalFechamento - paymentsMade),
        settlementAccountType:
          c.totalFechamento > 0.009 ? 'payable' : c.totalFechamento < -0.009 ? 'receivable' : 'zero',
        adjustmentsNote: closingForm.note.trim() || undefined,
        notes: `Fechamento Semanal (${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)})${
          closingForm.note.trim() ? ` · ${closingForm.note.trim()}` : ''
        }`,
      };

      const savedId = await saveDriverSettlement(payload, existing?.id);
      if (mode === 'confirm' && canApprove && savedId) {
        await approveDriverSettlement(savedId);
      }

      onBanner({
        kind: 'ok',
        msg:
          mode === 'confirm'
            ? `Fechamento semanal de ${driver.name} confirmado (${formatCurrency(c.totalFechamento, language, cur)}).`
            : `Fechamento semanal de ${driver.name} guardado (${formatCurrency(c.totalFechamento, language, cur)}).`,
      });
      setClosingDriverId(null);
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao guardar fechamento semanal do motorista.',
      });
    } finally {
      setSavingClosing(null);
    }
  };

  const handleRecalculateOpenWeek = async (overrideDefaults?: TvdeFleetRuleDefaults) => {
    if (!canWrite) return;
    setBatchBusy('recalc');
    try {
      const rulesToUse = overrideDefaults || fleetDefaults;
      let updated = 0;
      for (const row of gridRows) {
        if (!row.settlement || row.settlement.status === 'settled' || row.settlement.weekClosed) continue;
        const driver = effectiveDrivers.find((d) => d.id === row.driverId);
        if (!driver) continue;
        const freshCalc = computeWeeklyDriverSettlementFromRecords({
          driver,
          records: effectiveRecords,
          contracts: effectiveContracts,
          driverAssignments: effectiveDriverAssignments,
          fleetCardAssignments: effectiveFleetCardAssignments,
          trafficFinesTolls: effectiveFinesTolls,
          transactions: effectiveTransactions,
          periodStart,
          periodEnd,
          advances: row.settlement.advances,
          approvedFinesCost: row.settlement.approvedFinesCost,
          discounts: row.settlement.discounts,
          otherAdjustments: row.settlement.otherAdjustments,
          previousBalance: row.settlement.previousBalance,
          fleetDefaults: rulesToUse,
        });
        const totalFuel = round2(freshCalc.prioFuelDriverCost + freshCalc.prioElectricDriverCost);
        const companyShareCombined = round2(
          freshCalc.safCommissionAmount + freshCalc.slotWeeklyFee + freshCalc.tenantAdminFeeAmount
        );
        const paymentsMade = row.settlement.paymentsMade || 0;
        const payload = buildSettlementPayload(driver, row);
        await saveDriverSettlement(
          {
            ...payload,
            uberGross: freshCalc.uberNet,
            boltGross: freshCalc.boltNet,
            uberEatsGross: freshCalc.uberEatsNet,
            totalGross: freshCalc.totalPlatformRevenue,
            netPlatformRevenue: freshCalc.totalPlatformRevenue,
            driverShare: round2(freshCalc.totalPlatformRevenue - companyShareCombined),
            companyShare: companyShareCombined,
            weeklyRent: freshCalc.weeklyRent,
            fuelPrioCost: freshCalc.prioFuelDriverCost,
            electricChargingCost: freshCalc.prioElectricDriverCost,
            fuelCost: totalFuel,
            viaVerdeCost: freshCalc.viaVerdeDriverCost,
            tollsCost: freshCalc.viaVerdeDriverCost,
            approvedFinesCost: freshCalc.approvedFinesCost,
            driverRechargedExpensesTotal: freshCalc.driverRechargedExpensesTotal,
            netSettlement: freshCalc.finalBalance,
            newBalance: round2(freshCalc.finalBalance - paymentsMade),
            settlementAccountType: freshCalc.settlementAccountType,
            notes: `Recalculado (${freshCalc.tvdeCategory.toUpperCase()}${freshCalc.vatPct ? ` · IVA ${freshCalc.vatPct}%` : ''}) de ${periodStart} a ${periodEnd}.`,
          },
          row.settlement.id
        );
        updated += 1;
      }
      onBanner({
        kind: 'ok',
        msg:
          updated > 0
            ? `${updated} acerto(s) aberto(s) recalculado(s) com os valores atualizados (${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)}).`
            : 'Todos os acertos da semana já estão atualizados com os cálculos em vigor.',
      });
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao recalcular acertos da semana.',
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleApplyQuickVat6 = async () => {
    if (!canWrite) return;
    setSavingFleetRules(true);
    try {
      await saveCompanySettings({
        rentalRules: {
          ...activeCompany.rentalRules,
          tvdeDefaultVatPct: 6,
        },
      });
      await handleRecalculateOpenWeek({ ...fleetDefaults, vatPct: 6 });
      onBanner({
        kind: 'ok',
        msg: 'IVA TVDE padrão definido para 6% (Portugal) e acertos abertos recalculados.',
      });
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao aplicar IVA 6%.' });
    } finally {
      setSavingFleetRules(false);
    }
  };

  const handleSaveFleetGlobalRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFleetRules(true);
    try {
      const vatPct = Math.max(0, Math.min(30, Number(fleetVatPct) || 0));
      const tenantFeePct = Math.max(0, Math.min(50, Number(fleetTenantFeePct) || 0));
      const slotFee = Math.max(0, Number(fleetSlotWeeklyFee) || 0);
      await saveCompanySettings({
        rentalRules: {
          ...activeCompany.rentalRules,
          tvdeDefaultVatPct: vatPct,
          tvdeDefaultTenantFeePct: tenantFeePct,
          tvdeDefaultSlotWeeklyFee: slotFee,
        },
      });
      if (recalcOpenOnGlobalSave) {
        await handleRecalculateOpenWeek({ vatPct, tenantFeePct, slotWeeklyFee: slotFee });
      }
      onBanner({
        kind: 'ok',
        msg: `Regras globais TVDE guardadas (IVA ${vatPct}% · Taxa Locatário ${tenantFeePct}% · Slot ${formatCurrency(slotFee, language, cur)}).`,
      });
      setFleetRulesOpen(false);
    } catch (err) {
      onBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao guardar regras globais.' });
    } finally {
      setSavingFleetRules(false);
    }
  };

  const handleExportClosingExcel = () => {
    const rowsToExport = filteredRows.length > 0 ? filteredRows : gridRows;
    const sheetRows = rowsToExport.map((r) => ({
      Motorista: r.driverName,
      Empresa: r.companyId ? companyNameMap.get(r.companyId) || activeCompany.tradeName : activeCompany.tradeName,
      'Matrícula': r.vehiclePlate,
      'UBER (+)': round2(r.uber + r.uberEats),
      'BOLT (+)': round2(r.bolt),
      'OUTROS (+)': round2(r.totalCredits),
      'LOCAÇÃO': round2(r.rentAndSlotTotal),
      'TX ADM': round2(r.txAdmTotal),
      'CARTÃO': round2(r.prioFrota + r.prioElectric),
      'VIA': round2(r.viaVerde),
      'CAU': round2(r.depositDeduction),
      'AVARIA': round2(r.damageCost),
      'EMPRÉSTIM': round2(r.advances),
      'OUTROS (-)': round2(r.otherDebitsTotal),
      'SALDO ANTERIOR': round2(r.previousBalance),
      TOTAL: round2(r.finalBalance),
      Estado: r.statusLabel,
    }));

    const sumRow = {
      Motorista: `TOTAIS (${rowsToExport.length} motoristas)`,
      Empresa: '',
      'Matrícula': '',
      'UBER (+)': round2(rowsToExport.reduce((s, r) => s + r.uber + r.uberEats, 0)),
      'BOLT (+)': round2(rowsToExport.reduce((s, r) => s + r.bolt, 0)),
      'OUTROS (+)': round2(rowsToExport.reduce((s, r) => s + r.totalCredits, 0)),
      'LOCAÇÃO': round2(rowsToExport.reduce((s, r) => s + r.rentAndSlotTotal, 0)),
      'TX ADM': round2(rowsToExport.reduce((s, r) => s + r.txAdmTotal, 0)),
      'CARTÃO': round2(rowsToExport.reduce((s, r) => s + r.prioFrota + r.prioElectric, 0)),
      'VIA': round2(rowsToExport.reduce((s, r) => s + r.viaVerde, 0)),
      'CAU': round2(rowsToExport.reduce((s, r) => s + r.depositDeduction, 0)),
      'AVARIA': round2(rowsToExport.reduce((s, r) => s + r.damageCost, 0)),
      'EMPRÉSTIM': round2(rowsToExport.reduce((s, r) => s + r.advances, 0)),
      'OUTROS (-)': round2(rowsToExport.reduce((s, r) => s + r.otherDebitsTotal, 0)),
      'SALDO ANTERIOR': round2(rowsToExport.reduce((s, r) => s + r.previousBalance, 0)),
      TOTAL: round2(rowsToExport.reduce((s, r) => s + r.finalBalance, 0)),
      Estado: `${periodStart} a ${periodEnd}`,
    };

    const ws = XLSX.utils.json_to_sheet([...sheetRows, sumRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Conferência Frota');
    XLSX.writeFile(wb, `conferencia_frota_tvde_${periodStart}_a_${periodEnd}.xlsx`);
  };

  // Batch Action: Liquidar Negativos OR Fechar a Zero
  const handleRunBatchAction = async (mode: 'negatives' | 'zeros') => {
    setBatchBusy(mode);
    try {
      const targets =
        mode === 'negatives'
          ? gridRows.filter((r) => r.paymentBucket === 'pending' && r.isNegative)
          : gridRows.filter((r) => r.paymentBucket === 'no_movement' && r.statusKey !== 'closed');

      let count = 0;
      for (const row of targets) {
        const driver = effectiveDrivers.find((d) => d.id === row.driverId);
        if (!driver) continue;

        if (mode === 'zeros') {
          const payload = buildSettlementPayload(driver, row, {
            status: 'settled',
            approvalStatus: 'approved',
            notes: `Fechado a zero em lote (${periodStart} a ${periodEnd}).`,
          });
          const sid = await saveDriverSettlement(payload, row.settlement?.id);
          await closeDriverSettlementWeek(sid);
          count += 1;
        } else {
          // Liquidar negativo: fecha a semana e transita o saldo negativo para a conta corrente acumulada do motorista
          const payload = buildSettlementPayload(driver, row, {
            status: 'settled',
            approvalStatus: 'approved',
            notes: `Saldo negativo (${formatCurrency(row.finalBalance, language, cur)}) liquidado e transitado para saldo acumulado do motorista.`,
          });
          const sid = await saveDriverSettlement(payload, row.settlement?.id);
          await closeDriverSettlementWeek(sid);
          count += 1;
        }
      }

      onBanner({
        kind: 'ok',
        msg:
          mode === 'zeros'
            ? `${count} motorista(s) sem movimento fechado(s) a zero.`
            : `${count} saldo(s) negativo(s) liquidado(s) e transitado(s) para conta corrente do motorista.`,
      });
      setBatchConfirmModal(null);
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao executar operação em lote.',
      });
    } finally {
      setBatchBusy(null);
    }
  };

  // Discover & auto-attribute Via Verde, Fuel/EV, Fines & Other Expenses for all drivers in the selected week
  const handleBulkDiscoverAndSyncExpenses = async () => {
    if (!canWrite) return;
    setBatchBusy('discover');
    try {
      let linkedRecords = 0;
      let updatedSettlements = 0;
      let totalExpensesFound = 0;
      const alreadyLinkedIds = new Set<string>();

      for (const row of gridRows) {
        const driver = effectiveDrivers.find((d) => d.id === row.driverId);
        if (!driver) continue;

        const driverExp =
          row.calc.prioFuelDriverCost +
          row.calc.prioElectricDriverCost +
          row.calc.viaVerdeDriverCost +
          row.calc.otherDriverExpensesTotal +
          row.calc.approvedFinesCost;
        totalExpensesFound += driverExp;

        for (const rec of row.calc.attributedMovements) {
          if (alreadyLinkedIds.has(rec.id)) continue;
          const isExpense = ['via_verde', 'prio', 'prio_electric', 'galp'].includes(rec.platform);
          if (!isExpense) continue;
          if (rec.matchedDriverId !== driver.id || rec.attributionStatus === 'unattributed') {
            alreadyLinkedIds.add(rec.id);
            await updateIntegrationRecord(rec.id, {
              matchedDriverId: driver.id,
              driverName: driver.name,
              vehiclePlate:
                rec.vehiclePlate ||
                (row.vehiclePlate && row.vehiclePlate !== '—' ? row.vehiclePlate : undefined),
              attributionStatus: 'attributed',
              attributionReason: 'Busca automática de despesas (contrato/cartão/matrícula)',
              matchStatus: 'matched',
            });
            linkedRecords += 1;
          }
        }

        // Refresh open settlements if newly discovered expenses, revenues, rent or IVA differ from saved values
        if (row.settlement && row.settlement.status !== 'settled' && !row.settlement.weekClosed) {
          if (row.hasLiveRecalcDiff) {
            const payload = buildSettlementPayload(driver, row);
            await saveDriverSettlement(payload, row.settlement.id);
            updatedSettlements += 1;
          }
        }
      }

      onBanner({
        kind: 'ok',
        msg: `Busca concluída (${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)}): ${linkedRecords} movimento(s) Via Verde/Combustível associado(s), ${updatedSettlements} acerto(s) aberto(s) recalculado(s). Total de despesas identificadas: ${formatCurrency(totalExpensesFound, language, cur)}.`,
      });
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao procurar despesas dos motoristas.',
      });
    } finally {
      setBatchBusy(null);
    }
  };

  const handleAssignExpenseToDriver = async (rec: IntegrationRecord, targetRow: Frota360SettlementGridRow) => {
    if (!canWrite) return;
    setAssigningRecordId(rec.id);
    try {
      await updateIntegrationRecord(rec.id, {
        matchedDriverId: targetRow.driverId,
        driverName: targetRow.driverName,
        vehiclePlate:
          rec.vehiclePlate ||
          (targetRow.vehiclePlate && targetRow.vehiclePlate !== '—' ? targetRow.vehiclePlate : undefined),
        attributionStatus: 'manual_override',
        attributionReason: 'Atribuição manual na busca de despesas TVDE',
        matchStatus: 'matched',
      });
      onBanner({
        kind: 'ok',
        msg: `Despesa ${rec.platform.toUpperCase()} (${formatCurrency(Math.abs(rec.netAmount || rec.grossAmount), language, cur)}) atribuída a ${targetRow.driverName}.`,
      });
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao atribuir despesa ao motorista.',
      });
    } finally {
      setAssigningRecordId(null);
    }
  };

  const handleUnassignExpenseFromDriver = async (rec: IntegrationRecord) => {
    if (!canWrite) return;
    setAssigningRecordId(rec.id);
    try {
      await updateIntegrationRecord(rec.id, {
        matchedDriverId: undefined,
        driverName: undefined,
        attributionStatus: 'unattributed',
        attributionReason: 'Removido manualmente do acerto TVDE',
        matchStatus: 'unmatched',
      });
      onBanner({
        kind: 'ok',
        msg: `Despesa ${rec.platform.toUpperCase()} movida para "Por atribuir".`,
      });
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao remover atribuição da despesa.',
      });
    } finally {
      setAssigningRecordId(null);
    }
  };

  const handleDownloadPdf = (row: Frota360SettlementGridRow) => {
    const driver = effectiveDrivers.find((d) => d.id === row.driverId);
    if (!driver) return;
    const calc = row.calc;
    const movements = calc.attributedMovements || [];

    const formatPtDateTime = (rawDate: string) => {
      if (!rawDate) return '—';
      const isoDate = rawDate.slice(0, 10);
      const [y, m, d] = isoDate.split('-');
      const timePart = rawDate.length > 10 ? rawDate.slice(11, 16) : '00:00';
      if (y && m && d) return `${d}/${m}/${y} ${timePart}`;
      return rawDate;
    };

    const fuelDetails = movements
      .filter(
        (m) =>
          (m.platform === 'prio' || m.platform === 'galp' || m.platform === 'prio_electric') &&
          m.costBearer !== 'saf'
      )
      .sort((a, b) => (b.recordDate || '').localeCompare(a.recordDate || ''))
      .map((m) => {
        const isEv = m.platform === 'prio_electric' || (m.electricKwh && m.electricKwh > 0);
        const qty = isEv
          ? m.electricKwh
            ? `${Number(m.electricKwh).toFixed(2)} kWh`
            : '—'
          : m.fuelLiters
            ? `${Number(m.fuelLiters).toFixed(2)} L`
            : '—';
        const fuelLabel = isEv
          ? 'CARREGAMENTO EV'
          : m.notes && m.notes.length <= 28
            ? m.notes.toUpperCase()
            : m.platform === 'galp'
              ? 'GALP FROTA'
              : 'PRIO FROTA';
        return {
          date: formatPtDateTime(m.occurredAt || m.recordDate),
          card: m.cardOrIdentifier || m.vehiclePlate || '—',
          station: m.stationOrLocation || (m.platform === 'galp' ? 'POSTO GALP' : 'POSTO PRIO'),
          type: fuelLabel,
          quantity: qty,
          amount: Math.abs(Number(m.netAmount || m.grossAmount) || 0),
        };
      });

    const tollDetails = movements
      .filter((m) => m.platform === 'via_verde' && m.costBearer !== 'saf')
      .sort((a, b) => (b.recordDate || '').localeCompare(a.recordDate || ''))
      .map((m) => {
        const rawLoc = String(m.stationOrLocation || '').trim();
        let entry = rawLoc || 'Portagem Via Verde';
        let exit = '-';
        const arrowSplit = rawLoc.split(/\s*(?:->|→|\/| - )\s*/);
        if (arrowSplit.length >= 2) {
          entry = arrowSplit[0] || entry;
          exit = arrowSplit.slice(1).join(' / ') || '-';
        }
        const tagLine = [m.cardOrIdentifier, m.vehiclePlate || row.vehiclePlate]
          .filter((x) => x && x !== '—')
          .join('\n');
        return {
          date: (m.occurredAt || m.recordDate || '—').replace('T', ' ').slice(0, 19),
          tagAndPlate: tagLine || row.vehiclePlate || '—',
          entry,
          exit,
          amount: Math.abs(Number(m.netAmount || m.grossAmount) || 0),
        };
      });

    const adminExpenses =
      Math.round(((calc.tenantAdminFeeAmount || 0) + (calc.safCommissionAmount || 0)) * 100) / 100;
    const isSlot = row.tvdeCategory === 'slot';
    const weeklyRentOrSlot = isSlot ? row.slotWeeklyFee : row.weeklyRent;
    const tipsTotal = Math.round(
      movements
        .filter((m) => m.platform === 'uber' || m.platform === 'bolt' || m.platform === 'uber_eats')
        .reduce((acc, m) => acc + (Number(m.tips) || 0), 0) * 100
    ) / 100;

    const observations: string[] = [];
    if (row.vatPct > 0) {
      observations.push(`- IVA de ${row.vatPct}% aplicado sobre ganhos brutos`);
    } else {
      observations.push('- Sem retenção adicional de IVA nas plataformas');
    }
    if (row.previousBalance && Math.abs(row.previousBalance) > 0.009) {
      observations.push(
        `- Inclui saldo anterior transitado de ${formatCurrency(row.previousBalance, language, cur)}`
      );
    }
    if (row.settlement?.adjustmentsNote) {
      observations.push(`- Nota: ${row.settlement.adjustmentsNote}`);
    }

      const fuelFromFinance = (calc.otherExpenseItems || [])
        .filter((it) => it.category === 'fuel')
        .map((it) => ({
          date: formatPtDateTime(it.date),
          card: it.vehiclePlate || it.reference || '—',
          station: it.description,
          type: 'COMBUSTÍVEL (FIN.)',
          quantity: '—',
          amount: it.amount,
        }));

      const tollsFromFinesAndFinance = (calc.otherExpenseItems || [])
        .filter((it) => it.category === 'toll')
        .map((it) => ({
          date: it.date,
          tagAndPlate: it.vehiclePlate || row.vehiclePlate || '—',
          entry: it.description,
          exit: it.reference || '-',
          amount: it.amount,
        }));

      const otherExpenseDetails = (calc.otherExpenseItems || [])
        .filter((it) => it.category !== 'fuel' && it.category !== 'toll')
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .map((it) => ({
          date: formatPtDateTime(it.date),
          category:
            it.category === 'fine'
              ? 'MULTA'
              : it.category === 'maintenance'
                ? 'MANUTENÇÃO'
                : it.category === 'insurance'
                  ? 'SEGURO'
                  : 'OUTRA DESPESA',
          description: it.description,
          reference: it.reference || it.vehiclePlate || '—',
          amount: it.amount,
        }));

      const combinedOtherDeductions = round2(row.otherDebitsTotal);
      const pdfAdminExpenses =
        row.vatAmount > 0.009 ? row.adminAndCommissionTotal : row.txAdmTotal;

      const safeName = driver.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      exportWeeklyDriverReceiptPDF(`recibo_${safeName}_${periodStart}_-_${periodEnd}`, {
        companyTradeName: activeCompany.tradeName || activeCompany.companyName || 'SAF RENT A CAR',
        companySubtitle:
          activeCompany.companyName && activeCompany.companyName !== activeCompany.tradeName
            ? activeCompany.companyName
            : undefined,
        currency: cur,
        driverName: driver.name,
        driverType: isSlot ? 'Slot' : 'Locatário',
        vehiclePlate: row.vehiclePlate || '—',
        periodStart,
        periodEnd,
        uberTotal: row.uber,
        boltTotal: row.bolt,
        uberEatsTotal: row.uberEats,
        otherCredits: row.totalCredits,
        tipsTotal,
        totalEarnings: row.totalEarnings,
        fuelTotal: row.prioFrota,
        electricTotal: row.prioElectric,
        weeklyRentOrSlot: row.rentAndSlotTotal,
        rentLabel: isSlot && row.slotWeeklyFee > 0 ? 'Taxa Semanal (Slot)' : 'Locação / Aluguer Semanal',
        tollsTotal: row.viaVerde,
        adminExpenses: pdfAdminExpenses,
        depositDeduction: row.depositDeduction,
        damageCost: row.damageCost,
        advances: row.advances,
        otherDeductions: combinedOtherDeductions,
        otherAdjustments: row.otherAdjustments,
        previousBalance: row.previousBalance,
        vatPct: row.vatAmount > 0.009 ? row.vatPct : 0,
        vatBase: row.totalEarnings,
        vatAmount: row.vatAmount,
        valueWithoutVatInvoice: row.finalBalance,
        netAmountToReceive: row.finalBalance,
        greenReceiptValue: row.finalBalance,
        observations,
        fuelDetails: [...fuelDetails, ...fuelFromFinance],
        tollDetails: [...tollDetails, ...tollsFromFinesAndFinance],
        otherExpenseDetails,
      });
  };

  return (
    <div className="space-y-4">
      {/* ==================== TOP BAR: WEEK NAVIGATOR + FLEET RULES + BATCH ACTIONS ==================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Left: Week Selector + Quick Filter Counters + Batch Actions */}
        <div className="xl:col-span-8 p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const prev = shiftWeek(periodStart, -1);
                  setPeriodStart(prev.start);
                  setPeriodEnd(prev.end);
                  setCurrentPage(1);
                }}
                title="Semana anterior"
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
                <Calendar className="w-3.5 h-3.5 text-[#C6A15B]" />
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => {
                    setPeriodStart(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Início da semana"
                  className="bg-transparent font-mono text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
                <span className="text-zinc-400">a</span>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => {
                    setPeriodEnd(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Fim da semana"
                  className="bg-transparent font-mono text-xs text-zinc-900 dark:text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = shiftWeek(periodStart, 1);
                  setPeriodStart(next.start);
                  setPeriodEnd(next.end);
                  setCurrentPage(1);
                }}
                title="Semana seguinte"
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-600 dark:text-zinc-300 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              {/* Quick Searchable Week Dropdown Selector */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setWeekDropdownOpen((o) => !o)}
                  title="Selecionar rapidamente qualquer semana"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#0A0A0B] dark:bg-zinc-800 text-white border border-zinc-800 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span className="font-mono">
                    {formatIsoToPt(periodStart).slice(0, 5)} - {formatIsoToPt(periodEnd)}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${weekDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {weekDropdownOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-30"
                      onClick={() => setWeekDropdownOpen(false)}
                    />
                    <div className="absolute left-0 mt-1.5 w-64 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-xl z-40 overflow-hidden">
                      <div className="p-2 border-b border-zinc-100 dark:border-zinc-800 relative">
                        <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={weekSearchQuery}
                          onChange={(e) => setWeekSearchQuery(e.target.value)}
                          placeholder="Pesquisar semana..."
                          autoFocus
                          className="w-full pl-7 pr-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                        />
                      </div>
                      <div className="max-h-64 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900">
                        {weekDropdownOptions.length === 0 ? (
                          <div className="px-3 py-4 text-center text-xs text-zinc-500">
                            Nenhuma semana encontrada
                          </div>
                        ) : (
                          weekDropdownOptions.map((wk) => {
                            const isSelected = wk.start === periodStart && wk.end === periodEnd;
                            return (
                              <button
                                key={`${wk.start}_${wk.end}`}
                                type="button"
                                onClick={() => {
                                  setPeriodStart(wk.start);
                                  setPeriodEnd(wk.end);
                                  setCurrentPage(1);
                                  setWeekDropdownOpen(false);
                                  setWeekSearchQuery('');
                                }}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-sky-50 dark:bg-sky-950/40 font-semibold text-zinc-950 dark:text-white'
                                    : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                                }`}
                              >
                                <span className="font-mono">{wk.label}</span>
                                <span className="inline-flex items-center gap-1.5">
                                  {wk.hasData && (
                                    <span
                                      title={`${wk.count} registo(s) importado(s)`}
                                      className="w-2 h-2 rounded-full bg-emerald-500"
                                    />
                                  )}
                                  {isSelected && <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {canWrite && onImportWeek && (
                <button
                  type="button"
                  onClick={() => onImportWeek(periodStart, periodEnd)}
                  title={`Importar extratos Uber, Bolt, PRIO ou Via Verde diretamente para a semana ${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 hover:border-[#C6A15B] cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>Importar Semana</span>
                </button>
              )}
              {canWrite && (
                <button
                  type="button"
                  onClick={() => openDriverClosingModal()}
                  title="Abrir ficha completa de Fechamento Semanal do Motorista (Uber, Bolt, Locação, Tx Adm, Cartão, Via, Cau, Avaria, Empréstimo, Outros)"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-[#C6A15B] text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Fechamento do Motorista</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportClosingExcel}
                title="Exportar Conferência Geral de Frota em Excel (.xlsx)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setViewMode('payments')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    viewMode === 'payments'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Wallet className="w-3 h-3" />
                  <span>Pagamentos</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('matrix')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    viewMode === 'matrix'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Table2 className="w-3 h-3" />
                  <span>Mapa Completo</span>
                </button>
              </div>
            </div>
          </div>

          {!selectedWeekHasPlatformRevenue && suggestedDataWeek && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 text-xs">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>
                  Sem ganhos Uber/Bolt nesta semana. Há movimentos importados em{' '}
                  <strong className="font-mono">
                    {formatIsoToPt(suggestedDataWeek.start)} a {formatIsoToPt(suggestedDataWeek.end)}
                  </strong>{' '}
                  ({formatCurrency(suggestedDataWeek.platformRevenue, language, cur)} ganhos · {suggestedDataWeek.count} mov.).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPeriodStart(suggestedDataWeek.start);
                  setPeriodEnd(suggestedDataWeek.end);
                  setCurrentPage(1);
                }}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700 cursor-pointer whitespace-nowrap"
              >
                Abrir semana {formatIsoToPt(suggestedDataWeek.start)} →
              </button>
            </div>
          )}

          {selectedWeekDuplicateCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                <span>
                  Detetados <strong>{selectedWeekDuplicateCount} registo(s) duplicado(s)</strong> importados nesta semana (já removidos automaticamente do cálculo para não duplicar a soma).
                </span>
              </div>
              {canWrite && (
                <button
                  type="button"
                  disabled={batchBusy !== null}
                  onClick={async () => {
                    setBatchBusy('dedup');
                    try {
                      const res = await cleanupDuplicateIntegrationRecords({
                        periodStart,
                        periodEnd,
                        scope: includeCrossCompanyExpenses ? 'group' : 'company',
                      });
                      onBanner({
                        kind: 'ok',
                        msg: `${res.removedCount} registo(s) duplicado(s) limpo(s) da semana ${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)}.`,
                      });
                    } catch (err) {
                      onBanner({
                        kind: 'err',
                        msg: err instanceof Error ? err.message : 'Erro ao limpar duplicados.',
                      });
                    } finally {
                      setBatchBusy(null);
                    }
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {batchBusy === 'dedup' ? 'A limpar...' : `Limpar Duplicados (${selectedWeekDuplicateCount})`}
                </button>
              )}
            </div>
          )}

          {/* Interactive Operational Status Shortcuts & Batch Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-900">
            <button
              type="button"
              onClick={() => {
                setBucketTab('pending');
                setConfirmFilter('all');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                bucketTab === 'pending' && confirmFilter === 'all'
                  ? 'border-amber-500/70 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
              }`}
            >
              Pendente <span className="font-mono font-bold ml-1">{counts.pending}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBucketTab('pending');
                setConfirmFilter('negative');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                confirmFilter === 'negative'
                  ? 'border-red-500/70 bg-red-500/10 text-red-700 dark:text-red-300'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-red-400'
              }`}
            >
              Negativos <span className="font-mono font-bold ml-1">{counts.negative}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBucketTab('no_movement');
                setConfirmFilter('all');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                bucketTab === 'no_movement'
                  ? 'border-zinc-500 bg-zinc-500/10 text-zinc-900 dark:text-white'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
              }`}
            >
              Sem movimento <span className="font-mono font-bold ml-1">{counts.noMovement}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBucketTab('pending');
                setConfirmFilter('unconfirmed');
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                confirmFilter === 'unconfirmed'
                  ? 'border-sky-500/70 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                  : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-sky-400'
              }`}
            >
              Por confirmar <span className="font-mono font-bold ml-1">{counts.unconfirmed}</span>
            </button>

            <div className="flex-1" />

            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                {staleOpenRows.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusy !== null}
                    onClick={() => handleRecalculateOpenWeek()}
                    title="Atualiza todos os acertos abertos desta semana com os últimos ganhos, despesas e regras de IVA/Aluguer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${batchBusy === 'recalc' ? 'animate-spin' : ''}`} />
                    <span>
                      {batchBusy === 'recalc'
                        ? 'A recalcular...'
                        : `Recalcular Semana (${staleOpenRows.length})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={batchBusy !== null}
                  onClick={handleBulkDiscoverAndSyncExpenses}
                  title="Procurar e associar automaticamente Via Verde, Combustível/EV (cartões de contrato e matrículas), Multas e Outras Despesas em todas as empresas do grupo"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${batchBusy === 'discover' ? 'animate-spin' : ''}`} />
                  <span>{batchBusy === 'discover' ? 'A buscar despesas...' : 'Buscar Despesas'}</span>
                </button>
                <button
                  type="button"
                  disabled={counts.negative === 0 || batchBusy !== null}
                  onClick={() => setBatchConfirmModal('negatives')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-300 dark:border-red-800/80 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-40 cursor-pointer"
                >
                  <ArrowDownRight className="w-3.5 h-3.5" />
                  <span>Liquidar negativos ({counts.negative})</span>
                </button>
                <button
                  type="button"
                  disabled={counts.zeroToClose === 0 || batchBusy !== null}
                  onClick={() => setBatchConfirmModal('zeros')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] disabled:opacity-40 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Fechar a zero ({counts.zeroToClose})</span>
                </button>
              </div>
            )}
          </div>
          {visibleCompanies.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 pt-1.5 border-t border-zinc-100 dark:border-zinc-900 text-[11px] text-zinc-500">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeCrossCompanyExpenses}
                  onChange={(e) => setIncludeCrossCompanyExpenses(e.target.checked)}
                  className="rounded border-zinc-300 accent-[#C6A15B]"
                />
                <Building2 className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>
                  Cruzar receitas e despesas (Uber, Bolt, Via Verde, Combustível/EV, Multas) entre as{' '}
                  <strong>{visibleCompanies.length} empresas</strong>
                </span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={consolidateGroupDrivers}
                  onChange={(e) => {
                    setConsolidateGroupDrivers(e.target.checked);
                    setCurrentPage(1);
                  }}
                  className="rounded border-zinc-300 accent-[#C6A15B]"
                />
                <span>
                  Consolidar motoristas das <strong>{visibleCompanies.length} empresas</strong> neste fecho
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Right: Global Fleet TVDE Rules Card */}
        <div className="xl:col-span-4 p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-zinc-950 dark:text-white inline-flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Regras da Frota TVDE</span>
            </span>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setFleetVatPct(String(fleetDefaults.vatPct ?? 6));
                  setFleetTenantFeePct(String(fleetDefaults.tenantFeePct ?? 0));
                  setFleetSlotWeeklyFee(String(fleetDefaults.slotWeeklyFee ?? 0));
                  setFleetRulesOpen(true);
                }}
                className="text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
              >
                Configurar →
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">Taxa Locatário</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {fleetDefaults.tenantFeePct || 0}%
              </span>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-zinc-500">IVA TVDE</span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`font-mono font-semibold ${
                    (fleetDefaults.vatPct || 0) === 0 && activeCompany.country !== 'BR'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {fleetDefaults.vatPct || 0}%
                </span>
                {canWrite && (fleetDefaults.vatPct || 0) === 0 && activeCompany.country !== 'BR' && (
                  <button
                    type="button"
                    disabled={savingFleetRules}
                    onClick={handleApplyQuickVat6}
                    title="Aplicar taxa legal de 6% IVA TVDE (Portugal) e recalcular acertos abertos"
                    className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 hover:bg-amber-200 cursor-pointer"
                  >
                    Aplicar 6%
                  </button>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">Personalizados</span>
              <span className="font-mono font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                {counts.customDrivers}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">Sem integração</span>
              <button
                type="button"
                onClick={() => {
                  setTypeFilter(typeFilter === 'no_integration' ? 'all' : 'no_integration');
                  setCurrentPage(1);
                }}
                className="font-mono font-semibold text-zinc-700 dark:text-zinc-300 hover:text-[#C6A15B] underline cursor-pointer"
              >
                {counts.noIntegration}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== MAIN PAGAMENTOS CONTAINER ==================== */}
      <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        {/* Search & Filter Toolbar */}
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-6 relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Pesquise um motorista ou parceiro por nome, e-mail ou matrícula..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>

            <div className="md:col-span-3">
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as typeof typeFilter);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por tipo de motorista"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              >
                <option value="all">Todos os tipos ({drivers.length})</option>
                <option value="slot">SLOT (Viatura Própria)</option>
                <option value="locatario">LOCATÁRIO (Viatura Frota)</option>
                <option value="no_integration">Sem integração Uber/Bolt</option>
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                value={confirmFilter}
                onChange={(e) => {
                  setConfirmFilter(e.target.value as typeof confirmFilter);
                  setCurrentPage(1);
                }}
                aria-label="Filtrar por confirmação"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              >
                <option value="all">Confirmação: Todos</option>
                <option value="unconfirmed">Por confirmar</option>
                <option value="confirmed">Confirmados / Aprovados</option>
                <option value="negative">Apenas saldos negativos</option>
              </select>
            </div>
          </div>

          {/* Primary Segmented Sub-tabs: Pendente | Pago | Sem movimento */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              {(
                [
                  { id: 'pending', label: 'Pendente', count: counts.pending },
                  { id: 'paid', label: 'Pago', count: counts.paid },
                  { id: 'no_movement', label: 'Sem movimento', count: counts.noMovement },
                ] as const
              ).map((tab) => {
                const active = bucketTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setBucketTab(tab.id);
                      setCurrentPage(1);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                    <span className={`ml-1.5 font-mono ${active ? 'opacity-90' : 'text-zinc-400'}`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
              <span>
                Ganhos:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(totals.totalEarnings + totals.totalCredits, language, cur)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Descontos:{' '}
                <strong className="text-red-600 dark:text-red-400">
                  -{formatCurrency(totals.totalDeductions, language, cur)}
                </strong>
              </span>
              {Math.abs(totals.previousBalance) > 0.009 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Saldo Ant.:{' '}
                    <strong className="text-zinc-800 dark:text-zinc-200">
                      {formatCurrency(totals.previousBalance, language, cur)}
                    </strong>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                Líquido:{' '}
                <strong
                  className={
                    totals.finalBalance >= 0
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-red-600 dark:text-red-400'
                  }
                >
                  {formatCurrency(totals.finalBalance, language, cur)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* ==================== TABLE VIEW 1: FROTA360 PAGAMENTOS (5 COLUMNS) ==================== */}
        {viewMode === 'payments' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Nome e regras</th>
                  <th className="px-4 py-3 text-right">Ganhos</th>
                  <th className="px-4 py-3 text-right">Descontos</th>
                  <th className="px-4 py-3 text-right">Líquido</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-zinc-500">
                      Sem motoristas nesta vista para a semana selecionada.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((row) => {
                    const isExpanded = expandedDriverId === row.driverId;
                    const unattributedCount = row.calc.unattributedMovements.length;
                    const driverMovements = row.calc.attributedMovements;
                    const otherExpenseItems = row.calc.otherExpenseItems || [];

                    const ruleParts: string[] = [];
                    ruleParts.push(row.tvdeCategory === 'slot' ? 'SLOT' : 'LOCATÁRIO');
                    if (row.vatPct > 0) ruleParts.push(`IVA ${row.vatPct}%`);
                    if (row.tvdeCategory === 'slot' && row.slotWeeklyFee > 0) {
                      ruleParts.push(`Taxa ${formatCurrency(row.slotWeeklyFee, language, cur)}`);
                    }
                    if (row.tvdeCategory === 'locatario') {
                      if (row.companyPct > 0) ruleParts.push(`Comissão ${row.companyPct}%`);
                      if (row.weeklyRent > 0) {
                        ruleParts.push(`Aluguer ${formatCurrency(row.weeklyRent, language, cur)}`);
                      }
                      if (row.tenantAdminFeePct > 0) ruleParts.push(`Taxa ${row.tenantAdminFeePct}%`);
                    }

                    const netStatusSublabel =
                      row.statusKey === 'settled'
                        ? 'Pago'
                        : row.statusKey === 'closed'
                          ? 'Fechado'
                          : row.finalBalance < -0.009
                            ? 'Negativo · A receber'
                            : row.finalBalance > 0.009
                              ? 'A pagar'
                              : 'Sem saldo';

                    return (
                      <React.Fragment key={row.driverId}>
                        <tr className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 transition-colors">
                          {/* Column 1: Driver Identity + Inline Rules */}
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex items-start gap-3">
                              <div className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-xs font-bold text-[#9A7732] dark:text-[#D4AF37] shrink-0">
                                {getInitials(row.driverName)}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedDriverId(isExpanded ? null : row.driverId)
                                    }
                                    className="font-semibold text-sm text-zinc-950 dark:text-white hover:text-[#C6A15B] truncate text-left cursor-pointer"
                                  >
                                    {row.driverName}
                                  </button>
                                  {canWrite && (
                                    <button
                                      type="button"
                                      onClick={() => openDriverRulesModal(row)}
                                      title="Editar regras do motorista (SLOT / Locatário / IVA / Aluguer)"
                                      className="p-1 rounded text-zinc-400 hover:text-[#C6A15B] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                                <div className="text-[11px] text-zinc-500 truncate">
                                  {row.driverEmail || 'Sem e-mail'}
                                  {row.vehiclePlate && row.vehiclePlate !== '—' && (
                                    <>
                                      <span className="mx-1.5" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="font-mono text-zinc-700 dark:text-zinc-300">
                                        {row.vehiclePlate}
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] pt-0.5">
                                  <span
                                    className={`font-semibold ${
                                      row.tvdeCategory === 'slot'
                                        ? 'text-sky-600 dark:text-sky-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {ruleParts[0]}
                                  </span>
                                  {ruleParts.slice(1).map((part) => (
                                    <React.Fragment key={part}>
                                      <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="text-zinc-600 dark:text-zinc-400 font-mono">
                                        {part}
                                      </span>
                                    </React.Fragment>
                                  ))}
                                  {row.statusKey === 'approved' && (
                                    <>
                                      <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="text-[#9A7732] dark:text-[#D4AF37] font-medium">
                                        Confirmado
                                      </span>
                                    </>
                                  )}
                                  {unattributedCount > 0 && (
                                    <>
                                      <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                                        ·
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExpenseSearchQuery('');
                                          setExpensePlatformFilter('all');
                                          setExpenseWideDates(false);
                                          setExpenseSearchDriverId(row.driverId);
                                        }}
                                        className="text-amber-600 dark:text-amber-400 font-medium hover:underline cursor-pointer"
                                      >
                                        {unattributedCount} mov. por atribuir
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Column 2: GANHOS */}
                          <td className="px-4 py-3.5 text-right align-top">
                            <div className="font-mono tabular-nums font-bold text-sm text-emerald-600 dark:text-emerald-400">
                              {formatCurrency(row.totalEarnings + row.totalCredits, language, cur)}
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {row.earningsSourcesLabel}
                            </div>
                          </td>

                          {/* Column 3: DESCONTOS */}
                          <td className="px-4 py-3.5 text-right align-top">
                            <div
                              className={`font-mono tabular-nums font-bold text-sm ${
                                row.totalDeductions > 0.009
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-zinc-400'
                              }`}
                            >
                              {row.totalDeductions > 0.009
                                ? `- ${formatCurrency(row.totalDeductions, language, cur)}`
                                : formatCurrency(0, language, cur)}
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {row.deductionSummaryLabel}
                            </div>
                          </td>

                          {/* Column 4: LÍQUIDO */}
                          <td className="px-4 py-3.5 text-right align-top">
                            <div
                              className={`font-mono tabular-nums font-bold text-sm ${
                                row.finalBalance > 0.009
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : row.finalBalance < -0.009
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-zinc-500'
                              }`}
                            >
                              {formatCurrency(row.finalBalance, language, cur)}
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {netStatusSublabel}
                            </div>
                          </td>

                          {/* Column 5: AÇÕES */}
                          <td className="px-4 py-3.5 text-right align-top">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDriverId(isExpanded ? null : row.driverId)
                                }
                                title="Expandir detalhe de ganhos, descontos e documentos"
                                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => setInfoRow(row)}
                                title="Resumo detalhado do cálculo"
                                className="p-2 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 cursor-pointer"
                              >
                                <Info className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(row)}
                                title="Exportar extrato semanal em PDF"
                                className="p-2 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                              >
                                <FileText className="w-4 h-4" />
                              </button>

                              {canWrite && (
                                <button
                                  type="button"
                                  onClick={() => openDriverClosingModal(row)}
                                  title="Abrir Fechamento Semanal completo deste motorista (Uber, Bolt, Locação, Tx Adm, Cartão, Via, Cau, Avaria, Empréstimo, Outros)"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#C6A15B]/15 text-[#8A6623] dark:text-[#E2C27A] border border-[#C6A15B]/40 hover:bg-[#C6A15B]/25 cursor-pointer"
                                >
                                  <Calculator className="w-3.5 h-3.5" />
                                  <span>Fechar</span>
                                </button>
                              )}

                              {canWrite && (
                                <button
                                  type="button"
                                  onClick={() => openAdjustModal(row)}
                                  title="Lançar empréstimo, bónus ou desconto rápido"
                                  className="p-2 rounded-lg text-zinc-600 dark:text-zinc-300 hover:text-[#C6A15B] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                >
                                  <PlusCircle className="w-4 h-4" />
                                </button>
                              )}

                              {canWrite && row.statusKey !== 'settled' && row.statusKey !== 'closed' && (
                                <button
                                  type="button"
                                  disabled={busyDriverId === row.driverId}
                                  onClick={() => handleConfirmOrOpenPay(row)}
                                  title={
                                    row.statusKey === 'approved'
                                      ? 'Registar pagamento e marcar como Pago'
                                      : 'Confirmar acerto da semana'
                                  }
                                  className={`p-2 rounded-lg transition-colors cursor-pointer disabled:opacity-40 ${
                                    row.statusKey === 'approved'
                                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100'
                                      : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                  }`}
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* ==================== EXPANDED INLINE BREAKDOWN ==================== */}
                        {isExpanded && (
                          <tr className="bg-zinc-50/80 dark:bg-zinc-900/50">
                            <td colSpan={5} className="px-5 py-4 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-xs font-bold text-zinc-950 dark:text-white">
                                    Detalhe Completo · {row.driverName} ({periodStart} a {periodEnd})
                                  </h4>
                                  <p className="text-[11px] text-zinc-500">
                                    Movimentos isolados por motorista a partir dos conectores oficiais e lançamentos manuais.
                                  </p>
                                </div>
                                {canWrite && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setExpenseSearchQuery('');
                                        setExpensePlatformFilter('all');
                                        setExpenseWideDates(false);
                                        setExpenseSearchDriverId(row.driverId);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:border-amber-500 cursor-pointer"
                                    >
                                      <Search className="w-3 h-3" />
                                      <span>Buscar / Atribuir Despesas</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openDriverRulesModal(row)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                                    >
                                      <SlidersHorizontal className="w-3 h-3" />
                                      <span>Regras Slot/Locatário</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openAdjustModal(row)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                                    >
                                      <Coins className="w-3 h-3" />
                                      <span>Empréstimo / Bónus / Ajuste</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyDriverId === row.driverId}
                                      onClick={() => handleGenerateOrUpdateSettlement(row)}
                                      className="px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                                    >
                                      {busyDriverId === row.driverId
                                        ? 'A guardar...'
                                        : row.settlement
                                          ? 'Recalcular Acerto'
                                          : 'Guardar Acerto'}
                                    </button>
                                    {row.statusKey !== 'settled' && row.statusKey !== 'closed' && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setPayForm({
                                            date: new Date().toISOString().slice(0, 10),
                                            amount: String(Math.abs(row.finalBalance).toFixed(2)),
                                            method: 'bank_transfer',
                                            bankAccountId: bankAccounts[0]?.id || '',
                                            reference: `PAG-${periodStart.replace(/-/g, '')}-${row.driverName.slice(0, 4).toUpperCase()}`,
                                            notes: `Liquidação semanal TVDE (${periodStart} a ${periodEnd})`,
                                          });
                                          setPayRow(row);
                                        }}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-emerald-600 text-white hover:opacity-90 cursor-pointer"
                                      >
                                        <CreditCard className="w-3 h-3" />
                                        <span>Registar Pagamento</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>

                              {/* Itemized Financial Breakdown Grid */}
                              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Uber / Eats</span>
                                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                    {formatCurrency(row.uber + row.uberEats, language, cur)}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Bolt</span>
                                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                    {formatCurrency(row.bolt, language, cur)}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Aluguer / Slot / Taxa</span>
                                  <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                                    -{formatCurrency(row.rentAndSafCommission, language, cur)}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">
                                    IVA ({row.vatPct}%)
                                  </span>
                                  <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                                    -{formatCurrency(row.vatAmount, language, cur)}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Comb. / Energ. / Port.</span>
                                  <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                                    -
                                    {formatCurrency(
                                      row.prioFrota + row.prioElectric + row.viaVerde,
                                      language,
                                      cur
                                    )}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Multas / Outras Desp.</span>
                                  <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                                    -
                                    {formatCurrency(
                                      row.otherExpenses +
                                        (row.settlement?.approvedFinesCost ?? row.calc.approvedFinesCost ?? 0),
                                      language,
                                      cur
                                    )}
                                  </span>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                                  <span className="text-[10px] text-zinc-500 block">Emp. / Ajustes</span>
                                  <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                                    {formatCurrency(row.otherAdjustments - row.advances, language, cur)}
                                  </span>
                                </div>
                              </div>

                              {(row.calc.resolvedPlates.length > 0 || row.calc.resolvedCardCodes.length > 0) && (
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                                  {row.calc.resolvedPlates.length > 0 && (
                                    <span>
                                      Viaturas associadas:{' '}
                                      <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                                        {row.calc.resolvedPlates.join(', ')}
                                      </strong>
                                    </span>
                                  )}
                                  {row.calc.resolvedCardCodes.length > 0 && (
                                    <span>
                                      · Cartões (Contrato/Frota):{' '}
                                      <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                                        {row.calc.resolvedCardCodes.join(', ')}
                                      </strong>
                                    </span>
                                  )}
                                </div>
                              )}

                              {/* Source Movements Table */}
                              {driverMovements.length === 0 && otherExpenseItems.length === 0 ? (
                                <p className="text-xs text-zinc-500">
                                  Sem movimentos importados das plataformas ou despesas registadas neste período. Use “Buscar / Atribuir Despesas” ou importe extratos em “Importações e Documentos”.
                                </p>
                              ) : (
                                <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-500">
                                      <tr>
                                        <th className="px-3 py-1.5 text-left">Data / Hora</th>
                                        <th className="px-3 py-1.5 text-left">Origem</th>
                                        <th className="px-3 py-1.5 text-left">Descrição / Posto / Portagem</th>
                                        <th className="px-3 py-1.5 text-left">Imputação</th>
                                        <th className="px-3 py-1.5 text-right">Valor</th>
                                        <th className="px-3 py-1.5 text-right">Documento</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                                      {driverMovements.map((mv) => {
                                        const isCrossComp =
                                          Boolean(mv.companyId) && mv.companyId !== activeCompany.id;
                                        return (
                                          <tr key={mv.id}>
                                            <td className="px-3 py-1.5 font-mono">
                                              {(mv.occurredAt || mv.recordDate).replace('T', ' ').slice(0, 16)}
                                            </td>
                                            <td className="px-3 py-1.5 font-semibold uppercase">
                                              <span>{mv.platform.replace('_', ' ')}</span>
                                              {isCrossComp && mv.companyId && (
                                                <span className="ml-1.5 text-[10px] font-normal normal-case text-amber-600 dark:text-amber-400">
                                                  ({companyNameMap.get(mv.companyId) || 'Outra empresa'})
                                                </span>
                                              )}
                                            </td>
                                            <td className="px-3 py-1.5 text-zinc-600 dark:text-zinc-400">
                                              {mv.stationOrLocation ||
                                                mv.cardOrIdentifier ||
                                                mv.notes ||
                                                mv.vehiclePlate ||
                                                '—'}
                                            </td>
                                            <td className="px-3 py-1.5">
                                              {mv.costBearer === 'saf' ? 'Suportado SAF' : 'Motorista'}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono font-semibold">
                                              {formatCurrency(mv.netAmount || mv.grossAmount, language, cur)}
                                            </td>
                                            <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                              <div className="inline-flex items-center justify-end gap-2">
                                                <button
                                                  type="button"
                                                  onClick={() => setDocViewerRecord(mv)}
                                                  className="inline-flex items-center gap-1 text-[#9A7732] dark:text-[#D4AF37] underline cursor-pointer"
                                                >
                                                  <FileText className="w-3 h-3" />
                                                  <span>{mv.sourceDocumentName ? 'Ver doc.' : 'Detalhe'}</span>
                                                </button>
                                                {canWrite && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      const emailMatch = (mv.notes || '').match(
                                                        /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i
                                                      );
                                                      const extractedEmail = emailMatch ? emailMatch[0].trim() : '';
                                                      const candidateName =
                                                        mv.driverName &&
                                                        mv.driverName.trim().toLowerCase() !==
                                                          row.driverName.trim().toLowerCase()
                                                          ? mv.driverName.trim()
                                                          : '';
                                                      setSplitTarget({
                                                        record: mv,
                                                        fromDriverId: row.driverId,
                                                        fromDriverName: row.driverName,
                                                      });
                                                      setSplitMode('new');
                                                      setSplitExistingDriverId('');
                                                      setSplitNewName(candidateName);
                                                      setSplitNewEmail(extractedEmail);
                                                      setSplitNewPlate(mv.vehiclePlate || '');
                                                    }}
                                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:border-amber-500 font-semibold cursor-pointer"
                                                    title="Separar este movimento para outro motorista ou criar ficha nova"
                                                  >
                                                    <ArrowRightLeft className="w-3 h-3" />
                                                    <span>Separar</span>
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                      {otherExpenseItems.map((it) => {
                                        const isCrossComp =
                                          Boolean(it.companyId) && it.companyId !== activeCompany.id;
                                        return (
                                          <tr key={it.id} className="bg-amber-50/30 dark:bg-amber-950/10">
                                            <td className="px-3 py-1.5 font-mono">{it.date}</td>
                                            <td className="px-3 py-1.5 font-semibold uppercase text-amber-700 dark:text-amber-400">
                                              {it.category === 'toll'
                                                ? 'PORTAGEM'
                                                : it.category === 'fine'
                                                  ? 'MULTA'
                                                  : it.category === 'fuel'
                                                    ? 'COMBUSTÍVEL'
                                                    : 'OUTRA DESP.'}
                                              {isCrossComp && it.companyId && (
                                                <span className="ml-1.5 text-[10px] font-normal normal-case text-zinc-500">
                                                  ({companyNameMap.get(it.companyId) || 'Outra empresa'})
                                                </span>
                                              )}
                                            </td>
                                            <td className="px-3 py-1.5 text-zinc-700 dark:text-zinc-300">
                                              {it.description}
                                              {it.vehiclePlate && (
                                                <span className="ml-1.5 font-mono text-[10px] text-zinc-500">
                                                  [{it.vehiclePlate}]
                                                </span>
                                              )}
                                            </td>
                                            <td className="px-3 py-1.5">
                                              {it.source === 'traffic_fines_tolls'
                                                ? 'Multas & Port.'
                                                : 'Financeiro'}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                                              -{formatCurrency(it.amount, language, cur)}
                                            </td>
                                            <td className="px-3 py-1.5 text-right font-mono text-zinc-400">
                                              {it.reference || '—'}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
              {filteredRows.length > 0 && (
                <tfoot className="bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 font-mono tabular-nums text-xs font-bold">
                  <tr>
                    <td className="px-4 py-3 font-sans text-zinc-700 dark:text-zinc-300">
                      Totais ({filteredRows.length} motoristas)
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(totals.totalEarnings + totals.totalCredits, language, cur)}
                    </td>
                    <td className="px-4 py-3 text-right text-red-600 dark:text-red-400">
                      -{formatCurrency(totals.totalDeductions, language, cur)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right ${
                        totals.finalBalance >= 0
                          ? 'text-sky-600 dark:text-sky-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatCurrency(totals.finalBalance, language, cur)}
                    </td>
                    <td className="px-4 py-3 text-right text-[10px] font-sans font-normal text-zinc-500">
                      {Math.abs(totals.previousBalance) > 0.009
                        ? `Incl. Saldo Ant. ${formatCurrency(totals.previousBalance, language, cur)}`
                        : 'Soma conferida'}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        ) : (
          /* ==================== TABLE VIEW 2: MAPA COMPLETO (CONFERÊNCIA GERAL DE FROTA UBER - BOLT) ==================== */
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0A0A0B] text-white text-[11px] whitespace-nowrap">
                <tr>
                  <th className="px-3 py-3">Motorista</th>
                  <th className="px-2 py-3">Matrícula</th>
                  <th className="px-2 py-3 text-right text-emerald-300">Uber (+)</th>
                  <th className="px-2 py-3 text-right text-emerald-300">Bolt (+)</th>
                  <th className="px-2 py-3 text-right text-emerald-300">Outros (+)</th>
                  <th className="px-2 py-3 text-right bg-amber-500/25 text-amber-200">Locação</th>
                  <th className="px-2 py-3 text-right text-red-300">Tx Adm</th>
                  <th className="px-2 py-3 text-right text-red-300">Cartão</th>
                  <th className="px-2 py-3 text-right text-red-300">Via</th>
                  <th className="px-2 py-3 text-right text-red-300">Cau</th>
                  <th className="px-2 py-3 text-right text-red-300">Avaria</th>
                  <th className="px-2 py-3 text-right text-red-300">Emprést.</th>
                  <th className="px-2 py-3 text-right text-red-300">Outros (-)</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-2.5 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={15} className="px-4 py-10 text-center text-zinc-500">
                      Sem motoristas para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((row) => {
                    const isOtherCompany = Boolean(row.companyId && row.companyId !== activeCompany.id);
                    const fuelAndEv = round2(row.prioFrota + row.prioElectric);
                    return (
                      <tr
                        key={row.driverId}
                        className={`hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 ${
                          isOtherCompany ? 'bg-emerald-50/35 dark:bg-emerald-950/10' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openDriverClosingModal(row)}
                              className="font-semibold text-zinc-950 dark:text-white hover:text-[#C6A15B] whitespace-nowrap text-left cursor-pointer"
                            >
                              {row.driverName}
                            </button>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => openDriverRulesModal(row)}
                                title="Editar regras (Aluguer / Slot / IVA / Comissão)"
                                className="p-0.5 rounded text-zinc-400 hover:text-[#C6A15B] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {(isOtherCompany || row.hasLiveRecalcDiff || Math.abs(row.previousBalance) > 0.009) && (
                            <div className="flex items-center gap-1.5 text-[10px] mt-0.5">
                              {isOtherCompany && row.companyId && (
                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                  {companyNameMap.get(row.companyId) || 'Outra empresa'}
                                </span>
                              )}
                              {Math.abs(row.previousBalance) > 0.009 && (
                                <span className="text-zinc-500 font-mono">
                                  Saldo ant.: {formatCurrency(row.previousBalance, language, cur)}
                                </span>
                              )}
                              {row.hasLiveRecalcDiff && (
                                <span className="text-amber-600 dark:text-amber-400 font-medium">
                                  · Recalcular
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[#9A7732] dark:text-[#D4AF37] whitespace-nowrap">
                          {row.vehiclePlate}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.uber + row.uberEats > 0.009
                            ? formatCurrency(row.uber + row.uberEats, language, cur)
                            : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.bolt > 0.009 ? formatCurrency(row.bolt, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {row.totalCredits > 0.009 ? formatCurrency(row.totalCredits, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums bg-amber-50/80 dark:bg-amber-950/20 text-zinc-900 dark:text-amber-200 font-semibold whitespace-nowrap">
                          {row.rentAndSlotTotal > 0.009
                            ? formatCurrency(row.rentAndSlotTotal, language, cur)
                            : '—'}
                        </td>
                        <td
                          title={`IVA (${row.vatPct}%): ${formatCurrency(row.vatAmount, language, cur)} · Taxa/Comissão: ${formatCurrency(row.adminAndCommissionTotal, language, cur)}`}
                          className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap"
                        >
                          {row.txAdmTotal > 0.009 ? formatCurrency(row.txAdmTotal, language, cur) : '—'}
                        </td>
                        <td
                          title={`PRIO Frota: ${formatCurrency(row.prioFrota, language, cur)} · PRIO Elétrico c/IVA: ${formatCurrency(row.prioElectric, language, cur)}`}
                          className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap"
                        >
                          {fuelAndEv > 0.009 ? formatCurrency(fuelAndEv, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.viaVerde > 0.009 ? formatCurrency(row.viaVerde, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.depositDeduction > 0.009
                            ? formatCurrency(row.depositDeduction, language, cur)
                            : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.damageCost > 0.009 ? formatCurrency(row.damageCost, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.advances > 0.009 ? formatCurrency(row.advances, language, cur) : '—'}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                          {row.otherDebitsTotal > 0.009
                            ? formatCurrency(row.otherDebitsTotal, language, cur)
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            row.finalBalance >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400 bg-red-50/50 dark:bg-red-950/20'
                          }`}
                        >
                          {formatCurrency(row.finalBalance, language, cur)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => openDriverClosingModal(row)}
                                title="Abrir Fechamento Semanal completo deste motorista"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[#C6A15B]/15 text-[#8A6623] dark:text-[#E2C27A] hover:bg-[#C6A15B]/30 cursor-pointer"
                              >
                                <Calculator className="w-3 h-3" />
                                <span>Fechar</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setExpenseSearchQuery('');
                                setExpensePlatformFilter('all');
                                setExpenseWideDates(false);
                                setExpenseSearchDriverId(row.driverId);
                              }}
                              title="Buscar / Atribuir Despesas"
                              className="p-1.5 rounded text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                            >
                              <Search className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(row)}
                              title="Extrato PDF"
                              className="p-1.5 rounded text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </button>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => handleConfirmOrOpenPay(row)}
                                title="Confirmar / Pagar"
                                className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredRows.length > 0 && (
                <tfoot className="bg-zinc-50 dark:bg-zinc-900 border-t-2 border-zinc-200 dark:border-zinc-800 font-mono tabular-nums text-xs font-bold whitespace-nowrap">
                  <tr>
                    <td colSpan={2} className="px-3 py-3 font-sans text-zinc-800 dark:text-zinc-200">
                      Totais ({filteredRows.length} motoristas)
                    </td>
                    <td className="px-2 py-3 text-right">{formatCurrency(totals.uber, language, cur)}</td>
                    <td className="px-2 py-3 text-right">{formatCurrency(totals.bolt, language, cur)}</td>
                    <td className="px-2 py-3 text-right text-emerald-600 dark:text-emerald-400">
                      {totals.totalCredits > 0.009 ? formatCurrency(totals.totalCredits, language, cur) : '—'}
                    </td>
                    <td className="px-2 py-3 text-right bg-amber-50/70 dark:bg-amber-950/25 text-zinc-900 dark:text-amber-200">
                      {formatCurrency(totals.rentAndSlot, language, cur)}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {formatCurrency(totals.txAdm, language, cur)}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {formatCurrency(totals.fuelAndEv, language, cur)}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {formatCurrency(totals.viaVerde, language, cur)}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {totals.cau > 0.009 ? formatCurrency(totals.cau, language, cur) : '—'}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {totals.avaria > 0.009 ? formatCurrency(totals.avaria, language, cur) : '—'}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {totals.advances > 0.009 ? formatCurrency(totals.advances, language, cur) : '—'}
                    </td>
                    <td className="px-2 py-3 text-right text-red-600 dark:text-red-400">
                      {totals.otherDebits > 0.009 ? formatCurrency(totals.otherDebits, language, cur) : '—'}
                    </td>
                    <td
                      className={`px-3 py-3 text-right ${
                        totals.finalBalance >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatCurrency(totals.finalBalance, language, cur)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}

        {/* ==================== PAGINATION BAR ==================== */}
        <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              aria-label="Itens por página"
              className="px-2 py-1 rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-900 dark:text-white"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>
              {filteredRows.length === 0
                ? '0 itens'
                : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredRows.length)} de ${filteredRows.length} itens`}
            </span>
            <span className="hidden sm:inline">
              Página {safePage} de {totalPages}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 disabled:opacity-40 hover:border-[#C6A15B] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
              .map((p, idx, arr) => (
                <React.Fragment key={p}>
                  {idx > 0 && arr[idx - 1] !== p - 1 && <span className="px-1">…</span>}
                  <button
                    type="button"
                    onClick={() => setCurrentPage(p)}
                    className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-mono font-semibold cursor-pointer ${
                      p === safePage
                        ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                        : 'border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B]'
                    }`}
                  >
                    {p}
                  </button>
                </React.Fragment>
              ))}
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 disabled:opacity-40 hover:border-[#C6A15B] cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ==================== MODAL 1: EDITAR REGRAS DO MOTORISTA (SLOT / LOCATÁRIO) ==================== */}
      <Modal
        open={Boolean(ruleModalDriver)}
        title={`Regras TVDE · ${ruleModalDriver?.name || ''}`}
        onClose={() => setRuleModalDriver(null)}
        size="md"
      >
        {ruleModalDriver && (
          <form onSubmit={handleSaveDriverRules} className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Regime do Motorista
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRuleForm((f) => ({ ...f, tvdeCategory: 'slot' }))}
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    ruleForm.tvdeCategory === 'slot'
                      ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <div className="font-bold">SLOT</div>
                  <div className="text-[11px] opacity-80">Viatura própria · taxa fixa semanal</div>
                </button>
                <button
                  type="button"
                  onClick={() => setRuleForm((f) => ({ ...f, tvdeCategory: 'locatario' }))}
                  className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    ruleForm.tvdeCategory === 'locatario'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <div className="font-bold">LOCATÁRIO</div>
                  <div className="text-[11px] opacity-80">Viatura SAF · aluguer e/ou comissão %</div>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  IVA TVDE (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={30}
                  value={ruleForm.tvdeVatPct}
                  onChange={(e) => setRuleForm((f) => ({ ...f, tvdeVatPct: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              {ruleForm.tvdeCategory === 'slot' ? (
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Taxa Semanal Slot ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    value={ruleForm.slotWeeklyFee}
                    onChange={(e) => setRuleForm((f) => ({ ...f, slotWeeklyFee: e.target.value }))}
                    className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Aluguer Semanal ({cur})
                  </label>
                  <input
                    type="number"
                    step="1"
                    min={0}
                    value={ruleForm.weeklyRent}
                    onChange={(e) => setRuleForm((f) => ({ ...f, weeklyRent: e.target.value }))}
                    className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              )}
            </div>

            {ruleForm.tvdeCategory === 'locatario' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Comissão SAF / Empresa (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={100}
                    value={ruleForm.companyPct}
                    onChange={(e) => setRuleForm((f) => ({ ...f, companyPct: e.target.value }))}
                    className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Taxa Locatário (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={50}
                    value={ruleForm.tenantAdminFeePct}
                    onChange={(e) =>
                      setRuleForm((f) => ({ ...f, tenantAdminFeePct: e.target.value }))
                    }
                    className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Matrícula</label>
                <input
                  type="text"
                  value={ruleForm.currentVehiclePlate}
                  onChange={(e) =>
                    setRuleForm((f) => ({ ...f, currentVehiclePlate: e.target.value.toUpperCase() }))
                  }
                  placeholder="AA-00-AA"
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">ID Uber</label>
                <input
                  type="text"
                  value={ruleForm.uberCode}
                  onChange={(e) => setRuleForm((f) => ({ ...f, uberCode: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">ID Bolt</label>
                <input
                  type="text"
                  value={ruleForm.boltCode}
                  onChange={(e) => setRuleForm((f) => ({ ...f, boltCode: e.target.value }))}
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRuleModalDriver(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingDriverRule}
                className="px-4 py-2 font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {savingDriverRule ? 'A guardar...' : 'Guardar Regras'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL 2: LANÇAMENTO RÁPIDO (EMPRÉSTIMO / BÓNUS / DESCONTO) ==================== */}
      <Modal
        open={Boolean(adjustRow)}
        title={`Lançamentos na Semana · ${adjustRow?.driverName || ''}`}
        onClose={() => setAdjustRow(null)}
        size="md"
      >
        {adjustRow && (
          <form onSubmit={handleSaveAdjustments} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Empréstimo / Adiantamento (Emp)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={adjustForm.advances}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, advances: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Bónus / Indicação / Reembolso (+)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={adjustForm.bonusOrCredit}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, bonusOrCredit: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Outros Descontos (-)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={adjustForm.extraDiscount}
                  onChange={(e) => setAdjustForm((f) => ({ ...f, extraDiscount: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Saldo Anterior (+/-)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={adjustForm.previousBalance}
                  onChange={(e) =>
                    setAdjustForm((f) => ({ ...f, previousBalance: e.target.value }))
                  }
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Descrição / Motivo
              </label>
              <input
                type="text"
                value={adjustForm.note}
                onChange={(e) => setAdjustForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="Ex.: Parcela empréstimo 2/4, bónus semanal, franquia..."
                className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustRow(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingAdjust}
                className="px-4 py-2 font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {savingAdjust ? 'A guardar...' : 'Aplicar no Acerto'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL 3: REGISTAR PAGAMENTO (MARCAR PAGO) ==================== */}
      <Modal
        open={Boolean(payRow)}
        title={`Registar Pagamento · ${payRow?.driverName || ''}`}
        onClose={() => setPayRow(null)}
        size="md"
      >
        {payRow && (
          <form onSubmit={handleSubmitQuickPayment} className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-zinc-500">
                {payRow.finalBalance >= 0 ? 'Valor a pagar ao motorista' : 'Valor a receber do motorista'}
              </span>
              <strong
                className={`font-mono text-sm ${
                  payRow.finalBalance >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatCurrency(Math.abs(payRow.finalBalance), language, cur)}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Data *
                </label>
                <input
                  type="date"
                  required
                  value={payForm.date}
                  onChange={(e) => setPayForm((f) => ({ ...f, date: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Valor ({cur}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0.01}
                  required
                  value={payForm.amount}
                  onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Método
                </label>
                <select
                  value={payForm.method}
                  onChange={(e) =>
                    setPayForm((f) => ({ ...f, method: e.target.value as PaymentMethod }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="bank_transfer">Transferência Bancária</option>
                  <option value="mbway">MB Way</option>
                  <option value="cash">Numerário</option>
                  <option value="multibanco">Multibanco</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Conta Bancária / Caixa
                </label>
                <select
                  value={payForm.bankAccountId}
                  onChange={(e) => setPayForm((f) => ({ ...f, bankAccountId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem conta associada</option>
                  {bankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bankName} — {acc.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Referência / Comprovativo
              </label>
              <input
                type="text"
                value={payForm.reference}
                onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))}
                className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayRow(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingPayment}
                className="px-4 py-2 font-semibold rounded-lg bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingPayment ? 'A registar...' : 'Confirmar Pagamento'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL 4: CONFIGURAR REGRAS GLOBAIS DA FROTA ==================== */}
      <Modal
        open={fleetRulesOpen}
        title="Configurar Regras Globais da Frota TVDE"
        onClose={() => setFleetRulesOpen(false)}
        size="md"
      >
        <form onSubmit={handleSaveFleetGlobalRules} className="space-y-4 text-xs">
          <p className="text-zinc-500">
            Valores padrão aplicados automaticamente aos motoristas que não tenham regra individual personalizada.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Taxa Locatário (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={50}
                value={fleetTenantFeePct}
                onChange={(e) => setFleetTenantFeePct(e.target.value)}
                className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                IVA TVDE (%)
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                value={fleetVatPct}
                onChange={(e) => setFleetVatPct(e.target.value)}
                className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Slot Padrão ({cur})
              </label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={fleetSlotWeeklyFee}
                onChange={(e) => setFleetSlotWeeklyFee(e.target.value)}
                className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={recalcOpenOnGlobalSave}
              onChange={(e) => setRecalcOpenOnGlobalSave(e.target.checked)}
              className="rounded border-zinc-300 accent-[#C6A15B]"
            />
            <span>Recalcular automaticamente os acertos abertos desta semana com as novas regras</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFleetRulesOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingFleetRules}
              className="px-4 py-2 font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {savingFleetRules ? 'A guardar...' : 'Guardar Regras Globais'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 5: CÁLCULO DE PAGAMENTOS (4 PASSOS) ==================== */}
      <Modal
        open={Boolean(infoRow)}
        title="Cálculo de Pagamentos"
        onClose={() => setInfoRow(null)}
        size="md"
      >
        {infoRow && (() => {
          const uberTips = Math.round(
            (infoRow.calc.attributedMovements || [])
              .filter((m) => m.platform === 'uber')
              .reduce((acc, m) => acc + (Number(m.tips) || 0), 0) * 100
          ) / 100;
          const boltTips = Math.round(
            (infoRow.calc.attributedMovements || [])
              .filter((m) => m.platform === 'bolt')
              .reduce((acc, m) => acc + (Number(m.tips) || 0), 0) * 100
          ) / 100;
          const totalFuelAndEv =
            Math.round((infoRow.prioFrota + infoRow.prioElectric) * 100) / 100;
          const adminFee = round2(infoRow.adminAndCommissionTotal);

          return (
            <div className="space-y-3 text-xs">
              {/* Driver Context Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <div>
                  <p className="text-sm font-bold text-zinc-950 dark:text-white">
                    {infoRow.driverName}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    <span className="uppercase font-semibold">{infoRow.tvdeCategory}</span> ·{' '}
                    <span className="font-mono">{infoRow.vehiclePlate}</span> · {periodStart} a{' '}
                    {periodEnd}
                  </p>
                </div>
                <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300">
                  {infoRow.statusLabel}
                </span>
              </div>

              {/* PASSO 1: CÁLCULO DO IVA */}
              <div className="rounded-xl border-l-4 border-violet-600 bg-violet-50/70 dark:bg-violet-950/25 p-3.5 space-y-2">
                <h4 className="text-xs font-bold text-violet-900 dark:text-violet-200">
                  Passo 1: Cálculo do IVA % IVA
                </h4>
                <div className="rounded-lg bg-violet-100/80 dark:bg-violet-900/35 px-3 py-2.5 space-y-1 font-mono text-[11.5px] text-violet-950 dark:text-violet-100">
                  <div>
                    <span className="font-semibold">Base:</span>{' '}
                    {formatCurrency(infoRow.totalEarnings, language, cur)}
                  </div>
                  <div>
                    <span className="font-semibold">IVA:</span>{' '}
                    {formatCurrency(infoRow.totalEarnings, language, cur)} x {infoRow.vatPct}% ={' '}
                    <strong className="font-bold">
                      {formatCurrency(infoRow.vatAmount, language, cur)}
                    </strong>
                  </div>
                </div>
              </div>

              {/* PASSO 2: TOTAL DE GANHOS */}
              <div className="rounded-xl border-l-4 border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-2">
                <h4 className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Passo 2: Total de Ganhos
                </h4>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 font-medium">
                    <span>Receita bruta (plataformas)</span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatCurrency(infoRow.totalEarnings, language, cur)}
                    </span>
                  </div>

                  <div className="ml-1 pl-3 border-l-2 border-emerald-400/70 dark:border-emerald-700 space-y-1 text-[11.5px]">
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                      <span>Uber</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(infoRow.uber, language, cur)}
                      </span>
                    </div>
                    {uberTips > 0.009 && (
                      <div className="flex items-center justify-between pl-2 italic text-sky-600 dark:text-sky-400 text-[11px]">
                        <span>Gorjetas (incluídas)</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(uberTips, language, cur)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                      <span>Bolt</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(infoRow.bolt, language, cur)}
                      </span>
                    </div>
                    {boltTips > 0.009 && (
                      <div className="flex items-center justify-between pl-2 italic text-sky-600 dark:text-sky-400 text-[11px]">
                        <span>Gorjetas Bolt (incluídas)</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(boltTips, language, cur)}
                        </span>
                      </div>
                    )}
                    {infoRow.uberEats > 0.009 && (
                      <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                        <span>Uber Eats</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(infoRow.uberEats, language, cur)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800/70 flex items-center justify-between font-bold text-emerald-950 dark:text-emerald-100 text-[13px]">
                    <span>Total de ganhos</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(infoRow.totalEarnings, language, cur)}
                    </span>
                  </div>
                </div>
              </div>

              {/* PASSO 3: TOTAL DE DESPESAS */}
              <div className="rounded-xl border-l-4 border-red-600 bg-red-50/70 dark:bg-red-950/25 p-3.5 space-y-2">
                <h4 className="text-xs font-bold text-red-900 dark:text-red-200">
                  Passo 3: Total de Despesas
                </h4>
                <div className="space-y-1.5 text-red-800 dark:text-red-300">
                  {infoRow.vatAmount > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>IVA (do passo 1)</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.vatAmount, language, cur)}
                      </span>
                    </div>
                  )}
                  {totalFuelAndEv > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>
                        {infoRow.prioElectric > 0 && infoRow.prioFrota > 0
                          ? 'Combustível / Energia Elétrica'
                          : infoRow.prioElectric > 0
                            ? 'Carregamentos Elétricos'
                            : 'Combustível'}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(totalFuelAndEv, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.viaVerde > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Portagens</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.viaVerde, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.weeklyRent > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Aluguer</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.weeklyRent, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.slotWeeklyFee > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Taxa Semanal (Slot)</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.slotWeeklyFee, language, cur)}
                      </span>
                    </div>
                  )}
                  {adminFee > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Taxa Administrativa / Comissão</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(adminFee, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.depositDeduction > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Caução (CAU)</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.depositDeduction, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.damageCost > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Avaria / Sinistro</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.damageCost, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.advances > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Empréstimo / Adiantamento</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.advances, language, cur)}
                      </span>
                    </div>
                  )}
                  {infoRow.otherExpenses > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Outras Despesas (Financeiro)</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.otherExpenses, language, cur)}
                      </span>
                    </div>
                  )}
                  {(infoRow.discounts > 0.009 ||
                    (infoRow.settlement?.approvedFinesCost ?? infoRow.calc.approvedFinesCost ?? 0) > 0.009) && (
                    <div className="flex items-center justify-between">
                      <span>Outros Descontos / Multas</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(
                          infoRow.discounts +
                            (infoRow.settlement?.approvedFinesCost ?? infoRow.calc.approvedFinesCost ?? 0),
                          language,
                          cur
                        )}
                      </span>
                    </div>
                  )}
                  {infoRow.otherAdjustments < -0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Ajustes Negativos</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(Math.abs(infoRow.otherAdjustments), language, cur)}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-red-200 dark:border-red-800/70 flex items-center justify-between font-bold text-red-950 dark:text-red-100 text-[13px]">
                    <span>Total de despesas</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(infoRow.totalDeductions, language, cur)}
                    </span>
                  </div>
                </div>
              </div>

              {/* PASSO 4: VALOR LÍQUIDO */}
              <div className="rounded-xl border-l-4 border-sky-600 bg-sky-50/70 dark:bg-sky-950/25 p-3.5 space-y-2">
                <h4 className="text-xs font-bold text-sky-900 dark:text-sky-200">
                  Passo 4: Valor Líquido
                </h4>
                <div className="space-y-1.5 text-sky-900 dark:text-sky-200">
                  <div className="flex items-center justify-between">
                    <span>Total de ganhos (passo 2)</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCurrency(infoRow.totalEarnings, language, cur)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>- Total de despesas (passo 3)</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatCurrency(infoRow.totalDeductions, language, cur)}
                    </span>
                  </div>
                  {infoRow.otherAdjustments > 0.009 && (
                    <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300">
                      <span>+ Bónus / Crédito Extra</span>
                      <span className="font-mono font-semibold tabular-nums">
                        +{formatCurrency(infoRow.otherAdjustments, language, cur)}
                      </span>
                    </div>
                  )}
                  {Math.abs(infoRow.previousBalance) > 0.009 && (
                    <div className="flex items-center justify-between">
                      <span>Saldo Anterior Transitado</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatCurrency(infoRow.previousBalance, language, cur)}
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-sky-200 dark:border-sky-800/70 flex items-center justify-between font-bold text-[14px]">
                    <span className="text-sky-950 dark:text-white">Valor Líquido</span>
                    <span
                      className={`font-mono tabular-nums ${
                        infoRow.finalBalance >= 0
                          ? 'text-sky-700 dark:text-sky-300'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatCurrency(infoRow.finalBalance, language, cur)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Modal Footer Actions */}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(infoRow)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Emitir Recibo Semanal PDF (2 Páginas)
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ==================== MODAL 6: CONFIRMAÇÃO DE AÇÃO EM LOTE ==================== */}
      <Modal
        open={Boolean(batchConfirmModal)}
        title={
          batchConfirmModal === 'negatives'
            ? `Liquidar Negativos (${counts.negative})`
            : `Fechar a Zero (${counts.zeroToClose})`
        }
        onClose={() => setBatchConfirmModal(null)}
        size="md"
      >
        {batchConfirmModal && (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>
                {batchConfirmModal === 'negatives'
                  ? `Esta ação vai fechar os ${counts.negative} acertos com saldo negativo da semana ${periodStart} a ${periodEnd} e registar o valor em dívida no saldo acumulado de cada motorista.`
                  : `Esta ação vai fechar os ${counts.zeroToClose} motoristas sem movimento (0,00 €) da semana ${periodStart} a ${periodEnd} para manter o fecho semanal limpo.`}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchConfirmModal(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={batchBusy !== null}
                onClick={() => handleRunBatchAction(batchConfirmModal)}
                className="px-4 py-2 font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {batchBusy ? 'A processar...' : 'Confirmar Operação'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== MODAL 7: DOCUMENTO DE ORIGEM ==================== */}
      <Modal
        open={Boolean(docViewerRecord)}
        title={`Documento de Origem · ${docViewerRecord?.platform.toUpperCase() || ''}`}
        onClose={() => setDocViewerRecord(null)}
        size="lg"
      >
        {docViewerRecord && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <div>
                <span className="text-zinc-500">Ficheiro / Origem:</span>{' '}
                <strong>{docViewerRecord.sourceDocumentName || docViewerRecord.sourceType.toUpperCase()}</strong>
              </div>
              <div>
                <span className="text-zinc-500">Data / Hora:</span>{' '}
                <strong className="font-mono">
                  {(docViewerRecord.occurredAt || docViewerRecord.recordDate).replace('T', ' ').slice(0, 16)}
                </strong>
              </div>
              <div>
                <span className="text-zinc-500">Motorista:</span>{' '}
                <strong>{docViewerRecord.driverName || 'Por atribuir'}</strong>
              </div>
              <div>
                <span className="text-zinc-500">Matrícula:</span>{' '}
                <strong className="font-mono">{docViewerRecord.vehiclePlate || '—'}</strong>
              </div>
            </div>
            {docViewerRecord.sourceDocumentUrl ? (
              <iframe
                title="Documento de Origem"
                src={docViewerRecord.sourceDocumentUrl}
                className="w-full h-[380px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white"
              />
            ) : (
              <p className="text-zinc-500">
                Movimento importado de ficheiro tabular ({docViewerRecord.sourceType.toUpperCase()}). Referência:{' '}
                <span className="font-mono">
                  {docViewerRecord.externalId || docViewerRecord.externalHash}
                </span>
                .
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* ==================== MODAL 7B: SEPARAR / REATRIBUIR MOVIMENTO ==================== */}
      <Modal
        open={Boolean(splitTarget)}
        title="Separar Movimento de Motorista"
        onClose={() => {
          if (!splitBusy) setSplitTarget(null);
        }}
        size="md"
      >
        {splitTarget && (() => {
          const mv = splitTarget.record;
          const otherDrivers = drivers
            .filter((d) => d.id !== splitTarget.fromDriverId)
            .sort((a, b) => a.name.localeCompare(b.name));
          const handleConfirmSplit = async () => {
            if (!canWrite) return;
            setSplitBusy(true);
            try {
              if (splitMode === 'unassign') {
                await updateIntegrationRecord(mv.id, {
                  matchedDriverId: '',
                  driverName: mv.driverName || '',
                  attributionStatus: 'unattributed',
                  attributionReason: `Separado manualmente de ${splitTarget.fromDriverName}`,
                  matchStatus: 'unmatched',
                });
                onBanner({
                  kind: 'ok',
                  msg: `Movimento ${mv.platform.toUpperCase()} (${formatCurrency(mv.netAmount ?? mv.grossAmount, language, cur)}) desatribuído de ${splitTarget.fromDriverName}.`,
                });
                setSplitTarget(null);
                return;
              }

              if (splitMode === 'existing') {
                const target = otherDrivers.find((d) => d.id === splitExistingDriverId);
                if (!target) {
                  onBanner({ kind: 'err', msg: 'Selecione o motorista de destino.' });
                  return;
                }
                await updateIntegrationRecord(mv.id, {
                  matchedDriverId: target.id,
                  driverName: target.name,
                  attributionStatus: 'manual_override',
                  attributionReason: `Separado manualmente de ${splitTarget.fromDriverName} para ${target.name}`,
                  matchStatus: 'matched',
                });
                onBanner({
                  kind: 'ok',
                  msg: `Movimento ${mv.platform.toUpperCase()} (${formatCurrency(mv.netAmount ?? mv.grossAmount, language, cur)}) movido para ${target.name}.`,
                });
                setSplitTarget(null);
                return;
              }

              // Create a new driver and assign the separated movement to them
              const newName = splitNewName.trim();
              if (newName.length < 3) {
                onBanner({ kind: 'err', msg: 'Indique o nome completo do novo motorista.' });
                return;
              }
              const newPlate = splitNewPlate.trim().toUpperCase();
              const matchedVeh = newPlate
                ? vehicles.find((v) => v.plate.toUpperCase() === newPlate)
                : undefined;
              const extCode = (mv.driverExternalCode || '').trim();
              const newId = await saveClient({
                name: newName,
                type: 'driver',
                status: 'active',
                email: splitNewEmail.trim() || undefined,
                companyId: mv.companyId || activeCompany.id,
                tvdeProfile: {
                  tvdeCategory: 'locatario',
                  tvdeVatPct: activeCompany.rentalRules?.tvdeDefaultVatPct ?? (activeCompany.country === 'BR' ? 0 : 6),
                  uberCode: mv.platform === 'uber' && extCode ? extCode : undefined,
                  boltCode: mv.platform === 'bolt' && extCode ? extCode : undefined,
                  uberEatsCode: mv.platform === 'uber_eats' && extCode ? extCode : undefined,
                  currentVehicleId: matchedVeh?.id,
                  currentVehiclePlate: matchedVeh?.plate || newPlate || undefined,
                },
                notes: `Criado ao separar movimento ${mv.platform.toUpperCase()} de ${splitTarget.fromDriverName}.`,
              });
              if (!newId) {
                throw new Error('Não foi possível criar a ficha do novo motorista.');
              }
              await updateIntegrationRecord(mv.id, {
                matchedDriverId: newId,
                driverName: newName,
                vehiclePlate: newPlate || mv.vehiclePlate,
                matchedVehicleId: matchedVeh?.id || mv.matchedVehicleId,
                attributionStatus: 'manual_override',
                attributionReason: `Separado manualmente de ${splitTarget.fromDriverName} para nova ficha (${newName})`,
                matchStatus: 'matched',
              });
              onBanner({
                kind: 'ok',
                msg: `Novo motorista "${newName}" criado e movimento ${mv.platform.toUpperCase()} (${formatCurrency(mv.netAmount ?? mv.grossAmount, language, cur)}) separado com sucesso.`,
              });
              setSplitTarget(null);
            } catch (err) {
              onBanner({
                kind: 'err',
                msg: err instanceof Error ? err.message : 'Erro ao separar movimento.',
              });
            } finally {
              setSplitBusy(false);
            }
          };

          return (
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold uppercase text-zinc-900 dark:text-white">
                    {mv.platform.replace('_', ' ')} · {(mv.occurredAt || mv.recordDate).slice(0, 10)}
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(mv.netAmount ?? mv.grossAmount, language, cur)}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  Atualmente em: <strong className="text-zinc-800 dark:text-zinc-200">{splitTarget.fromDriverName}</strong>
                </p>
                {mv.notes && (
                  <p className="text-[11px] text-zinc-500 break-words">{mv.notes}</p>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSplitMode('new')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    splitMode === 'new'
                      ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-zinc-950 dark:text-white'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Novo motorista</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('existing')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    splitMode === 'existing'
                      ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-zinc-950 dark:text-white'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>Mover p/ existente</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('unassign')}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    splitMode === 'unassign'
                      ? 'border-red-400 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Desatribuir</span>
                </button>
              </div>

              {splitMode === 'new' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Nome completo do novo motorista *
                    </label>
                    <input
                      type="text"
                      value={splitNewName}
                      onChange={(e) => setSplitNewName(e.target.value)}
                      placeholder="Ex.: Antonio Fernando Oliveira Lima"
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                        E-mail (opcional)
                      </label>
                      <input
                        type="email"
                        value={splitNewEmail}
                        onChange={(e) => setSplitNewEmail(e.target.value)}
                        placeholder="motorista@email.com"
                        className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                        Matrícula (opcional)
                      </label>
                      <input
                        type="text"
                        value={splitNewPlate}
                        onChange={(e) => setSplitNewPlate(e.target.value.toUpperCase())}
                        placeholder="Ex.: CE-84-ET"
                        className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    O código da plataforma{mv.driverExternalCode ? ` (${mv.driverExternalCode})` : ''} e o e-mail ficam gravados na nova ficha para manter futuras importações separadas automaticamente.
                  </p>
                </div>
              )}

              {splitMode === 'existing' && (
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Selecionar motorista correto *
                  </label>
                  <select
                    value={splitExistingDriverId}
                    onChange={(e) => setSplitExistingDriverId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                  >
                    <option value="">Escolher motorista...</option>
                    {otherDrivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                        {d.email ? ` · ${d.email}` : ''}
                        {d.tvdeProfile?.currentVehiclePlate ? ` · ${d.tvdeProfile.currentVehiclePlate}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {splitMode === 'unassign' && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  O movimento será removido de <strong>{splitTarget.fromDriverName}</strong> e ficará como <strong>Por atribuir</strong> na Central de Integrações.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <button
                  type="button"
                  disabled={splitBusy}
                  onClick={() => setSplitTarget(null)}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={splitBusy}
                  onClick={handleConfirmSplit}
                  className="px-4 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  {splitBusy
                    ? 'A guardar...'
                    : splitMode === 'new'
                      ? 'Criar ficha e separar'
                      : splitMode === 'existing'
                        ? 'Mover movimento'
                        : 'Desatribuir'}
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ==================== MODAL 8: BUSCAR & ATRIBUIR DESPESAS DO MOTORISTA ==================== */}
      <Modal
        open={Boolean(expenseSearchRow)}
        title={`Buscar Despesas · ${expenseSearchRow?.driverName || ''}`}
        onClose={() => setExpenseSearchDriverId(null)}
        size="xl"
      >
        {expenseSearchRow && (() => {
          const calc = expenseSearchRow.calc;
          const q = expenseSearchQuery.trim().toLowerCase();
          const startDateObj = new Date(`${periodStart}T12:00:00Z`);
          const wideStart = Number.isNaN(startDateObj.getTime())
            ? periodStart
            : new Date(startDateObj.getTime() - 30 * 86400000).toISOString().slice(0, 10);
          const endDateObj = new Date(`${periodEnd}T12:00:00Z`);
          const wideEnd = Number.isNaN(endDateObj.getTime())
            ? periodEnd
            : new Date(endDateObj.getTime() + 7 * 86400000).toISOString().slice(0, 10);

          const attributedExpenses = calc.attributedMovements.filter((m) =>
            ['via_verde', 'prio', 'prio_electric', 'galp'].includes(m.platform)
          );
          const attributedIdSet = new Set(attributedExpenses.map((m) => m.id));

          const candidateUnattributed = effectiveRecords
            .filter((r) => {
              if (r.deletedAt) return false;
              if (!['via_verde', 'prio', 'prio_electric', 'galp'].includes(r.platform)) return false;
              if (attributedIdSet.has(r.id)) return false;
              const isUnassigned =
                r.attributionStatus === 'unattributed' || !r.matchedDriverId;
              if (!isUnassigned) return false;
              const d = (r.recordDate || '').slice(0, 10);
              if (expenseWideDates) {
                if (d < wideStart || d > wideEnd) return false;
              } else {
                if (d < periodStart || d > periodEnd) return false;
              }
              if (expensePlatformFilter !== 'all' && r.platform !== expensePlatformFilter) {
                return false;
              }
              if (q) {
                const hay = [
                  r.vehiclePlate,
                  r.cardOrIdentifier,
                  r.stationOrLocation,
                  r.notes,
                  r.driverName,
                  r.companyId ? companyNameMap.get(r.companyId) : '',
                ]
                  .filter(Boolean)
                  .join(' ')
                  .toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            })
            .sort((a, b) => (b.recordDate || '').localeCompare(a.recordDate || ''));

          const hasStaleOpenSettlement =
            Boolean(expenseSearchRow.settlement) &&
            expenseSearchRow.settlement?.status !== 'settled' &&
            !expenseSearchRow.settlement?.weekClosed &&
            (Math.abs(calc.viaVerdeDriverCost - expenseSearchRow.viaVerde) > 0.009 ||
              Math.abs(calc.prioFuelDriverCost - expenseSearchRow.prioFrota) > 0.009 ||
              Math.abs(calc.prioElectricDriverCost - expenseSearchRow.prioElectric) > 0.009 ||
              Math.abs(calc.otherDriverExpensesTotal - expenseSearchRow.otherExpenses) > 0.009);

          return (
            <div className="space-y-4 text-xs">
              {/* Driver Linked Vehicles & Cards Summary */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="font-semibold text-zinc-950 dark:text-white">
                    Período: <span className="font-mono">{periodStart} a {periodEnd}</span>
                  </div>
                  <div className="text-[11px] text-zinc-500 flex flex-wrap items-center gap-2">
                    <span>
                      Matrículas:{' '}
                      <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                        {calc.resolvedPlates.length > 0 ? calc.resolvedPlates.join(', ') : 'Nenhuma vinculada'}
                      </strong>
                    </span>
                    <span>·</span>
                    <span>
                      Cartões (Contrato / Frota):{' '}
                      <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                        {calc.resolvedCardCodes.length > 0 ? calc.resolvedCardCodes.join(', ') : 'Nenhum vinculado'}
                      </strong>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-red-600 dark:text-red-400">
                    Comb/EV: <strong>{formatCurrency(calc.prioFuelDriverCost + calc.prioElectricDriverCost, language, cur)}</strong>
                  </span>
                  <span className="text-red-600 dark:text-red-400">
                    Via Verde: <strong>{formatCurrency(calc.viaVerdeDriverCost, language, cur)}</strong>
                  </span>
                  <span className="text-red-600 dark:text-red-400">
                    Multas/Outras: <strong>{formatCurrency(calc.otherDriverExpensesTotal + calc.approvedFinesCost, language, cur)}</strong>
                  </span>
                </div>
              </div>

              {hasStaleOpenSettlement && canWrite && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-amber-800 dark:text-amber-300 font-medium">
                    Foram detetadas novas despesas que ainda não estão gravadas no acerto aberto deste motorista.
                  </span>
                  <button
                    type="button"
                    disabled={busyDriverId === expenseSearchRow.driverId}
                    onClick={() => handleGenerateOrUpdateSettlement(expenseSearchRow)}
                    className="px-3 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer disabled:opacity-40"
                  >
                    {busyDriverId === expenseSearchRow.driverId ? 'A atualizar...' : 'Atualizar Acerto Agora'}
                  </button>
                </div>
              )}

              {/* Section A: Expenses Already Attributed / Detected */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-zinc-900 dark:text-white">
                  Despesas Associadas nesta Semana ({attributedExpenses.length + (calc.otherExpenseItems?.length || 0)})
                </h4>
                {attributedExpenses.length === 0 && (calc.otherExpenseItems?.length || 0) === 0 ? (
                  <p className="text-[11px] text-zinc-500 p-3 rounded-lg border border-dashed border-zinc-200 dark:border-zinc-800">
                    Ainda sem despesas de Via Verde, combustível ou outras associadas a este motorista nesta semana. Use a pesquisa abaixo para atribuir movimentos por atribuir.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-[11px]">
                      <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-500 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left">Data</th>
                          <th className="px-2.5 py-1.5 text-left">Tipo / Empresa</th>
                          <th className="px-2.5 py-1.5 text-left">Cartão / Matrícula / Descrição</th>
                          <th className="px-2.5 py-1.5 text-right">Valor</th>
                          {canWrite && <th className="px-2.5 py-1.5 text-right">Ação</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {attributedExpenses.map((m) => (
                          <tr key={m.id}>
                            <td className="px-2.5 py-1.5 font-mono">{m.recordDate}</td>
                            <td className="px-2.5 py-1.5">
                              <span className="font-semibold uppercase">{m.platform.replace('_', ' ')}</span>
                              {m.companyId && m.companyId !== activeCompany.id && (
                                <span className="ml-1 text-[10px] text-amber-600 dark:text-amber-400">
                                  · {companyNameMap.get(m.companyId) || 'Grupo'}
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-400">
                              {[m.vehiclePlate, m.cardOrIdentifier, m.stationOrLocation || m.notes]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                              -{formatCurrency(Math.abs(m.netAmount || m.grossAmount), language, cur)}
                            </td>
                            {canWrite && (
                              <td className="px-2.5 py-1.5 text-right">
                                <button
                                  type="button"
                                  disabled={assigningRecordId === m.id}
                                  onClick={() => handleUnassignExpenseFromDriver(m)}
                                  className="text-[11px] text-zinc-500 hover:text-red-600 underline cursor-pointer disabled:opacity-40"
                                >
                                  Remover
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                        {(calc.otherExpenseItems || []).map((it) => (
                          <tr key={it.id} className="bg-amber-50/30 dark:bg-amber-950/10">
                            <td className="px-2.5 py-1.5 font-mono">{it.date}</td>
                            <td className="px-2.5 py-1.5 font-semibold uppercase text-amber-700 dark:text-amber-400">
                              {it.category === 'toll'
                                ? 'PORTAGEM'
                                : it.category === 'fine'
                                  ? 'MULTA'
                                  : it.category === 'fuel'
                                    ? 'COMBUSTÍVEL'
                                    : 'OUTRA DESP.'}
                            </td>
                            <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-400">
                              {it.description}
                              {it.vehiclePlate ? ` · ${it.vehiclePlate}` : ''}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                              -{formatCurrency(it.amount, language, cur)}
                            </td>
                            {canWrite && (
                              <td className="px-2.5 py-1.5 text-right text-[10px] text-zinc-400">
                                Automático
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Section B: Search Unattributed Movements Across Group Companies */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-zinc-900 dark:text-white">
                    Movimentos por Atribuir (Via Verde, PRIO, Galp) — {candidateUnattributed.length} encontrado(s)
                  </h4>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expenseWideDates}
                      onChange={(e) => setExpenseWideDates(e.target.checked)}
                      className="rounded accent-[#C6A15B]"
                    />
                    <span>Alargar pesquisa (últimos 30 dias)</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <div className="sm:col-span-8 relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={expenseSearchQuery}
                      onChange={(e) => setExpenseSearchQuery(e.target.value)}
                      placeholder="Pesquisar por matrícula, cartão PRIO/Galp, tag Via Verde, posto ou empresa..."
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <select
                      value={expensePlatformFilter}
                      onChange={(e) =>
                        setExpensePlatformFilter(e.target.value as typeof expensePlatformFilter)
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="all">Todas as plataformas</option>
                      <option value="via_verde">Via Verde (Portagens)</option>
                      <option value="prio">PRIO Frota (Combustível)</option>
                      <option value="prio_electric">PRIO Electric (EV)</option>
                      <option value="galp">Galp Frota</option>
                    </select>
                  </div>
                </div>

                {candidateUnattributed.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 p-4 text-center rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    Nenhum movimento por atribuir encontrado com estes filtros. Experimente marcar “Alargar pesquisa (últimos 30 dias)” ou importar extratos Via Verde / PRIO nas Integrações.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <table className="w-full text-[11px]">
                      <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-500 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-1.5 text-left">Data</th>
                          <th className="px-2.5 py-1.5 text-left">Plataforma / Empresa</th>
                          <th className="px-2.5 py-1.5 text-left">Matrícula / Cartão / Posto</th>
                          <th className="px-2.5 py-1.5 text-right">Valor</th>
                          {canWrite && <th className="px-2.5 py-1.5 text-right">Atribuir</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {candidateUnattributed.slice(0, 60).map((rec) => (
                          <tr key={rec.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                            <td className="px-2.5 py-1.5 font-mono">{rec.recordDate}</td>
                            <td className="px-2.5 py-1.5">
                              <span className="font-semibold uppercase">
                                {rec.platform.replace('_', ' ')}
                              </span>
                              {rec.companyId && (
                                <div className="text-[10px] text-zinc-500">
                                  {companyNameMap.get(rec.companyId) || 'Empresa'}
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-400">
                              <div className="font-mono text-zinc-900 dark:text-zinc-200">
                                {[rec.vehiclePlate, rec.cardOrIdentifier].filter(Boolean).join(' · ') || 'Sem matrícula/cartão'}
                              </div>
                              <div className="text-[10px] text-zinc-500 truncate max-w-[260px]">
                                {rec.stationOrLocation || rec.notes || '—'}
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                              -{formatCurrency(Math.abs(rec.netAmount || rec.grossAmount), language, cur)}
                            </td>
                            {canWrite && (
                              <td className="px-2.5 py-1.5 text-right">
                                <button
                                  type="button"
                                  disabled={assigningRecordId === rec.id}
                                  onClick={() => handleAssignExpenseToDriver(rec, expenseSearchRow)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                                >
                                  <Link2 className="w-3 h-3" />
                                  <span>{assigningRecordId === rec.id ? '...' : 'Atribuir'}</span>
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ==================== MODAL 9: FECHAMENTO SEMANAL COMPLETO DO MOTORISTA ==================== */}
      <Modal
        open={Boolean(closingRow)}
        title={`Fechamento Semanal do Motorista · ${formatIsoToPt(periodStart)} a ${formatIsoToPt(periodEnd)}`}
        onClose={() => setClosingDriverId(null)}
        size="xl"
      >
        {closingRow && (
          <div className="space-y-4 text-xs">
            {/* Driver & Plate Header Selector */}
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-6">
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                  Motorista
                </label>
                <select
                  value={closingRow.driverId}
                  onChange={(e) => {
                    const nextRow = gridRows.find((r) => r.driverId === e.target.value);
                    if (nextRow) {
                      setClosingDriverId(nextRow.driverId);
                      hydrateClosingFormFromRow(nextRow, false);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                >
                  {gridRows.map((r) => (
                    <option key={r.driverId} value={r.driverId}>
                      {r.driverName} {r.vehiclePlate !== '—' ? `(${r.vehiclePlate})` : ''} —{' '}
                      {formatCurrency(r.finalBalance, language, cur)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                  Matrícula / Placa
                </label>
                <input
                  type="text"
                  value={closingForm.vehiclePlate}
                  onChange={(e) =>
                    setClosingForm((f) => ({ ...f, vehiclePlate: e.target.value.toUpperCase() }))
                  }
                  placeholder="BJ-13-AX"
                  className="w-full px-3 py-2 font-mono font-semibold uppercase rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                />
              </div>
              <div className="md:col-span-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => hydrateClosingFormFromRow(closingRow, true)}
                  title="Repor valores automáticos a partir dos extratos Uber, Bolt, Cartão e Via Verde desta semana"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Buscar Extratos</span>
                </button>
              </div>
            </div>

            {/* Section 1: GANHOS (+) */}
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/15 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                  1. Ganhos da Semana (+)
                </h4>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                  Total Ganhos: {formatCurrency(closingComputed.totalGanhos, language, cur)}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    UBER (+)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.uber}
                    onChange={(e) => setClosingForm((f) => ({ ...f, uber: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-emerald-200 dark:border-emerald-800 text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    BOLT (+)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.bolt}
                    onChange={(e) => setClosingForm((f) => ({ ...f, bolt: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-emerald-200 dark:border-emerald-800 text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    OUTROS (+)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.otherCredits}
                    onChange={(e) => setClosingForm((f) => ({ ...f, otherCredits: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-emerald-200 dark:border-emerald-800 text-zinc-950 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: DEDUÇÕES (-) */}
            <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/35 dark:bg-red-950/15 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-red-800 dark:text-red-300">
                  2. Descontos e Despesas da Semana (-)
                </h4>
                <span className="font-mono font-bold text-red-700 dark:text-red-300">
                  Total Deduções: -{formatCurrency(closingComputed.totalDeducoes, language, cur)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-amber-800 dark:text-amber-300 mb-1">
                    LOCAÇÃO
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.locacao}
                    onChange={(e) => setClosingForm((f) => ({ ...f, locacao: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-zinc-950 dark:text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-red-700 dark:text-red-300">
                      TX ADM
                    </label>
                    <button
                      type="button"
                      onClick={() => handleApplyClosingTxAdmPct(6)}
                      title="Calcular 6% sobre Uber + Bolt"
                      className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 hover:bg-red-200 cursor-pointer"
                    >
                      6% Auto
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.txAdm}
                    onChange={(e) => setClosingForm((f) => ({ ...f, txAdm: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    CARTÃO (PRIO/EV)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.cartao}
                    onChange={(e) => setClosingForm((f) => ({ ...f, cartao: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    VIA (Via Verde)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.via}
                    onChange={(e) => setClosingForm((f) => ({ ...f, via: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    CAU (Caução)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.cau}
                    onChange={(e) => setClosingForm((f) => ({ ...f, cau: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    AVARIA
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.avaria}
                    onChange={(e) => setClosingForm((f) => ({ ...f, avaria: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    EMPRÉSTIM
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.emprestimo}
                    onChange={(e) => setClosingForm((f) => ({ ...f, emprestimo: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-red-700 dark:text-red-300 mb-1">
                    OUTROS (-)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={closingForm.outrosDebitos}
                    onChange={(e) => setClosingForm((f) => ({ ...f, outrosDebitos: e.target.value }))}
                    className="w-full px-3 py-2 font-mono text-sm font-semibold rounded-lg bg-white dark:bg-zinc-950 border border-red-200 dark:border-red-900 text-zinc-950 dark:text-white focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Saldo Anterior & Observações */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4">
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Saldo Anterior (+/-)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={closingForm.previousBalance}
                  onChange={(e) => setClosingForm((f) => ({ ...f, previousBalance: e.target.value }))}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="sm:col-span-8">
                <label className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Observações / Motivo do Fechamento
                </label>
                <input
                  type="text"
                  value={closingForm.note}
                  onChange={(e) => setClosingForm((f) => ({ ...f, note: e.target.value }))}
                  placeholder="Ex.: Avaria para-choques, dívida semana anterior, desconto autorizado..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            {/* Live Final Closing Summary Banner */}
            <div
              className={`p-4 rounded-xl border-2 flex flex-wrap items-center justify-between gap-3 ${
                closingComputed.totalFechamento >= 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-400 dark:border-red-700'
              }`}
            >
              <div className="space-y-0.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-300">
                  Total do Fechamento Semanal ({closingRow.driverName})
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400 font-mono">
                  {formatCurrency(closingComputed.totalGanhos, language, cur)} (Ganhos) −{' '}
                  {formatCurrency(closingComputed.totalDeducoes, language, cur)} (Deduções)
                  {Math.abs(closingComputed.previousBalance) > 0.009
                    ? ` + ${formatCurrency(closingComputed.previousBalance, language, cur)} (Saldo Ant.)`
                    : ''}
                </div>
              </div>
              <div className="text-right">
                <div
                  className={`text-2xl font-mono font-bold tabular-nums ${
                    closingComputed.totalFechamento >= 0
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-red-700 dark:text-red-300'
                  }`}
                >
                  {formatCurrency(closingComputed.totalFechamento, language, cur)}
                </div>
                <div className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  {closingComputed.totalFechamento > 0.009
                    ? 'A pagar ao motorista'
                    : closingComputed.totalFechamento < -0.009
                      ? 'Saldo negativo · A receber do motorista'
                      : 'Fecho a zero'}
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  const c = closingComputed;
                  const origFuelSum = round2(closingRow.prioFrota + closingRow.prioElectric);
                  const keepSplit = Math.abs(c.cartao - origFuelSum) < 0.01;
                  handleDownloadPdf({
                    ...closingRow,
                    vehiclePlate: closingForm.vehiclePlate.trim().toUpperCase() || closingRow.vehiclePlate,
                    uber: c.uber,
                    bolt: c.bolt,
                    uberEats: 0,
                    totalEarnings: round2(c.uber + c.bolt),
                    totalCredits: c.otherCredits,
                    otherAdjustments: c.otherCredits,
                    weeklyRent: c.locacao,
                    slotWeeklyFee: 0,
                    rentAndSlotTotal: c.locacao,
                    vatAmount: 0,
                    adminAndCommissionTotal: c.txAdm,
                    txAdmTotal: c.txAdm,
                    prioFrota: keepSplit ? closingRow.prioFrota : c.cartao,
                    prioElectric: keepSplit ? closingRow.prioElectric : 0,
                    viaVerde: c.via,
                    depositDeduction: c.cau,
                    damageCost: c.avaria,
                    advances: c.emprestimo,
                    otherDebitsTotal: c.outrosDebitos,
                    previousBalance: c.previousBalance,
                    totalDeductions: c.totalDeducoes,
                    finalBalance: c.totalFechamento,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5 text-[#9A7732]" />
                <span>Recibo PDF</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setClosingDriverId(null)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingClosing !== null}
                  onClick={() => handleSaveDriverClosing('draft')}
                  className="px-4 py-2 font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-white hover:border-[#C6A15B] disabled:opacity-50 cursor-pointer"
                >
                  {savingClosing === 'draft' ? 'A guardar...' : 'Guardar Rascunho'}
                </button>
                <button
                  type="button"
                  disabled={savingClosing !== null}
                  onClick={() => handleSaveDriverClosing('confirm')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>
                    {savingClosing === 'confirm'
                      ? 'A confirmar...'
                      : 'Guardar & Confirmar Fechamento'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
