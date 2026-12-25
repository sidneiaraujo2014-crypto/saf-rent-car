import type {
  Contract,
  MaintenanceOrder,
  MaintenancePartLine,
  MaintenanceServiceLine,
  MaintenanceStatus,
  MaintenanceType,
  PreventivePlanItemType,
  SupplierInvoice,
  Transaction,
  Vehicle,
  VehiclePreventivePlan,
  VehicleSaleDeal,
} from '../types/erp.ts';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export const WORKSHOP_STATUS_LIST: Array<{
  id: MaintenanceStatus;
  label: string;
  tone: 'zinc' | 'blue' | 'amber' | 'orange' | 'indigo' | 'emerald' | 'red';
  isOperationalOpen: boolean;
}> = [
  { id: 'open', label: 'Aberta', tone: 'blue', isOperationalOpen: true },
  { id: 'diagnosing', label: 'Em diagnóstico', tone: 'indigo', isOperationalOpen: true },
  { id: 'waiting_approval', label: 'A aguardar aprovação', tone: 'amber', isOperationalOpen: true },
  { id: 'waiting_parts', label: 'A aguardar peças', tone: 'orange', isOperationalOpen: true },
  { id: 'in_progress', label: 'Em execução', tone: 'indigo', isOperationalOpen: true },
  { id: 'ready', label: 'Pronta', tone: 'emerald', isOperationalOpen: true },
  { id: 'completed', label: 'Encerrada', tone: 'zinc', isOperationalOpen: false },
  { id: 'cancelled', label: 'Cancelada', tone: 'red', isOperationalOpen: false },
];

export const WORKSHOP_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  open: 'Aberta',
  diagnosing: 'Em diagnóstico',
  waiting_approval: 'A aguardar aprovação',
  waiting_parts: 'A aguardar peças',
  in_progress: 'Em execução',
  ready: 'Pronta',
  completed: 'Encerrada',
  cancelled: 'Cancelada',
  quote: 'A aguardar aprovação',
  scheduled: 'Aberta',
};

export const PREVENTIVE_PLAN_CATALOG: Array<{
  itemType: PreventivePlanItemType;
  label: string;
  defaultIntervalKm: number;
  defaultIntervalMonths: number;
  matchingOrderTypes: MaintenanceType[];
}> = [
  {
    itemType: 'revision',
    label: 'Revisão Geral',
    defaultIntervalKm: 15000,
    defaultIntervalMonths: 12,
    matchingOrderTypes: ['preventive'],
  },
  {
    itemType: 'oil',
    label: 'Mudança de Óleo',
    defaultIntervalKm: 15000,
    defaultIntervalMonths: 12,
    matchingOrderTypes: ['oil_change', 'preventive'],
  },
  {
    itemType: 'filters',
    label: 'Filtros (Óleo/Ar/Habitáculo/Combustível)',
    defaultIntervalKm: 15000,
    defaultIntervalMonths: 12,
    matchingOrderTypes: ['filters', 'preventive'],
  },
  {
    itemType: 'brakes',
    label: 'Travões (Pastilhas e Discos)',
    defaultIntervalKm: 30000,
    defaultIntervalMonths: 24,
    matchingOrderTypes: ['brakes'],
  },
  {
    itemType: 'tires',
    label: 'Pneus e Alinhamento',
    defaultIntervalKm: 40000,
    defaultIntervalMonths: 36,
    matchingOrderTypes: ['tires'],
  },
  {
    itemType: 'battery',
    label: 'Bateria 12V / Sistema Elétrico',
    defaultIntervalKm: 60000,
    defaultIntervalMonths: 36,
    matchingOrderTypes: ['battery'],
  },
  {
    itemType: 'timing_belt',
    label: 'Correia de Distribuição / Corrente',
    defaultIntervalKm: 120000,
    defaultIntervalMonths: 60,
    matchingOrderTypes: ['timing_belt'],
  },
];

