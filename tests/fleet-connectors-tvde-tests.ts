import assert from 'node:assert/strict';
import {
  buildFrota360SettlementGrid,
  buildSingleSupplierInvoicePayableForBatch,
  computeWeeklyDriverSettlementFromRecords,
  filterMultiDriverMovementsForDriver,
  prepareDeduplicatedConnectorImport,
} from '../src/lib/fleetConnectorsEngine.ts';
import {
  evaluateDriverPortalStatementAccess,
  evaluateTvdeConnectorPermission,
} from '../src/lib/fleetConnectorsServerAuth.ts';
import type {
  Client,
  DriverVehicleAssignment,
  FleetCardAssignment,
  IntegrationRecord,
  SupplierInvoice,
  Transaction,
  Vehicle,
} from '../src/types/erp.ts';

function run() {
  console.log('Running Fleet Connectors (Uber, Bolt, PRIO, PRIO Electric, Via Verde) & TVDE Settlement Tests...');

  const vehicle: Vehicle = {
    id: 'veh_tvde_1',
    plate: 'AB-12-CD',
    brand: 'Renault',
    model: 'Megane E-Tech',
    year: 2024,
    fuelType: 'electric',
    transmission: 'automatic',
    status: 'rented',
    dailyRate: 45,
    weeklyRate: 250,
    currentKm: 42000,
    ownerId: 'admin_1',
  };

  const driverA: Client = {
    id: 'drv_A',
    name: 'Carlos Mendes',
    nif: '211111111',
    phone: '+351910000001',
    email: 'carlos@saf.pt',
    type: 'driver',
    status: 'active',
    tvdeProfile: {
      uberCode: 'UB-CARLOS',
      boltCode: 'BT-CARLOS',
      billingModel: 'commission',
      weeklyRent: 250,
      companyPct: 10,
      commissionPct: 90,
      currentVehicleId: 'veh_tvde_1',
      currentVehiclePlate: 'AB-12-CD',
      platformCommissionAlreadyDeducted: true,
    },
    ownerId: 'admin_1',
  };

  const driverB: Client = {
    id: 'drv_B',
    name: 'Joana Silva',
    nif: '222222222',
    phone: '+351910000002',
    email: 'joana@saf.pt',
    type: 'driver',
    status: 'active',
    tvdeProfile: {
      uberCode: 'UB-JOANA',
      boltCode: 'BT-JOANA',
      billingModel: 'rent',
      weeklyRent: 250,
      companyPct: 0,
      commissionPct: 100,
      currentVehicleId: 'veh_tvde_1',
      currentVehiclePlate: 'AB-12-CD',
      platformCommissionAlreadyDeducted: true,
    },
    ownerId: 'admin_1',
  };

  // Shift assignments on the SAME vehicle AB-12-CD on 2026-06-08:
  // Driver A: 06:00 -> 14:00, Driver B: 14:01 -> 22:00
  const shifts: DriverVehicleAssignment[] = [
    {
      id: 'shift_A',
      driverId: 'drv_A',
      driverName: 'Carlos Mendes',
      vehicleId: 'veh_tvde_1',
      vehiclePlate: 'AB-12-CD',
      startDateTime: '2026-06-08T06:00',
      endDateTime: '2026-06-08T14:00',
      active: true,
      ownerId: 'admin_1',
    },
    {
      id: 'shift_B',
      driverId: 'drv_B',
      driverName: 'Joana Silva',
      vehicleId: 'veh_tvde_1',
      vehiclePlate: 'AB-12-CD',
      startDateTime: '2026-06-08T14:01',
      endDateTime: '2026-06-08T22:00',
      active: true,
      ownerId: 'admin_1',
    },
  ];

  const cardAssignments: FleetCardAssignment[] = [
    {
      id: 'card_vv_1',
      provider: 'via_verde',
      cardOrIdentifier: 'VV-998877',
      vehicleId: 'veh_tvde_1',
      vehiclePlate: 'AB-12-CD',
      startDateTime: '2026-01-01T00:00',
      active: true,
      ownerId: 'admin_1',
    },
  ];

  // =========================================================================
  // TEST 1: Shared vehicle in different shifts -> exact timestamp attribution
  //         + ambiguous movement (no exact time or outside shift) -> unattributed
  // =========================================================================
  const vvImport = prepareDeduplicatedConnectorImport({
    platform: 'via_verde',
    sourceType: 'csv',
    fileName: 'viaverde_semana24.csv',
    actorName: 'Admin SAF',
    ownerId: 'admin_1',
    rows: [
      {
        recordDate: '2026-06-08',
        recordTime: '09:30',
        cardOrIdentifier: 'VV-998877',
        grossAmount: 12.5,
        netAmount: 12.5,
        stationOrLocation: 'A3 Braga Sul',
      },
      {
        recordDate: '2026-06-08',
        recordTime: '17:45',
        cardOrIdentifier: 'VV-998877',
        grossAmount: 8.2,
        netAmount: 8.2,
        stationOrLocation: 'A11 Famalicão',
      },
      {
        // Missing exact time on a shared-vehicle day -> MUST be marked Por atribuir
        recordDate: '2026-06-08',
        cardOrIdentifier: 'VV-998877',
        grossAmount: 4.5,
        netAmount: 4.5,
        stationOrLocation: 'Portagem sem hora',
      },
    ],
    existingRecords: [],
    vehicles: [vehicle],
    drivers: [driverA, driverB],
    driverAssignments: shifts,
    cardAssignments,
    contracts: [],
  });

  assert.equal(vvImport.newRecords.length, 3);
  assert.equal(vvImport.newRecords[0].matchedDriverId, 'drv_A', '09:30 toll must belong to Driver A');
  assert.equal(vvImport.newRecords[0].attributionStatus, 'attributed');
  assert.equal(vvImport.newRecords[1].matchedDriverId, 'drv_B', '17:45 toll must belong to Driver B');
  assert.equal(vvImport.newRecords[1].attributionStatus, 'attributed');
  assert.equal(vvImport.newRecords[2].attributionStatus, 'unattributed', 'Ambiguous toll must be Por atribuir');
  assert.equal(vvImport.newRecords[2].matchedDriverId, undefined);
  assert.equal(vvImport.unattributedCount, 1);

  // =========================================================================
  // TEST 2: Re-importing same file twice -> zero duplicates, validated records preserved,
  //         and 300 EUR PRIO invoice with 10 refuelings creates 1 AP of 300 EUR
  // =========================================================================
  const validatedFirst = { ...vvImport.newRecords[0], matchStatus: 'approved' as const };
  const existingPool: IntegrationRecord[] = [validatedFirst, vvImport.newRecords[1], vvImport.newRecords[2]];

  const vvReimport = prepareDeduplicatedConnectorImport({
    platform: 'via_verde',
    sourceType: 'csv',
    fileName: 'viaverde_semana24.csv',
    actorName: 'Admin SAF',
    ownerId: 'admin_1',
    rows: [
      {
        recordDate: '2026-06-08',
        recordTime: '09:30',
        cardOrIdentifier: 'VV-998877',
        grossAmount: 12.5,
        netAmount: 12.5,
        stationOrLocation: 'A3 Braga Sul',
      },
      {
        recordDate: '2026-06-08',
        recordTime: '17:45',
        cardOrIdentifier: 'VV-998877',
        grossAmount: 8.2,
        netAmount: 8.2,
        stationOrLocation: 'A11 Famalicão',
      },
    ],
    existingRecords: existingPool,
    vehicles: [vehicle],
    drivers: [driverA, driverB],
    driverAssignments: shifts,
    cardAssignments,
    contracts: [],
  });

  assert.equal(vvReimport.newRecords.length, 0, 'Duplicate re-import must add zero new rows');
  assert.equal(vvReimport.duplicateCount, 2);
  assert.equal(vvReimport.preservedValidatedCount, 1, 'Validated movement must remain preserved');

  // 300 EUR PRIO invoice with 10 individual refuelings (30 EUR each, split across Driver A & B)
  const prioMovements: IntegrationRecord[] = Array.from({ length: 10 }, (_, idx) => ({
    id: `prio_m_${idx + 1}`,
    platform: 'prio',
    sourceType: 'csv',
    externalHash: `prio_hash_${idx + 1}`,
    recordDate: '2026-06-09',
    occurredAt: `2026-06-09T1${idx}:00`,
    vehiclePlate: 'AB-12-CD',
    matchedVehicleId: 'veh_tvde_1',
    matchedDriverId: idx < 6 ? 'drv_A' : 'drv_B',
    driverName: idx < 6 ? 'Carlos Mendes' : 'Joana Silva',
    grossAmount: 30,
    netAmount: 30,
    attributionStatus: 'attributed',
    costBearer: 'driver',
    matchStatus: 'matched',
    supplierInvoiceNumber: 'FT PRIO/2026/300',
    ownerId: 'admin_1',
  }));

  const prioInvoice: SupplierInvoice = {
    id: 'sinv_prio_300',
    docType: 'invoice',
    documentNumber: 'FT PRIO/2026/300',
    supplierId: 'sup_prio',
    supplierName: 'PRIO Energy',
    supplierNif: '507654321',
    issueDate: '2026-06-10',
    dueDate: '2026-06-25',
    items: [],
    subtotalNet: 243.9,
    totalVat: 56.1,
    totalGross: 300.0,
    status: 'approved',
    stockUpdated: false,
    ownerId: 'admin_1',
  };

  const apLedger: Transaction[] = [];
  const prioAp1 = buildSingleSupplierInvoicePayableForBatch({
    supplierInvoice: prioInvoice,
    detailMovements: prioMovements,
    existingTransactions: apLedger,
  });
  assert.equal(prioAp1.createdNew, true);
  assert.equal(prioAp1.payableTransaction.amount, 300);
  assert.equal(prioAp1.movementsTotal, 300);
  assert.equal(prioAp1.invoiceDifference, 0);
  apLedger.push(prioAp1.payableTransaction);

  // Re-running AP generation for the same invoice must not duplicate AP
  const prioAp2 = buildSingleSupplierInvoicePayableForBatch({
    supplierInvoice: prioInvoice,
    detailMovements: prioMovements,
    existingTransactions: apLedger,
  });
  assert.equal(prioAp2.createdNew, false);
  assert.equal(prioAp2.duplicatePrevented, true);
  assert.equal(apLedger.length, 1, 'Only 1 Conta a Pagar of 300 EUR may exist');

  // Multi-driver invoice isolation: Driver A sees only their 6 movements (180 EUR), never Driver B's 4
  const driverAOnly = filterMultiDriverMovementsForDriver(prioMovements, 'drv_A');
  assert.equal(driverAOnly.length, 6);
  assert.ok(driverAOnly.every((m) => m.matchedDriverId === 'drv_A'));

  // =========================================================================
  // TEST 3: Exact Weekly Settlement Formula
  //         1000 EUR net (Uber 600 + Bolt 400) - 100 EUR SAF commission (10%)
  //         - 250 EUR rent - 100 EUR PRIO fuel - 20 EUR PRIO Electric - 30 EUR Via Verde
  //         = 500 EUR exact balance to pay! (Platform fees NOT deducted twice)
  // =========================================================================
  const weekRecords: IntegrationRecord[] = [
    {
      id: 'w_uber',
      platform: 'uber',
      sourceType: 'csv',
      externalHash: 'h_uber',
      recordDate: '2026-06-10',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 750,
      feeOrCommission: 150, // Already deducted by Uber -> netAmount = 600
      netAmount: 600,
      attributionStatus: 'attributed',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
    {
      id: 'w_bolt',
      platform: 'bolt',
      sourceType: 'csv',
      externalHash: 'h_bolt',
      recordDate: '2026-06-10',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 500,
      feeOrCommission: 100, // Already deducted by Bolt -> netAmount = 400
      netAmount: 400,
      attributionStatus: 'attributed',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
    {
      id: 'w_prio',
      platform: 'prio',
      sourceType: 'csv',
      externalHash: 'h_prio',
      recordDate: '2026-06-11',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 100,
      netAmount: 100,
      attributionStatus: 'attributed',
      costBearer: 'driver',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
    {
      id: 'w_prio_ev',
      platform: 'prio_electric',
      sourceType: 'csv',
      externalHash: 'h_prio_ev',
      recordDate: '2026-06-11',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 20,
      netAmount: 20,
      electricKwh: 62.5,
      attributionStatus: 'attributed',
      costBearer: 'driver',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
    {
      id: 'w_vv',
      platform: 'via_verde',
      sourceType: 'csv',
      externalHash: 'h_vv',
      recordDate: '2026-06-12',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 30,
      netAmount: 30,
      attributionStatus: 'attributed',
      costBearer: 'driver',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
    // SAF-borne maintenance fuel (must NOT be deducted from driver!)
    {
      id: 'w_saf_cost',
      platform: 'prio',
      sourceType: 'csv',
      externalHash: 'h_saf_cost',
      recordDate: '2026-06-12',
      matchedDriverId: 'drv_A',
      vehiclePlate: 'AB-12-CD',
      grossAmount: 45,
      netAmount: 45,
      attributionStatus: 'attributed',
      costBearer: 'saf',
      matchStatus: 'matched',
      ownerId: 'admin_1',
    },
  ];

  const settlement = computeWeeklyDriverSettlementFromRecords({
    driver: driverA,
    periodStart: '2026-06-08',
    periodEnd: '2026-06-14',
    records: weekRecords,
  });

  assert.equal(settlement.uberNet, 600);
  assert.equal(settlement.boltNet, 400);
  assert.equal(settlement.totalPlatformRevenue, 1000, 'Platform fees must NOT be deducted twice');
  assert.equal(settlement.safCommissionAmount, 100);
  assert.equal(settlement.weeklyRent, 250);
  assert.equal(settlement.prioFuelDriverCost, 100);
  assert.equal(settlement.prioElectricDriverCost, 20);
  assert.equal(settlement.viaVerdeDriverCost, 30);
  assert.equal(settlement.safBorneExpensesTotal, 45, 'SAF-borne expense must stay separate');
  assert.equal(settlement.finalBalance, 500, 'Final balance to pay driver MUST be exactly 500 EUR');
  assert.equal(settlement.settlementAccountType, 'payable');

  // Verify Frota360-style grid outputs exact columns
  const grid = buildFrota360SettlementGrid({
    drivers: [driverA],
    periodStart: '2026-06-08',
    periodEnd: '2026-06-14',
    records: weekRecords,
    existingSettlements: [],
  });
  assert.equal(grid.length, 1);
  assert.equal(grid[0].uber, 600);
  assert.equal(grid[0].bolt, 400);
  assert.equal(grid[0].prioFrota, 100);
  assert.equal(grid[0].prioElectric, 20);
  assert.equal(grid[0].viaVerde, 30);
  assert.equal(grid[0].rentAndSafCommission, 350);
  assert.equal(grid[0].finalBalance, 500);

  // =========================================================================
  // TEST 4: Driver Portal Strict Isolation (HTTP 403 when Driver A requests Driver B)
  // =========================================================================
  const ownAccess = evaluateDriverPortalStatementAccess({
    actorUid: 'uid_carlos',
    actorEmail: 'carlos@saf.pt',
    actorRoleId: 'driver',
    actorDriverId: 'drv_A',
    targetDriverId: 'drv_A',
    targetDriverEmail: 'carlos@saf.pt',
    resourceKind: 'pdf',
  });
  assert.equal(ownAccess.allowed, true);
  assert.equal(ownAccess.status, 200);

  for (const kind of ['statement', 'pdf', 'attachment'] as const) {
    const crossDriverAttempt = evaluateDriverPortalStatementAccess({
      actorUid: 'uid_carlos',
      actorEmail: 'carlos@saf.pt',
      actorRoleId: 'driver',
      actorDriverId: 'drv_A',
      targetDriverId: 'drv_B',
      targetDriverEmail: 'joana@saf.pt',
      resourceKind: kind,
    });
    assert.equal(crossDriverAttempt.allowed, false, `Driver A must be blocked from Driver B ${kind}`);
    assert.equal(crossDriverAttempt.status, 403);
  }

  // Also verify RBAC denies unauthorized employee from approving settlements
  const unauthApprove = evaluateTvdeConnectorPermission({
    uid: 'uid_driver',
    roleId: 'driver',
    action: 'approve_settlement',
    enforceRoleForTest: true,
  });
  assert.equal(unauthApprove.allowed, false);
  assert.equal(unauthApprove.status, 403);

  console.log('✓ All Fleet Connectors, TVDE Settlement & Portal Isolation tests passed!');
}

run();
