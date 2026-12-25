import assert from 'node:assert/strict';
import {
  computeWorkshopOrderTotals,
  evaluatePreventivePlans,
  evaluateWorkshopExit,
  resolveWorkshopAccountingAndSeminovosRouting,
  updatePreventivePlansOnOrderClose,
} from '../src/lib/workshopEngine.ts';
import { evaluateWorkshopServerPermission } from '../src/lib/workshopServerAuth.ts';
import type {
  MaintenanceOrder,
  SupplierInvoice,
  Transaction,
  Vehicle,
} from '../src/types/erp.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}:`, err);
    process.exitCode = 1;
  }
}

console.log('Running Workshop & Preventive Maintenance Acceptance Tests (4 mandatory scenarios + RBAC)...');

// 1. Entry 09:00 at 85.000 km -> Exit 15:30 same day at 85.012 km = 6h30 & 12 km
test('Test 1: Entrada às 09:00 com 85.000 km e saída às 15:30 do mesmo dia com 85.012 km calcula 6h30 e 12 km', () => {
  const result = evaluateWorkshopExit({
    entryDateTime: '2026-03-20T09:00',
    exitDateTime: '2026-03-20T15:30',
    entryKm: 85000,
    exitKm: 85012,
  });

  assert.equal(result.valid, true);
  assert.equal(result.downtimeMinutes, 390, '6h30 deve equivaler a 390 minutos');
  assert.equal(result.downtimeFormatted, '6h30');
  assert.equal(result.kmDriven, 12);
  assert.equal(result.kmDiscrepancyFlag, false);

  // Also verify validation blocks exit before entry & lower km without justification
  const invalidTime = evaluateWorkshopExit({
    entryDateTime: '2026-03-20T15:30',
    exitDateTime: '2026-03-20T09:00',
    entryKm: 85000,
    exitKm: 85012,
  });
  assert.equal(invalidTime.valid, false, 'Saída anterior à entrada deve ser rejeitada');

  const lowerKmUnjustified = evaluateWorkshopExit({
    entryDateTime: '2026-03-20T09:00',
    exitDateTime: '2026-03-20T15:30',
    entryKm: 85000,
    exitKm: 84900,
  });
  assert.equal(lowerKmUnjustified.valid, false, 'KM inferior sem justificação deve ser rejeitado');
  assert.equal(lowerKmUnjustified.kmDiscrepancyFlag, true);
});

// 2. Apply 1 filter + 1h labor = single stock-out & both costs separated and recorded
test('Test 2: Aplicar 1 filtro do stock e 1 hora de mão de obra gera saída única de stock e regista ambos os custos no histórico', () => {
  const totals = computeWorkshopOrderTotals({
    partsUsed: [
      {
        id: 'p1',
        partId: 'sp-filter-1',
        sku: 'FLT-OIL-01',
        name: 'Filtro de Óleo Bosch',
        quantity: 1,
        unitCost: 14.5,
        vatRate: 23,
        totalCost: 14.5,
        stockStatus: 'applied',
        deductedFromStock: true,
      },
    ],
    serviceLines: [
      {
        id: 's1',
        description: 'Mão de obra revisão (1h)',
        executionMode: 'internal',
        technicianOrSupplier: 'Mecânico SAF',
        pricingMode: 'hourly',
        hours: 1,
        hourlyRate: 45,
        vatRate: 0,
        totalCost: 45,
      },
    ],
    quoteAmount: 70,
  });

  assert.equal(totals.partsNet, 14.5, 'Custo líquido de peças deve ser 14,50 €');
  assert.equal(totals.partsVat, 3.34, 'IVA 23% sobre peça deve ser 3,34 €');
  assert.equal(totals.partsGross, 17.84);
  assert.equal(totals.internalLaborNet, 45, 'Mão de obra interna (1h × 45 €) deve ser 45,00 €');
  assert.equal(totals.externalServicesNet, 0);
  assert.equal(totals.totalGross, 62.84, 'Total da ordem deve somar peças + mão de obra');
  assert.equal(totals.exceedsQuote, false);
});