export interface WorkshopTotalsBreakdown {
  partsNet: number;
  partsVat: number;
  partsGross: number;
  internalLaborNet: number;
  internalLaborVat: number;
  internalLaborGross: number;
  externalServicesNet: number;
  externalServicesVat: number;
  externalServicesGross: number;
  totalNet: number;
  totalVat: number;
  totalGross: number;
  approvedQuoteAmount: number;
  varianceVsQuote: number;
  exceedsQuote: boolean;
  pendingAdditionalLinesCount: number;
}

export function computePartLineTotal(line: Pick<MaintenancePartLine, 'quantity' | 'returnedQty' | 'unitCost' | 'discountPct' | 'vatRate'>): {
  net: number;
  vat: number;
  gross: number;
  effectiveQty: number;
} {
  const effectiveQty = Math.max(0, (Number(line.quantity) || 0) - (Number(line.returnedQty) || 0));
  const base = effectiveQty * (Number(line.unitCost) || 0);
  const disc = Math.min(100, Math.max(0, Number(line.discountPct) || 0));
  const net = round2(base * (1 - disc / 100));
  const vatRate = Math.max(0, Number(line.vatRate) || 0);
  const vat = round2(net * (vatRate / 100));
  return { net, vat, gross: round2(net + vat), effectiveQty };
}

export function computeServiceLineTotal(line: Pick<MaintenanceServiceLine, 'pricingMode' | 'hours' | 'hourlyRate' | 'fixedPrice' | 'discountPct' | 'vatRate'>): {
  net: number;
  vat: number;
  gross: number;
} {
  const raw =
    line.pricingMode === 'fixed'
      ? Number(line.fixedPrice) || 0
      : (Number(line.hours) || 0) * (Number(line.hourlyRate) || 0);
  const disc = Math.min(100, Math.max(0, Number(line.discountPct) || 0));
  const net = round2(raw * (1 - disc / 100));
  const vatRate = Math.max(0, Number(line.vatRate) || 0);
  const vat = round2(net * (vatRate / 100));
  return { net, vat, gross: round2(net + vat) };
}

export function computeWorkshopOrderTotals(params: {
  partsUsed?: MaintenancePartLine[];
  serviceLines?: MaintenanceServiceLine[];
  laborHours?: number;
  laborRate?: number;
  quoteAmount?: number;
}): WorkshopTotalsBreakdown {
  let partsNet = 0;
  let partsVat = 0;
  let pendingAdditionalLinesCount = 0;

  for (const p of params.partsUsed || []) {
    if (p.stockStatus === 'returned') continue;
    const calc = computePartLineTotal(p);
    partsNet += calc.net;
    partsVat += calc.vat;
    if (p.isAdditionalLine && !p.approved) pendingAdditionalLinesCount += 1;
  }

  let internalLaborNet = 0;
  let internalLaborVat = 0;
  let externalServicesNet = 0;
  let externalServicesVat = 0;

  const serviceLines = params.serviceLines || [];
  if (serviceLines.length > 0) {
    for (const s of serviceLines) {
      const calc = computeServiceLineTotal(s);
      if (s.executionMode === 'external') {
        externalServicesNet += calc.net;
        externalServicesVat += calc.vat;
      } else {
        internalLaborNet += calc.net;
        internalLaborVat += calc.vat;
      }
      if (s.isAdditionalLine && !s.approved) pendingAdditionalLinesCount += 1;
    }
  } else if ((params.laborHours || 0) > 0 && (params.laborRate || 0) > 0) {
    internalLaborNet = round2((params.laborHours || 0) * (params.laborRate || 0));
  }

  const partsGross = round2(partsNet + partsVat);
  const internalLaborGross = round2(internalLaborNet + internalLaborVat);
  const externalServicesGross = round2(externalServicesNet + externalServicesVat);

  const totalNet = round2(partsNet + internalLaborNet + externalServicesNet);
  const totalVat = round2(partsVat + internalLaborVat + externalServicesVat);
  const totalGross = round2(totalNet + totalVat);

  const approvedQuoteAmount = round2(Number(params.quoteAmount) || 0);
  const varianceVsQuote = approvedQuoteAmount > 0 ? round2(totalGross - approvedQuoteAmount) : 0;
  const exceedsQuote = approvedQuoteAmount > 0 && totalGross > approvedQuoteAmount + 0.01;

  return {
    partsNet: round2(partsNet),
    partsVat: round2(partsVat),
    partsGross,
    internalLaborNet: round2(internalLaborNet),
    internalLaborVat: round2(internalLaborVat),
    internalLaborGross,
    externalServicesNet: round2(externalServicesNet),
    externalServicesVat: round2(externalServicesVat),
    externalServicesGross,
    totalNet,
    totalVat,
    totalGross,
    approvedQuoteAmount,
    varianceVsQuote,
    exceedsQuote,
    pendingAdditionalLinesCount,
  };
}

