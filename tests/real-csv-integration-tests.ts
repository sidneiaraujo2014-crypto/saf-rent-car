import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ANALYZED_REAL_CSV_SOURCES,
  analyzeRealIntegrationFiles,
  detectRealPortalCsvFormat,
  parseCsvText,
} from '../src/lib/realIntegrationParser.ts';
import {
  normalizeOccurredAt,
  prepareDeduplicatedConnectorImport,
} from '../src/lib/fleetConnectorsEngine.ts';
import type { Client, FleetCardAssignment, Vehicle } from '../src/types/erp.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    throw err;
  }
}

console.log('=== SAF Rent a Car ERP 10.0 — Real CSV Integration Tests (Uber + Bolt + PRIO Electric) ===\n');

const loadedInputs = ANALYZED_REAL_CSV_SOURCES.map((s) => ({
  fileName: s.fileName,
  platformHint: s.platform,
  csvText: fs.readFileSync(`public${s.publicUrl}`, 'utf8'),
}));

runTest('Deteção automática dos 3 formatos reais (Uber, Bolt, PRIO Elétrico) com BOM removido', () => {
  for (const src of ANALYZED_REAL_CSV_SOURCES) {
    const text = fs.readFileSync(`public${src.publicUrl}`, 'utf8');
    const parsed = parseCsvText(text);
    assert.equal(detectRealPortalCsvFormat(parsed.headers), src.platform);
  }
});

runTest('Conversão de datas US 12h AM/PM do PRIO Elétrico para ISO 24h', () => {
  const pm = normalizeOccurredAt('12/13/2026 8:05:29 PM');
  assert.equal(pm.recordDate, '2026-12-13');
  assert.equal(pm.occurredAt, '2026-12-13T20:05');

  const am = normalizeOccurredAt('12/12/2026 2:14:23 AM');
  assert.equal(am.recordDate, '2026-12-12');
  assert.equal(am.occurredAt, '2026-12-12T02:14');

  const midnight = normalizeOccurredAt('12/10/2026 12:12:42 AM');
  assert.equal(midnight.recordDate, '2026-12-10');
  assert.equal(midnight.occurredAt, '2026-12-10T00:12');

  const noon = normalizeOccurredAt('12/11/2026 12:10:46 PM');
  assert.equal(noon.recordDate, '2026-12-11');
  assert.equal(noon.occurredAt, '2026-12-11T12:10');
});

const analysis = analyzeRealIntegrationFiles(loadedInputs);

runTest('Filtragem das 2 linhas de transferência bancária Uber e fecho ao cêntimo', () => {
  assert.equal(analysis.companyTransferRows.length, 2);
  const sidneiTr = analysis.companyTransferRows.find((t) => t.companyLabel.includes('SIDNEI'));
  const chrisTr = analysis.companyTransferRows.find((t) => t.companyLabel.includes('CHRISTIANNY'));
  assert.equal(sidneiTr?.amount, -6979.85);
  assert.equal(chrisTr?.amount, -754.65);

  const sidneiUberSum =
    Math.round(
      analysis.drivers
        .filter((d) => d.companyKey === 'sidnei')
        .reduce((s, d) => s + d.uberNet, 0) * 100
    ) / 100;
  const chrisUberSum =
    Math.round(
      analysis.drivers
        .filter((d) => d.companyKey === 'christianny')
        .reduce((s, d) => s + d.uberNet, 0) * 100
    ) / 100;

  assert.equal(sidneiUberSum, 6979.85);
  assert.equal(chrisUberSum, 754.65);
  assert.equal(analysis.totals.uberPayoutTotal, 7734.5);
});

runTest('Extração e cruzamento dos 24 motoristas Uber + Bolt com e-mail, telemóvel e alerta nominal', () => {
  assert.equal(analysis.totals.uberDriversCount, 23);
  assert.equal(analysis.totals.boltDriversCount, 19);
  assert.equal(analysis.totals.mergedDriversCount, 24);
  assert.equal(analysis.totals.boltNetTotal, 3498.35);

  const adilson = analysis.drivers.find((d) => d.fullName.includes('Adilson'));
  assert.ok(adilson?.uberCode && adilson?.boltCode);
  assert.equal(adilson?.email, 'adilsondesilvatvde1@gmail.com');
  assert.equal(adilson?.phone, '+351925014556');

  const francisco = analysis.drivers.find((d) => d.fullName.includes('Francisco'));
  assert.equal(francisco?.companyKey, 'christianny');
  assert.ok(francisco?.uberCode && francisco?.boltCode);

  assert.equal(analysis.possibleMergeHints.length, 1);
  assert.equal(analysis.possibleMergeHints[0].driverAName, 'Antonio Filho');
  assert.equal(analysis.possibleMergeHints[0].driverBName, 'António Lima');
});

