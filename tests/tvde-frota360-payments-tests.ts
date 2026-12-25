import assert from 'node:assert/strict';
import {
  buildFrota360SettlementGrid,
  computeWeeklyDriverSettlementFromRecords,
} from '../src/lib/fleetConnectorsEngine.ts';
import type { Client, IntegrationRecord } from '../src/types/erp.ts';

function runTests() {
  const periodStart = '2026-12-07';
  const periodEnd = '2026-12-13';

  // 1. SLOT driver (own car + 37.50 € slot fee + 6% IVA + PRIO fuel)
  const slotDriver: Client = {
    id: 'drv_slot_1',
    name: 'Motorista Slot Teste',
    type: 'driver',
    status: 'active',
    email: 'slot@saf.pt',
    ownerId: 'u1',
    tvdeProfile: {
      tvdeCategory: 'slot',
      tvdeVatPct: 6,
      slotWeeklyFee: 37.5,
      boltCode: 'BOLT_01',
    },
  };

  // 2. LOCATÁRIO driver (SAF car + 250 € weekly rent + 6% IVA + PRIO fuel + Via Verde)
  const tenantDriver: Client = {
    id: 'drv_loc_1',
    name: 'Motorista Locatário Teste',
    type: 'driver',
    status: 'active',
    email: 'loc@saf.pt',
    ownerId: 'u1',
    tvdeProfile: {
      tvdeCategory: 'locatario',
      tvdeVatPct: 6,
      weeklyRent: 250,
      companyPct: 0,
      billingModel: 'rent',
      uberCode: 'UBER_01',
      boltCode: 'BOLT_02',
    },
  };

  // 3. Zero movement driver
  const zeroDriver: Client = {
    id: 'drv_zero_1',
    name: 'Motorista Sem Movimento',
    type: 'driver',
    status: 'active',
    ownerId: 'u1',
    tvdeProfile: {
      tvdeCategory: 'locatario',
      weeklyRent: 0,
    },
  };

  // 4. Negative balance driver (0 earnings, 250 € rent + 150 € loan = -400 €)
  const negativeDriver: Client = {
    id: 'drv_neg_1',
    name: 'Motorista Negativo',
    type: 'driver',
    status: 'active',
    ownerId: 'u1',
    tvdeProfile: {
      tvdeCategory: 'locatario',
      weeklyRent: 250,
      billingModel: 'rent',
    },
  };

  const records: IntegrationRecord[] = [
    {
      id: 'rec_1',
      platform: 'bolt',
      sourceType: 'csv',
      recordDate: '2026-12-10',
      matchedDriverId: 'drv_slot_1',
      grossAmount: 553.84,
      netAmount: 553.84,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
    {
      id: 'rec_2',
      platform: 'prio',
      sourceType: 'csv',
      recordDate: '2026-12-11',
      matchedDriverId: 'drv_slot_1',
      grossAmount: 215.14,
      netAmount: 215.14,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
    {
      id: 'rec_3',
      platform: 'uber',
      sourceType: 'csv',
      recordDate: '2026-12-09',
      matchedDriverId: 'drv_loc_1',
      grossAmount: 400,
      netAmount: 400,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
    {
      id: 'rec_4',
      platform: 'bolt',
      sourceType: 'csv',
      recordDate: '2026-12-12',
      matchedDriverId: 'drv_loc_1',
      grossAmount: 264.58,
      netAmount: 264.58,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
    {
      id: 'rec_5',
      platform: 'prio',
      sourceType: 'csv',
      recordDate: '2026-12-12',
      matchedDriverId: 'drv_loc_1',
      grossAmount: 141.68,
      netAmount: 141.68,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
    {
      id: 'rec_6',
      platform: 'via_verde',
      sourceType: 'csv',
      recordDate: '2026-12-12',
      matchedDriverId: 'drv_loc_1',
      grossAmount: 30,
      netAmount: 30,
      matchStatus: 'matched',
      attributionStatus: 'attributed',
      ownerId: 'u1',
    } as IntegrationRecord,
  ];

  // Test 1: SLOT driver calculation
  const slotCalc = computeWeeklyDriverSettlementFromRecords({
    driver: slotDriver,
    periodStart,
    periodEnd,
    records,
  });
  assert.equal(slotCalc.tvdeCategory, 'slot');
  assert.equal(slotCalc.totalPlatformRevenue, 553.84);
  assert.equal(slotCalc.slotWeeklyFee, 37.5);
  assert.equal(slotCalc.vatAmount, 33.23); // 6% of 553.84 = 33.2304 -> 33.23
  assert.equal(slotCalc.totalDeductions, 285.87); // 37.50 + 33.23 + 215.14
  assert.equal(slotCalc.finalBalance, 267.97); // 553.84 - 285.87
  assert.equal(slotCalc.earningsSourcesLabel, 'Bolt');
  assert.equal(slotCalc.deductionSummaryLabel, 'Comb + Taxa + IVA');
  console.log('PASS [1/4] SLOT driver (Bolt + 37.50€ Slot + 6% IVA + PRIO fuel = 267.97€)');

  // Test 2: LOCATÁRIO driver calculation & (+1) tag truncation
  const locCalc = computeWeeklyDriverSettlementFromRecords({
    driver: tenantDriver,
    periodStart,
    periodEnd,
    records,
  });
  assert.equal(locCalc.tvdeCategory, 'locatario');
  assert.equal(locCalc.totalPlatformRevenue, 664.58);
  assert.equal(locCalc.earningsSourcesLabel, 'Uber + Bolt');
  assert.equal(locCalc.vatAmount, 39.87); // 6% of 664.58
  assert.equal(locCalc.totalDeductions, 461.55); // 250 + 39.87 + 141.68 + 30
  assert.equal(locCalc.finalBalance, 203.03); // 664.58 - 461.55
  assert.equal(locCalc.deductionSummaryLabel, 'Alug + Comb + Port (+1)');
  console.log('PASS [2/4] LOCATÁRIO driver (Uber+Bolt + 250€ rent + 6% IVA + PRIO + Via Verde = 203.03€)');

  // Test 3: Negative balance driver with loan (Emp)
  const negCalc = computeWeeklyDriverSettlementFromRecords({
    driver: negativeDriver,
    periodStart,
    periodEnd,
    records,
    advances: 150,
  });
  assert.equal(negCalc.totalDeductions, 400);
  assert.equal(negCalc.finalBalance, -400);
  assert.equal(negCalc.settlementAccountType, 'receivable');
  assert.equal(negCalc.deductionSummaryLabel, 'Alug + Emp');
  console.log('PASS [3/4] Negative balance driver (-400.00€ Alug + Emp)');

  // Test 4: Frota360 Grid buckets (pending vs no_movement & negative flags)
  const grid = buildFrota360SettlementGrid({
    drivers: [slotDriver, tenantDriver, zeroDriver, negativeDriver],
    periodStart,
    periodEnd,
    records,
    existingSettlements: [],
  });
  assert.equal(grid.length, 4);
  assert.equal(grid.find((r) => r.driverId === 'drv_slot_1')?.paymentBucket, 'pending');
  assert.equal(grid.find((r) => r.driverId === 'drv_zero_1')?.paymentBucket, 'no_movement');
  assert.equal(grid.find((r) => r.driverId === 'drv_neg_1')?.isNegative, true);
  assert.equal(grid.find((r) => r.driverId === 'drv_neg_1')?.paymentBucket, 'pending');
  console.log('PASS [4/4] Frota360 payment buckets (pending, no_movement, negative flags)');
  console.log('\nALL TVDE FROTA360 PAYMENTS TESTS PASSED (4/4)');
}

runTests();
