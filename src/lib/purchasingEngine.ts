import {
  IntegrationRecord,
  Party,
  PurchaseAccountingDestination,
  PurchaseLineItem,
  PurchaseOrder,
  Supplier,
  SupplierInvoice,
  SupplierInvoiceDocType,
  Transaction,
  TransactionCostAllocation,
  Vehicle,
} from '../types/erp';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function normalizeTaxIdForPurchase(nif?: string): string {
  return (nif || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/^PT/, '');
}

export function normalizeDocNumberForPurchase(docNum?: string): string {
  return (docNum || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeAtcud(atcud?: string): string {
  const clean = (atcud || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean || clean === '0' || clean === '0-0') return '';
  return clean;
}

export interface DuplicateInvoiceCandidate {
  id?: string;
  companyId?: string;
  buyerNif?: string;
  supplierNif?: string;
  docType: SupplierInvoiceDocType;
  documentNumber: string;
  atcud?: string;
}

export interface DuplicateInvoiceMatch {
  isDuplicate: boolean;
  reason?: 'atcud' | 'company_supplier_doc';
  existingInvoice?: SupplierInvoice;
  message?: string;
}

/**
 * Detects duplicate supplier invoices across QR Code, PDF OCR, and manual entry.
 * Checks:
 * 1) Same ATCUD (when available and meaningful) within same company
 * 2) Same (companyId/buyerNif + supplierNif + docType + normalized documentNumber)
 */
export function findDuplicateSupplierInvoice(
  existingInvoices: SupplierInvoice[],
  candidate: DuplicateInvoiceCandidate
): DuplicateInvoiceMatch {
  const candAtcud = normalizeAtcud(candidate.atcud);
  const candSupplierNif = normalizeTaxIdForPurchase(candidate.supplierNif);
  const candBuyerNif = normalizeTaxIdForPurchase(candidate.buyerNif);
  const candDocNum = normalizeDocNumberForPurchase(candidate.documentNumber);

  for (const inv of existingInvoices) {
    if (inv.deletedAt || inv.status === 'cancelled') continue;
    if (candidate.id && inv.id === candidate.id) continue;

    // Check company scope if both define companyId
    if (candidate.companyId && inv.companyId && candidate.companyId !== inv.companyId) {
      continue;
    }

    // 1. Exact ATCUD match
    const invAtcud = normalizeAtcud(inv.atcud);
    if (candAtcud && invAtcud && candAtcud === invAtcud) {
      return {
        isDuplicate: true,
        reason: 'atcud',
        existingInvoice: inv,
        message: `Fatura duplicada detetada pelo ATCUD ${inv.atcud} (registo existente ${inv.documentNumber} — ${inv.supplierName}).`,
      };
    }

    // 2. Company/Buyer + Supplier NIF + DocType + DocumentNumber
    const invDocNum = normalizeDocNumberForPurchase(inv.documentNumber);
    const invSupplierNif = normalizeTaxIdForPurchase(inv.supplierNif);
    const invBuyerNif = normalizeTaxIdForPurchase(inv.buyerNif);

    const sameDoc = candDocNum.length > 0 && invDocNum === candDocNum && inv.docType === candidate.docType;
    const sameSupplier = candSupplierNif.length >= 6 && invSupplierNif === candSupplierNif;
    const sameBuyer = !candBuyerNif || !invBuyerNif || candBuyerNif === invBuyerNif;

    if (sameDoc && sameSupplier && sameBuyer) {
      return {
        isDuplicate: true,
        reason: 'company_supplier_doc',
        existingInvoice: inv,
        message: `Documento duplicado detetado: ${inv.documentNumber} do fornecedor NIF ${inv.supplierNif} já existe no sistema.`,
      };
    }
  }

  return { isDuplicate: false };
}

export interface SupplierMatchResult {
  matched: boolean;
  source?: 'party' | 'supplier';
  party?: Party;
  supplier?: Supplier;
  supplierId?: string;
  supplierPartyId?: string;
  supplierName?: string;
  supplierNif?: string;
  paymentTerms?: string;
}

/**
 * Looks up a supplier by normalized NIF across Cadastro Único (`parties`) and legacy `suppliers`.
 */
export function findMatchingSupplierOrParty(
  supplierNif: string | undefined,
  supplierName: string | undefined,
  parties: Party[],
  suppliers: Supplier[]
): SupplierMatchResult {
  const normNif = normalizeTaxIdForPurchase(supplierNif);
  const normName = (supplierName || '').trim().toLowerCase();

  // 1. Exact NIF match in suppliers (preferred if already linked to supplier record)
  const matchedSupplierByNif = normNif
    ? suppliers.find((s) => !s.deletedAt && normalizeTaxIdForPurchase(s.nif) === normNif)
    : undefined;

  // 2. Exact NIF match in Cadastro Único (parties)
  const matchedPartyByNif = normNif
    ? parties.find(
        (p) =>
          !p.deletedAt &&
          normalizeTaxIdForPurchase(p.taxId) === normNif &&
          (p.profiles?.includes('supplier') || p.entityType === 'company')
      ) ||
      parties.find((p) => !p.deletedAt && normalizeTaxIdForPurchase(p.taxId) === normNif)
    : undefined;

  if (matchedPartyByNif || matchedSupplierByNif) {
    return {
      matched: true,
      source: matchedPartyByNif ? 'party' : 'supplier',
      party: matchedPartyByNif,
      supplier: matchedSupplierByNif,
      supplierId: matchedSupplierByNif?.id || matchedPartyByNif?.linkedSupplierId,
      supplierPartyId: matchedPartyByNif?.id,
      supplierName: matchedPartyByNif?.name || matchedSupplierByNif?.name,
      supplierNif: matchedPartyByNif?.taxId || matchedSupplierByNif?.nif,
      paymentTerms: matchedSupplierByNif?.paymentTerms || matchedPartyByNif?.supplierProfile?.paymentTerms || matchedPartyByNif?.paymentTerms,
    };
  }

  // 3. Name fallback
  if (normName.length >= 3) {
    const matchedSupByName = suppliers.find((s) => !s.deletedAt && s.name.trim().toLowerCase().includes(normName));
    const matchedPartyByName = parties.find(
      (p) => !p.deletedAt && p.profiles?.includes('supplier') && p.name.trim().toLowerCase().includes(normName)
    );
    if (matchedPartyByName || matchedSupByName) {
      return {
        matched: true,
        source: matchedPartyByName ? 'party' : 'supplier',
        party: matchedPartyByName,
        supplier: matchedSupByName,
        supplierId: matchedSupByName?.id || matchedPartyByName?.linkedSupplierId,
        supplierPartyId: matchedPartyByName?.id,
        supplierName: matchedPartyByName?.name || matchedSupByName?.name,
        supplierNif: matchedPartyByName?.taxId || matchedSupByName?.nif,
        paymentTerms: matchedSupByName?.paymentTerms || matchedPartyByName?.supplierProfile?.paymentTerms || matchedPartyByName?.paymentTerms,
      };
    }
  }

  return { matched: false };
}

export interface BuyerNifCheckResult {
  hasMismatch: boolean;
  isFinalConsumer: boolean;
  normalizedBuyerNif: string;
  normalizedCompanyNif: string;
  message?: string;
}

/**
 * Verifies whether the Buyer NIF on the invoice matches the selected ERP company's NIF.
 */
export function checkBuyerNifDivergence(
  buyerNif: string | undefined,
  companyTaxId: string | undefined,
  companyName?: string
): BuyerNifCheckResult {
  const normBuyer = normalizeTaxIdForPurchase(buyerNif);
  const normCompany = normalizeTaxIdForPurchase(companyTaxId);

  if (!normBuyer) {
    return {
      hasMismatch: false,
      isFinalConsumer: false,
      normalizedBuyerNif: '',
      normalizedCompanyNif: normCompany,
    };
  }

  if (normBuyer === '999999990') {
    return {
      hasMismatch: true,
      isFinalConsumer: true,
      normalizedBuyerNif: normBuyer,
      normalizedCompanyNif: normCompany,
      message: `Fatura emitida a Consumidor Final (999999990) em vez do NIF da empresa ${companyName || ''} (${normCompany}). Verifique a dedutibilidade fiscal.`,
    };
  }

  if (normCompany && normBuyer !== normCompany) {
    return {
      hasMismatch: true,
      isFinalConsumer: false,
      normalizedBuyerNif: normBuyer,
      normalizedCompanyNif: normCompany,
      message: `NIF do adquirente na fatura (${normBuyer}) diverge do NIF da empresa selecionada ${companyName || ''} (${normCompany}). Reveja antes de confirmar.`,
    };
  }

  return {
    hasMismatch: false,
    isFinalConsumer: false,
    normalizedBuyerNif: normBuyer,
    normalizedCompanyNif: normCompany,
  };
}

export interface PurchaseDistributionValidation {
  valid: boolean;
  distributedTotal: number;
  expectedTotal: number;
  difference: number;
  message?: string;
}

/**
 * Validates that multi-vehicle / multi-cost-center distribution equals the invoice total to distribute.
 */
export function validatePurchaseDistribution(
  expectedTotal: number,
  allocations: TransactionCostAllocation[]
): PurchaseDistributionValidation {
  const expected = round2(expectedTotal);
  if (!allocations || allocations.length === 0) {
    return { valid: true, distributedTotal: 0, expectedTotal: expected, difference: 0 };
  }
  const distributed = round2(allocations.reduce((s, a) => s + (Number(a.amount) || 0), 0));
  const diff = round2(distributed - expected);
  const valid = Math.abs(diff) <= 0.02;
  return {
    valid,
    distributedTotal: distributed,
    expectedTotal: expected,
    difference: diff,
    message: valid
      ? undefined
      : `A soma do rateio (${distributed.toFixed(2)} €) difere do valor a distribuir (${expected.toFixed(2)} €) em ${diff > 0 ? '+' : ''}${diff.toFixed(2)} €.`,
  };
}

export interface StockEntryEvaluation {
  shouldUpdateStock: boolean;
  direction: 'in' | 'out' | 'none';
  alreadyReceivedViaOrder: boolean;
  reason: string;
  linesToApply: Array<{
    item: PurchaseLineItem;
    effectiveQty: number;
  }>;
}

/**
 * Evaluates whether confirming a supplier invoice should create stock movements.
 * Guarantees:
 * - If linked PurchaseOrder already recorded stock reception (`stockUpdated` or `stockReceived` or `status === 'received'`),
 *   we DO NOT repeat the stock entry!
 * - Only applies lines classified as `stock_part` (or flagged `updateStock` / linked `partId`) using effectively received quantities.
 * - For `credit_note` / `return_note` with `returnToStock: true`, produces `'out'` stock movements.
 */
export function evaluateInvoiceStockUpdate(
  invoice: Pick<
    SupplierInvoice,
    'docType' | 'purchaseOrderId' | 'items' | 'stockUpdated' | 'stockAlreadyReceivedViaOrder' | 'returnToStock' | 'status'
  >,
  purchaseOrders: PurchaseOrder[]
): StockEntryEvaluation {
  if (invoice.status === 'draft' || invoice.status === 'cancelled') {
    return {
      shouldUpdateStock: false,
      direction: 'none',
      alreadyReceivedViaOrder: false,
      reason: 'Documento em rascunho ou cancelado — sem movimentação de stock.',
      linesToApply: [],
    };
  }

  if (invoice.stockUpdated) {
    return {
      shouldUpdateStock: false,
      direction: 'none',
      alreadyReceivedViaOrder: Boolean(invoice.stockAlreadyReceivedViaOrder),
      reason: 'Stock já foi atualizado anteriormente para este documento.',
      linesToApply: [],
    };
  }

  const isReturnOrCredit = invoice.docType === 'credit_note' || invoice.docType === 'return_note';
  if (isReturnOrCredit) {
    if (!invoice.returnToStock) {
      return {
        shouldUpdateStock: false,
        direction: 'none',
        alreadyReceivedViaOrder: false,
        reason: 'Nota de crédito financeira sem devolução física de mercadoria.',
        linesToApply: [],
      };
    }
    const linesToApply = (invoice.items || [])
      .filter((i) => i.partId || i.lineCategory === 'stock_part' || i.updateStock)
      .map((item) => ({
        item,
        effectiveQty: Number(item.receivedQty ?? item.quantity) || 0,
      }))
      .filter((x) => x.effectiveQty > 0);

    return {
      shouldUpdateStock: linesToApply.length > 0,
      direction: linesToApply.length > 0 ? 'out' : 'none',
      alreadyReceivedViaOrder: false,
      reason:
        linesToApply.length > 0
          ? `Devolução de ${linesToApply.length} linha(s) de peças ao fornecedor — abate no stock.`
          : 'Sem linhas de peças com quantidade para abater.',
      linesToApply,
    };
  }

  // Regular invoice: check linked Purchase Order reception!
  if (invoice.purchaseOrderId) {
    const linkedPo = purchaseOrders.find((po) => po.id === invoice.purchaseOrderId && !po.deletedAt);
    if (linkedPo && (linkedPo.stockUpdated || linkedPo.stockReceived || linkedPo.status === 'received')) {
      return {
        shouldUpdateStock: false,
        direction: 'none',
        alreadyReceivedViaOrder: true,
        reason: `Receção da Ordem de Compra ${linkedPo.orderNumber} já deu entrada das peças no stock — fatura associada sem duplicar entrada.`,
        linesToApply: [],
      };
    }
  }

  const linesToApply = (invoice.items || [])
    .filter((item) => {
      if (item.lineCategory) return item.lineCategory === 'stock_part';
      return Boolean(item.partId || item.updateStock);
    })
    .map((item) => ({
      item,
      effectiveQty: Number(item.receivedQty ?? item.quantity) || 0,
    }))
    .filter((x) => x.effectiveQty > 0);

  return {
    shouldUpdateStock: linesToApply.length > 0,
    direction: linesToApply.length > 0 ? 'in' : 'none',
    alreadyReceivedViaOrder: false,
    reason:
      linesToApply.length > 0
        ? `Entrada de ${linesToApply.length} linha(s) de peças efetivamente recebidas no stock.`
        : 'Nenhuma linha classificada como peça para stock.',
    linesToApply,
  };
}

export interface PurchaseInvoiceBalanceResult {
  originalGross: number;
  paidAmount: number;
  creditNotesAmount: number;
  openBalance: number;
  linkedPayables: Transaction[];
  linkedCredits: SupplierInvoice[];
  effectiveStatus: 'draft' | 'cancelled' | 'paid' | 'partial' | 'pending' | 'credited';
}

/**
 * Computes exact open balance of a SupplierInvoice combining:
 * - Linked Accounts Payable transactions (including partialPayments)
 * - Linked Credit Notes and Return Notes (`originalInvoiceId` or `relatedInvoiceId`)
 */
export function computePurchaseInvoiceOpenBalance(
  invoice: SupplierInvoice,
  transactions: Transaction[],
  allInvoices: SupplierInvoice[]
): PurchaseInvoiceBalanceResult {
  const originalGross = round2(invoice.totalGross || 0);
  const linkedIds = new Set<string>();
  if (invoice.linkedTransactionId) linkedIds.add(invoice.linkedTransactionId);
  for (const tid of invoice.linkedTransactionIds || []) {
    if (tid) linkedIds.add(tid);
  }

  const linkedPayables = transactions.filter(
    (t) =>
      !t.deletedAt &&
      t.status !== 'cancelled' &&
      t.type === 'expense' &&
      (linkedIds.has(t.id) ||
        t.supplierInvoiceId === invoice.id ||
        (t.sourceDocType === 'supplier_invoice' && t.sourceDocId === invoice.id))
  );

  const linkedCredits = allInvoices.filter(
    (c) =>
      !c.deletedAt &&
      c.status !== 'cancelled' &&
      c.id !== invoice.id &&
      (c.docType === 'credit_note' || c.docType === 'return_note') &&
      (c.originalInvoiceId === invoice.id || c.relatedInvoiceId === invoice.id)
  );

  const creditNotesAmount = round2(linkedCredits.reduce((s, c) => s + (c.totalGross || 0), 0));

  let paidAmount = 0;
  if (linkedPayables.length > 0) {
    paidAmount = round2(
      linkedPayables.reduce((s, tx) => {
        if (tx.status === 'paid') return s + (tx.paidAmount ?? tx.amount ?? 0);
        const partialSum = (tx.partialPayments || []).reduce((ps, p) => ps + (p.amount || 0), 0);
        return s + Math.max(tx.paidAmount || 0, partialSum);
      }, 0)
    );
  } else if (invoice.status === 'paid') {
    paidAmount = round2(Math.max(0, originalGross - creditNotesAmount));
  }

  if (invoice.docType === 'credit_note' || invoice.docType === 'return_note') {
    return {
      originalGross,
      paidAmount: 0,
      creditNotesAmount: 0,
      openBalance: 0,
      linkedPayables,
      linkedCredits: [],
      effectiveStatus: invoice.status === 'cancelled' ? 'cancelled' : 'credited',
    };
  }

  const openBalance = round2(Math.max(0, originalGross - paidAmount - creditNotesAmount));

  let effectiveStatus: PurchaseInvoiceBalanceResult['effectiveStatus'] = 'pending';
  if (invoice.status === 'draft') effectiveStatus = 'draft';
  else if (invoice.status === 'cancelled') effectiveStatus = 'cancelled';
  else if (openBalance <= 0.01 && creditNotesAmount >= originalGross - 0.01 && paidAmount <= 0.01) {
    effectiveStatus = 'credited';
  } else if (openBalance <= 0.01) {
    effectiveStatus = 'paid';
  } else if (paidAmount > 0.01 || creditNotesAmount > 0.01) {
    effectiveStatus = 'partial';
  } else {
    effectiveStatus = 'pending';
  }

  return {
    originalGross,
    paidAmount,
    creditNotesAmount,
    openBalance,
    linkedPayables,
    linkedCredits,
    effectiveStatus,
  };
}

export interface SupplierBalanceSummary {
  totalInvoiced: number;
  totalCreditNotes: number;
  totalPaid: number;
  openBalance: number;
  invoiceCount: number;
  creditNoteCount: number;
}

/**
 * Computes net supplier balance across all active invoices, payments, and credit notes.
 */
export function computeSupplierBalanceSummary(
  supplierFilter: { supplierId?: string; supplierNif?: string; supplierName?: string },
  supplierInvoices: SupplierInvoice[],
  transactions: Transaction[]
): SupplierBalanceSummary {
  const normNif = normalizeTaxIdForPurchase(supplierFilter.supplierNif);
  const normName = (supplierFilter.supplierName || '').trim().toLowerCase();

  const matching = supplierInvoices.filter((inv) => {
    if (inv.deletedAt || inv.status === 'cancelled' || inv.status === 'draft') return false;
    if (supplierFilter.supplierId && inv.supplierId && inv.supplierId === supplierFilter.supplierId) return true;
    if (normNif && normalizeTaxIdForPurchase(inv.supplierNif) === normNif) return true;
    if (!supplierFilter.supplierId && !normNif && normName && inv.supplierName.trim().toLowerCase() === normName) return true;
    return false;
  });

  let totalInvoiced = 0;
  let totalCreditNotes = 0;
  let totalPaid = 0;
  let openBalance = 0;
  let invoiceCount = 0;
  let creditNoteCount = 0;

  for (const inv of matching) {
    if (inv.docType === 'credit_note' || inv.docType === 'return_note') {
      totalCreditNotes = round2(totalCreditNotes + (inv.totalGross || 0));
      creditNoteCount++;
      // If unlinked credit note, reduce supplier openBalance directly
      if (!inv.originalInvoiceId && !inv.relatedInvoiceId) {
        openBalance = round2(openBalance - (inv.totalGross || 0));
      }
    } else {
      invoiceCount++;
      totalInvoiced = round2(totalInvoiced + (inv.totalGross || 0));
      const bal = computePurchaseInvoiceOpenBalance(inv, transactions, supplierInvoices);
      totalPaid = round2(totalPaid + bal.paidAmount);
      openBalance = round2(openBalance + bal.openBalance);
    }
  }

  return {
    totalInvoiced,
    totalCreditNotes,
    totalPaid,
    openBalance: round2(openBalance),
    invoiceCount,
    creditNoteCount,
  };
}

/**
 * Determines accounting destination for DRE integration:
 * - 'fleet_asset': vehicle acquisitions (capitalized on Balance Sheet, excluded from direct DRE operating expense)
 * - 'stock_inventory': parts entering stock inventory (expensed in DRE only when consumed in a workshop work order)
 * - 'operating_expense': direct expenses & workshop services (counted in DRE by competence date)
 */
export function resolvePurchaseAccountingDestination(
  items: PurchaseLineItem[],
  explicit?: PurchaseAccountingDestination
): PurchaseAccountingDestination {
  if (explicit) return explicit;
  if (!items || items.length === 0) return 'operating_expense';
  if (items.some((i) => i.lineCategory === 'vehicle_acquisition')) return 'fleet_asset';
  const allStockParts = items.every(
    (i) => i.lineCategory === 'stock_part' || (!i.lineCategory && Boolean(i.partId || i.updateStock))
  );
  if (allStockParts) return 'stock_inventory';
  return 'operating_expense';
}

/**
 * Consolidates PRIO / GALP / Via Verde imported integration records into per-plate costAllocations
 * so the supplier invoice generates ONE single Accounts Payable obligation while preserving per-plate breakdown.
 */
export function consolidateFuelTollRecordsIntoAllocations(
  records: IntegrationRecord[],
  vehicles: Vehicle[]
): {
  allocations: TransactionCostAllocation[];
  totalAmount: number;
  coveredIds: string[];
  category: 'fuel' | 'tolls';
} {
  const byPlate = new Map<string, { amount: number; count: number; provider: string }>();
  const coveredIds: string[] = [];
  let fuelCount = 0;
  let tollCount = 0;

  for (const rec of records) {
    if (rec.deletedAt) continue;
    const amt = Math.abs(Number(rec.grossAmount || rec.netAmount) || 0);
    if (amt <= 0) continue;
    coveredIds.push(rec.id);
    if (rec.platform === 'via_verde') tollCount++;
    else fuelCount++;
    const plate = (rec.vehiclePlate || 'SEM-MATRICULA').trim().toUpperCase();
    const cur = byPlate.get(plate) || { amount: 0, count: 0, provider: rec.platform.toUpperCase() };
    cur.amount = round2(cur.amount + amt);
    cur.count += 1;
    byPlate.set(plate, cur);
  }

  const totalAmount = round2(Array.from(byPlate.values()).reduce((s, v) => s + v.amount, 0));
  const allocations: TransactionCostAllocation[] = Array.from(byPlate.entries()).map(([plate, data], idx) => {
    const veh = vehicles.find((v) => v.plate.trim().toUpperCase() === plate);
    return {
      id: `alloc_int_${idx + 1}_${plate}`,
      vehicleId: veh?.id,
      vehiclePlate: plate === 'SEM-MATRICULA' ? undefined : plate,
      amount: data.amount,
      percentage: totalAmount > 0 ? round2((data.amount / totalAmount) * 100) : 0,
      notes: `${data.provider}: ${data.count} movimento(s) consolidado(s)`,
    };
  });

  return {
    allocations,
    totalAmount,
    coveredIds,
    category: tollCount > fuelCount ? 'tolls' : 'fuel',
  };
}