export function formatDowntimeDuration(minutes: number): string {
  const safeMin = Math.max(0, Math.round(minutes));
  const days = Math.floor(safeMin / (24 * 60));
  const remAfterDays = safeMin % (24 * 60);
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const paddedMins = String(mins).padStart(2, '0');
  if (days > 0) {
    return `${days}d ${hours}h${paddedMins}`;
  }
  return `${hours}h${paddedMins}`;
}

export interface WorkshopExitEvaluation {
  valid: boolean;
  error?: string;
  downtimeMinutes: number;
  downtimeFormatted: string;
  downtimeDays: number;
  kmDriven: number;
  kmDiscrepancyFlag: boolean;
  requiresAuditReview: boolean;
}

/**
 * Validates workshop exit date/time and mileage, computing exact immobilization duration
 * (e.g. 09:00 -> 15:30 same day = 390 min = "6h30") and km driven (e.g. 85000 -> 85012 = 12 km).
 * Flags exitKm < entryKm for justified, audited review.
 */
export function evaluateWorkshopExit(params: {
  entryDateTime: string;
  exitDateTime: string;
  entryKm: number;
  exitKm: number;
  kmCorrectionReason?: string;
}): WorkshopExitEvaluation {
  const entryDate = new Date(params.entryDateTime);
  const exitDate = new Date(params.exitDateTime);

  if (Number.isNaN(entryDate.getTime()) || Number.isNaN(exitDate.getTime())) {
    return {
      valid: false,
      error: 'Indique datas e horas válidas de entrada e saída da oficina.',
      downtimeMinutes: 0,
      downtimeFormatted: '0h00',
      downtimeDays: 0,
      kmDriven: 0,
      kmDiscrepancyFlag: false,
      requiresAuditReview: false,
    };
  }

  const diffMs = exitDate.getTime() - entryDate.getTime();
  if (diffMs <= 0) {
    return {
      valid: false,
      error: 'A data e hora de saída da oficina devem ser posteriores à data e hora de entrada.',
      downtimeMinutes: 0,
      downtimeFormatted: '0h00',
      downtimeDays: 0,
      kmDriven: 0,
      kmDiscrepancyFlag: false,
      requiresAuditReview: false,
    };
  }

  const downtimeMinutes = Math.round(diffMs / 60000);
  const downtimeFormatted = formatDowntimeDuration(downtimeMinutes);
  const downtimeDays = round2(downtimeMinutes / (60 * 24));
  const kmDriven = Math.round((Number(params.exitKm) || 0) - (Number(params.entryKm) || 0));
  const kmDiscrepancyFlag = kmDriven < 0;

  if (kmDiscrepancyFlag && (!params.kmCorrectionReason || params.kmCorrectionReason.trim().length < 5)) {
    return {
      valid: false,
      error: `A quilometragem de saída (${params.exitKm} km) é inferior à de entrada (${params.entryKm} km). Indique uma justificação detalhada para revisão e auditoria.`,
      downtimeMinutes,
      downtimeFormatted,
      downtimeDays,
      kmDriven,
      kmDiscrepancyFlag: true,
      requiresAuditReview: true,
    };
  }

  return {
    valid: true,
    downtimeMinutes,
    downtimeFormatted,
    downtimeDays,
    kmDriven,
    kmDiscrepancyFlag,
    requiresAuditReview: kmDiscrepancyFlag,
  };
}

