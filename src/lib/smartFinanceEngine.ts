import type {
  BankAccount,
  Contract,
  IntegrationRecord,
  PaymentMethod,
  Transaction,
  TransactionAuditEntry,
  TransactionCostAllocation,
  TransactionPartialPayment,
} from '../types/erp.ts';

export type MultiMonthProrationRule = 'prorate_by_days' | 'prorate_equal_months' | 'on_issue';

export function roundMoney(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function getTransactionNetTotal(tx: Pick<Transaction, 'amount' | 'interestAmount' | 'discountAmount'>): number {
  return roundMoney(Math.max(0, (tx.amount || 0) + (tx.interestAmount || 0) - (tx.discountAmount || 0)));
}

export function getTransactionPaidSoFar(tx: Pick<Transaction, 'status' | 'amount' | 'interestAmount' | 'discountAmount' | 'paidAmount'>): number {
  if (tx.status === 'paid') return getTransactionNetTotal(tx);
  if (tx.status === 'cancelled') return 0;
  return roundMoney(Math.max(0, tx.paidAmount || 0));
}

export function getTransactionOpenBalance(tx: Pick<Transaction, 'status' | 'amount' | 'interestAmount' | 'discountAmount' | 'paidAmount'>): number {
  if (tx.status === 'paid' || tx.status === 'cancelled') return 0;
  return roundMoney(Math.max(0, getTransactionNetTotal(tx) - getTransactionPaidSoFar(tx)));
}

// ==================== 1. COST ALLOCATION (RATEIO) VALIDATION ====================
export interface CostAllocationValidationResult {
  valid: boolean;
  allocatedSum: number;
  expectedAmount: number;
  difference: number;
  error?: string;
}

export function validateCostAllocations(
  expectedAmount: number,
  allocations?: TransactionCostAllocation[]
): CostAllocationValidationResult {
  const expected = roundMoney(expectedAmount);
  if (!allocations || allocations.length === 0) {
    return { valid: true, allocatedSum: expected, expectedAmount: expected, difference: 0 };
  }

  for (const alloc of allocations) {
    if (!Number.isFinite(alloc.amount) || alloc.amount <= 0) {
      return {
        valid: false,
        allocatedSum: 0,
        expectedAmount: expected,
        difference: expected,
        error: 'Cada linha do rateio deve ter um valor superior a zero.',
      };
    }
    if (!alloc.vehiclePlate && !alloc.vehicleId && !alloc.costCenterId && !alloc.costCenterName) {
      return {
        valid: false,
        allocatedSum: 0,
        expectedAmount: expected,
        difference: expected,
        error: 'Cada linha do rateio deve indicar uma matrícula ou centro de custo.',
      };
    }
  }

  const allocatedSum = roundMoney(allocations.reduce((sum, a) => sum + (Number(a.amount) || 0), 0));
  const difference = roundMoney(expected - allocatedSum);

  if (Math.abs(difference) > 0.01) {
    return {
      valid: false,
      allocatedSum,
      expectedAmount: expected,
      difference,
      error: `A soma do rateio (${allocatedSum.toFixed(2)} €) difere do valor lançado (${expected.toFixed(2)} €) em ${difference.toFixed(2)} €.`,
    };
  }

  return { valid: true, allocatedSum, expectedAmount: expected, difference: 0 };
}

// ==================== 2. RENTAL + REFUNDABLE DEPOSIT BREAKDOWN ====================
export interface RentalInitialChargeSummary {
  rentalAmount: number;
  depositAmount: number;
  initialChargeTotal: number;
  dreRecognizedRevenue: number;
  depositExcludedFromDre: boolean;
}

export function computeRentalInitialChargeSummary(params: {
  rentalAmount: number;
  depositAmount: number;
  isDepositRefundable?: boolean;
}): RentalInitialChargeSummary {
  const rentalAmount = roundMoney(Math.max(0, params.rentalAmount));
  const depositAmount = roundMoney(Math.max(0, params.depositAmount));
  const isRefundable = params.isDepositRefundable !== false;
  return {
    rentalAmount,
    depositAmount,
    initialChargeTotal: roundMoney(rentalAmount + depositAmount),
    dreRecognizedRevenue: rentalAmount,
    depositExcludedFromDre: isRefundable,
  };
}

// ==================== 3. PARTIAL & TOTAL SETTLEMENT ENGINE ====================
export interface SettlementInput {
  amount: number;
  effectiveDate: string;
  method: PaymentMethod;
  bankAccountId?: string;
  receiptNumber?: string;
  proofUrl?: string;
  proofName?: string;
  notes?: string;
  actorId?: string;
  actorName: string;
}

export interface SettlementComputation {
  valid: boolean;
  error?: string;
  appliedAmount: number;
  newPaidAmount: number;
  remainingBalance: number;
  newStatus: Transaction['status'];
  bankBalanceDelta: number; // positive for income, negative for expense
  paymentRecord: TransactionPartialPayment;
  auditEntry: TransactionAuditEntry;
  updatedPartialPayments: TransactionPartialPayment[];
  updatedChangeHistory: TransactionAuditEntry[];
}

export function applyTransactionSettlement(
  tx: Transaction,
  input: SettlementInput
): SettlementComputation {
  const emptyPayment: TransactionPartialPayment = {
    id: `pay_${Date.now().toString(36)}`,
    date: input.effectiveDate,
    amount: 0,
    method: input.method,
    bankAccountId: input.bankAccountId || tx.bankAccountId,
  };
  const emptyAudit: TransactionAuditEntry = {
    id: `aud_${Date.now().toString(36)}`,
    date: new Date().toISOString(),
    actorId: input.actorId,
    actorName: input.actorName,
    action: 'partial_settle',
    summary: '',
  };

  if (tx.status === 'cancelled') {
    return {
      valid: false,
      error: 'Não é possível liquidar um lançamento cancelado.',
      appliedAmount: 0,
      newPaidAmount: getTransactionPaidSoFar(tx),
      remainingBalance: 0,
      newStatus: tx.status,
      bankBalanceDelta: 0,
      paymentRecord: emptyPayment,
      auditEntry: emptyAudit,
      updatedPartialPayments: tx.partialPayments || [],
      updatedChangeHistory: tx.changeHistory || [],
    };
  }

  const openBalance = getTransactionOpenBalance(tx);
  const applied = roundMoney(input.amount);
  if (applied <= 0) {
    return {
      valid: false,
      error: 'O valor da liquidação deve ser superior a zero.',
      appliedAmount: 0,
      newPaidAmount: getTransactionPaidSoFar(tx),
      remainingBalance: openBalance,
      newStatus: tx.status,
      bankBalanceDelta: 0,
      paymentRecord: emptyPayment,
      auditEntry: emptyAudit,
      updatedPartialPayments: tx.partialPayments || [],
      updatedChangeHistory: tx.changeHistory || [],
    };
  }

  if (applied > openBalance + 0.01) {
    return {
      valid: false,
      error: `O montante (${applied.toFixed(2)} €) excede o saldo em aberto (${openBalance.toFixed(2)} €).`,
      appliedAmount: 0,
      newPaidAmount: getTransactionPaidSoFar(tx),
      remainingBalance: openBalance,
      newStatus: tx.status,
      bankBalanceDelta: 0,
      paymentRecord: emptyPayment,
      auditEntry: emptyAudit,
      updatedPartialPayments: tx.partialPayments || [],
      updatedChangeHistory: tx.changeHistory || [],
    };
  }

  const netTotal = getTransactionNetTotal(tx);
  const prevPaid = getTransactionPaidSoFar(tx);
  const newPaidAmount = roundMoney(Math.min(netTotal, prevPaid + applied));
  const remainingBalance = roundMoney(Math.max(0, netTotal - newPaidAmount));
  const fullyPaid = remainingBalance <= 0.01;
  const newStatus: Transaction['status'] = fullyPaid ? 'paid' : tx.status === 'overdue' ? 'overdue' : 'pending';
  const bankBalanceDelta = tx.type === 'income' ? applied : -applied;

  const paymentRecord: TransactionPartialPayment = {
    id: `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: input.effectiveDate,
    amount: applied,
    method: input.method,
    bankAccountId: input.bankAccountId || tx.bankAccountId,
    receiptNumber: input.receiptNumber?.trim() || undefined,
    proofUrl: input.proofUrl || undefined,
    proofName: input.proofName || undefined,
    notes: input.notes?.trim() || undefined,
    recordedBy: input.actorName,
  };

  const auditEntry: TransactionAuditEntry = {
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toISOString(),
    actorId: input.actorId,
    actorName: input.actorName,
    action: fullyPaid ? 'settle' : 'partial_settle',
    reason: input.notes?.trim() || undefined,
    summary: fullyPaid
      ? `Liquidação total de ${applied.toFixed(2)} € em ${input.effectiveDate} (saldo restante 0.00 €).`
      : `Liquidação parcial de ${applied.toFixed(2)} € em ${input.effectiveDate} (saldo restante ${remainingBalance.toFixed(2)} €).`,
  };

  return {
    valid: true,
    appliedAmount: applied,
    newPaidAmount,
    remainingBalance,
    newStatus,
    bankBalanceDelta,
    paymentRecord,
    auditEntry,
    updatedPartialPayments: [...(tx.partialPayments || []), paymentRecord],
    updatedChangeHistory: [...(tx.changeHistory || []), auditEntry],
  };
}

// ==================== 4. SETTLED ENTRY PROTECTION & AUDITABLE REVERSAL / ADJUSTMENT ====================
export function validateSettledTransactionEdit(
  previousTx: Transaction | undefined,
  nextData: Partial<Transaction>,
  options?: { allowSettledOverride?: boolean; allowStatusRevert?: boolean }
): { allowed: boolean; error?: string } {
  if (!previousTx) return { allowed: true };

  const wasSettled = previousTx.status === 'paid' || (previousTx.paidAmount || 0) > 0.001;
  if (!wasSettled) return { allowed: true };

  // Detect any change to financial amount, type, category, bankAccount, or status revert
  const amountChanged =
    typeof nextData.amount === 'number' && Math.abs(nextData.amount - previousTx.amount) > 0.005;
  const typeChanged = typeof nextData.type === 'string' && nextData.type !== previousTx.type;
  const categoryChanged =
    typeof nextData.category === 'string' && nextData.category !== previousTx.category;
  const statusDowngraded =
    previousTx.status === 'paid' && typeof nextData.status === 'string' && nextData.status !== 'paid';

  if (statusDowngraded && !options?.allowStatusRevert) {
    return {
      allowed: false,
      error:
        'Sem permissão para voltar/reabrir pagamento já recebido ou pago. Solicite acesso ao Superadministrador em Perfis e Permissões.',
    };
  }

  if ((amountChanged || typeChanged || categoryChanged) && !options?.allowSettledOverride) {
    return {
      allowed: false,
      error:
        'Lançamentos já liquidados não podem ser alterados diretamente sem permissão "Editar/alterar pagamentos já recebidos/pagos" (concedida pelo Superadministrador em Perfis e Permissões).',
    };
  }

  return { allowed: true };
}

export interface ReversalBuildResult {
  valid: boolean;
  error?: string;
  counterEntry?: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;
  originalAuditEntry?: TransactionAuditEntry;
  bankBalanceDelta: number;
}

export function buildAuditableReversalOrAdjustment(params: {
  originalTx: Transaction;
  mode: 'reversal' | 'adjustment';
  reason: string;
  adjustmentAmount?: number; // signed or positive for adjustment
  adjustmentType?: 'income' | 'expense';
  effectiveDate: string;
  actorId?: string;
  actorName: string;
}): ReversalBuildResult {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 4) {
    return {
      valid: false,
      error: 'Indique um motivo auditável (mínimo 4 caracteres) para o estorno/ajuste.',
      bankBalanceDelta: 0,
    };
  }

  const { originalTx, mode, effectiveDate, actorId, actorName } = params;
  const nowIso = new Date().toISOString();

  if (mode === 'reversal') {
    if (originalTx.reversedByTransactionId) {
      return {
        valid: false,
        error: 'Este lançamento já foi estornado anteriormente.',
        bankBalanceDelta: 0,
      };
    }

    const settledAmt = getTransactionPaidSoFar(originalTx);
    const reverseAmt = settledAmt > 0 ? settledAmt : originalTx.amount;
    const oppositeType: 'income' | 'expense' = originalTx.type === 'income' ? 'expense' : 'income';
    const bankDelta =
      settledAmt > 0 ? (oppositeType === 'income' ? settledAmt : -settledAmt) : 0;

    const reversalAudit: TransactionAuditEntry = {
      id: `aud_${Date.now().toString(36)}_rev`,
      date: nowIso,
      actorId,
      actorName,
      action: 'reverse',
      reason: cleanReason,
      summary: `Estorno auditável de ${originalTx.reference} (${reverseAmt.toFixed(2)} €). Motivo: ${cleanReason}`,
    };

    const counterEntry: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
      companyId: originalTx.companyId,
      branchId: originalTx.branchId,
      reference: `EST-${originalTx.reference}`.slice(0, 50),
      type: oppositeType,
      category: originalTx.category,
      description: `Estorno de ${originalTx.reference} — ${originalTx.description}`.slice(0, 240),
      amount: reverseAmt,
      netAmount: originalTx.netAmount ? roundMoney((reverseAmt / Math.max(originalTx.amount, 0.01)) * originalTx.netAmount) : reverseAmt,
      vatAmount: originalTx.vatAmount ? roundMoney((reverseAmt / Math.max(originalTx.amount, 0.01)) * originalTx.vatAmount) : 0,
      vatRate: originalTx.vatRate,
      paidAmount: settledAmt > 0 ? reverseAmt : 0,
      date: effectiveDate,
      competenceDate: originalTx.competenceDate || effectiveDate,
      dueDate: effectiveDate,
      paidDate: settledAmt > 0 ? effectiveDate : undefined,
      status: settledAmt > 0 ? 'paid' : 'pending',
      paymentMethod: originalTx.paymentMethod,
      bankAccountId: originalTx.bankAccountId,
      vehicleId: originalTx.vehicleId,
      vehiclePlate: originalTx.vehiclePlate,
      clientId: originalTx.clientId,
      clientName: originalTx.clientName,
      supplierId: originalTx.supplierId,
      supplierName: originalTx.supplierName,
      contractId: originalTx.contractId,
      contractNumber: originalTx.contractNumber,
      costCenterId: originalTx.costCenterId,
      costCenterName: originalTx.costCenterName,
      operationType: originalTx.operationType,
      approvalStatus: 'approved',
      approvedBy: actorName,
      approvedAt: nowIso.slice(0, 16),
      sourceDocType: 'reversal',
      sourceDocId: originalTx.id,
      isReversal: true,
      reversesTransactionId: originalTx.id,
      reversalReason: cleanReason,
      changeHistory: [reversalAudit],
      notes: `Estorno auditável do lançamento ${originalTx.reference}. Motivo: ${cleanReason}`,
    };

    return {
      valid: true,
      counterEntry,
      originalAuditEntry: reversalAudit,
      bankBalanceDelta: bankDelta,
    };
  }

  // Adjustment mode
  const adjAmt = roundMoney(Math.abs(params.adjustmentAmount || 0));
  if (adjAmt <= 0) {
    return {
      valid: false,
      error: 'O valor do ajuste deve ser superior a zero.',
      bankBalanceDelta: 0,
    };
  }
  const adjType = params.adjustmentType || originalTx.type;
  const adjustAudit: TransactionAuditEntry = {
    id: `aud_${Date.now().toString(36)}_adj`,
    date: nowIso,
    actorId,
    actorName,
    action: 'adjust',
    reason: cleanReason,
    summary: `Ajuste auditável de ${adjAmt.toFixed(2)} € (${adjType === 'income' ? 'Receita' : 'Despesa'}) ligado a ${originalTx.reference}. Motivo: ${cleanReason}`,
  };

  const counterEntry: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
    companyId: originalTx.companyId,
    branchId: originalTx.branchId,
    reference: `AJU-${originalTx.reference}`.slice(0, 50),
    type: adjType,
    category: originalTx.category,
    description: `Ajuste sobre ${originalTx.reference} — ${cleanReason}`.slice(0, 240),
    amount: adjAmt,
    netAmount: adjAmt,
    vatAmount: 0,
    date: effectiveDate,
    competenceDate: originalTx.competenceDate || effectiveDate,
    dueDate: effectiveDate,
    status: 'pending',
    paymentMethod: originalTx.paymentMethod,
    bankAccountId: originalTx.bankAccountId,
    vehicleId: originalTx.vehicleId,
    vehiclePlate: originalTx.vehiclePlate,
    clientId: originalTx.clientId,
    clientName: originalTx.clientName,
    supplierId: originalTx.supplierId,
    supplierName: originalTx.supplierName,
    contractId: originalTx.contractId,
    contractNumber: originalTx.contractNumber,
    costCenterId: originalTx.costCenterId,
    costCenterName: originalTx.costCenterName,
    operationType: originalTx.operationType,
    approvalStatus: 'approved',
    approvedBy: actorName,
    approvedAt: nowIso.slice(0, 16),
    sourceDocType: 'adjustment',
    sourceDocId: originalTx.id,
    reversesTransactionId: originalTx.id,
    reversalReason: cleanReason,
    changeHistory: [adjustAudit],
    notes: `Ajuste auditável ligado a ${originalTx.reference}. Motivo: ${cleanReason}`,
  };

  return {
    valid: true,
    counterEntry,
    originalAuditEntry: adjustAudit,
    bankBalanceDelta: 0,
  };
}

// ==================== 5. FUEL SUPPLIER INVOICE CONSOLIDATION (PRIO / GALP / VIA VERDE) ====================
export interface FuelMovementItem {
  id: string;
  provider: 'prio' | 'galp' | 'via_verde' | string;
  date: string;
  vehicleId?: string;
  vehiclePlate: string;
  amount: number;
  description?: string;
  driverId?: string;
  driverName?: string;
}

export interface ConsolidatedFuelPayableResult {
  valid: boolean;
  error?: string;
  payable?: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;
  coveredMovementIds: string[];
  perPlateBreakdown: Array<{ vehiclePlate: string; amount: number; count: number }>;
  totalFromMovements: number;
  invoiceAmount: number;
  difference: number;
}

export function consolidateFuelInvoiceWithMovements(params: {
  supplierName: string;
  supplierId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  competenceDate?: string;
  invoiceTotalAmount?: number;
  vatRate?: number;
  bankAccountId?: string;
  category?: 'fuel' | 'tolls';
  movements: FuelMovementItem[];
  existingTransactions?: Transaction[];
  actorName?: string;
}): ConsolidatedFuelPayableResult {
  const {
    supplierName,
    supplierId,
    invoiceNumber,
    invoiceDate,
    dueDate,
    competenceDate,
    vatRate = 23,
    bankAccountId,
    category = 'fuel',
    movements,
    existingTransactions = [],
    actorName = 'Sistema',
  } = params;

  if (!movements || movements.length === 0) {
    return {
      valid: false,
      error: 'Selecione pelo menos um abastecimento/portagem importado para consolidar.',
      coveredMovementIds: [],
      perPlateBreakdown: [],
      totalFromMovements: 0,
      invoiceAmount: 0,
      difference: 0,
    };
  }

  const eventKey = `supplier_fuel_invoice:${supplierName.trim().toLowerCase()}:${invoiceNumber.trim().toLowerCase()}`;
  const existing = existingTransactions.find(
    (t) => t.status !== 'cancelled' && t.sourceEventKey === eventKey
  );
  if (existing) {
    return {
      valid: false,
      error: `A fatura ${invoiceNumber} de ${supplierName} já originou a conta a pagar ${existing.reference}.`,
      coveredMovementIds: existing.coveredIntegrationRecordIds || [],
      perPlateBreakdown: [],
      totalFromMovements: 0,
      invoiceAmount: existing.amount,
      difference: 0,
    };
  }

  // Group movements by vehiclePlate so we keep exact per-plate cost detail in costAllocations
  const byPlate = new Map<string, { vehicleId?: string; vehiclePlate: string; amount: number; count: number }>();
  const coveredMovementIds: string[] = [];
  let totalFromMovements = 0;

  for (const m of movements) {
    const plate = (m.vehiclePlate || 'SEM-MATRICULA').trim().toUpperCase();
    const amt = roundMoney(Math.max(0, m.amount));
    if (amt <= 0) continue;
    coveredMovementIds.push(m.id);
    totalFromMovements = roundMoney(totalFromMovements + amt);
    const prev = byPlate.get(plate);
    if (prev) {
      prev.amount = roundMoney(prev.amount + amt);
      prev.count += 1;
    } else {
      byPlate.set(plate, { vehicleId: m.vehicleId, vehiclePlate: plate, amount: amt, count: 1 });
    }
  }

  const invoiceAmount = roundMoney(
    typeof params.invoiceTotalAmount === 'number' && params.invoiceTotalAmount > 0
      ? params.invoiceTotalAmount
      : totalFromMovements
  );
  const difference = roundMoney(invoiceAmount - totalFromMovements);

  const perPlateBreakdown = Array.from(byPlate.values()).sort((a, b) => b.amount - a.amount);

  // Build cost allocations summing strictly to invoiceAmount
  const costAllocations: TransactionCostAllocation[] = perPlateBreakdown.map((item, idx) => ({
    id: `alloc_${idx}_${item.vehiclePlate}`,
    vehicleId: item.vehicleId,
    vehiclePlate: item.vehiclePlate,
    amount: item.amount,
    percentage: invoiceAmount > 0 ? roundMoney((item.amount / invoiceAmount) * 100) : 0,
    notes: `${item.count} abastecimento(s) ${supplierName}`,
  }));

  // If supplier invoice has small rounding / card fee difference, allocate to admin/unassigned cost center line so rateio sum === invoiceAmount
  if (Math.abs(difference) > 0.01 && difference > 0) {
    costAllocations.push({
      id: `alloc_diff_${Date.now().toString(36)}`,
      costCenterName: 'Encargos / Taxas Cartão Frota',
      amount: difference,
      percentage: invoiceAmount > 0 ? roundMoney((difference / invoiceAmount) * 100) : 0,
      notes: 'Diferença entre fatura fornecedor e soma dos movimentos importados',
    });
  }

  const netAmt = vatRate > 0 ? roundMoney(invoiceAmount / (1 + vatRate / 100)) : invoiceAmount;
  const vatAmt = roundMoney(invoiceAmount - netAmt);

  const payable: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
    reference: `COMB-${invoiceNumber.trim()}`.slice(0, 50),
    type: 'expense',
    category,
    description: `Fatura ${supplierName} ${invoiceNumber} (${coveredMovementIds.length} movimentos · ${perPlateBreakdown.length} matrícula(s))`.slice(
      0,
      240
    ),
    amount: invoiceAmount,
    netAmount: netAmt,
    vatAmount: vatAmt,
    vatRate,
    paidAmount: 0,
    date: invoiceDate,
    competenceDate: competenceDate || invoiceDate,
    dueDate,
    status: 'pending',
    paymentMethod: 'direct_debit',
    bankAccountId,
    supplierId,
    supplierName,
    invoiceNumber,
    vehiclePlate: perPlateBreakdown.length === 1 ? perPlateBreakdown[0].vehiclePlate : undefined,
    costNature: 'variable',
    approvalStatus: 'pending',
    sourceEventKey: eventKey,
    sourceDocType: category === 'tolls' ? 'toll_batch' : 'fuel_batch',
    sourceDocId: invoiceNumber,
    coveredIntegrationRecordIds: coveredMovementIds,
    costAllocations,
    changeHistory: [
      {
        id: `aud_cons_${Date.now().toString(36)}`,
        date: new Date().toISOString(),
        actorName,
        action: 'consolidate',
        summary: `Consolidados ${coveredMovementIds.length} movimentos ${supplierName} em 1 única obrigação de pagamento (${invoiceAmount.toFixed(2)} €).`,
      },
    ],
    notes: `Consolidação automática: ${perPlateBreakdown.map((p) => `${p.vehiclePlate}: ${p.amount.toFixed(2)} €`).join(' | ')}.`,
  };

  return {
    valid: true,
    payable,
    coveredMovementIds,
    perPlateBreakdown,
    totalFromMovements,
    invoiceAmount,
    difference,
  };
}

// ==================== 6. MULTI-MONTH CONTRACT REVENUE PRORATION ====================
function daysInclusive(startIso: string, endIso: string): number {
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.floor((e - s) / 86400000) + 1;
}

function monthsCoveredInclusive(startIso: string, endIso: string): number {
  const sY = Number(startIso.slice(0, 4));
  const sM = Number(startIso.slice(5, 7));
  const eY = Number(endIso.slice(0, 4));
  const eM = Number(endIso.slice(5, 7));
  if (!sY || !sM || !eY || !eM) return 1;
  return Math.max(1, (eY - sY) * 12 + (eM - sM) + 1);
}

export function prorateAmountForPeriod(params: {
  amount: number;
  competenceDate: string;
  serviceStartDate?: string;
  serviceEndDate?: string;
  periodStart: string;
  periodEnd: string;
  rule: MultiMonthProrationRule;
}): number {
  const { amount, competenceDate, serviceStartDate, serviceEndDate, periodStart, periodEnd, rule } = params;
  if (Math.abs(amount) < 0.005) return 0;

  const hasRange =
    Boolean(serviceStartDate && serviceEndDate) &&
    serviceEndDate!.slice(0, 10) > serviceStartDate!.slice(0, 10) &&
    serviceStartDate!.slice(0, 7) !== serviceEndDate!.slice(0, 7);

  if (!hasRange || rule === 'on_issue') {
    const d = competenceDate.slice(0, 10);
    return d >= periodStart && d <= periodEnd ? roundMoney(amount) : 0;
  }

  const sStart = serviceStartDate!.slice(0, 10);
  const sEnd = serviceEndDate!.slice(0, 10);
  const overlapStart = sStart > periodStart ? sStart : periodStart;
  const overlapEnd = sEnd < periodEnd ? sEnd : periodEnd;
  if (overlapEnd < overlapStart) return 0;

  if (rule === 'prorate_equal_months') {
    const totalMonths = monthsCoveredInclusive(sStart, sEnd);
    const overlapMonths = monthsCoveredInclusive(overlapStart, overlapEnd);
    return roundMoney(amount * (overlapMonths / totalMonths));
  }

  // Default: prorate_by_days
  const totalDays = Math.max(1, daysInclusive(sStart, sEnd));
  const overlapDays = daysInclusive(overlapStart, overlapEnd);
  return roundMoney(amount * (overlapDays / totalDays));
}

// ==================== 7. INSTALLMENTS GENERATOR (PARCELAMENTO) ====================
function addMonthsIso(dateIso: string, monthsToAdd: number): string {
  const d = new Date(`${dateIso.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dateIso;
  d.setMonth(d.getMonth() + monthsToAdd);
  return d.toISOString().slice(0, 10);
}

export function buildInstallmentTransactions(
  baseTx: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  installmentCount: number,
  intervalMonths = 1
): Array<Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> {
  const count = Math.max(1, Math.min(60, Math.floor(installmentCount)));
  if (count === 1) return [baseTx];

  const groupId = `inst_${Date.now().toString(36)}`;
  const totalAmt = roundMoney(baseTx.amount);
  const totalNet = roundMoney(baseTx.netAmount ?? baseTx.amount);
  const totalVat = roundMoney(baseTx.vatAmount ?? 0);

  const perAmt = roundMoney(totalAmt / count);
  const perNet = roundMoney(totalNet / count);
  const perVat = roundMoney(totalVat / count);

  const result: Array<Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> = [];
  let sumAmt = 0;
  let sumNet = 0;
  let sumVat = 0;

  for (let i = 1; i <= count; i++) {
    const isLast = i === count;
    const amt = isLast ? roundMoney(totalAmt - sumAmt) : perAmt;
    const net = isLast ? roundMoney(totalNet - sumNet) : perNet;
    const vat = isLast ? roundMoney(totalVat - sumVat) : perVat;
    sumAmt = roundMoney(sumAmt + amt);
    sumNet = roundMoney(sumNet + net);
    sumVat = roundMoney(sumVat + vat);

    const dueDate = addMonthsIso(baseTx.dueDate, (i - 1) * intervalMonths);
    const competenceDate = addMonthsIso(baseTx.competenceDate || baseTx.date, (i - 1) * intervalMonths);

    result.push({
      ...baseTx,
      reference: `${baseTx.reference}-${i}/${count}`.slice(0, 50),
      description: `${baseTx.description} (Parcela ${i}/${count})`.slice(0, 240),
      amount: amt,
      netAmount: net,
      vatAmount: vat,
      dueDate,
      competenceDate,
      paidAmount: 0,
      status: 'pending',
      installmentGroupId: groupId,
      installmentNumber: i,
      installmentTotal: count,
      sourceEventKey: baseTx.sourceEventKey ? `${baseTx.sourceEventKey}:p${i}` : undefined,
    });
  }

  return result;
}

// ==================== 8. TREASURY FORECAST 7 / 30 / 60 / 90 DAYS & ALERTS ====================
export interface TreasuryHorizonForecast {
  horizonDays: 7 | 30 | 60 | 90;
  projectedInflow: number;
  projectedOutflow: number;
  netDelta: number;
  projectedBalance: number;
  lowBalanceRisk: boolean;
  shortfallAmount: number;
}

export function computeTreasuryForecastHorizons(params: {
  currentBalance: number;
  transactions: Transaction[];
  contracts?: Contract[];
  referenceDate?: string;
  lowBalanceThreshold?: number;
}): TreasuryHorizonForecast[] {
  const {
    currentBalance,
    transactions,
    referenceDate = new Date().toISOString().slice(0, 10),
    lowBalanceThreshold = 500,
  } = params;
  const refMs = new Date(`${referenceDate.slice(0, 10)}T00:00:00Z`).getTime();
  const horizons: Array<7 | 30 | 60 | 90> = [7, 30, 60, 90];

  return horizons.map((horizonDays) => {
    const endMs = refMs + horizonDays * 86400000;
    let projectedInflow = 0;
    let projectedOutflow = 0;

    for (const tx of transactions) {
      if (tx.status === 'cancelled' || tx.status === 'paid') continue;
      if (tx.category === 'deposit') continue; // Refundable deposits are not operating inflows
      const open = getTransactionOpenBalance(tx);
      if (open <= 0.005) continue;

      const dueMs = new Date(`${(tx.dueDate || tx.date).slice(0, 10)}T00:00:00Z`).getTime();
      if (Number.isNaN(dueMs)) continue;
      // Include items due between now (or overdue already) up to horizon end
      if (dueMs <= endMs) {
        if (tx.type === 'income') projectedInflow = roundMoney(projectedInflow + open);
        else projectedOutflow = roundMoney(projectedOutflow + open);
      }
    }

    const netDelta = roundMoney(projectedInflow - projectedOutflow);
    const projectedBalance = roundMoney(currentBalance + netDelta);
    const lowBalanceRisk = projectedBalance < lowBalanceThreshold;
    const shortfallAmount = lowBalanceRisk ? roundMoney(lowBalanceThreshold - projectedBalance) : 0;

    return {
      horizonDays,
      projectedInflow,
      projectedOutflow,
      netDelta,
      projectedBalance,
      lowBalanceRisk,
      shortfallAmount,
    };
  });
}

// ==================== 9. SMART ALERTS (OVERDUE, WEEK COMMITMENTS, SHORTFALL, DUPLICATES) ====================
export interface DuplicateCandidateAlert {
  id: string;
  txA: Transaction;
  txB: Transaction;
  reason: string;
}

export interface SmartFinanceAlertsSummary {
  overdueReceivables: Transaction[];
  overduePayables: Transaction[];
  weekCommitments: Transaction[];
  upcomingDue30d: Transaction[];
  shortfallAlerts: TreasuryHorizonForecast[];
  duplicateCandidates: DuplicateCandidateAlert[];
  totalOverdueReceivableAmount: number;
  totalOverduePayableAmount: number;
  totalWeekPayablesAmount: number;
}

export function findDuplicateTransactionCandidates(
  transactions: Transaction[],
  windowDays = 5
): DuplicateCandidateAlert[] {
  const active = transactions.filter(
    (t) => t.status !== 'cancelled' && !t.isReversal && t.category !== 'deposit'
  );
  const alerts: DuplicateCandidateAlert[] = [];
  const seenPairs = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.type !== b.type) continue;
      if (a.installmentGroupId && a.installmentGroupId === b.installmentGroupId) continue;

      const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (seenPairs.has(pairKey)) continue;

      // Exact same invoice/source doc
      if (
        a.invoiceNumber &&
        b.invoiceNumber &&
        a.invoiceNumber.trim().toLowerCase() === b.invoiceNumber.trim().toLowerCase() &&
        Math.abs(a.amount - b.amount) < 0.05
      ) {
        seenPairs.add(pairKey);
        alerts.push({
          id: pairKey,
          txA: a,
          txB: b,
          reason: `Mesmo n.º documento (${a.invoiceNumber}) e montante (${a.amount.toFixed(2)} €).`,
        });
        continue;
      }

      // Same amount, same counterparty or plate, within windowDays
      if (Math.abs(a.amount - b.amount) <= 0.02) {
        const dA = new Date(`${a.date.slice(0, 10)}T00:00:00Z`).getTime();
        const dB = new Date(`${b.date.slice(0, 10)}T00:00:00Z`).getTime();
        const diffDays = Math.abs((dA - dB) / 86400000);
        const sameEntity =
          (a.clientName && b.clientName && a.clientName.trim().toLowerCase() === b.clientName.trim().toLowerCase()) ||
          (a.supplierName && b.supplierName && a.supplierName.trim().toLowerCase() === b.supplierName.trim().toLowerCase()) ||
          (a.vehiclePlate && b.vehiclePlate && a.vehiclePlate.trim().toUpperCase() === b.vehiclePlate.trim().toUpperCase());

        if (diffDays <= windowDays && sameEntity && a.category === b.category) {
          seenPairs.add(pairKey);
          alerts.push({
            id: pairKey,
            txA: a,
            txB: b,
            reason: `Mesmo valor (${a.amount.toFixed(2)} €), categoria e entidade/matrícula com ${Math.round(diffDays)} dia(s) de diferença.`,
          });
        }
      }
    }
  }

  return alerts.slice(0, 20);
}