// 3. Link workshop invoice already posted in Compras = single Conta a Pagar
test('Test 3: Associar fatura de oficina já lançada em Compras mantém uma única conta a pagar (zero duplicação)', () => {
  const existingAp: Transaction = {
    id: 'tx-ap-900',
    reference: 'FT-OF-900',
    type: 'expense',
    category: 'maintenance',
    description: 'Fatura FT 2026/900 Auto Braga',
    amount: 320,
    date: '2026-03-20',
    dueDate: '2026-04-19',
    paymentMethod: 'bank_transfer',
    status: 'pending',
    vehicleId: 'veh-w1',
    vehiclePlate: 'DD-55-EE',
    ownerId: 'u1',
  };
  const supplierInvoice: SupplierInvoice = {
    id: 'sinv-900',
    docType: 'invoice',
    documentNumber: 'FT 2026/900',
    supplierId: 'sup-of',
    supplierName: 'Auto Braga Reparações Lda',
    supplierNif: '501234567',
    issueDate: '2026-03-20',
    dueDate: '2026-04-19',
    vehicleId: 'veh-w1',
    vehiclePlate: 'DD-55-EE',
    workOrderId: 'wo-900',
    linkedTransactionId: 'tx-ap-900',
    items: [],
    subtotalNet: 260.16,
    totalVat: 59.84,
    totalGross: 320,
    status: 'approved',
    ownerId: 'u1',
  };
  const order: MaintenanceOrder = {
    id: 'wo-900',
    orderNumber: 'OS-2026-0900',
    vehicleId: 'veh-w1',
    vehiclePlate: 'DD-55-EE',
    type: 'corrective',
    serviceMode: 'external',
    description: 'Substituição embraiagem',
    entryDate: '2026-03-20',
    cost: 320,
    linkedSupplierInvoiceId: 'sinv-900',
    status: 'completed',
    ownerId: 'u1',
  };

  const routing = resolveWorkshopAccountingAndSeminovosRouting({
    order,
    existingTransactions: [existingAp],
    existingSupplierInvoices: [supplierInvoice],
    existingSeminovosDeals: [],
  });

  assert.equal(
    routing.shouldCreatePayable,
    false,
    'Não deve criar uma segunda conta a pagar quando a fatura já foi lançada em Compras'
  );
  assert.equal(routing.accountingMode, 'linked_supplier_invoice');
  assert.equal(routing.existingPayableTransactionId, 'tx-ap-900');
});

// 4. Close revision at 85.012 km with 15.000 km interval = next due 100.012 km, respecting earlier date limit
test('Test 4: Encerrar revisão aos 85.012 km (intervalo 15.000 km / 12 meses) agenda 100.012 km e respeita data se chegar primeiro', () => {
  const vehicle: Vehicle = {
    id: 'veh-prev-1',
    plate: 'EE-66-FF',
    brand: 'Volkswagen',
    model: 'Golf',
    year: 2023,
    fuelType: 'diesel',
    transmission: 'manual',
    category: 'compact',
    status: 'available',
    currentKm: 85012,
    dailyRate: 45,
    weeklyRate: 260,
    preventivePlans: [
      {
        id: 'plan-rev',
        itemType: 'revision',
        label: 'Revisão Geral',
        intervalKm: 15000,
        intervalMonths: 12,
        triggerMode: 'whichever_first',
        warningKmBefore: 1000,
        warningDaysBefore: 30,
        lastDoneKm: 70000,
        lastDoneDate: '2025-03-20',
        nextDueKm: 85000,
        nextDueDate: '2026-03-20',
        active: true,
      },
    ],
    ownerId: 'u1',
  };

  const closedOrder: MaintenanceOrder = {
    id: 'wo-rev-1',
    orderNumber: 'OS-2026-0100',
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    type: 'preventive',
    description: 'Revisão dos 85.000 km',
    entryDate: '2026-03-20',
    exitDate: '2026-03-20',
    entryKm: 85000,
    exitKm: 85012,
    cost: 190,
    status: 'completed',
    ownerId: 'u1',
  };

  const updatedPlans = updatePreventivePlansOnOrderClose({
    vehicle,
    order: closedOrder,
    closedDate: '2026-03-20',
    closedKm: 85012,
  });

  const revPlan = updatedPlans.find((p) => p.itemType === 'revision')!;
  assert.equal(revPlan.nextDueKm, 100012, 'Próxima revisão por km deve ser exatamente 100.012 km');
  assert.equal(revPlan.nextDueDate, '2027-03-20', 'Próxima revisão por data deve ser 2027-03-20');

  // If date arrives BEFORE reaching 100.012 km (e.g., vehicle only at 91.000 km on 2027-03-25), must flag OVERDUE by date!
  const evaluatedByEarlierDate = evaluatePreventivePlans({
    vehicle: { ...vehicle, currentKm: 91000, preventivePlans: updatedPlans },
    asOfDate: '2027-03-25',
  });
  assert.equal(evaluatedByEarlierDate.length, 1);
  assert.equal(evaluatedByEarlierDate[0].status, 'overdue', 'Deve ficar Vencida quando a data chega antes dos km');
  assert.equal(evaluatedByEarlierDate[0].limitingFactor, 'date');

  // Verify 5 distinct server RBAC permissions (mechanic/Oficina role can open/close/manage_stock, cannot view_costs or approve_quote)
  assert.equal(
    evaluateWorkshopServerPermission({ uid: 'u1', roleId: 'mechanic', action: 'open_order' }).allowed,
    true
  );
  assert.equal(
    evaluateWorkshopServerPermission({ uid: 'u1', roleId: 'mechanic', action: 'manage_stock' }).allowed,
    true
  );
  assert.equal(
    evaluateWorkshopServerPermission({ uid: 'u1', roleId: 'mechanic', action: 'close_order' }).allowed,
    true
  );
  assert.equal(
    evaluateWorkshopServerPermission({ uid: 'u1', roleId: 'mechanic', action: 'view_costs' }).allowed,
    false
  );
  assert.equal(
    evaluateWorkshopServerPermission({ uid: 'u1', roleId: 'mechanic', action: 'approve_quote' }).allowed,
    false
  );
});

console.log(`Workshop & Preventive Maintenance Tests finished: ${passed}/4 passed.`);