runTest('Extração da viatura BR-84-NL e dos 9 cartões PRIO Elétrico (8 sem matrícula)', () => {
  assert.equal(analysis.vehicles.length, 1);
  assert.equal(analysis.vehicles[0].plate, 'BR-84-NL');
  assert.equal(analysis.vehicles[0].fuelType, 'electric');
  assert.equal(analysis.vehicles[0].cardCode, 'PTPRIO6087131804790004');
  assert.equal(analysis.cards.length, 9);
  assert.equal(analysis.totals.cardsWithoutPlateCount, 8);
  assert.equal(analysis.totals.prioSessionsCount, 31);
  assert.equal(analysis.totals.prioTotalWithVat, 484.61);
});

runTest('Importação e reimportação dos 73 registos (Uber + Bolt + PRIO) sem duplicados e com atribuição', () => {
  const registeredDrivers: Client[] = analysis.drivers.map((d, idx) => ({
    id: `drv_${idx}`,
    type: 'driver',
    name: d.fullName,
    email: d.email,
    phone: d.phone,
    status: 'active',
    tvdeProfile: {
      uberCode: d.uberCode,
      boltCode: d.boltCode,
    },
    ownerId: 'uid_admin',
  }));

  const registeredVehicles: Vehicle[] = [
    {
      id: 'veh_br84nl',
      plate: 'BR-84-NL',
      brand: 'Elétrico',
      model: 'SAF-30',
      year: 2024,
      fuelType: 'electric',
      status: 'tvde',
      currentKm: 0,
      dailyRate: 0,
      ownerId: 'uid_admin',
    },
  ];

  const registeredCards: FleetCardAssignment[] = analysis.cards.map((c, idx) => ({
    id: `card_${idx}`,
    provider: 'prio_electric',
    cardOrIdentifier: c.cardCode,
    label: c.mobileCardLabel,
    vehicleId: c.vehiclePlate === 'BR-84-NL' ? 'veh_br84nl' : undefined,
    vehiclePlate: c.vehiclePlate,
    startDateTime: '2026-12-01T00:00',
    active: true,
    ownerId: 'uid_admin',
  }));

  // Uber 1st + 2nd import
  const uber1 = prepareDeduplicatedConnectorImport({
    platform: 'uber',
    sourceType: 'csv',
    actorName: 'Admin',
    ownerId: 'uid_admin',
    rows: analysis.recordsByPlatform.uber,
    existingRecords: [],
    vehicles: registeredVehicles,
    drivers: registeredDrivers,
    driverAssignments: [],
    cardAssignments: registeredCards,
    contracts: [],
  });
  assert.equal(uber1.newRecords.length, 23);
  assert.equal(uber1.unattributedCount, 0);

  const uber2 = prepareDeduplicatedConnectorImport({
    platform: 'uber',
    sourceType: 'csv',
    actorName: 'Admin',
    ownerId: 'uid_admin',
    rows: analysis.recordsByPlatform.uber,
    existingRecords: uber1.newRecords,
    vehicles: registeredVehicles,
    drivers: registeredDrivers,
    driverAssignments: [],
    cardAssignments: registeredCards,
    contracts: [],
  });
  assert.equal(uber2.newRecords.length, 0);
  assert.equal(uber2.duplicateCount, 23);

  // Bolt 1st + 2nd import
  const bolt1 = prepareDeduplicatedConnectorImport({
    platform: 'bolt',
    sourceType: 'csv',
    actorName: 'Admin',
    ownerId: 'uid_admin',
    rows: analysis.recordsByPlatform.bolt,
    existingRecords: [],
    vehicles: registeredVehicles,
    drivers: registeredDrivers,
    driverAssignments: [],
    cardAssignments: registeredCards,
    contracts: [],
  });
  assert.equal(bolt1.newRecords.length, 19);
  assert.equal(bolt1.unattributedCount, 0);

  // PRIO Electric 1st + 2nd import
  const prio1 = prepareDeduplicatedConnectorImport({
    platform: 'prio_electric',
    sourceType: 'csv',
    actorName: 'Admin',
    ownerId: 'uid_admin',
    rows: analysis.recordsByPlatform.prio_electric,
    existingRecords: [],
    vehicles: registeredVehicles,
    drivers: registeredDrivers,
    driverAssignments: [],
    cardAssignments: registeredCards,
    contracts: [],
  });
  assert.equal(prio1.newRecords.length, 31);
  assert.equal(prio1.newRecords.filter((r) => r.matchedVehicleId === 'veh_br84nl').length, 4);

  const prio2 = prepareDeduplicatedConnectorImport({
    platform: 'prio_electric',
    sourceType: 'csv',
    actorName: 'Admin',
    ownerId: 'uid_admin',
    rows: analysis.recordsByPlatform.prio_electric,
    existingRecords: prio1.newRecords,
    vehicles: registeredVehicles,
    drivers: registeredDrivers,
    driverAssignments: [],
    cardAssignments: registeredCards,
    contracts: [],
  });
  assert.equal(prio2.newRecords.length, 0);
  assert.equal(prio2.duplicateCount, 31);
});

console.log('\nALL REAL CSV INTEGRATION TESTS PASSED!');