export function computeSmartFinanceAlerts(params: {
  transactions: Transaction[];
  bankAccounts: BankAccount[];
  contracts?: Contract[];
  referenceDate?: string;
  lowBalanceThreshold?: number;
  duplicateWindowDays?: number;
}): SmartFinanceAlertsSummary {
  const today = (params.referenceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const todayMs = new Date(`${today}T00:00:00Z`).getTime();
  const in7d = new Date(todayMs + 7 * 86400000).toISOString().slice(0, 10);
  const in30d = new Date(todayMs + 30 * 86400000).toISOString().slice(0, 10);

  const overdueReceivables: Transaction[] = [];
  const overduePayables: Transaction[] = [];
  const weekCommitments: Transaction[] = [];
  const upcomingDue30d: Transaction[] = [];

  for (const tx of params.transactions) {
    if (tx.status === 'cancelled' || tx.status === 'paid' || tx.category === 'deposit') continue;
    const open = getTransactionOpenBalance(tx);
    if (open <= 0.005) continue;
    const due = (tx.dueDate || tx.date).slice(0, 10);

    if (tx.status === 'overdue' || due < today) {
      if (tx.type === 'income') overdueReceivables.push(tx);
      else overduePayables.push(tx);
    } else if (due <= in7d) {
      weekCommitments.push(tx);
    } else if (due <= in30d) {
      upcomingDue30d.push(tx);
    }
  }

  const totalBalance = roundMoney(
    params.bankAccounts.filter((b) => b.active).reduce((s, b) => s + (b.currentBalance || 0), 0)
  );
  const forecasts = computeTreasuryForecastHorizons({
    currentBalance: totalBalance,
    transactions: params.transactions,
    contracts: params.contracts,
    referenceDate: today,
    lowBalanceThreshold: params.lowBalanceThreshold ?? 500,
  });

  return {
    overdueReceivables,
    overduePayables,
    weekCommitments,
    upcomingDue30d,
    shortfallAlerts: forecasts.filter((f) => f.lowBalanceRisk),
    duplicateCandidates: findDuplicateTransactionCandidates(
      params.transactions,
      params.duplicateWindowDays ?? 5
    ),
    totalOverdueReceivableAmount: roundMoney(
      overdueReceivables.reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    ),
    totalOverduePayableAmount: roundMoney(
      overduePayables.reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    ),
    totalWeekPayablesAmount: roundMoney(
      weekCommitments
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + getTransactionOpenBalance(t), 0)
    ),
  };
}

