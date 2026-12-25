import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileDown,
  FileText,
  MessageCircle,
  Plus,
  Search,
  Wallet,
  CheckCircle2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import type { Client, Contract, DriverSettlement } from '../types/erp';
import {
  Frota360SettlementGridRow,
  TvdeFleetRuleDefaults,
  buildFrota360SettlementGrid,
} from '../lib/fleetConnectorsEngine';
import {
  exportToPDF,
  exportWeeklyDriverReceiptPDF,
} from '../lib/exportUtils';
import { Modal } from './Modal';
import { SialovIntegrationPanel } from './SialovIntegrationPanel';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function formatPtDate(iso?: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function getSundayFromAnyDate(iso?: string): string {
  const base = iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) {
    const now = new Date();
    const day = now.getDay();
    now.setDate(now.getDate() + (day === 0 ? 0 : 7 - day));
    return now.toISOString().slice(0, 10);
  }
  const day = base.getUTCDay();
  base.setUTCDate(base.getUTCDate() + (day === 0 ? 0 : 7 - day));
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
  if (Number.isNaN(d.getTime())) return getSundayFromAnyDate();
  d.setUTCDate(d.getUTCDate() + deltaWeeks * 7);
  return d.toISOString().slice(0, 10);
}

function buildDriverLabelWithNif(name: string, nif?: string): string {
  const cleanNif = (nif || '').trim();
  return cleanNif ? `${name.toUpperCase()} / ${cleanNif}` : name.toUpperCase();
}

function cleanPhoneForWhatsapp(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.startsWith('9')) return `351${digits}`;
  return digits;
}

const REPORT_ITEM_OPTIONS = [
  { key: 'ALL', label: 'TODOS / 999999' },
  { key: 'uber', label: 'UBER (+)' },
  { key: 'bolt', label: 'BOLT (+)' },
  { key: 'uber_eats', label: 'UBER EATS (+)' },
  { key: 'rent', label: 'ALUGUER BASE (-)' },
  { key: 'tx_adm', label: 'TX ADM / IVA (-)' },
  { key: 'prio', label: 'CARTÃO PRIO FROTA (-)' },
  { key: 'prio_electric', label: 'PRIO ELÉTRICO (-)' },
  { key: 'via_verde', label: 'VIA VERDE (-)' },
  { key: 'damage', label: 'AVARIA (-)' },
  { key: 'deposit', label: 'CAUÇÃO (-)' },
  { key: 'advances', label: 'EMPRÉSTIMO (-)' },
  { key: 'other_debits', label: 'OUTROS (-)' },
  { key: 'other_credits', label: 'OUTROS (+)' },
] as const;

type LaunchKind =
  | 'damage'
  | 'deposit'
  | 'advances'
  | 'other_debits'
  | 'other_credits';

const LAUNCH_LABELS: Record<LaunchKind, { label: string; sign: '+' | '-' }> = {
  damage: { label: 'Avaria / Sinistro', sign: '-' },
  deposit: { label: 'Caução', sign: '-' },
  advances: { label: 'Empréstimo / Adiantamento', sign: '-' },
  other_debits: { label: 'Multa / Outros Débitos', sign: '-' },
  other_credits: { label: 'Bónus / Outros Créditos', sign: '+' },
};

interface SialovContractRow {
  rowKey: string;
  contractId?: string;
  displayId: string;
  plate: string;
  statusLabel: 'ABERTO' | 'FECHADO' | 'SEM CONTRATO';
  startDate?: string;
  nextClosingSunday: string;
  baseRent: number;
  driver: Client;
  driverLabel: string;
  fleetCard: string;
  gridRow?: Frota360SettlementGridRow;
}