export interface WorkshopBookingConflict {
  contractId: string;
  contractNumber: string;
  clientName: string;
  status: Contract['status'];
  startDate: string;
  endDate: string;
  severity: 'active' | 'reserved';
}

export function checkWorkshopBookingConflicts(params: {
  vehicleId: string;
  entryDate: string;
  estimatedCompletionDate?: string;
  contracts: Contract[];
}): WorkshopBookingConflict[] {
  const start = (params.entryDate || '').slice(0, 10);
  const end = (params.estimatedCompletionDate || start).slice(0, 10);
  if (!start) return [];

  return params.contracts
    .filter((c) => {
      if (c.deletedAt || c.vehicleId !== params.vehicleId) return false;
      if (c.status !== 'active' && c.status !== 'reserved') return false;
      const cStart = (c.startDate || '').slice(0, 10);
      const cEnd = (c.endDate || '2999-12-31').slice(0, 10);
      return cStart <= end && cEnd >= start;
    })
    .map((c) => ({
      contractId: c.id,
      contractNumber: c.contractNumber,
      clientName: c.clientName,
      status: c.status,
      startDate: c.startDate,
      endDate: c.endDate,
      severity: c.status === 'active' ? 'active' : 'reserved',
    }));
}

function addMonthsAndDays(isoDate: string, months?: number, days?: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  if (months && months > 0) {
    d.setUTCMonth(d.getUTCMonth() + months);
  }
  if (days && days > 0) {
    d.setUTCDate(d.getUTCDate() + days);
  }
  return d.toISOString().slice(0, 10);
}

function diffDaysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T12:00:00Z`);
  const b = new Date(`${toIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

export type PreventiveAlertStatus = 'on_track' | 'approaching' | 'overdue';

export interface EvaluatedPreventiveAlert {
  planId: string;
  vehicleId: string;
  vehiclePlate: string;
  itemType: PreventivePlanItemType;
  label: string;
  triggerMode: VehiclePreventivePlan['triggerMode'];
  status: PreventiveAlertStatus;
  statusLabel: 'Em prazo' | 'A aproximar' | 'Vencida';
  limitingFactor: 'km' | 'date' | 'none';
  currentKm: number;
  lastReadingDate?: string;
  nextDueKm?: number;
  remainingKm?: number;
  nextDueDate?: string;
  remainingDays?: number;
  lastDoneDate?: string;
  lastDoneKm?: number;
}

export function evaluatePreventivePlans(params: {
  vehicle: Vehicle;
  asOfDate?: string;
}): EvaluatedPreventiveAlert[] {
  const { vehicle } = params;
  const asOfDate = (params.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const currentKm = Number(vehicle.currentKm) || 0;
  const latestMileage = [...(vehicle.mileageHistory || [])].sort((a, b) =>
    (b.dateTime || '').localeCompare(a.dateTime || '')
  )[0];
  const lastReadingDate = latestMileage?.dateTime?.slice(0, 10);

  const plans = (vehicle.preventivePlans || []).filter((p) => p.active);

  return plans.map((plan) => {
    const nextDueKm =
      plan.nextDueKm !== undefined
        ? plan.nextDueKm
        : plan.lastDoneKm !== undefined && plan.intervalKm
          ? plan.lastDoneKm + plan.intervalKm
          : plan.intervalKm
            ? currentKm + plan.intervalKm
            : undefined;

    const nextDueDate =
      plan.nextDueDate ||
      (plan.lastDoneDate && (plan.intervalMonths || plan.intervalDays)
        ? addMonthsAndDays(plan.lastDoneDate, plan.intervalMonths, plan.intervalDays)
        : undefined);

    const remainingKm = nextDueKm !== undefined ? nextDueKm - currentKm : undefined;
    const remainingDays = nextDueDate ? diffDaysBetween(asOfDate, nextDueDate) : undefined;

    const warnKm = plan.warningKmBefore ?? 1000;
    const warnDays = plan.warningDaysBefore ?? 30;

    const checkKm = plan.triggerMode !== 'date_only' && remainingKm !== undefined;
    const checkDate = plan.triggerMode !== 'km_only' && remainingDays !== undefined;

    const kmOverdue = checkKm && remainingKm! <= 0;
    const dateOverdue = checkDate && remainingDays! <= 0;
    const kmApproaching = checkKm && !kmOverdue && remainingKm! <= warnKm;
    const dateApproaching = checkDate && !dateOverdue && remainingDays! <= warnDays;

    let status: PreventiveAlertStatus = 'on_track';
    let limitingFactor: 'km' | 'date' | 'none' = 'none';

    if (kmOverdue || dateOverdue) {
      status = 'overdue';
      if (dateOverdue && !kmOverdue) limitingFactor = 'date';
      else if (kmOverdue && !dateOverdue) limitingFactor = 'km';
      else limitingFactor = (remainingDays ?? 0) <= 0 ? 'date' : 'km';
    } else if (kmApproaching || dateApproaching) {
      status = 'approaching';
      if (dateApproaching && !kmApproaching) limitingFactor = 'date';
      else if (kmApproaching && !dateApproaching) limitingFactor = 'km';
      else {
        // Choose whichever is proportionally closer
        const kmRatio = (remainingKm ?? warnKm) / Math.max(1, warnKm);
        const dayRatio = (remainingDays ?? warnDays) / Math.max(1, warnDays);
        limitingFactor = dayRatio <= kmRatio ? 'date' : 'km';
      }
    } else if (checkKm || checkDate) {
      limitingFactor = checkDate && (!checkKm || (remainingDays ?? 9999) < 60) ? 'date' : 'km';
    }

    const statusLabel =
      status === 'overdue' ? 'Vencida' : status === 'approaching' ? 'A aproximar' : 'Em prazo';

    return {
      planId: plan.id,
      vehicleId: vehicle.id,
      vehiclePlate: vehicle.plate,
      itemType: plan.itemType,
      label: plan.label,
      triggerMode: plan.triggerMode,
      status,
      statusLabel,
      limitingFactor,
      currentKm,
      lastReadingDate,
      nextDueKm,
      remainingKm,
      nextDueDate,
      remainingDays,
      lastDoneDate: plan.lastDoneDate,
      lastDoneKm: plan.lastDoneKm,
    };
  });
}

/**
 * Updates matching preventive maintenance plans on a vehicle when a confirmed intervention closes.
 * Example: revision closed at 85.012 km with 15.000 km / 12-month interval -> nextDueKm = 100.012 km
 * and nextDueDate = closedDate + 12 months (honoring whichever comes first).
 */
export function updatePreventivePlansOnOrderClose(params: {
  vehicle: Vehicle;
  order: MaintenanceOrder;
  closedDate: string;
  closedKm: number;
}): VehiclePreventivePlan[] {
  const existingPlans = vehicleOrDefaultPlans(params.vehicle);
  const matchingCatalogItems = PREVENTIVE_PLAN_CATALOG.filter((c) =>
    c.matchingOrderTypes.includes(params.order.type)
  ).map((c) => c.itemType);

  return existingPlans.map((plan) => {
    if (!plan.active || !matchingCatalogItems.includes(plan.itemType)) {
      return plan;
    }
    const nextDueKm =
      plan.intervalKm && plan.intervalKm > 0 ? Math.round(params.closedKm + plan.intervalKm) : plan.nextDueKm;
    const nextDueDate =
      plan.intervalMonths || plan.intervalDays
        ? addMonthsAndDays(params.closedDate, plan.intervalMonths, plan.intervalDays)
        : plan.nextDueDate;

    return {
      ...plan,
      lastDoneDate: params.closedDate.slice(0, 10),
      lastDoneKm: Math.round(params.closedKm),
      lastOrderId: params.order.id,
      nextDueKm,
      nextDueDate,
    };
  });
}

function vehicleOrDefaultPlans(vehicle: Vehicle): VehiclePreventivePlan[] {
  return Array.isArray(vehicle.preventivePlans) ? vehicle.preventivePlans : [];
}

export interface RecurringFaultSuggestion {
  orderId: string;
  orderNumber: string;
  orderDate: string;
  originLabel: string;
  summary: string;
  appliedParts: Array<{ name: string; warrantyExpiry?: string; activeWarranty: boolean }>;
  activeWarrantiesCount: number;
}

export function detectRecurringFaultSuggestions(params: {
  vehicleId: string;
  currentOrderId?: string;
  reportedFault?: string;
  maintenanceType?: MaintenanceType;
  existingOrders: MaintenanceOrder[];
  asOfDate?: string;
}): RecurringFaultSuggestion[] {
  const asOf = (params.asOfDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const keywords = (params.reportedFault || '')
    .toLowerCase()
    .split(/[^a-zà-ú0-9]+/i)
    .filter((w) => w.length >= 4);

  const priorOrders = params.existingOrders
    .filter(
      (o) =>
        !o.deletedAt &&
        o.vehicleId === params.vehicleId &&
        o.id !== params.currentOrderId &&
        o.status !== 'cancelled'
    )
    .sort((a, b) => (b.entryDate || '').localeCompare(a.entryDate || ''));

  const suggestions: RecurringFaultSuggestion[] = [];

  for (const o of priorOrders) {
    const haystack = `${o.description || ''} ${o.reportedFault || ''} ${o.diagnosis || ''} ${o.workPerformed || ''}`.toLowerCase();
    const sameType = params.maintenanceType && o.type === params.maintenanceType;
    const keywordMatch = keywords.some((kw) => haystack.includes(kw));

    const appliedParts = (o.partsUsed || []).map((p) => {
      const activeWarranty = Boolean(p.warrantyExpiry && p.warrantyExpiry >= asOf);
      return { name: p.name, warrantyExpiry: p.warrantyExpiry, activeWarranty };
    });
    const activeWarrantiesCount =
      appliedParts.filter((p) => p.activeWarranty).length +
      (o.serviceLines || []).filter((s) => s.warrantyExpiry && s.warrantyExpiry >= asOf).length;

    if (sameType || keywordMatch || activeWarrantiesCount > 0) {
      suggestions.push({
        orderId: o.id,
        orderNumber: o.orderNumber || o.id,
        orderDate: o.entryDate,
        originLabel: `Ordem anterior ${o.orderNumber || o.id} (${o.entryDate})${activeWarrantiesCount > 0 ? ' · Com garantia ativa' : ''}`,
        summary: o.diagnosis || o.workPerformed || o.description,
        appliedParts,
        activeWarrantiesCount,
      });
    }
  }

  return suggestions.slice(0, 5);
}

export interface WorkshopAccountingResolution {
  shouldCreatePayable: boolean;
  existingPayableTransactionId?: string;
  accountingMode: 'linked_supplier_invoice' | 'internal_stock_and_labor' | 'external_payable' | 'none';
  seminovosDealId?: string;
  reason: string;
}

/**
 * Prevents duplicate Accounts Payable and double-counting across Purchasing, Stock, Workshop, Seminovos, and DRE.
 */
export function resolveWorkshopAccountingAndSeminovosRouting(params: {
  order: MaintenanceOrder;
  vehicle?: Vehicle;
  existingTransactions: Transaction[];
  existingSupplierInvoices: SupplierInvoice[];
  existingSeminovosDeals: VehicleSaleDeal[];
}): WorkshopAccountingResolution {
  const { order, vehicle, existingTransactions, existingSupplierInvoices, existingSeminovosDeals } = params;

  const activeSeminovosDeal = existingSeminovosDeals.find(
    (d) =>
      !d.deletedAt &&
      d.status !== 'cancelled' &&
      !d.returnedToFleetAt &&
      (d.id === order.linkedSeminovosDealId || d.vehicleId === order.vehicleId)
  );
  const seminovosDealId =
    vehicle?.status === 'for_sale' || activeSeminovosDeal ? activeSeminovosDeal?.id : undefined;

  // 1. Check if already linked to a supplier invoice posted in Compras
  const linkedInvoice = existingSupplierInvoices.find(
    (inv) =>
      !inv.deletedAt &&
      inv.status !== 'cancelled' &&
      (inv.id === order.linkedSupplierInvoiceId || inv.workOrderId === order.id)
  );
  if (linkedInvoice) {
    const linkedTxRefId = linkedInvoice.linkedTransactionId;
    const existingAp = existingTransactions.find(
      (tx) =>
        !tx.deletedAt &&
        tx.status !== 'cancelled' &&
        (tx.id === linkedTxRefId || tx.supplierInvoiceId === linkedInvoice.id)
    );
    return {
      shouldCreatePayable: false,
      existingPayableTransactionId: existingAp?.id || linkedTxRefId,
      accountingMode: 'linked_supplier_invoice',
      seminovosDealId,
      reason: `Associada à fatura de fornecedor ${linkedInvoice.documentNumber} já lançada em Compras — conta a pagar única preservada sem duplicação.`,
    };
  }

  // 2. Check if a payable transaction already exists for this order
  const existingOrderTx = existingTransactions.find(
    (tx) =>
      !tx.deletedAt &&
      tx.status !== 'cancelled' &&
      (tx.id === order.linkedTransactionId || tx.linkedMaintenanceId === order.id)
  );
  if (existingOrderTx) {
    return {
      shouldCreatePayable: false,
      existingPayableTransactionId: existingOrderTx.id,
      accountingMode: order.serviceMode === 'internal' ? 'internal_stock_and_labor' : 'external_payable',
      seminovosDealId,
      reason: `Movimento financeiro ${existingOrderTx.reference} já associado a esta ordem.`,
    };
  }

  // 3. Internal workshop using internal stock + internal labor does NOT create a supplier AP
  const totals = computeWorkshopOrderTotals({
    partsUsed: order.partsUsed,
    serviceLines: order.serviceLines,
    laborHours: order.laborHours,
    laborRate: order.laborRate,
    quoteAmount: order.quoteAmount,
  });

  if (order.serviceMode === 'internal' || totals.externalServicesGross <= 0) {
    return {
      shouldCreatePayable: false,
      accountingMode: 'internal_stock_and_labor',
      seminovosDealId,
      reason:
        'Consumo de stock interno e mão de obra interna imputados ao histórico da matrícula sem gerar conta a pagar duplicada.',
    };
  }

  if (totals.externalServicesGross > 0 && order.status === 'completed') {
    return {
      shouldCreatePayable: true,
      accountingMode: 'external_payable',
      seminovosDealId,
      reason: 'Serviço externo encerrado sem fatura prévia em Compras — elegível para conta a pagar única.',
    };
  }

  return {
    shouldCreatePayable: false,
    accountingMode: 'none',
    seminovosDealId,
    reason: 'Ordem em curso — sem lançamento financeiro pendente.',
  };
}