// ==================== 10. CONTRACT / INVOICE ANTI-DUPLICATION LINKER ====================
export function findExistingContractReceivableToLink(
  transactions: Transaction[],
  contractId?: string,
  invoiceAmount?: number
): Transaction | undefined {
  if (!contractId) return undefined;
  const candidates = transactions.filter(
    (t) =>
      t.status !== 'cancelled' &&
      t.type === 'income' &&
      t.category !== 'deposit' &&
      t.contractId === contractId &&
      !t.invoiceId
  );
  if (candidates.length === 0) return undefined;
  if (typeof invoiceAmount === 'number') {
    const exact = candidates.find((c) => Math.abs(c.amount - invoiceAmount) <= 0.05);
    if (exact) return exact;
  }
  return candidates[0];
}

// Helper to map IntegrationRecord (PRIO/GALP/Via Verde) to FuelMovementItem
export function integrationRecordsToFuelMovements(records: IntegrationRecord[]): FuelMovementItem[] {
  return records
    .filter(
      (r) =>
        ['prio', 'galp', 'via_verde'].includes(r.platform) &&
        r.matchStatus !== 'ignored' &&
        !r.linkedTransactionId
    )
    .map((r) => ({
      id: r.id,
      provider: r.platform,
      date: r.recordDate,
      vehicleId: r.matchedVehicleId,
      vehiclePlate: r.vehiclePlate || 'SEM-MATRICULA',
      amount: Math.abs(r.grossAmount || r.netAmount || 0),
      description: r.stationOrLocation || r.notes || `${r.platform.toUpperCase()} ${r.recordDate}`,
      driverId: r.matchedDriverId,
      driverName: r.driverName,
    }));
}
