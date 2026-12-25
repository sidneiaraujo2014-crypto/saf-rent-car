import assert from 'node:assert/strict';
import type { DriverWorkLog } from '../src/types/erp.ts';
import {
  buildDriverWorkLogsCsv,
  buildOfficialLicHtml,
  computeDailySummary,
  computeMonthlyCalendarMap,
  computeRolling24hMetrics,
  computeWeeklySummary,
  formatLiveHhMmSs,
  formatMinutesHhMm,
} from '../src/lib/driverTimeClockEngine.ts';

function makeLog(overrides: Partial<DriverWorkLog>): DriverWorkLog {
  return {
    id: overrides.id || 'dwl_test',
    driverId: 'drv_1',
    driverName: 'João Silva',
    driverNif: '250123456',
    cmtvdeNumber: 'CMTVDE-99881',
    vehicleId: 'veh_1',
    vehiclePlate: 'AA-12-BB',
    activity: 'driving',
    startAt: '2026-12-16T08:00:00.000Z',
    source: 'driver_app',
    ownerId: 'uid_driver_1',
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

// 1. 8h30 warning & 10h/24h limit reached
test('Rolling 24h detects ok, warning (>=8h30), and limit_reached (>=10h00)', () => {
  const now = Date.parse('2026-12-16T20:00:00.000Z');

  // 4h driving -> ok
  const okMetrics = computeRolling24hMetrics(
    [makeLog({ id: '1', startAt: '2026-12-16T08:00:00.000Z', endAt: '2026-12-16T12:00:00.000Z' })],
    now
  );
  assert.equal(okMetrics.drivingMin, 240);
  assert.equal(okMetrics.remainingDrivingMin, 360);
  assert.equal(okMetrics.compliance, 'ok');

  // 4h + 1h rest + 4h30 = 8h30 -> warning
  const warnMetrics = computeRolling24hMetrics(
    [
      makeLog({ id: '1', startAt: '2026-12-16T08:00:00.000Z', endAt: '2026-12-16T12:00:00.000Z' }),
      makeLog({ id: '2', activity: 'rest', startAt: '2026-12-16T12:00:00.000Z', endAt: '2026-12-16T13:00:00.000Z' }),
      makeLog({ id: '3', startAt: '2026-12-16T13:00:00.000Z', endAt: '2026-12-16T17:30:00.000Z' }),
    ],
    now
  );
  assert.equal(warnMetrics.drivingMin, 510);
  assert.equal(warnMetrics.compliance, 'warning');
  assert.equal(warnMetrics.needsBreakAlert, true); // 4h30 continuous

  // 10h05 total driving -> limit_reached
  const limitMetrics = computeRolling24hMetrics(
    [
      makeLog({ id: '1', startAt: '2026-12-16T06:00:00.000Z', endAt: '2026-12-16T11:00:00.000Z' }),
      makeLog({ id: '2', activity: 'rest', startAt: '2026-12-16T11:00:00.000Z', endAt: '2026-12-16T12:00:00.000Z' }),
      makeLog({ id: '3', startAt: '2026-12-16T12:00:00.000Z', endAt: '2026-12-16T17:05:00.000Z' }),
    ],
    now
  );
  assert.equal(limitMetrics.drivingMin, 605);
  assert.equal(limitMetrics.remainingDrivingMin, 0);
  assert.equal(limitMetrics.compliance, 'limit_reached');
});

// 2. Break reset after >= 30m rest
test('Continuous driving resets after 30+ min rest break', () => {
  const now = Date.parse('2026-12-16T15:00:00.000Z');
  const metrics = computeRolling24hMetrics(
    [
      makeLog({ id: '1', startAt: '2026-12-16T08:00:00.000Z', endAt: '2026-12-16T12:00:00.000Z' }),
      makeLog({ id: '2', activity: 'rest', startAt: '2026-12-16T12:00:00.000Z', endAt: '2026-12-16T12:45:00.000Z' }),
      makeLog({ id: '3', startAt: '2026-12-16T12:45:00.000Z', endAt: '2026-12-16T14:45:00.000Z' }),
    ],
    now
  );
  assert.equal(metrics.drivingMin, 360);
  assert.equal(metrics.continuousDrivingMin, 120);
  assert.equal(metrics.needsBreakAlert, false);
  assert.equal(metrics.compliance, 'ok');
});

// 3. Midnight-spanning shift slices accurately across two calendar days
test('Midnight-spanning shift slices accurately between Day 1 and Day 2', () => {
  const startLocal = new Date(2026, 11, 15, 22, 0, 0, 0).toISOString(); // 2026-12-15 22:00 local
  const endLocal = new Date(2026, 11, 16, 2, 30, 0, 0).toISOString(); // 2026-12-16 02:30 local
  const nowMs = new Date(2026, 11, 16, 10, 0, 0, 0).getTime();

  const logs = [makeLog({ id: 'night_1', startAt: startLocal, endAt: endLocal, startKm: 10000, endKm: 10180 })];
  const day1 = computeDailySummary(logs, '2026-12-15', nowMs);
  const day2 = computeDailySummary(logs, '2026-12-16', nowMs);

  assert.equal(day1.drivingMin, 120); // 22:00 -> 00:00
  assert.equal(day2.drivingMin, 150); // 00:00 -> 02:30
  assert.equal(day1.totalKm, 180);
  assert.deepEqual(day1.plates, ['AA-12-BB']);
});

// 4. Weekly summary & monthly calendar map
test('Weekly summary and monthly calendar map aggregate driving and work correctly', () => {
  const ref = new Date(2026, 11, 16, 18, 0, 0, 0); // Wed 2026-12-16
  const logs = [
    makeLog({
      id: 'w1',
      startAt: new Date(2026, 11, 14, 8, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 14, 16, 0, 0, 0).toISOString(),
    }),
    makeLog({
      id: 'w2',
      activity: 'other_work',
      startAt: new Date(2026, 11, 15, 9, 0, 0, 0).toISOString(),
      endAt: new Date(2026, 11, 15, 10, 30, 0, 0).toISOString(),
    }),
  ];
  const weekly = computeWeeklySummary(logs, ref.getTime());
  assert.equal(weekly.drivingMin, 480);
  assert.equal(weekly.otherWorkMin, 90);
  assert.equal(weekly.totalWorkMin, 570);
  assert.equal(weekly.exceededDriving56h, false);

  const cal = computeMonthlyCalendarMap(logs, 2026, 11, ref.getTime());
  assert.equal(cal['2026-12-14'].drivingMin, 480);
  assert.equal(cal['2026-12-14'].hasLogs, true);
  assert.equal(cal['2026-12-15'].otherWorkMin, 90);
});

// 5. Formatting, Official LIC HTML & CSV generation
test('Formats HHhMMm / HH:MM:SS and builds official LIC HTML and CSV', () => {
  assert.equal(formatMinutesHhMm(605), '10h05m');
  const startIso = '2026-12-16T08:00:00.000Z';
  assert.equal(formatLiveHhMmSs(startIso, Date.parse('2026-12-16T09:05:09.000Z')), '01:05:09');

  const logs = [makeLog({ id: 'lic_1', startAt: startIso, endAt: '2026-12-16T11:30:00.000Z', startKm: 50000, endKm: 50120 })];
  const nowMs = Date.parse('2026-12-16T12:00:00.000Z');
  const html = buildOfficialLicHtml({
    companyName: 'Sidnei Faria Unipessoal Lda.',
    companyTaxId: '518000000',
    driverName: 'João Silva',
    driverNif: '250123456',
    cmtvdeNumber: 'CMTVDE-99881',
    periodStart: '2026-12-10',
    periodEnd: '2026-12-16',
    logs,
    rolling24h: computeRolling24hMetrics(logs, nowMs),
    weekly: computeWeeklySummary(logs, nowMs),
    generatedAtIso: '2026-12-16T12:00:00.000Z',
  });
  assert.ok(html.includes('LIVRETE INDIVIDUAL DE CONTROLO'));
  assert.ok(html.includes('Portaria n.º 7/2022'));
  assert.ok(html.includes('Sidnei Faria Unipessoal Lda.'));
  assert.ok(html.includes('CMTVDE-99881'));
  assert.ok(html.includes('AA-12-BB'));

  const csv = buildDriverWorkLogsCsv(logs, nowMs);
  assert.ok(csv.includes('Codigo_LIC'));
  assert.ok(csv.includes('"CON"'));
  assert.ok(csv.includes('"AA-12-BB"'));
});

console.log(`\nALL ${passed} DRIVER TIME-CLOCK (LIVRETE TVDE) TESTS PASSED!`);
