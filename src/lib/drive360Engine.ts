import type {
  MaintenanceOrder,
  PurchaseGoodsReceipt,
  PurchaseLineItem,
  PurchaseOrder,
  StockMovement,
  StockPart,
  SupplierInvoice,
  Transaction,
} from '../types/erp.ts';

export interface Drive360CatalogItem {
  id: string;
  oeReference?: string;
  manufacturerRef: string;
  brand: string;
  description: string;
  compatibility?: string;
  agreedPrice?: number;
  supplierAvailableQty?: number | null;
  supplierAvailabilityLabel?: string;
  leadTimeLabel?: string;
  consultedAt: string;
  source: 'drive360_api' | 'drive360_csv' | 'drive360_portal';
  safWarehousePartId?: string;
  safWarehouseSku?: string;
  safWarehouseQty: number;
  safWarehouseAvgCost?: number;
}

export interface Drive360DraftOrderInput {
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  supplierNif?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  sourceMode: 'drive360' | 'brightmotive' | 'portal_manual' | 'csv_import';
  externalOrderRef?: string;
  items: Array<{
    partId?: string;
    sku?: string;
    reference?: string;
    description: string;
    quantity: number;
    unitPrice: number;
    vatRate?: number;
  }>;
  notes?: string;
  ownerId: string;
}

export interface Drive360ApiOrderTransport {
  apiAuthorized: boolean;
  orderingEnabled: boolean;
  submitOrder: (payload: {
    idempotencyKey: string;
    orderNumber: string;
    vehiclePlate?: string;
    items: Array<{ sku?: string; description: string; quantity: number; unitPrice: number }>;
  }) => Promise<{ ok: boolean; externalOrderRef?: string; status?: string; error?: string }>;
  checkOrderStatus: (idempotencyKey: string) => Promise<{
    found: boolean;
    externalOrderRef?: string;
    status?: string;
  }>;
}

export interface Drive360OrderSubmitResult {
  ok: boolean;
  sentViaApi: boolean;
  recoveredFromStatusCheck?: boolean;
  duplicatePrevented?: boolean;
  externalOrderRef?: string;
  externalOrderStatus: PurchaseOrder['externalOrderStatus'];
  message: string;
}

export interface PartialGoodsReceiptResult {
  updatedOrder: PurchaseOrder;
  receipt: PurchaseGoodsReceipt;
  updatedStockParts: StockPart[];
  newStockMovements: StockMovement[];
  receivedUnitsTotal: number;
  remainingOpenUnitsTotal: number;
}

export interface ApplyPartToWorkOrderResult {
  updatedOrder: MaintenanceOrder;
  updatedStockParts: StockPart[];
  stockMovement: StockMovement;
  remainingWarehouseQty: number;
}

export interface InvoiceReconciliationVariance {
  lineDescription: string;
  type: 'qty_mismatch' | 'price_mismatch' | 'unreceived_qty';
  expectedValue: number;
  invoicedValue: number;
  delta: number;
}