export const TvdeSialovHub: React.FC<{
  drivers: Client[];
  initialPeriodEnd?: string;
  onBanner: (banner: { kind: 'ok' | 'err'; msg: string }) => void;
  onNewContract?: () => void;
  onOpenDriverSettlementDetail?: (periodStart: string, periodEnd: string) => void;
}> = ({
  drivers,
  initialPeriodEnd,
  onBanner,
  onNewContract,
  onOpenDriverSettlementDetail,
}) => {
  const {
    activeCompany,
    contracts,
    groupContracts,
    integrationRecords,
    groupIntegrationRecords,
    driverSettlements,
    groupDriverSettlements,
    driverAssignments,
    groupDriverAssignments,
    fleetCardAssignments,
    groupFleetCardAssignments,
    trafficFinesTolls,
    groupTrafficFinesTolls,
    transactions,
    groupTransactions,
    vehicles,
    language,
    canWrite,
    saveDriverSettlement,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const [closingSunday, setClosingSunday] = useState<string>(() =>
    getSundayFromAnyDate(initialPeriodEnd)
  );
  const { start: periodStart, end: periodEnd } = useMemo(
    () => getWeekBoundsFromSunday(closingSunday),
    [closingSunday]
  );

  // Column filters (Sialov-style)
  const [filterId, setFilterId] = useState('');
  const [filterPlate, setFilterPlate] = useState('');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ABERTO' | 'FECHADO' | 'SEM CONTRATO'>('ALL');
  const [filterDriver, setFilterDriver] = useState('');
  const [filterCard, setFilterCard] = useState('');
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);

  // Modals
  const [integModalOpen, setIntegModalOpen] = useState(false);
  const [integModalMode, setIntegModalMode] = useState<'files' | 'api'>('files');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  const [launchModalOpen, setLaunchModalOpen] = useState(false);
  const [launchDriverId, setLaunchDriverId] = useState('');
  const [launchKind, setLaunchKind] = useState<LaunchKind>('other_debits');
  const [launchAmount, setLaunchAmount] = useState('');
  const [launchNote, setLaunchNote] = useState('');
  const [launchBusy, setLaunchBusy] = useState(false);

  const [statementModalOpen, setStatementModalOpen] = useState(false);
  const [reportType, setReportType] = useState<'individual' | 'general'>('individual');
  const [reportDriverId, setReportDriverId] = useState<string>('ALL');
  const [reportItemKey, setReportItemKey] = useState<string>('ALL');
  const [copiedNotice, setCopiedNotice] = useState('');

  const fleetDefaults: TvdeFleetRuleDefaults = useMemo(
    () => ({
      vatPct:
        activeCompany.rentalRules?.tvdeDefaultVatPct ??
        (activeCompany.country === 'BR' ? 0 : 6),
      tenantFeePct:
        activeCompany.rentalRules?.tvdeDefaultTenantFeePct ?? 0,
      slotWeeklyFee:
        activeCompany.rentalRules?.tvdeDefaultSlotWeeklyFee ?? 50,
    }),
    [activeCompany]
  );

  // Cross-company records merged cleanly so Uber/Bolt/PRIO/Via Verde always match
  const effectiveRecords = useMemo(
    () => (groupIntegrationRecords.length >= integrationRecords.length ? groupIntegrationRecords : integrationRecords),
    [groupIntegrationRecords, integrationRecords]
  );
  const effectiveContracts = useMemo(
    () => (groupContracts.length >= contracts.length ? groupContracts : contracts),
    [groupContracts, contracts]
  );
  const effectiveSettlements = useMemo(
    () => (groupDriverSettlements.length >= driverSettlements.length ? groupDriverSettlements : driverSettlements),
    [groupDriverSettlements, driverSettlements]
  );
  const effectiveAssignments = useMemo(
    () => (groupDriverAssignments.length >= driverAssignments.length ? groupDriverAssignments : driverAssignments),
    [groupDriverAssignments, driverAssignments]
  );
  const effectiveCards = useMemo(
    () => (groupFleetCardAssignments.length >= fleetCardAssignments.length ? groupFleetCardAssignments : fleetCardAssignments),
    [groupFleetCardAssignments, fleetCardAssignments]
  );
  const effectiveFines = useMemo(
    () => (groupTrafficFinesTolls.length >= trafficFinesTolls.length ? groupTrafficFinesTolls : trafficFinesTolls),
    [groupTrafficFinesTolls, trafficFinesTolls]
  );
  const effectiveTxs = useMemo(
    () => (groupTransactions.length >= transactions.length ? groupTransactions : transactions),
    [groupTransactions, transactions]
  );

  // Build weekly grid via exact existing calculation engine (zero drift from TvdePaymentsBoard)
  const gridRows = useMemo(
    () =>
      buildFrota360SettlementGrid({
        drivers,
        periodStart,
        periodEnd,
        records: effectiveRecords,
        existingSettlements: effectiveSettlements,
        fleetDefaults,
        contracts: effectiveContracts,
        driverAssignments: effectiveAssignments,
        fleetCardAssignments: effectiveCards,
        trafficFinesTolls: effectiveFines,
        transactions: effectiveTxs,
      }),
    [
      drivers,
      periodStart,
      periodEnd,
      effectiveRecords,
      effectiveSettlements,
      fleetDefaults,
      effectiveContracts,
      effectiveAssignments,
      effectiveCards,
      effectiveFines,
      effectiveTxs,
    ]
  );

  const gridByDriverId = useMemo(() => {
    const m = new Map<string, Frota360SettlementGridRow>();
    for (const gr of gridRows) m.set(gr.driverId, gr);
    return m;
  }, [gridRows]);

  // Build Sialov-style "Contratos TVDE" table combining active contracts + TVDE drivers
  const tableRows: SialovContractRow[] = useMemo(() => {
    const rows: SialovContractRow[] = [];
    const seenDriverIds = new Set<string>();

    const tvdeContracts = effectiveContracts
      .filter((c) => !c.deletedAt && c.status !== 'cancelled')
      .sort((a, b) => {
        const na = Number((a.contractNumber || '').replace(/\D/g, '')) || 0;
        const nb = Number((b.contractNumber || '').replace(/\D/g, '')) || 0;
        if (nb !== na) return nb - na;
        return (b.startDate || '').localeCompare(a.startDate || '');
      });

    for (const ct of tvdeContracts) {
      const driver = drivers.find((d) => d.id === ct.clientId);
      if (!driver) continue;
      seenDriverIds.add(driver.id);
      const gr = gridByDriverId.get(driver.id);
      const cardCode =
        ct.fuelCardNumber ||
        effectiveCards.find((fc) => !fc.deletedAt && fc.driverId === driver.id)?.cardOrIdentifier ||
        gr?.calc.resolvedCardCodes?.[0] ||
        '';
      const weeklyBase =
        gr?.weeklyRent ||
        gr?.slotWeeklyFee ||
        0;
      const isClosedWeek = Boolean(gr?.settlement?.weekClosed);
      rows.push({
        rowKey: `ct_${ct.id}`,
        contractId: ct.id,
        displayId: ct.contractNumber || ct.id.slice(-4),
        plate: (ct.vehiclePlate || gr?.vehiclePlate || '—').toUpperCase(),
        statusLabel: isClosedWeek || ct.status === 'completed' ? 'FECHADO' : 'ABERTO',
        startDate: ct.startDate,
        nextClosingSunday: periodEnd,
        baseRent: weeklyBase,
        driver,
        driverLabel: buildDriverLabelWithNif(driver.name, driver.nif),
        fleetCard: cardCode,
        gridRow: gr,
      });
    }

    // Add remaining TVDE drivers who don't yet have a formal contract
    for (const drv of drivers) {
      if (drv.deletedAt || seenDriverIds.has(drv.id)) continue;
      const gr = gridByDriverId.get(drv.id);
      const cardCode =
        effectiveCards.find((fc) => !fc.deletedAt && fc.driverId === drv.id)?.cardOrIdentifier ||
        gr?.calc.resolvedCardCodes?.[0] ||
        '';
      const isClosedWeek = Boolean(gr?.settlement?.weekClosed);
      rows.push({
        rowKey: `drv_${drv.id}`,
        displayId: drv.clientCode || '—',
        plate: (drv.tvdeProfile?.currentVehiclePlate || gr?.vehiclePlate || '—').toUpperCase(),
        statusLabel: isClosedWeek ? 'FECHADO' : 'SEM CONTRATO',
        startDate: undefined,
        nextClosingSunday: periodEnd,
        baseRent: gr?.weeklyRent || gr?.slotWeeklyFee || 0,
        driver: drv,
        driverLabel: buildDriverLabelWithNif(drv.name, drv.nif),
        fleetCard: cardCode,
        gridRow: gr,
      });
    }

    return rows;
  }, [effectiveContracts, effectiveCards, drivers, gridByDriverId, periodEnd]);

  // Apply column filters
  const filteredRows = useMemo(() => {
    const qId = filterId.trim().toLowerCase();
    const qPl = filterPlate.trim().toLowerCase();
    const qDrv = filterDriver.trim().toLowerCase();
    const qCard = filterCard.trim().toLowerCase();
    return tableRows.filter((r) => {
      if (qId && !r.displayId.toLowerCase().includes(qId)) return false;
      if (qPl && !r.plate.toLowerCase().includes(qPl)) return false;
      if (filterStatus !== 'ALL' && r.statusLabel !== filterStatus) return false;
      if (qDrv && !r.driverLabel.toLowerCase().includes(qDrv)) return false;
      if (qCard && !r.fleetCard.toLowerCase().includes(qCard)) return false;
      return true;
    });
  }, [tableRows, filterId, filterPlate, filterStatus, filterDriver, filterCard]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const pagedRows = useMemo(
    () => filteredRows.slice((page - 1) * pageSize, page * pageSize),
    [filteredRows, page, pageSize]
  );

  // Save a single DriverSettlement from a Frota360SettlementGridRow
  const buildSettlementPayload = (
    gr: Frota360SettlementGridRow,
    overrides?: Partial<DriverSettlement>,
    markClosed?: boolean
  ): Omit<DriverSettlement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => {
    const ex = gr.settlement;
    const damageCost = overrides?.damageCost ?? ex?.damageCost ?? gr.damageCost ?? 0;
    const depositDeduction = overrides?.depositDeduction ?? ex?.depositDeduction ?? gr.depositDeduction ?? 0;
    const advances = overrides?.advances ?? ex?.advances ?? gr.advances ?? 0;
    const otherDebits = overrides?.otherDebits ?? ex?.otherDebits ?? 0;
    const otherCredits = overrides?.otherCredits ?? ex?.otherCredits ?? gr.totalCredits ?? 0;
    const approvedFinesCost = ex?.approvedFinesCost ?? gr.approvedFinesCost ?? 0;
    const otherAdjustments = round2(otherCredits - otherDebits);
    const totalEarnings = round2(gr.uber + gr.bolt + gr.uberEats + otherCredits);
    const fuelTotal = round2(gr.prioFrota + gr.prioElectric);
    const netSettlement = round2(
      totalEarnings -
        gr.rentAndSlotTotal -
        gr.txAdmTotal -
        gr.vatAmount -
        fuelTotal -
        gr.viaVerde -
        gr.otherExpenses -
        approvedFinesCost -
        damageCost -
        depositDeduction -
        advances -
        otherDebits
    );
    const paymentsMade = ex?.paymentsMade ?? 0;
    const previousBalance = ex?.previousBalance ?? gr.previousBalance ?? 0;
    const newBalance = round2(previousBalance + netSettlement - paymentsMade);
    const veh = gr.vehiclePlate && gr.vehiclePlate !== '—'
      ? vehicles.find((v) => v.plate.toUpperCase() === gr.vehiclePlate.toUpperCase())
      : undefined;

    return {
      settlementNumber:
        ex?.settlementNumber ||
        `AC-${periodEnd.replace(/-/g, '').slice(2)}-${gr.driverName.slice(0, 3).toUpperCase()}`,
      driverId: gr.driverId,
      driverName: gr.driverName,
      vehicleId: veh?.id || ex?.vehicleId,
      vehiclePlate: gr.vehiclePlate !== '—' ? gr.vehiclePlate : ex?.vehiclePlate,
      periodStart,
      periodEnd,
      billingModel: gr.tvdeCategory === 'slot' ? 'commission' : 'rent',
      uberGross: round2(gr.uber),
      boltGross: round2(gr.bolt),
      uberEatsGross: round2(gr.uberEats),
      totalGross: totalEarnings,
      otherCredits: round2(otherCredits),
      adminFeeAmount: round2(gr.txAdmTotal),
      depositDeduction: round2(depositDeduction),
      damageCost: round2(damageCost),
      otherDebits: round2(otherDebits),
      otherAdjustments,
      adjustmentsNote: overrides?.adjustmentsNote ?? ex?.adjustmentsNote,
      commissionPct: round2(100 - gr.companyPct),
      companyPct: round2(gr.companyPct),
      driverShare: totalEarnings,
      companyShare: round2(gr.txAdmTotal),
      weeklyRent: round2(gr.rentAndSlotTotal),
      fuelPrioCost: round2(gr.prioFrota),
      electricChargingCost: round2(gr.prioElectric),
      fuelCost: fuelTotal,
      viaVerdeCost: round2(gr.viaVerde),
      tollsCost: round2(gr.viaVerde),
      advances: round2(advances),
      approvedFinesCost: round2(approvedFinesCost),
      discounts: round2(gr.discounts),
      paymentsMade: round2(paymentsMade),
      netSettlement,
      previousBalance: round2(previousBalance),
      newBalance,
      status: ex?.status || (markClosed ? 'settled' : 'open'),
      approvalStatus: markClosed ? 'approved' : ex?.approvalStatus,
      weekClosed: markClosed ? true : ex?.weekClosed,
      closedAt: markClosed ? new Date().toISOString() : ex?.closedAt,
    };
  };

  // Batch Close Handler (Fechamento Lote)
  const openBatchClosing = () => {
    const preselect = new Set(
      gridRows
        .filter((gr) => gr.totalEarnings > 0.009 || gr.totalDeductions > 0.009)
        .map((gr) => gr.driverId)
    );
    setBatchSelectedIds(preselect);
    setBatchModalOpen(true);
  };

  const handleConfirmBatchClosing = async () => {
    if (!canWrite || batchSelectedIds.size === 0) return;
    setBatchBusy(true);
    try {
      const targets = gridRows.filter((gr) => batchSelectedIds.has(gr.driverId));
      for (const gr of targets) {
        const payload = buildSettlementPayload(gr, undefined, true);
        await saveDriverSettlement(payload, gr.settlement?.id);
      }
      onBanner({
        kind: 'ok',
        msg: `Fechamento em lote concluído para ${targets.length} motorista(s) na semana ${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)}.`,
      });
      setBatchModalOpen(false);
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro no fechamento em lote.',
      });
    } finally {
      setBatchBusy(false);
    }
  };

  // Quick Driver Entry Handler (Lançamentos Motoristas)
  const handleSaveManualLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const gr = gridByDriverId.get(launchDriverId);
    const val = Math.abs(Number(launchAmount.replace(',', '.')) || 0);
    if (!gr || val <= 0) {
      onBanner({ kind: 'err', msg: 'Escolha o motorista e um valor superior a zero.' });
      return;
    }
    setLaunchBusy(true);
    try {
      const ex = gr.settlement;
      const overrides: Partial<DriverSettlement> = {};
      if (launchKind === 'damage') overrides.damageCost = round2((ex?.damageCost ?? 0) + val);
      if (launchKind === 'deposit') overrides.depositDeduction = round2((ex?.depositDeduction ?? 0) + val);
      if (launchKind === 'advances') overrides.advances = round2((ex?.advances ?? 0) + val);
      if (launchKind === 'other_debits') overrides.otherDebits = round2((ex?.otherDebits ?? 0) + val);
      if (launchKind === 'other_credits') overrides.otherCredits = round2((ex?.otherCredits ?? 0) + val);
      const tag = `${LAUNCH_LABELS[launchKind].label} (${val.toFixed(2)} ${cur})${launchNote.trim() ? `: ${launchNote.trim()}` : ''}`;
      overrides.adjustmentsNote = [ex?.adjustmentsNote, tag].filter(Boolean).join(' · ');

      const payload = buildSettlementPayload(gr, overrides, false);
      await saveDriverSettlement(payload, ex?.id);
      onBanner({
        kind: 'ok',
        msg: `Lançamento registado em ${gr.driverName} (${formatPtDate(periodEnd)}): ${tag}.`,
      });
      setLaunchAmount('');
      setLaunchNote('');
      setLaunchModalOpen(false);
    } catch (err) {
      onBanner({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao guardar lançamento.',
      });
    } finally {
      setLaunchBusy(false);
    }
  };

  // Export individual driver PDF receipt
  const handleExportDriverPdf = (gr: Frota360SettlementGridRow) => {
    const fuelDetails = gr.calc.attributedMovements
      .filter((m) => m.platform === 'prio' || m.platform === 'prio_electric' || m.platform === 'galp')
      .map((m) => ({
        date: (m.occurredAt || m.recordDate).slice(0, 10),
        card: m.cardOrIdentifier || '—',
        station: m.stationOrLocation || m.platform.toUpperCase(),
        type: m.platform === 'prio_electric' ? 'Elétrico (EV)' : 'Combustível',
        quantity: m.electricKwh ? `${m.electricKwh} kWh` : m.fuelLiters ? `${m.fuelLiters} L` : '—',
        amount: Math.abs(Number(m.netAmount || m.grossAmount) || 0),
      }));

    const tollDetails = gr.calc.attributedMovements
      .filter((m) => m.platform === 'via_verde')
      .map((m) => ({
        date: (m.occurredAt || m.recordDate).slice(0, 10),
        tagAndPlate: `${m.cardOrIdentifier || 'VV'} / ${m.vehiclePlate || gr.vehiclePlate}`,
        entry: m.stationOrLocation || 'Portagem',
        exit: '—',
        amount: Math.abs(Number(m.netAmount || m.grossAmount) || 0),
      }));

    exportWeeklyDriverReceiptPDF(
      `Extrato_TVDE_${gr.driverName.replace(/\s+/g, '_')}_${periodEnd}.pdf`,
      {
        companyTradeName: activeCompany.tradeName || activeCompany.companyName,
        companySubtitle: `${activeCompany.companyName} · NIF ${activeCompany.taxId || '—'}`,
        currency: cur,
        driverName: gr.driverName,
        driverType: gr.tvdeCategory === 'slot' ? 'Slot' : 'Locatário',
        vehiclePlate: gr.vehiclePlate,
        periodStart,
        periodEnd,
        uberTotal: round2(gr.uber),
        boltTotal: round2(gr.bolt),
        uberEatsTotal: round2(gr.uberEats),
        otherCredits: round2(gr.totalCredits),
        totalEarnings: round2(gr.totalEarnings + gr.totalCredits),
        fuelTotal: round2(gr.prioFrota),
        electricTotal: round2(gr.prioElectric),
        weeklyRentOrSlot: round2(gr.rentAndSlotTotal),
        rentLabel: gr.tvdeCategory === 'slot' ? 'Taxa Semanal (Slot)' : 'Aluguer Semanal',
        tollsTotal: round2(gr.viaVerde),
        adminExpenses: round2(gr.txAdmTotal),
        depositDeduction: round2(gr.depositDeduction),
        damageCost: round2(gr.damageCost),
        advances: round2(gr.advances),
        otherDeductions: round2(gr.otherExpenses + gr.approvedFinesCost),
        previousBalance: round2(gr.previousBalance),
        vatPct: gr.vatPct,
        vatBase: round2(gr.uber + gr.bolt + gr.uberEats),
        vatAmount: round2(gr.vatAmount),
        valueWithoutVatInvoice: round2(gr.finalBalance - gr.vatAmount),
        netAmountToReceive: round2(gr.finalBalance),
        greenReceiptValue: round2(Math.max(0, gr.uber + gr.bolt + gr.uberEats)),
        observations: gr.settlement?.adjustmentsNote ? [gr.settlement.adjustmentsNote] : [],
        fuelDetails,
        tollDetails,
      }
    );
  };

  // Export general analysis PDF (Sialov "Relatório para Análise Geral")
  const handleExportGeneralPdf = () => {
    const targetRows =
      reportDriverId === 'ALL'
        ? gridRows.filter((gr) => gr.totalEarnings > 0.009 || gr.totalDeductions > 0.009)
        : gridRows.filter((gr) => gr.driverId === reportDriverId);

    const rows = targetRows.map((gr) => [
      gr.driverName,
      gr.vehiclePlate,
      `${gr.uber.toFixed(2)}`,
      `${gr.bolt.toFixed(2)}`,
      `${gr.rentAndSlotTotal.toFixed(2)}`,
      `${(gr.txAdmTotal + gr.vatAmount).toFixed(2)}`,
      `${(gr.prioFrota + gr.prioElectric).toFixed(2)}`,
      `${gr.viaVerde.toFixed(2)}`,
      `${(gr.damageCost + gr.advances + gr.otherExpenses).toFixed(2)}`,
      `${gr.finalBalance.toFixed(2)}`,
    ]);

    exportToPDF(
      `Analise_Geral_TVDE_${periodStart}_${periodEnd}.pdf`,
      `Conferência Geral TVDE (${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)})`,
      activeCompany.tradeName || activeCompany.companyName,
      `Fecho: ${formatPtDate(periodEnd)} · Item: ${
        REPORT_ITEM_OPTIONS.find((o) => o.key === reportItemKey)?.label || 'TODOS'
      }`,
      targetRows,
      [
        { key: 'driverName', label: 'Motorista', getValue: (gr) => gr.driverName },
        { key: 'vehiclePlate', label: 'Placa', getValue: (gr) => gr.vehiclePlate },
        { key: 'uber', label: 'Uber (+)', getValue: (gr) => `${gr.uber.toFixed(2)} ${cur}` },
        { key: 'bolt', label: 'Bolt (+)', getValue: (gr) => `${gr.bolt.toFixed(2)} ${cur}` },
        { key: 'rent', label: 'Aluguer', getValue: (gr) => `${gr.rentAndSlotTotal.toFixed(2)} ${cur}` },
        { key: 'tax', label: 'Tx/IVA', getValue: (gr) => `${(gr.txAdmTotal + gr.vatAmount).toFixed(2)} ${cur}` },
        { key: 'fuel', label: 'PRIO/EV', getValue: (gr) => `${(gr.prioFrota + gr.prioElectric).toFixed(2)} ${cur}` },
        { key: 'viaVerde', label: 'Via Verde', getValue: (gr) => `${gr.viaVerde.toFixed(2)} ${cur}` },
        { key: 'other', label: 'Outros', getValue: (gr) => `${(gr.damageCost + gr.advances + gr.otherExpenses).toFixed(2)} ${cur}` },
        { key: 'net', label: 'Líquido', getValue: (gr) => `${gr.finalBalance.toFixed(2)} ${cur}` },
      ]
    );
  };

  // Send formatted WhatsApp statement
  const handleSendWhatsapp = (gr?: Frota360SettlementGridRow) => {
    const target =
      gr ||
      (reportDriverId !== 'ALL' ? gridByDriverId.get(reportDriverId) : undefined);
    if (!target) {
      onBanner({ kind: 'err', msg: 'Selecione um motorista específico para enviar por WhatsApp.' });
      return;
    }
    const driverObj = drivers.find((d) => d.id === target.driverId);
    const lines = [
      `*${activeCompany.tradeName || activeCompany.companyName} — Fecho TVDE*`,
      `Motorista: *${target.driverName}*`,
      `Viatura: ${target.vehiclePlate}`,
      `Semana: ${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)}`,
      ``,
      `Uber: +${formatCurrency(target.uber, language, cur)}`,
      `Bolt: +${formatCurrency(target.bolt, language, cur)}`,
      target.uberEats > 0 ? `Uber Eats: +${formatCurrency(target.uberEats, language, cur)}` : '',
      `Aluguer / Slot: -${formatCurrency(target.rentAndSlotTotal, language, cur)}`,
      `Tx Adm / IVA: -${formatCurrency(target.txAdmTotal + target.vatAmount, language, cur)}`,
      target.prioFrota + target.prioElectric > 0
        ? `PRIO Frota / EV: -${formatCurrency(target.prioFrota + target.prioElectric, language, cur)}`
        : '',
      target.viaVerde > 0 ? `Via Verde: -${formatCurrency(target.viaVerde, language, cur)}` : '',
      target.damageCost > 0 ? `Avaria: -${formatCurrency(target.damageCost, language, cur)}` : '',
      target.advances > 0 ? `Empréstimo: -${formatCurrency(target.advances, language, cur)}` : '',
      ``,
      `*Líquido Final: ${formatCurrency(target.finalBalance, language, cur)}*`,
    ]
      .filter(Boolean)
      .join('\n');

    const waPhone = cleanPhoneForWhatsapp(driverObj?.whatsapp || driverObj?.phone);
    const waUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(lines)}`
      : `https://wa.me/?text=${encodeURIComponent(lines)}`;

    navigator.clipboard?.writeText(lines).catch(() => {});
    setCopiedNotice(`Resumo de ${target.driverName} copiado! A abrir WhatsApp...`);
    setTimeout(() => setCopiedNotice(''), 3500);
    const a = document.createElement('a');
    a.href = waUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  // Summary metrics for the selected week
  const weekTotals = useMemo(() => {
    let uber = 0;
    let bolt = 0;
    let expenses = 0;
    let net = 0;
    for (const gr of gridRows) {
      uber += gr.uber + gr.uberEats;
      bolt += gr.bolt;
      expenses += gr.prioFrota + gr.prioElectric + gr.viaVerde;
      net += gr.finalBalance;
    }
    return {
      uber: round2(uber),
      bolt: round2(bolt),
      expenses: round2(expenses),
      net: round2(net),
    };
  }, [gridRows]);

  return (
    <div className="space-y-4">
      {/* ==================== SIALOV 5-BUTTON ACTION BAR + WEEK PICKER ==================== */}
      <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onNewContract && (
              <button
                type="button"
                onClick={onNewContract}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-900 dark:text-white hover:border-[#C6A15B] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>Novo</span>
              </button>
            )}
            <button
              type="button"
              onClick={openBatchClosing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Fechamento Lote</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLaunchDriverId(drivers[0]?.id || '');
                setLaunchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-900 dark:text-white hover:border-[#C6A15B] cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Lançamentos Motoristas</span>
            </button>
            <button
              type="button"
              onClick={() => setStatementModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-900 dark:text-white hover:border-[#C6A15B] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Extrato Fechamento</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIntegModalMode('files');
                setIntegModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#C6A15B]/70 bg-[#C6A15B]/15 text-xs font-bold text-[#7A5B1F] dark:text-[#D4AF37] hover:bg-[#C6A15B]/25 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Integrações, Uber, Bolt</span>
            </button>
          </div>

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
              <span className="text-[11px] text-zinc-500 hidden sm:inline">Próx. Fecho:</span>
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
        </div>

        {/* Compact Week Summary Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-900 text-[11px] font-mono tabular-nums">
          <span className="font-sans text-zinc-500">
            Semana <strong className="text-zinc-800 dark:text-zinc-200">{formatPtDate(periodStart)}</strong> a{' '}
            <strong className="text-zinc-800 dark:text-zinc-200">{formatPtDate(periodEnd)}</strong> ·{' '}
            {filteredRows.length} contrato(s)/motorista(s)
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-emerald-700 dark:text-emerald-400">
              Uber: <strong>{formatCurrency(weekTotals.uber, language, cur)}</strong>
            </span>
            <span className="text-emerald-700 dark:text-emerald-400">
              Bolt: <strong>{formatCurrency(weekTotals.bolt, language, cur)}</strong>
            </span>
            <span className="text-red-600 dark:text-red-400">
              Cartão/VV: <strong>-{formatCurrency(weekTotals.expenses, language, cur)}</strong>
            </span>
            <span className="text-zinc-900 dark:text-white">
              Líquido: <strong>{formatCurrency(weekTotals.net, language, cur)}</strong>
            </span>
          </div>
        </div>
      </div>

      {copiedNotice && (
        <div className="px-3.5 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
          <span>{copiedNotice}</span>
          <button type="button" onClick={() => setCopiedNotice('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== SIALOV CONTRATOS TVDE TABLE ==================== */}
      <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-b border-zinc-200 dark:border-zinc-800">
              <tr>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">ID</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Placa Atual</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Situação</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Início</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Próx. Fecho</th>
                <th className="px-3 py-2 text-right font-bold whitespace-nowrap">Aluguer Base</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Motorista / NIF</th>
                <th className="px-3 py-2 text-left font-bold whitespace-nowrap">Cartão Frota</th>
                <th className="px-3 py-2 text-right font-bold whitespace-nowrap">Ganhos / Líquido</th>
                <th className="px-3 py-2 text-right font-bold whitespace-nowrap">Ações</th>
              </tr>
              {/* Inline Column Filter Row (exact Sialov style) */}
              <tr className="bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800">
                <th className="px-2 py-1.5">
                  <input
                    type="text"
                    value={filterId}
                    onChange={(e) => {
                      setFilterId(e.target.value);
                      setPage(1);
                    }}
                    placeholder="ID"
                    className="w-14 px-1.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-normal"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <input
                    type="text"
                    value={filterPlate}
                    onChange={(e) => {
                      setFilterPlate(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Placa..."
                    className="w-20 px-1.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-normal font-mono uppercase"
                  />
                </th>
                <th className="px-2 py-1.5">
                  <select
                    value={filterStatus}
                    onChange={(e) => {
                      setFilterStatus(e.target.value as typeof filterStatus);
                      setPage(1);
                    }}
                    className="px-1.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-normal"
                  >
                    <option value="ALL">Todos</option>
                    <option value="ABERTO">ABERTO</option>
                    <option value="FECHADO">FECHADO</option>
                    <option value="SEM CONTRATO">SEM CONTRATO</option>
                  </select>
                </th>
                <th className="px-2 py-1.5" />
                <th className="px-2 py-1.5" />
                <th className="px-2 py-1.5" />
                <th className="px-2 py-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={filterDriver}
                      onChange={(e) => {
                        setFilterDriver(e.target.value);
                        setPage(1);
                      }}
                      placeholder="Nome ou NIF..."
                      className="w-full min-w-[160px] pl-6 pr-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-normal"
                    />
                  </div>
                </th>
                <th className="px-2 py-1.5">
                  <input
                    type="text"
                    value={filterCard}
                    onChange={(e) => {
                      setFilterCard(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Cartão..."
                    className="w-28 px-1.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-normal font-mono"
                  />
                </th>
                <th className="px-2 py-1.5" />
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-xs text-zinc-500">
                    Nenhum contrato ou motorista TVDE encontrado com os filtros atuais.
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => {
                  const gr = row.gridRow;
                  const netVal = gr?.finalBalance ?? 0;
                  const earnsVal = gr ? gr.uber + gr.bolt + gr.uberEats : 0;
                  return (
                    <tr
                      key={row.rowKey}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors"
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-zinc-700 dark:text-zinc-300">
                        {row.displayId}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-zinc-950 dark:text-white whitespace-nowrap">
                        {row.plate}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            row.statusLabel === 'ABERTO'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : row.statusLabel === 'FECHADO'
                                ? 'text-blue-700 dark:text-blue-400'
                                : 'text-zinc-500'
                          }`}
                        >
                          {row.statusLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        {formatPtDate(row.startDate)}
                      </td>
                      <td className="px-3 py-2 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        {formatPtDate(row.nextClosingSunday)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {formatCurrency(row.baseRent, language, cur)}
                      </td>
                      <td className="px-3 py-2 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => onOpenDriverSettlementDetail?.(periodStart, periodEnd)}
                          className="text-left font-semibold text-zinc-900 dark:text-white hover:text-[#9A7732] dark:hover:text-[#D4AF37] cursor-pointer leading-snug"
                          title="Abrir acerto semanal detalhado"
                        >
                          {row.driverLabel}
                        </button>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        {row.fleetCard || '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(earnsVal, language, cur)}
                        </div>
                        <div
                          className={`text-[11px] font-bold ${
                            netVal >= 0
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatCurrency(netVal, language, cur)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {gr && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleExportDriverPdf(gr)}
                                className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700 hover:border-[#C6A15B] text-zinc-700 dark:text-zinc-200 cursor-pointer"
                                title="Gerar PDF do extrato semanal"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSendWhatsapp(gr)}
                                className="p-1.5 rounded border border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 cursor-pointer"
                                title="Enviar resumo por WhatsApp"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setLaunchDriverId(row.driver.id);
                              setLaunchModalOpen(true);
                            }}
                            className="p-1.5 rounded border border-zinc-200 dark:border-zinc-700 hover:border-[#C6A15B] text-zinc-700 dark:text-zinc-200 cursor-pointer"
                            title="Lançar avaria, empréstimo ou ajuste"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-2.5 bg-zinc-50 dark:bg-zinc-900 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
          <div className="flex items-center gap-2">
            <span>Tamanho da página:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-0.5 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
          <div className="flex items-center gap-2 font-mono">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
            >
              ‹
            </button>
            <span>
              Página {page} de {totalPages} · {filteredRows.length} registo(s)
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      {/* ==================== MODAL 1: INTEGRAÇÕES UBER / BOLT (SIALOV 3-STEP + API) ==================== */}
      <Modal
        open={integModalOpen}
        title="INTEGRACAO_TVDE — Uber, Bolt, PRIO & Via Verde"
        onClose={() => setIntegModalOpen(false)}
        size="xl"
      >
        <SialovIntegrationPanel
          initialPeriodEnd={closingSunday}
          initialMode={integModalMode}
          compactModal
          onProcessed={(start, end) => {
            setClosingSunday(end);
            onBanner({
              kind: 'ok',
              msg: `Semana ${formatPtDate(start)} a ${formatPtDate(end)} sincronizada com sucesso.`,
            });
          }}
          onOpenTvdeWeek={(_start, end) => {
            setClosingSunday(end);
            setIntegModalOpen(false);
          }}
        />
      </Modal>

      {/* ==================== MODAL 2: FECHAMENTO LOTE ==================== */}
      <Modal
        open={batchModalOpen}
        title={`Fechamento em Lote · Semana ${formatPtDate(periodStart)} a ${formatPtDate(periodEnd)}`}
        onClose={() => {
          if (!batchBusy) setBatchModalOpen(false);
        }}
        size="xl"
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-zinc-500">
              Selecione os motoristas para gravar e fechar a semana ({batchSelectedIds.size} selecionados).
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBatchSelectedIds(new Set(gridRows.map((g) => g.driverId)))}
                className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 font-semibold cursor-pointer"
              >
                Marcar todos
              </button>
              <button
                type="button"
                onClick={() => setBatchSelectedIds(new Set())}
                className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 font-semibold cursor-pointer"
              >
                Limpar
              </button>
            </div>
          </div>
          <div className="max-h-[360px] overflow-y-auto border border-zinc-200 dark:border-zinc-800 rounded-lg">
            <table className="w-full text-[11px]">
              <thead className="bg-zinc-100 dark:bg-zinc-900 sticky top-0">
                <tr>
                  <th className="px-2.5 py-2 text-left w-8" />
                  <th className="px-2.5 py-2 text-left">Motorista</th>
                  <th className="px-2.5 py-2 text-left">Placa</th>
                  <th className="px-2.5 py-2 text-right">Uber (+)</th>
                  <th className="px-2.5 py-2 text-right">Bolt (+)</th>
                  <th className="px-2.5 py-2 text-right">Aluguer</th>
                  <th className="px-2.5 py-2 text-right">Cartão/VV</th>
                  <th className="px-2.5 py-2 text-right">Líquido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900 font-mono">
                {gridRows.map((gr) => {
                  const checked = batchSelectedIds.has(gr.driverId);
                  return (
                    <tr key={gr.driverId} className={checked ? 'bg-[#C6A15B]/5' : ''}>
                      <td className="px-2.5 py-1.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setBatchSelectedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(gr.driverId)) next.delete(gr.driverId);
                              else next.add(gr.driverId);
                              return next;
                            });
                          }}
                          className="accent-[#C6A15B]"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 font-sans font-semibold">{gr.driverName}</td>
                      <td className="px-2.5 py-1.5">{gr.vehiclePlate}</td>
                      <td className="px-2.5 py-1.5 text-right text-emerald-700 dark:text-emerald-400">
                        {gr.uber.toFixed(2)} €
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-emerald-700 dark:text-emerald-400">
                        {gr.bolt.toFixed(2)} €
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-red-600 dark:text-red-400">
                        -{gr.rentAndSlotTotal.toFixed(2)} €
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-red-600 dark:text-red-400">
                        -{(gr.prioFrota + gr.prioElectric + gr.viaVerde).toFixed(2)} €
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-bold">
                        {gr.finalBalance.toFixed(2)} €
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => setBatchModalOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={batchBusy || batchSelectedIds.size === 0 || !canWrite}
              onClick={handleConfirmBatchClosing}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold disabled:opacity-40 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{batchBusy ? 'A fechar...' : `Fechar Semana (${batchSelectedIds.size})`}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* ==================== MODAL 3: LANÇAMENTOS MOTORISTAS ==================== */}
      <Modal
        open={launchModalOpen}
        title={`Lançamentos Motoristas · Fecho ${formatPtDate(periodEnd)}`}
        onClose={() => setLaunchModalOpen(false)}
        size="md"
      >
        <form onSubmit={handleSaveManualLaunch} className="space-y-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Motorista *
            </label>
            <select
              value={launchDriverId}
              onChange={(e) => setLaunchDriverId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              required
            >
              <option value="">Selecionar motorista...</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {buildDriverLabelWithNif(d.name, d.nif)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                Tipo de Lançamento *
              </label>
              <select
                value={launchKind}
                onChange={(e) => setLaunchKind(e.target.value as LaunchKind)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                {Object.entries(LAUNCH_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    ({v.sign}) {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                Valor ({cur}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={launchAmount}
                onChange={(e) => setLaunchAmount(e.target.value)}
                placeholder="Ex.: 52.50"
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono"
                required
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Descrição / Observação
            </label>
            <input
              type="text"
              value={launchNote}
              onChange={(e) => setLaunchNote(e.target.value)}
              placeholder="Ex.: Franquia toque / Vale combustível / Bónus semanal"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setLaunchModalOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={launchBusy || !canWrite}
              className="px-4 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold disabled:opacity-40 cursor-pointer"
            >
              {launchBusy ? 'A gravar...' : 'Gravar Lançamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 4: EXTRATO LANÇAMENTOS TVDE (EXACT SIALOV MODEL) ==================== */}
      <Modal
        open={statementModalOpen}
        title="Extrato Lançamentos TVDE"
        onClose={() => setStatementModalOpen(false)}
        size="md"
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Tipo Relatório
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as 'individual' | 'general')}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-semibold"
            >
              <option value="individual">EXTRATO INDIVIDUAL MOTORISTA</option>
              <option value="general">RELATÓRIO PARA ANÁLISE GERAL</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Fechamento (Domingo)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={closingSunday}
                onChange={(e) => {
                  if (e.target.value) setClosingSunday(getSundayFromAnyDate(e.target.value));
                }}
                className="flex-1 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono"
              />
              <span className="text-[11px] font-mono text-zinc-500 whitespace-nowrap">
                {formatPtDate(periodStart)}–{formatPtDate(periodEnd)}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Motorista
            </label>
            <select
              value={reportDriverId}
              onChange={(e) => setReportDriverId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono text-[11px]"
            >
              <option value="ALL">TODOS / 999999</option>
              {drivers
                .slice()
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {buildDriverLabelWithNif(d.name, d.nif)}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Descrição Item
            </label>
            <select
              value={reportItemKey}
              onChange={(e) => setReportItemKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            >
              {REPORT_ITEM_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => handleSendWhatsapp()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Enviar WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (reportType === 'individual' && reportDriverId !== 'ALL') {
                  const gr = gridByDriverId.get(reportDriverId);
                  if (gr) handleExportDriverPdf(gr);
                } else {
                  handleExportGeneralPdf();
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold hover:opacity-90 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>Visualizar PDF</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
