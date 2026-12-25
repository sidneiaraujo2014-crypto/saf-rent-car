import assert from 'node:assert/strict';
import {
  applyPartFromStockToWorkOrder,
  applyPartialGoodsReceipt,
  buildDrive360DraftPurchaseOrder,
  enrichDrive360ResultsWithSafStock,
  parseDrive360PortalRows,
  reconcileSupplierInvoiceWithOrderAndReceipts,
  submitDrive360OrderIdempotent,
} from '../src/lib/drive360Engine.ts';
import type { MaintenanceOrder, StockPart, SupplierInvoice, Transaction } from '../src/types/erp.ts';

async function run() {
  console.log('Running Drive360 / Brightmotive Connector Acceptance Tests...');

  // 1. Separate Drive360 availability vs SAF physical warehouse stock
  const initialSafStock: StockPart[] = [
    {
      id: 'part_flt_01',
      sku: 'MANN-W712',
      name: 'Filtro de Óleo MANN W712',
      brand: 'MANN-FILTER',
      category: 'filters',
      unit: 'un',
      currentQty: 0,
      minStock: 2,
      avgUnitCost: 9.5,
      lastPurchaseCost: 9.5,
      externalRef: 'OE-15208-00Q0F',
      active: true,
      ownerId: 'admin_1',
    },
  ];

  const enriched = enrichDrive360ResultsWithSafStock(
    [
      {
        id: 'd360_1',
        oeReference: 'OE-15208-00Q0F',
        manufacturerRef: 'MANN-W712',
        brand: 'MANN-FILTER',
        description: 'Filtro de Óleo MANN W712',
        compatibility: 'Renault Clio 1.5 dCi (AA-10-BB)',
        agreedPrice: 10.0,
        supplierAvailableQty: 14,
        supplierAvailabilityLabel: '14 un. no fornecedor',
        leadTimeLabel: '24h',
        consultedAt: '2026-06-10T10:00:00Z',
        source: 'drive360_portal',
      },
    ],
    initialSafStock
  );

  assert.equal(enriched[0].supplierAvailableQty, 14, 'Drive360 availability must be shown separately');
  assert.equal(enriched[0].safWarehouseQty, 0, 'SAF physical warehouse qty must be shown separately');
  assert.equal(enriched[0].safWarehousePartId, 'part_flt_01');

  // Verify CSV portal import fallback while API is pending
  const csvParsed = parseDrive360PortalRows(
    [
      {
        Referencia: 'MANN-W712',
        OE: 'OE-15208-00Q0F',
        Marca: 'MANN-FILTER',
        Descricao: 'Filtro de Óleo MANN W712',
        Preco: '10,00 €',
        Disponibilidade: '14',
        Prazo: '24h',
      },
    ],
    initialSafStock
  );
  assert.equal(csvParsed.length, 1);
  assert.equal(csvParsed[0].agreedPrice, 10);
  assert.equal(csvParsed[0].supplierAvailableQty, 14);
  assert.equal(csvParsed[0].safWarehouseQty, 0);

  // 2. Create Draft Purchase Order for 3 filters linked to Supplier, Plate, and Work Order
  const draftPo = buildDrive360DraftPurchaseOrder({
    orderNumber: 'OC-2026-0099',
    supplierId: 'sup_drive360',
    supplierName: 'Drive360 / Brightmotive PT',
    supplierNif: '509123456',
    vehicleId: 'veh_1',
    vehiclePlate: 'AA-10-BB',
    workOrderId: 'wo_1',
    workOrderNumber: 'OS-2026-0042',
    sourceMode: 'drive360',
    items: [
      {
        partId: 'part_flt_01',
        sku: 'MANN-W712',
        description: 'Filtro de Óleo MANN W712',
        quantity: 3,
        unitPrice: 10.0,
        vatRate: 23,
      },
    ],
    ownerId: 'admin_1',
  });

  assert.equal(draftPo.status, 'draft');
  assert.equal(draftPo.items[0].quantity, 3);
  assert.equal(draftPo.subtotalNet, 30);
  assert.equal(draftPo.totalGross, 36.9);
  assert.equal(draftPo.vehiclePlate, 'AA-10-BB');
  assert.equal(draftPo.workOrderId, 'wo_1');

  // 3. API dispatch blocked when unauthorized; idempotent retry prevents duplicate order on timeout
  const blockedRes = await submitDrive360OrderIdempotent(draftPo, {
    apiAuthorized: false,
    orderingEnabled: false,
    submitOrder: async () => ({ ok: true, externalOrderRef: 'SHOULD_NOT_SEND' }),
    checkOrderStatus: async () => ({ found: false }),
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.sentViaApi, false);
  assert.equal(blockedRes.externalOrderStatus, 'not_sent');

  let submitCalls = 0;
  let statusCheckCalls = 0;
  const timeoutRecovered = await submitDrive360OrderIdempotent(draftPo, {
    apiAuthorized: true,
    orderingEnabled: true,
    submitOrder: async () => {
      submitCalls++;
      throw new Error('ETIMEDOUT');
    },
    checkOrderStatus: async () => {
      statusCheckCalls++;
      // First pre-check says not found; post-timeout check finds order already created!
      if (statusCheckCalls === 1) return { found: false };
      return { found: true, externalOrderRef: 'D360-EXT-7788', status: 'confirmed' };
    },
  });
  assert.equal(submitCalls, 1);
  assert.equal(statusCheckCalls, 2);
  assert.equal(timeoutRecovered.ok, true);
  assert.equal(timeoutRecovered.duplicatePrevented, true);
  assert.equal(timeoutRecovered.externalOrderRef, 'D360-EXT-7788');

  // 4. ACCEPTANCE SCENARIO: Order of 3 filters -> partial receipt of 2
  const poLineId = draftPo.items[0].id;
  const partialReceipt = applyPartialGoodsReceipt({
    order: draftPo,
    receivedByLine: { [poLineId]: 2 },
    receivedDate: '2026-06-11',
    receivedBy: 'Gestor Armazém',
    stockParts: initialSafStock,
  });

  assert.equal(partialReceipt.receivedUnitsTotal, 2, 'Exactly 2 filters must enter stock');
  assert.equal(partialReceipt.remainingOpenUnitsTotal, 1, 'Exactly 1 filter must remain open');
  assert.equal(partialReceipt.updatedOrder.status, 'partially_received');
  assert.equal(partialReceipt.newStockMovements.length, 1, 'Single stock-in movement for this receipt');
  const stockAfterReceipt = partialReceipt.updatedStockParts.find((p) => p.id === 'part_flt_01')!;
  assert.equal(stockAfterReceipt.currentQty, 2, 'SAF physical warehouse stock must be 2');

  // 5. Apply 1 filter in workshop -> warehouse stock becomes 1 and cost is attributed to vehicle plate
  const workOrder: MaintenanceOrder = {
    id: 'wo_1',
    orderNumber: 'OS-2026-0042',
    vehicleId: 'veh_1',
    vehiclePlate: 'AA-10-BB',
    type: 'preventive',
    description: 'Revisão periódica 60.000 km',
    entryDate: '2026-06-11',
    status: 'in_progress',
    cost: 0,
    partsCost: 0,
    laborCost: 0,
    partsUsed: [],
    ownerId: 'admin_1',
  };

  const applied = applyPartFromStockToWorkOrder({
    workOrder,
    partId: 'part_flt_01',
    quantity: 1,
    stockParts: partialReceipt.updatedStockParts,
    appliedDate: '2026-06-11',
  });

  assert.equal(applied.remainingWarehouseQty, 1, 'Warehouse stock must be 1 after applying 1 filter');
  assert.equal(applied.stockMovement.movementType, 'out');
  assert.equal(applied.stockMovement.vehiclePlate, 'AA-10-BB', 'Cost must be attributed to vehicle plate');
  assert.equal(applied.updatedOrder.partsCost, 10, 'Work order parts cost must reflect 1 filter at 10 EUR');

  // 6. Link Supplier Invoice -> NO duplicate stock entry, SINGLE Conta a Pagar, flags price/qty variances
  const supplierInvoice: SupplierInvoice = {
    id: 'sinv_d360_1',
    docType: 'invoice',
    documentNumber: 'FT D360/2026/001',
    supplierId: 'sup_drive360',
    supplierName: 'Drive360 / Brightmotive PT',
    supplierNif: '509123456',
    issueDate: '2026-06-11',
    dueDate: '2026-07-11',
    purchaseOrderId: partialReceipt.updatedOrder.id,
    purchaseOrderNumber: partialReceipt.updatedOrder.orderNumber,
    vehicleId: 'veh_1',
    vehiclePlate: 'AA-10-BB',
    items: [
      {
        id: 'inv_l1',
        partId: 'part_flt_01',
        sku: 'MANN-W712',
        description: 'Filtro de Óleo MANN W712',
        quantity: 2,
        unitPrice: 11.5, // +1.50 price variance vs 10.00 PO price!
        vatRate: 23,
        netTotal: 23.0,
        vatAmount: 5.29,
        grossTotal: 28.29,
      },
    ],
    subtotalNet: 23.0,
    totalVat: 5.29,
    totalGross: 28.29,
    status: 'approved',
    stockUpdated: false,
    ownerId: 'admin_1',
  };

  const existingTransactions: Transaction[] = [];
  const recon1 = reconcileSupplierInvoiceWithOrderAndReceipts({
    invoice: supplierInvoice,
    purchaseOrder: partialReceipt.updatedOrder,
    existingTransactions,
  });

  assert.equal(recon1.shouldCreateStockEntries, false, 'Must NOT duplicate stock entry when receipt already entered stock');
  assert.equal(recon1.stockEntriesCreated, 0);
  assert.equal(recon1.createdNewPayable, true, 'First confirmation creates exactly 1 Conta a Pagar');
  assert.equal(recon1.hasVariances, true, 'Price difference (11.50 vs 10.00) must be highlighted');
  assert.equal(recon1.variances[0].type, 'price_mismatch');

  // Re-confirming same invoice must NOT create a second Conta a Pagar
  existingTransactions.push(recon1.payableTransaction);
  const recon2 = reconcileSupplierInvoiceWithOrderAndReceipts({
    invoice: recon1.invoice,
    purchaseOrder: partialReceipt.updatedOrder,
    existingTransactions,
  });
  assert.equal(recon2.createdNewPayable, false);
  assert.equal(recon2.duplicatePayablePrevented, true, 'Duplicate payable obligation must be prevented');
  assert.equal(existingTransactions.length, 1, 'Exactly one Conta a Pagar in ledger');

  console.log('✓ All Drive360 / Brightmotive Connector acceptance tests passed!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
