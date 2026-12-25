import type {
  Contract,
  MaintenanceOrder,
  ModuleId,
  SupplierInvoice,
  Transaction,
  Vehicle,
  VehicleInspection,
  VehicleSaleDeal,
  VehicleSaleInstallment,
  VehicleSaleStatus,
  VehicleTransferHistoryEntry,
} from '../types/erp.ts';

export type SeminovosCanonicalState = 'preparing' | 'available' | 'reserved' | 'sold';

export const SEMINOVOS_STATE_META: Record<
  SeminovosCanonicalState,
  { label: string; description: string; tone: 'amber' | 'emerald' | 'blue' | 'zinc' }
> = {
  preparing: {
    label: 'Em preparação',
    description: 'Viatura transferida para Seminovos em preparação técnica, estética ou documental.',
    tone: 'amber',
  },
  available: {
    label: 'Disponível para venda',
    description: 'Pronta para comercialização em stand e publicação autorizada no website.',
    tone: 'emerald',
  },
  reserved: {
    label: 'Reservada para venda',
    description: 'Proposta aceite ou sinal recebido; bloqueada para nova venda ou regresso à frota.',
    tone: 'blue',
  },
  sold: {
    label: 'Vendida',
    description: 'Venda concluída, saída de stock efetuada e anúncio removido do website.',
    tone: 'zinc',
  },
};