export interface InvoiceReconciliationResult {
  invoice: SupplierInvoice;
  variances: InvoiceReconciliationVariance[];
  hasVariances: boolean;
  shouldCreateStockEntries: boolean;
  stockEntriesCreated: number;
  payableTransaction: Transaction;
  createdNewPayable: boolean;
  duplicatePayablePrevented: boolean;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const normRef = (s?: string) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Merges Drive360/Brightmotive catalog search items with live SAF warehouse StockPart quantities,
 * guaranteeing that supplier availability and SAF physical stock are ALWAYS shown separately.
 */
export function enrichDrive360ResultsWithSafStock(
  rawResults: Array<Omit<Drive360CatalogItem, 'safWarehouseQty' | 'safWarehousePartId' | 'safWarehouseSku' | 'safWarehouseAvgCost'>>,
  stockParts: StockPart[],
  consultedAt = new Date().toISOString()
): Drive360CatalogItem[] {
  const activeStock = stockParts.filter((p) => !p.deletedAt);

  return rawResults.map((item) => {
    const refKey = normRef(item.manufacturerRef);
    const oeKey = normRef(item.oeReference);
    const descLower = item.description.toLowerCase();

    const matchedPart = activeStock.find((p) => {
      const skuKey = normRef(p.sku);
      const extKey = normRef(p.externalRef);
      if (refKey && (skuKey === refKey || extKey === refKey)) return true;
      if (oeKey && (skuKey === oeKey || extKey === oeKey)) return true;
      return (
        p.name.toLowerCase() === descLower &&
        (!item.brand || (p.brand || '').toLowerCase() === item.brand.toLowerCase())
      );
    });

    return {
      ...item,
      consultedAt: item.consultedAt || consultedAt,
      safWarehousePartId: matchedPart?.id,
      safWarehouseSku: matchedPart?.sku,
      safWarehouseQty: matchedPart ? Number(matchedPart.currentQty) || 0 : 0,
      safWarehouseAvgCost: matchedPart?.avgUnitCost,
    };
  });
}

/**
 * Parses CSV/Excel rows exported from the Drive360 / Brightmotive portal
 * while API credentials are pending technical access.
 */
export function parseDrive360PortalRows(
  rows: Record<string, unknown>[],
  stockParts: StockPart[],
  consultedAt = new Date().toISOString()
): Drive360CatalogItem[] {
  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of Object.keys(row)) {
      const norm = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (keys.some((target) => norm === target || norm.includes(target))) {
        const val = row[k];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return String(val).trim();
        }
      }
    }
    return '';
  };

  const toNum = (raw: string): number | undefined => {
    if (!raw) return undefined;
    let cleaned = raw.replace(/[€$\s]/g, '');
    if (cleaned.includes(',') && cleaned.includes('.')) {
      cleaned = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(',', '.');
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : undefined;
  };

  const parsed = rows
    .map((row, idx) => {
      const manufacturerRef = pick(row, ['referencia', 'ref', 'sku', 'partnumber', 'codigo', 'artigo']);
      const oeReference = pick(row, ['oe', 'oem', 'original']);
      const brand = pick(row, ['marca', 'brand', 'fabricante']) || 'Drive360';
      const description = pick(row, ['descricao', 'description', 'designacao', 'peca', 'nome', 'artigo']);
      if (!manufacturerRef && !description) return null;
      const compatibility = pick(row, ['compatibilidade', 'compatibility', 'viatura', 'matricula', 'vin', 'aplicacao']) || undefined;
      const agreedPrice = toNum(pick(row, ['preco', 'price', 'valor', 'pvp', 'liquido', 'unitario']));
      const supplierAvailableQty = toNum(pick(row, ['disponibilidade', 'stockfornecedor', 'qtdfornecedor', 'qty', 'quantidade', 'disponivel']));
      const leadTimeLabel = pick(row, ['prazo', 'entrega', 'leadtime', 'delivery']) || undefined;

      return {
        id: `d360_csv_${idx + 1}_${normRef(manufacturerRef || description).slice(0, 12)}`,
        oeReference: oeReference || undefined,
        manufacturerRef: manufacturerRef || `D360-${idx + 1}`,
        brand,
        description: description || manufacturerRef,
        compatibility,
        agreedPrice,
        supplierAvailableQty: supplierAvailableQty ?? null,
        supplierAvailabilityLabel:
          supplierAvailableQty !== undefined
            ? supplierAvailableQty > 0
              ? `${supplierAvailableQty} un. no fornecedor`
              : 'Sem stock no fornecedor'
            : 'Sob consulta',
        leadTimeLabel,
        consultedAt,
        source: 'drive360_csv' as const,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  return enrichDrive360ResultsWithSafStock(parsed, stockParts, consultedAt);
}

/**
 * Generates a deterministic idempotency key for a Drive360 draft purchase order so that
 * failed HTTP responses can be checked before retrying without creating duplicate orders.
 */
export function buildDrive360IdempotencyKey(params: {
  orderNumber: string;
  supplierId: string;
  workOrderId?: string;
  vehiclePlate?: string;
  items: Array<{ sku?: string; description: string; quantity: number; unitPrice: number }>;
}): string {
  const canonical = [
    params.orderNumber.trim().toUpperCase(),
    params.supplierId.trim(),
    params.workOrderId || '',
    normRef(params.vehiclePlate),
    ...params.items.map(
      (i) => `${normRef(i.sku || i.description)}:${Number(i.quantity)}:${round2(i.unitPrice).toFixed(2)}`
    ),
  ].join('|');
  let h = 2166136261;
  for (let i = 0; i < canonical.length; i++) {
    h ^= canonical.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `D360-${params.orderNumber.replace(/[^A-Za-z0-9]/g, '')}-${(h >>> 0).toString(16)}`;
}

/**
 * Creates a draft Purchase Order linked to Supplier, Vehicle Plate, and Work Order
 * ready for explicit approval (qty, price, total) before dispatch.
 */
export function buildDrive360DraftPurchaseOrder(input: Drive360DraftOrderInput): PurchaseOrder {
  const today = new Date().toISOString().slice(0, 10);
  const lines: PurchaseLineItem[] = input.items.map((item, idx) => {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitPrice = Math.max(0, round2(item.unitPrice));
    const vatRate = item.vatRate ?? 23;
    const netTotal = round2(qty * unitPrice);
    const vatAmount = round2(netTotal * (vatRate / 100));
    const grossTotal = round2(netTotal + vatAmount);
    return {
      id: `po_line_${idx + 1}_${normRef(item.sku || item.reference || item.description).slice(0, 8)}`,
      description: item.description.trim(),
      partId: item.partId,
      sku: item.sku || item.reference,
      lineCategory: 'stock_part',
      quantity: qty,
      receivedQty: 0,
      unitPrice,
      vatRate,
      netTotal,
      vatAmount,
      grossTotal,
      updateStock: true,
      vehicleId: input.vehicleId,
      vehiclePlate: input.vehiclePlate,
      workOrderId: input.workOrderId,
      workOrderNumber: input.workOrderNumber,
    };
  });

  const subtotalNet = round2(lines.reduce((s, l) => s + l.netTotal, 0));
  const totalVat = round2(lines.reduce((s, l) => s + l.vatAmount, 0));
  const totalGross = round2(lines.reduce((s, l) => s + l.grossTotal, 0));

  const idempotencyKey = buildDrive360IdempotencyKey({
    orderNumber: input.orderNumber,
    supplierId: input.supplierId,
    workOrderId: input.workOrderId,
    vehiclePlate: input.vehiclePlate,
    items: lines.map((l) => ({
      sku: l.sku,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
    })),
  });

  return {
    id: `po_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orderNumber: input.orderNumber,
    supplierId: input.supplierId,
    supplierName: input.supplierName,
    supplierNif: input.supplierNif,
    orderDate: today,
    items: lines,
    subtotalNet,
    totalVat,
    totalGross,
    status: 'draft',
    approvalStatus: 'pending',
    vehicleId: input.vehicleId,
    vehiclePlate: input.vehiclePlate,
    workOrderId: input.workOrderId,
    workOrderNumber: input.workOrderNumber,
    stockUpdated: false,
    stockReceived: false,
    receiptHistory: [],
    externalConnector: input.sourceMode,
    externalOrderRef: input.externalOrderRef,
    externalOrderStatus: input.externalOrderRef ? 'confirmed' : 'draft',
    idempotencyKey,
    notes: input.notes,
    ownerId: input.ownerId,
  };
}

/**
 * Sends a Drive360 Purchase Order via API ONLY if authorized & enabled for SAF's account.
 * If the response fails/times out, checks external order status by idempotencyKey BEFORE
 * any retry so two identical orders are never created.
 */
export async function submitDrive360OrderIdempotent(
  order: PurchaseOrder,
  transport: Drive360ApiOrderTransport
): Promise<Drive360OrderSubmitResult> {
  if (!transport.apiAuthorized || !transport.orderingEnabled) {
    return {
      ok: false,
      sentViaApi: false,
      externalOrderRef: order.externalOrderRef,
      externalOrderStatus: 'not_sent',
      message:
        'Envio automático pela API Drive360 desativado (a aguardar acesso técnico/autorização). Registe a encomenda no portal Drive360 ou importe CSV/Excel.',
    };
  }

  const idempotencyKey =
    order.idempotencyKey ||
    buildDrive360IdempotencyKey({
      orderNumber: order.orderNumber,
      supplierId: order.supplierId,
      workOrderId: order.workOrderId,
      vehiclePlate: order.vehiclePlate,
      items: order.items.map((i) => ({
        sku: i.sku,
        description: i.description,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
    });

  // Step 1: Always check whether this order was already accepted externally before sending!
  const preCheck = await transport.checkOrderStatus(idempotencyKey);
  if (preCheck.found && preCheck.externalOrderRef) {
    return {
      ok: true,
      sentViaApi: false,
      recoveredFromStatusCheck: true,
      duplicatePrevented: true,
      externalOrderRef: preCheck.externalOrderRef,
      externalOrderStatus: 'confirmed',
      message: `Encomenda já existente na Drive360 (${preCheck.externalOrderRef}). Duplicado evitado após verificação de estado.`,
    };
  }

  // Step 2: Attempt API submission
  try {
    const resp = await transport.submitOrder({
      idempotencyKey,
      orderNumber: order.orderNumber,
      vehiclePlate: order.vehiclePlate,
      items: order.items.map((i) => ({
        sku: i.sku,
        description: i.description,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
      })),
    });

    if (resp.ok && resp.externalOrderRef) {
      return {
        ok: true,
        sentViaApi: true,
        externalOrderRef: resp.externalOrderRef,
        externalOrderStatus: 'sent',
        message: `Encomenda enviada pela API Drive360 (Ref. ${resp.externalOrderRef}).`,
      };
    }

    // Response indicated failure — check external status before considering retry!
    const postCheck = await transport.checkOrderStatus(idempotencyKey);
    if (postCheck.found && postCheck.externalOrderRef) {
      return {
        ok: true,
        sentViaApi: false,
        recoveredFromStatusCheck: true,
        duplicatePrevented: true,
        externalOrderRef: postCheck.externalOrderRef,
        externalOrderStatus: 'confirmed',
        message: `A resposta falhou, mas a verificação confirmou a encomenda ${postCheck.externalOrderRef} na Drive360. Reenvio bloqueado para evitar duplicação.`,
      };
    }

    return {
      ok: false,
      sentViaApi: false,
      externalOrderStatus: 'error',
      message: resp.error || 'Falha ao enviar encomenda pela API Drive360 (confirmado que não foi criada no fornecedor).',
    };
  } catch (err) {
    // Network/timeout failure — MUST check status before retrying!
    const postCheck = await transport.checkOrderStatus(idempotencyKey);
    if (postCheck.found && postCheck.externalOrderRef) {
      return {
        ok: true,
        sentViaApi: false,
        recoveredFromStatusCheck: true,
        duplicatePrevented: true,
        externalOrderRef: postCheck.externalOrderRef,
        externalOrderStatus: 'confirmed',
        message: `Timeout na resposta, mas a consulta de estado confirmou a encomenda ${postCheck.externalOrderRef}. Duplicado evitado.`,
      };
    }
    return {
      ok: false,
      sentViaApi: false,
      externalOrderStatus: 'error',
      message: `Erro de comunicação ao enviar encomenda (${err instanceof Error ? err.message : 'erro de rede'}). Estado verificado: encomenda não registada no fornecedor.`,
    };
  }
}

/**
 * Confirms a physical goods receipt (partial or full) against a Purchase Order.
 * - Registers ONLY the quantities that actually arrived now.
 * - Leaves remaining quantities open (status = 'partially_received').
 * - Creates exactly ONE stock-in movement per received line into SAF warehouse stock.
 */
export function applyPartialGoodsReceipt(params: {
  order: PurchaseOrder;
  receivedByLine: Record<string, number>;
  receivedDate: string;
  receivedBy: string;
  stockParts: StockPart[];
  notes?: string;
}): PartialGoodsReceiptResult {
  const { order, receivedByLine, receivedDate, receivedBy, notes } = params;
  const partsCopy: StockPart[] = params.stockParts.map((p) => ({ ...p }));
  const newStockMovements: StockMovement[] = [];
  const receiptLines: PurchaseGoodsReceipt['lines'] = [];

  const updatedItems: PurchaseLineItem[] = order.items.map((line) => {
    const alreadyReceived = Number(line.receivedQty) || 0;
    const remainingAllowed = Math.max(0, line.quantity - alreadyReceived);
    const requestedNow = Math.max(0, Number(receivedByLine[line.id]) || 0);
    const qtyNow = Math.min(remainingAllowed, requestedNow);

    if (qtyNow <= 0) {
      return { ...line, receivedQty: alreadyReceived };
    }

    // Locate or create SAF warehouse StockPart
    const skuCandidate = (line.sku || `PART-${normRef(line.description).slice(0, 8)}`).toUpperCase();
    let partIdx = partsCopy.findIndex(
      (p) =>
        !p.deletedAt &&
        ((line.partId && p.id === line.partId) ||
          normRef(p.sku) === normRef(skuCandidate) ||
          (p.externalRef && normRef(p.externalRef) === normRef(skuCandidate)))
    );

    if (partIdx === -1) {
      const newPart: StockPart = {
        id: line.partId || `part_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sku: skuCandidate,
        name: line.description,
        category: line.description.toLowerCase().includes('filtro') ? 'filters' : 'other',
        unit: 'un',
        currentQty: 0,
        minStock: 1,
        avgUnitCost: line.unitPrice,
        lastPurchaseCost: line.unitPrice,
        supplierId: order.supplierId,
        supplierName: order.supplierName,
        externalRef: line.sku,
        active: true,
        ownerId: order.ownerId,
      };
      partsCopy.push(newPart);
      partIdx = partsCopy.length - 1;
    }

    const part = partsCopy[partIdx];
    const prevQty = Number(part.currentQty) || 0;
    const newQty = round2(prevQty + qtyNow);
    const totalPrevVal = prevQty * (Number(part.avgUnitCost) || 0);
    const totalInVal = qtyNow * line.unitPrice;
    const newAvgCost = newQty > 0 ? round2((totalPrevVal + totalInVal) / newQty) : line.unitPrice;

    partsCopy[partIdx] = {
      ...part,
      currentQty: newQty,
      avgUnitCost: newAvgCost,
      lastPurchaseCost: line.unitPrice,
    };

    const mvId = `smv_in_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    newStockMovements.push({
      id: mvId,
      partId: part.id,
      partSku: part.sku,
      partName: part.name,
      movementType: 'in',
      date: receivedDate,
      quantity: qtyNow,
      unitCost: line.unitPrice,
      totalCost: round2(qtyNow * line.unitPrice),
      previousQty: prevQty,
      newQty,
      newAvgCost,
      referenceType: 'purchase_order',
      referenceId: order.id,
      referenceLabel: `${order.orderNumber} (Receção física)`,
      vehicleId: line.vehicleId || order.vehicleId,
      vehiclePlate: line.vehiclePlate || order.vehiclePlate,
      notes: notes || `Receção confirmada de ${qtyNow} un.`,
      ownerId: order.ownerId,
    });

    receiptLines.push({
      lineId: line.id,
      partId: part.id,
      sku: part.sku,
      description: line.description,
      orderedQty: line.quantity,
      receivedQty: qtyNow,
      unitCost: line.unitPrice,
    });

    return {
      ...line,
      partId: part.id,
      sku: part.sku,
      receivedQty: alreadyReceived + qtyNow,
    };
  });

  const receivedUnitsTotal = updatedItems.reduce((s, l) => s + (Number(l.receivedQty) || 0), 0);
  const orderedUnitsTotal = updatedItems.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const remainingOpenUnitsTotal = Math.max(0, orderedUnitsTotal - receivedUnitsTotal);

  const receiptSeq = (order.receiptHistory?.length || 0) + 1;
  const receipt: PurchaseGoodsReceipt = {
    id: `rec_${order.id}_${receiptSeq}_${Date.now()}`,
    receiptNumber: `REC-${order.orderNumber}-${String(receiptSeq).padStart(2, '0')}`,
    receivedDate,
    receivedBy,
    lines: receiptLines,
    stockMovementIds: newStockMovements.map((m) => m.id),
    notes,
  };

  const nextStatus: PurchaseOrder['status'] =
    remainingOpenUnitsTotal === 0 && receivedUnitsTotal > 0
      ? 'received'
      : receivedUnitsTotal > 0
        ? 'partially_received'
        : order.status;

  const updatedOrder: PurchaseOrder = {
    ...order,
    items: updatedItems,
    status: nextStatus,
    receivedDate: remainingOpenUnitsTotal === 0 ? receivedDate : order.receivedDate,
    stockUpdated: receivedUnitsTotal > 0,
    stockReceived: remainingOpenUnitsTotal === 0 && receivedUnitsTotal > 0,
    stockReceivedDate: receivedDate,
    receiptHistory: [...(order.receiptHistory || []), receipt],
  };

  return {
    updatedOrder,
    receipt,
    updatedStockParts: partsCopy,
    newStockMovements,
    receivedUnitsTotal,
    remainingOpenUnitsTotal,
  };
}

/**
 * Applies a part from SAF physical warehouse stock to a Workshop Order (Ordem de Serviço),
 * deducting from warehouse stock and attributing the cost to the vehicle plate.
 */
export function applyPartFromStockToWorkOrder(params: {
  workOrder: MaintenanceOrder;
  partId: string;
  quantity: number;
  stockParts: StockPart[];
  appliedDate?: string;
}): ApplyPartToWorkOrderResult {
  const { workOrder, partId, quantity } = params;
  const qty = Math.max(1, Number(quantity) || 1);
  const partsCopy = params.stockParts.map((p) => ({ ...p }));
  const idx = partsCopy.findIndex((p) => p.id === partId && !p.deletedAt);
  if (idx === -1) {
    throw new Error('Peça não encontrada no armazém da SAF.');
  }
  const part = partsCopy[idx];
  if (part.currentQty < qty) {
    throw new Error(`Stock físico insuficiente no armazém da SAF (${part.currentQty} disponível, ${qty} solicitado).`);
  }

  const prevQty = part.currentQty;
  const newQty = round2(prevQty - qty);
  const unitCost = Number(part.avgUnitCost) || Number(part.lastPurchaseCost) || 0;
  const lineTotal = round2(qty * unitCost);

  partsCopy[idx] = { ...part, currentQty: newQty };

  const stockMovement: StockMovement = {
    id: `smv_out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    partId: part.id,
    partSku: part.sku,
    partName: part.name,
    movementType: 'out',
    date: params.appliedDate || new Date().toISOString().slice(0, 10),
    quantity: qty,
    unitCost,
    totalCost: lineTotal,
    previousQty: prevQty,
    newQty,
    newAvgCost: part.avgUnitCost,
    referenceType: 'work_order',
    referenceId: workOrder.id,
    referenceLabel: `${workOrder.orderNumber || workOrder.id} · ${workOrder.vehiclePlate}`,
    vehicleId: workOrder.vehicleId,
    vehiclePlate: workOrder.vehiclePlate,
    notes: `Aplicação em oficina na matrícula ${workOrder.vehiclePlate}`,
    ownerId: workOrder.ownerId,
  };

  const nextPartsUsed = [
    ...(workOrder.partsUsed || []),
    {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      partId: part.id,
      sku: part.sku,
      reference: part.externalRef,
      name: part.name,
      quantity: qty,
      unit: part.unit || 'un',
      unitCost,
      vatRate: 23,
      totalCost: lineTotal,
      stockStatus: 'applied' as const,
      deductedFromStock: true,
      catalogSource: 'drive360' as const,
    },
  ];

  const nextPartsCost = round2(nextPartsUsed.reduce((s, l) => s + l.totalCost, 0));
  const updatedOrder: MaintenanceOrder = {
    ...workOrder,
    partsUsed: nextPartsUsed,
    partsCost: nextPartsCost,
    cost: round2(nextPartsCost + (workOrder.laborCost || 0) + (workOrder.externalServicesCost || 0)),
  };

  return {
    updatedOrder,
    updatedStockParts: partsCopy,
    stockMovement,
    remainingWarehouseQty: newQty,
  };
}

/**
 * Reconciles a Supplier Invoice (from QR Code or PDF) against a Purchase Order and its registered
 * physical goods receipts:
 * - Highlights price or quantity differences for review.
 * - Guarantees ZERO additional stock entries when stock was already entered via goods receipts.
 * - Guarantees a SINGLE Conta a Pagar (Transaction) per supplier invoice (idempotent).
 */
export function reconcileSupplierInvoiceWithOrderAndReceipts(params: {
  invoice: SupplierInvoice;
  purchaseOrder?: PurchaseOrder;
  existingTransactions: Transaction[];
}): InvoiceReconciliationResult {
  const { invoice, purchaseOrder, existingTransactions } = params;
  const variances: InvoiceReconciliationVariance[] = [];

  const receipts = purchaseOrder?.receiptHistory || [];
  const hasRegisteredReceipts = receipts.length > 0 || Boolean(purchaseOrder?.stockUpdated || purchaseOrder?.stockReceived);

  if (purchaseOrder) {
    for (const invLine of invoice.items) {
      const poLine = purchaseOrder.items.find(
        (l) =>
          (invLine.partId && l.partId === invLine.partId) ||
          (invLine.sku && l.sku && normRef(l.sku) === normRef(invLine.sku)) ||
          l.description.toLowerCase() === invLine.description.toLowerCase()
      );
      if (!poLine) continue;

      const receivedQty = Number(poLine.receivedQty) || 0;
      const expectedQty = hasRegisteredReceipts ? receivedQty : poLine.quantity;

      if (invLine.quantity !== expectedQty) {
        variances.push({
          lineDescription: invLine.description,
          type: hasRegisteredReceipts && invLine.quantity > receivedQty ? 'unreceived_qty' : 'qty_mismatch',
          expectedValue: expectedQty,
          invoicedValue: invLine.quantity,
          delta: round2(invLine.quantity - expectedQty),
        });
      }

      if (Math.abs(invLine.unitPrice - poLine.unitPrice) > 0.009) {
        variances.push({
          lineDescription: invLine.description,
          type: 'price_mismatch',
          expectedValue: poLine.unitPrice,
          invoicedValue: invLine.unitPrice,
          delta: round2(invLine.unitPrice - poLine.unitPrice),
        });
      }
    }
  }

  // CRITICAL INVARIANT 1: Never duplicate stock entry if goods receipts already entered stock!
  const shouldCreateStockEntries = !hasRegisteredReceipts && !invoice.stockUpdated && !invoice.stockAlreadyReceivedViaOrder;

  // CRITICAL INVARIANT 2: Single Conta a Pagar per supplier invoice!
  const sourceEventKey = `supplier_invoice:${normRef(invoice.supplierNif || invoice.supplierId || invoice.supplierName)}:${normRef(invoice.documentNumber)}`;
  const existingPayable = existingTransactions.find(
    (tx) =>
      !tx.deletedAt &&
      tx.status !== 'cancelled' &&
      (tx.id === invoice.linkedTransactionId ||
        tx.supplierInvoiceId === invoice.id ||
        tx.sourceEventKey === sourceEventKey)
  );

  const payableTransaction: Transaction = existingPayable || {
    id: `tx_ap_${invoice.id}`,
    reference: `AP-${invoice.documentNumber}`,
    type: 'expense',
    category: 'parts',
    description: `Fatura Fornecedor ${invoice.supplierName} (${invoice.documentNumber})`,
    amount: invoice.totalGross,
    date: invoice.issueDate,
    dueDate: invoice.dueDate,
    status: invoice.alreadyPaid ? 'paid' : 'pending',
    paidDate: invoice.alreadyPaid ? invoice.paidDate || invoice.issueDate : undefined,
    paymentMethod: 'bank_transfer',
    supplierId: invoice.supplierId,
    supplierName: invoice.supplierName,
    vehicleId: invoice.vehicleId || purchaseOrder?.vehicleId,
    vehiclePlate: invoice.vehiclePlate || purchaseOrder?.vehiclePlate,
    invoiceNumber: invoice.documentNumber,
    supplierInvoiceId: invoice.id,
    sourceDocType: 'supplier_invoice',
    sourceDocId: invoice.id,
    sourceEventKey,
    netAmount: invoice.subtotalNet,
    vatAmount: invoice.totalVat,
    assetDestination: hasRegisteredReceipts ? 'stock_inventory' : 'operating_expense',
    ownerId: invoice.ownerId,
  };

  const reconciledInvoice: SupplierInvoice = {
    ...invoice,
    purchaseOrderId: purchaseOrder?.id || invoice.purchaseOrderId,
    purchaseOrderNumber: purchaseOrder?.orderNumber || invoice.purchaseOrderNumber,
    linkedReceiptIds: receipts.map((r) => r.id),
    reconciliationVariances: variances,
    stockAlreadyReceivedViaOrder: hasRegisteredReceipts,
    stockUpdated: hasRegisteredReceipts ? false : invoice.stockUpdated,
    linkedTransactionId: payableTransaction.id,
  };

  return {
    invoice: reconciledInvoice,
    variances,
    hasVariances: variances.length > 0,
    shouldCreateStockEntries,
    stockEntriesCreated: 0,
    payableTransaction,
    createdNewPayable: !existingPayable,
    duplicatePayablePrevented: Boolean(existingPayable),
  };
}