export function normalizeSeminovosState(status: VehicleSaleStatus): SeminovosCanonicalState {
  if (status === 'preparing' || status === 'in_stock') return 'preparing';
  if (status === 'available' || status === 'proposal') return 'available';
  if (status === 'reserved' || status === 'financed') return 'reserved';
  return 'sold';
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function computeDaysInStock(entryDate?: string, exitDate?: string, asOfDate?: string): number {
  if (!entryDate) return 0;
  const start = new Date(`${entryDate.slice(0, 10)}T12:00:00`);
  const endRef = exitDate || asOfDate || new Date().toISOString().slice(0, 10);
  const end = new Date(`${endRef.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
}

export interface TransferImpediment {
  code: 'active_contract' | 'confirmed_reservation' | 'pending_return_inspection' | 'already_in_seminovos' | 'already_sold';
  title: string;
  detail: string;
  recordId: string;
  recordLabel: string;
  targetModule: ModuleId;
}

export interface TransferValidationResult {
  allowed: boolean;
  impediments: TransferImpediment[];
}

export function isActiveSeminovosDeal(deal: VehicleSaleDeal): boolean {
  if (deal.deletedAt) return false;
  if (deal.status === 'cancelled') return false;
  if (deal.returnedToFleetAt) return false;
  return true;
}

export function isVehicleInSeminovos(vehicle: Vehicle, deals: VehicleSaleDeal[]): boolean {
  if (vehicle.status === 'for_sale' || vehicle.status === 'sold') return true;
  return deals.some((d) => d.vehicleId === vehicle.id && isActiveSeminovosDeal(d));
}

export interface RentalBlockCheckResult {
  blocked: boolean;
  blockingType?: 'seminovos' | 'sold' | 'workshop' | 'status';
  reason?: string;
  blockingRecordId?: string;
  blockingLabel?: string;
}

/**
 * Checks whether a vehicle is blocked from new rental reservations/contracts
 * because it is in Seminovos, sold, inactive, or immobilized in Workshop during the requested dates.
 */
export function isVehicleBlockedForRental(params: {
  vehicle: Vehicle;
  deals?: VehicleSaleDeal[];
  maintenances?: MaintenanceOrder[];
  startDate?: string;
  endDate?: string;
}): RentalBlockCheckResult {
  const { vehicle, deals = [], maintenances = [], startDate, endDate } = params;

  if (vehicle.status === 'sold') {
    const deal = deals.find((d) => d.vehicleId === vehicle.id && isActiveSeminovosDeal(d));
    return {
      blocked: true,
      blockingType: 'sold',
      reason: `Viatura ${vehicle.plate} encontra-se vendida e indisponível para locação.`,
      blockingRecordId: deal?.id || vehicle.id,
      blockingLabel: deal?.dealNumber || vehicle.plate,
    };
  }

  const activeDeal = deals.find((d) => d.vehicleId === vehicle.id && isActiveSeminovosDeal(d));
  if (vehicle.status === 'for_sale' || activeDeal) {
    return {
      blocked: true,
      blockingType: 'seminovos',
      reason: `Viatura ${vehicle.plate} está afeta ao stock de Seminovos (${activeDeal?.dealNumber || 'Para Venda'}) — bloqueada para novas reservas de aluguer.`,
      blockingRecordId: activeDeal?.id || vehicle.id,
      blockingLabel: activeDeal?.dealNumber || vehicle.plate,
    };
  }

  if (vehicle.status === 'inactive' || vehicle.status === 'blocked') {
    return {
      blocked: true,
      blockingType: 'status',
      reason: `Viatura ${vehicle.plate} encontra-se bloqueada ou inativa na frota.`,
      blockingRecordId: vehicle.id,
      blockingLabel: vehicle.plate,
    };
  }

  // Check active immobilizing workshop orders overlapping [startDate, endDate]
  const reqStart = (startDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const reqEnd = (endDate || reqStart).slice(0, 10);
  const immobilizingOrder = maintenances.find((m) => {
    if (m.deletedAt || m.vehicleId !== vehicle.id) return false;
    if (m.status === 'completed' || m.status === 'cancelled') return false;
    if (m.immobilizesVehicle === false) return false;
    const mStart = (m.entryDate || m.entryDateTime || '').slice(0, 10);
    const mEnd = (m.estimatedCompletionDate || m.exitDate || '2999-12-31').slice(0, 10);
    return mStart <= reqEnd && mEnd >= reqStart;
  });

  if (immobilizingOrder) {
    return {
      blocked: true,
      blockingType: 'workshop',
      reason: `Viatura ${vehicle.plate} imobilizada na Oficina (${immobilizingOrder.orderNumber || immobilizingOrder.id}) no período selecionado.`,
      blockingRecordId: immobilizingOrder.id,
      blockingLabel: immobilizingOrder.orderNumber || immobilizingOrder.id,
    };
  }

  return { blocked: false };
}

/**
 * Validates all operational rules before transferring a fleet vehicle to Seminovos.
 * Blocks transfer if active rental, confirmed future reservation, pending return inspection,
 * or existing Seminovos stock entry exists.
 */
export function validateTransferToSeminovos(params: {
  vehicle: Vehicle;
  contracts: Contract[];
  inspections: VehicleInspection[];
  deals: VehicleSaleDeal[];
  asOfDate?: string;
}): TransferValidationResult {
  const { vehicle, contracts, inspections, deals } = params;
  const impediments: TransferImpediment[] = [];

  if (vehicle.status === 'sold') {
    impediments.push({
      code: 'already_sold',
      title: 'Viatura já vendida',
      detail: `A viatura ${vehicle.plate} já concluiu processo de venda e saiu do stock.`,
      recordId: vehicle.id,
      recordLabel: vehicle.plate,
      targetModule: 'vehicle_sales',
    });
  }

  const existingActiveDeal = deals.find((d) => d.vehicleId === vehicle.id && isActiveSeminovosDeal(d));
  if (existingActiveDeal || vehicle.status === 'for_sale') {
    impediments.push({
      code: 'already_in_seminovos',
      title: 'Já existe ficha ativa em Seminovos',
      detail: `A viatura ${vehicle.plate} já se encontra no stock de Seminovos (${existingActiveDeal?.dealNumber || 'Para Venda'}). Não são permitidas fichas duplicadas.`,
      recordId: existingActiveDeal?.id || vehicle.id,
      recordLabel: existingActiveDeal?.dealNumber || vehicle.plate,
      targetModule: 'vehicle_sales',
    });
  }

  const activeContracts = contracts.filter(
    (c) => !c.deletedAt && c.vehicleId === vehicle.id && c.status === 'active'
  );
  for (const c of activeContracts) {
    impediments.push({
      code: 'active_contract',
      title: `Contrato de locação ativo (${c.contractNumber})`,
      detail: `Cliente: ${c.clientName} · Período: ${c.startDate} a ${c.endDate}. Encerre o contrato e conclua a devolução antes de transferir.`,
      recordId: c.id,
      recordLabel: c.contractNumber,
      targetModule: 'contracts',
    });
  }

  const reservedContracts = contracts.filter(
    (c) => !c.deletedAt && c.vehicleId === vehicle.id && c.status === 'reserved'
  );
  for (const r of reservedContracts) {
    impediments.push({
      code: 'confirmed_reservation',
      title: `Reserva futura confirmada (${r.contractNumber})`,
      detail: `Cliente: ${r.clientName} · Previsto: ${r.startDate} a ${r.endDate}. Cancele ou substitua a viatura na reserva antes de transferir.`,
      recordId: r.id,
      recordLabel: r.contractNumber,
      targetModule: 'contracts',
    });
  }

  // Pending return inspection: either a draft return inspection for this vehicle,
  // OR a completed delivery inspection linked to a non-cancelled contract that has no completed return inspection
  const vehicleInspections = inspections.filter((i) => !i.deletedAt && i.vehicleId === vehicle.id);
  const draftReturns = vehicleInspections.filter(
    (i) => i.inspectionType === 'return' && i.status !== 'completed'
  );
  for (const dr of draftReturns) {
    impediments.push({
      code: 'pending_return_inspection',
      title: `Vistoria de devolução pendente (${dr.inspectionNumber})`,
      detail: `Vistoria em rascunho de ${dr.dateTime.slice(0, 10)}. Conclua o checklist de devolução antes de transferir.`,
      recordId: dr.id,
      recordLabel: dr.inspectionNumber,
      targetModule: 'inspections',
    });
  }

  const completedReturnContractIds = new Set(
    vehicleInspections
      .filter((i) => i.inspectionType === 'return' && i.status === 'completed' && i.contractId)
      .map((i) => i.contractId as string)
  );
  const cancelledContractIds = new Set(
    contracts.filter((c) => c.status === 'cancelled').map((c) => c.id)
  );
  const unreturnedDeliveries = vehicleInspections.filter(
    (i) =>
      i.inspectionType === 'delivery' &&
      i.status === 'completed' &&
      i.contractId &&
      !cancelledContractIds.has(i.contractId) &&
      !completedReturnContractIds.has(i.contractId)
  );
  for (const del of unreturnedDeliveries) {
    // Avoid duplicating if the same contract is already flagged as active_contract
    const contractIsAlreadyActive = activeContracts.some((c) => c.id === del.contractId);
    if (!contractIsAlreadyActive) {
      impediments.push({
        code: 'pending_return_inspection',
        title: `Devolução sem vistoria concluída (${del.inspectionNumber})`,
        detail: `Existe vistoria de entrega concluída para o contrato ${del.contractNumber || del.contractId} sem vistoria de devolução registada.`,
        recordId: del.id,
        recordLabel: del.inspectionNumber,
        targetModule: 'inspections',
      });
    }
  }

  return {
    allowed: impediments.length === 0,
    impediments,
  };
}

export interface ReturnToFleetValidationResult {
  allowed: boolean;
  reason?: string;
  shouldUnpublishWebsite: boolean;
}

export function validateReturnToFleet(params: {
  deal: VehicleSaleDeal;
  reason: string;
}): ReturnToFleetValidationResult {
  const canonical = normalizeSeminovosState(params.deal.status);
  if (canonical === 'sold') {
    return {
      allowed: false,
      reason: 'Não é possível devolver à frota uma viatura cuja venda já foi concluída.',
      shouldUnpublishWebsite: false,
    };
  }
  if (canonical === 'reserved') {
    return {
      allowed: false,
      reason: 'A viatura encontra-se reservada para venda. Cancele ou liberte a reserva de venda antes de devolver à frota.',
      shouldUnpublishWebsite: false,
    };
  }
  if (!params.reason || params.reason.trim().length < 3) {
    return {
      allowed: false,
      reason: 'Indique o motivo da devolução à frota de aluguer (mínimo 3 caracteres).',
      shouldUnpublishWebsite: false,
    };
  }
  return {
    allowed: true,
    shouldUnpublishWebsite: true,
  };
}

export function buildTransferHistoryEntry(params: {
  origin: 'fleet' | 'seminovos';
  destination: 'fleet' | 'seminovos';
  transferDate: string;
  reason: string;
  initialSaleStatus?: 'preparing' | 'available';
  actorUid: string;
  actorName: string;
  dealId?: string;
  websiteUnpublished?: boolean;
}): VehicleTransferHistoryEntry {
  return {
    id: `trf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    origin: params.origin,
    destination: params.destination,
    transferDate: params.transferDate,
    timestamp: new Date().toISOString(),
    reason: params.reason.trim(),
    initialSaleStatus: params.initialSaleStatus,
    actorUid: params.actorUid,
    actorName: params.actorName,
    dealId: params.dealId,
    websiteUnpublished: params.websiteUnpublished,
  };
}

export interface SeminovosFinancialSummary {
  canViewFinancials: boolean;
  daysInStock: number;
  purchasePrice: number | null;
  bookValue: number | null;
  linkedWorkshopOrdersCount: number;
  linkedWorkshopCost: number | null;
  linkedDirectExpensesCount: number;
  linkedDirectExpensesCost: number | null;
  manualPrepCosts: number | null;
  totalPreparationCost: number | null;
  totalCostBasis: number | null;
  marginBasis: 'purchase_plus_prep' | 'book_value_plus_prep';
  marginBasisLabel: string;
  askingPrice: number;
  minAuthorizedPrice: number | null;
  discountAmount: number;
  tradeInValue: number;
  effectiveSalePrice: number;
  estimatedMargin: number | null;
  estimatedMarginPct: number | null;
  commissionAmount: number | null;
  netMarginAfterCommission: number | null;
  openInstallmentsAmount: number;
}

/**
 * Computes Seminovos preparation costs and margins while deduplicating linked workshop orders,
 * supplier invoices, and transactions so no expense is double-counted or generates a second AP.
 */
export function computeSeminovosFinancials(params: {
  vehicle?: Vehicle;
  deal: VehicleSaleDeal;
  maintenances: MaintenanceOrder[];
  transactions: Transaction[];
  supplierInvoices: SupplierInvoice[];
  canViewFinancials: boolean;
  asOfDate?: string;
}): SeminovosFinancialSummary {
  const { vehicle, deal, maintenances, transactions, supplierInvoices, canViewFinancials, asOfDate } = params;

  const daysInStock = computeDaysInStock(
    deal.transferDate || deal.stockEntryDate,
    normalizeSeminovosState(deal.status) === 'sold' ? deal.deliveryDate || deal.saleConfirmedAt?.slice(0, 10) : undefined,
    asOfDate
  );

  const linkedMaintIdSet = new Set(deal.linkedMaintenanceIds || []);
  const linkedMaintenances = maintenances.filter(
    (m) =>
      !m.deletedAt &&
      m.status !== 'cancelled' &&
      (m.linkedSeminovosDealId === deal.id || linkedMaintIdSet.has(m.id))
  );

  // Track transactions/invoices already covered by linked maintenance orders to prevent double counting
  const coveredTxIds = new Set<string>();
  const coveredInvIds = new Set<string>();
  let linkedWorkshopCost = 0;
  for (const m of linkedMaintenances) {
    linkedWorkshopCost += Number(m.cost) || 0;
    if (m.linkedTransactionId) coveredTxIds.add(m.linkedTransactionId);
    if (m.linkedSupplierInvoiceId) coveredInvIds.add(m.linkedSupplierInvoiceId);
  }

  const linkedExpTxIds = new Set(deal.linkedExpenseTransactionIds || []);
  const linkedSupInvIds = new Set(deal.linkedSupplierInvoiceIds || []);

  let linkedDirectExpensesCost = 0;
  let linkedDirectExpensesCount = 0;

  for (const inv of supplierInvoices) {
    if (inv.deletedAt || inv.status === 'cancelled') continue;
    if (!linkedSupInvIds.has(inv.id) || coveredInvIds.has(inv.id)) continue;
    linkedDirectExpensesCost += Number(inv.totalGross) || 0;
    linkedDirectExpensesCount += 1;
    if (inv.linkedTransactionId) coveredTxIds.add(inv.linkedTransactionId);
  }

  for (const tx of transactions) {
    if (tx.deletedAt || tx.status === 'cancelled') continue;
    if (!linkedExpTxIds.has(tx.id) || coveredTxIds.has(tx.id)) continue;
    linkedDirectExpensesCost += Number(tx.amount) || 0;
    linkedDirectExpensesCount += 1;
  }

  const manualPrepCosts = round2(
    (Number(deal.preparationCost) || 0) +
      (Number(deal.repairsCost) || 0) +
      (Number(deal.transportCost) || 0) +
      (Number(deal.legalizationCost) || 0) +
      (Number(deal.otherCosts) || 0)
  );

  const totalPreparationCost = round2(linkedWorkshopCost + linkedDirectExpensesCost + manualPrepCosts);
  const purchasePrice = round2(Number(vehicle?.purchasePrice ?? deal.purchasePrice) || 0);
  const rawBookValue = deal.bookValue ?? vehicle?.bookValue;
  const bookValue = rawBookValue !== undefined && rawBookValue !== null ? round2(Number(rawBookValue)) : null;

  const marginBasis: 'purchase_plus_prep' | 'book_value_plus_prep' =
    deal.marginBasis === 'book_value_plus_prep' && bookValue !== null
      ? 'book_value_plus_prep'
      : 'purchase_plus_prep';

  const baseAcquisition = marginBasis === 'book_value_plus_prep' && bookValue !== null ? bookValue : purchasePrice;
  const totalCostBasis = round2(baseAcquisition + totalPreparationCost);

  const askingPrice = round2(Number(deal.askingPrice) || 0);
  const discountAmount = round2(Math.max(0, Number(deal.discountAmount) || 0));
  const tradeInValue = deal.hasTradeIn ? round2(Math.max(0, Number(deal.tradeInValue) || 0)) : 0;
  const baseSale = Number(deal.agreedSalePrice) > 0 ? Number(deal.agreedSalePrice) : askingPrice;
  const effectiveSalePrice = round2(Math.max(0, baseSale - discountAmount));

  const estimatedMargin = round2(effectiveSalePrice - totalCostBasis);
  const estimatedMarginPct =
    effectiveSalePrice > 0 ? round2((estimatedMargin / effectiveSalePrice) * 100) : 0;

  const commissionAmount = round2(
    Number(deal.commissionAmount) ||
      (effectiveSalePrice * (Number(deal.commissionRatePct) || 0)) / 100
  );
  const netMarginAfterCommission = round2(estimatedMargin - commissionAmount);

  const openInstallmentsAmount = round2(
    (deal.installments || [])
      .filter((inst) => !inst.paid)
      .reduce((acc, inst) => acc + (Number(inst.amount) || 0), 0)
  );

  const marginBasisLabel =
    marginBasis === 'book_value_plus_prep'
      ? 'Preço de venda líquido menos (valor contabilístico + preparação)'
      : 'Preço de venda líquido menos (valor de compra original + preparação)';

  if (!canViewFinancials) {
    return {
      canViewFinancials: false,
      daysInStock,
      purchasePrice: null,
      bookValue: null,
      linkedWorkshopOrdersCount: linkedMaintenances.length,
      linkedWorkshopCost: null,
      linkedDirectExpensesCount,
      linkedDirectExpensesCost: null,
      manualPrepCosts: null,
      totalPreparationCost: null,
      totalCostBasis: null,
      marginBasis,
      marginBasisLabel: 'Acesso financeiro restrito',
      askingPrice,
      minAuthorizedPrice: null,
      discountAmount,
      tradeInValue,
      effectiveSalePrice,
      estimatedMargin: null,
      estimatedMarginPct: null,
      commissionAmount: null,
      netMarginAfterCommission: null,
      openInstallmentsAmount,
    };
  }

  return {
    canViewFinancials: true,
    daysInStock,
    purchasePrice,
    bookValue,
    linkedWorkshopOrdersCount: linkedMaintenances.length,
    linkedWorkshopCost: round2(linkedWorkshopCost),
    linkedDirectExpensesCount,
    linkedDirectExpensesCost: round2(linkedDirectExpensesCost),
    manualPrepCosts,
    totalPreparationCost,
    totalCostBasis,
    marginBasis,
    marginBasisLabel,
    askingPrice,
    minAuthorizedPrice:
      deal.minAuthorizedPrice !== undefined ? round2(Number(deal.minAuthorizedPrice)) : null,
    discountAmount,
    tradeInValue,
    effectiveSalePrice,
    estimatedMargin,
    estimatedMarginPct,
    commissionAmount,
    netMarginAfterCommission,
    openInstallmentsAmount,
  };
}

export interface IdempotentSaleConfirmationInput {
  deal: VehicleSaleDeal;
  vehicle: Vehicle;
  existingTransactions: Transaction[];
  ownerId: string;
  companyId?: string;
  branchId?: string;
  nowIso?: string;
}

export interface IdempotentSaleConfirmationResult {
  alreadyConfirmed: boolean;
  stockExitCount: number;
  depositAppliedAmount: number;
  remainingReceivableAmount: number;
  shouldUnpublishWebsite: boolean;
  updatedDeal: VehicleSaleDeal;
  updatedVehicle: Vehicle;
  transactionsToCreate: Array<Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>>;
}

/**
 * Idempotently concludes a Seminovos vehicle sale:
 * - Repeating confirmation produces ZERO additional stock exits and ZERO duplicate AR entries.
 * - Existing signal/reservation deposit is applied ONCE.
 * - Unpublishes the vehicle from the Website "Seminovos" page automatically.
 */
export function prepareIdempotentSaleConfirmation(
  input: IdempotentSaleConfirmationInput
): IdempotentSaleConfirmationResult {
  const { deal, vehicle, existingTransactions, ownerId, companyId, branchId } = input;
  const nowIso = input.nowIso || new Date().toISOString();
  const today = nowIso.slice(0, 10);

  const saleKeyPrefix = `seminovos_sale:${deal.id}`;
  const alreadyHasSaleTx = existingTransactions.some(
    (t) =>
      !t.deletedAt &&
      t.status !== 'cancelled' &&
      (t.id === deal.linkedSaleTxId ||
        (t.sourceEventKey && t.sourceEventKey.startsWith(saleKeyPrefix)))
  );

  if ((deal.saleConfirmedAt && deal.stockExitedAt) || alreadyHasSaleTx) {
    return {
      alreadyConfirmed: true,
      stockExitCount: 0,
      depositAppliedAmount: 0,
      remainingReceivableAmount: 0,
      shouldUnpublishWebsite: true,
      updatedDeal: {
        ...deal,
        status: deal.status === 'delivered' ? 'delivered' : 'sold',
        publishedOnWebsite: false,
      },
      updatedVehicle: {
        ...vehicle,
        status: 'sold',
      },
      transactionsToCreate: [],
    };
  }

  const baseSalePrice = Number(deal.agreedSalePrice) > 0 ? Number(deal.agreedSalePrice) : Number(deal.askingPrice) || 0;
  const discount = Math.max(0, Number(deal.discountAmount) || 0);
  const netSalePrice = round2(Math.max(0, baseSalePrice - discount));
  const tradeInValue = deal.hasTradeIn ? round2(Math.max(0, Number(deal.tradeInValue) || 0)) : 0;
  const afterTradeIn = round2(Math.max(0, netSalePrice - tradeInValue));

  const depositAppliedAmount = deal.depositAppliedOnce
    ? 0
    : round2(Math.min(Math.max(0, Number(deal.reservationDeposit) || 0), afterTradeIn));
  const remainingReceivableAmount = round2(Math.max(0, afterTradeIn - depositAppliedAmount));

  const transactionsToCreate: Array<Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>> = [];

  if (remainingReceivableAmount > 0) {
    const customInstallments = (deal.installments || []).filter((inst) => !inst.paid && inst.amount > 0);
    if (deal.paymentMode === 'installments' && customInstallments.length > 0) {
      // Scale or keep custom installments so total equals remainingReceivableAmount
      let remainingPool = remainingReceivableAmount;
      customInstallments.forEach((inst: VehicleSaleInstallment, idx: number) => {
        const isLast = idx === customInstallments.length - 1;
        const amount = isLast ? round2(Math.max(0, remainingPool)) : round2(Math.min(inst.amount, remainingPool));
        remainingPool = round2(remainingPool - amount);
        if (amount <= 0) return;
        transactionsToCreate.push({
          reference: `${deal.dealNumber}-P${inst.number}`,
          type: 'income',
          category: 'vehicle_sale',
          description: `Venda Seminovos ${deal.vehiclePlate} (${deal.vehicleLabel}) — Prestação ${inst.number}/${customInstallments.length}`,
          amount,
          paidAmount: 0,
          date: today,
          competenceDate: today,
          dueDate: inst.dueDate || today,
          status: 'pending',
          paymentMethod: inst.paymentMethod || 'bank_transfer',
          vehicleId: vehicle.id,
          vehiclePlate: vehicle.plate,
          clientId: deal.buyerClientId,
          clientName: deal.buyerName || 'Comprador Seminovos',
          operationType: 'vehicle_sale',
          sourceDocType: 'contract',
          sourceDocId: deal.id,
          sourceEventKey: `${saleKeyPrefix}:inst:${inst.number}`,
          installmentGroupId: deal.id,
          installmentNumber: inst.number,
          installmentTotal: customInstallments.length,
          companyId: companyId || deal.companyId || vehicle.companyId,
          branchId: branchId || deal.branchId || vehicle.branchId,
          notes: depositAppliedAmount > 0 ? `Sinal aplicado uma única vez: ${depositAppliedAmount.toFixed(2)} €` : undefined,
          ownerId,
        });
      });
    } else {
      transactionsToCreate.push({
        reference: `${deal.dealNumber}-VENDA`,
        type: 'income',
        category: 'vehicle_sale',
        description: `Venda Seminovos ${deal.vehiclePlate} (${deal.vehicleLabel})`,
        amount: remainingReceivableAmount,
        paidAmount: 0,
        date: today,
        competenceDate: today,
        dueDate: deal.deliveryDate || today,
        status: 'pending',
        paymentMethod: 'bank_transfer',
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: deal.buyerClientId,
        clientName: deal.buyerName || 'Comprador Seminovos',
        operationType: 'vehicle_sale',
        sourceDocType: 'contract',
        sourceDocId: deal.id,
        sourceEventKey: `${saleKeyPrefix}:single`,
        companyId: companyId || deal.companyId || vehicle.companyId,
        branchId: branchId || deal.branchId || vehicle.branchId,
        notes:
          depositAppliedAmount > 0 || tradeInValue > 0
            ? `Preço líquido ${netSalePrice.toFixed(2)} € · Retoma ${tradeInValue.toFixed(2)} € · Sinal aplicado ${depositAppliedAmount.toFixed(2)} €`
            : undefined,
        ownerId,
      });
    }
  }

  const updatedDeal: VehicleSaleDeal = {
    ...deal,
    status: 'sold',
    agreedSalePrice: baseSalePrice,
    depositAppliedOnce: deal.depositAppliedOnce || depositAppliedAmount > 0,
    saleConfirmedAt: nowIso,
    stockExitedAt: nowIso,
    publishedOnWebsite: false,
  };

  const updatedVehicle: Vehicle = {
    ...vehicle,
    status: 'sold',
    salePrice: netSalePrice,
  };

  return {
    alreadyConfirmed: false,
    stockExitCount: 1,
    depositAppliedAmount,
    remainingReceivableAmount,
    shouldUnpublishWebsite: true,
    updatedDeal,
    updatedVehicle,
    transactionsToCreate,
  };
}
