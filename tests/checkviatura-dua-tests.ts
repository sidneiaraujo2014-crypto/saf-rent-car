import assert from 'node:assert/strict';
import {
  applySelectedVehicleImportFields,
  evaluateVehicleDocumentImport,
  parseRegistrationDateWithPrecision,
  parseVehicleDocumentText,
} from '../src/lib/checkViaturaEngine.ts';
import type { Vehicle } from '../src/types/erp.ts';

function run() {
  console.log('Running CheckViatura & DUA Vehicle Import Acceptance Tests...');

  // =========================================================================
  // TEST 1: Partial CheckViatura report with month+year-only 1st registration date
  //         keeps day blank (YYYY-MM), then DUA upgrades to exact day (YYYY-MM-DD)
  // =========================================================================
  const parsedMonth = parseRegistrationDateWithPrecision('03/2021');
  assert.deepEqual(parsedMonth, { value: '2021-03', precision: 'month' });

  const parsedNamedMonth = parseRegistrationDateWithPrecision('Março 2021');
  assert.deepEqual(parsedNamedMonth, { value: '2021-03', precision: 'month' });

  const reportText = `
    CheckViatura — Relatório Técnico
    Matrícula: AA-45-BB
    Marca: Peugeot
    Modelo: 2008
    Versão: 1.5 BlueHDi Allure
    Combustível: Gasóleo
    Cilindrada: 1499 cc
    Potência: 110 cv
    Cor: Cinzento
    Ano de fabrico: 2021
    1.ª Matrícula: 03/2021
    Matrícula em Portugal: 05/2021
  `;

  const extractedFromReport = parseVehicleDocumentText(reportText);
  assert.equal(extractedFromReport.plate, 'AA-45-BB');
  assert.equal(extractedFromReport.brand, 'Peugeot');
  assert.equal(extractedFromReport.model, '2008');
  assert.equal(extractedFromReport.fuelType, 'diesel');
  assert.equal(extractedFromReport.firstRegistrationDate, '2021-03', 'Month+year only must leave day blank');
  assert.equal(extractedFromReport.firstRegistrationPrecision, 'month');
  assert.equal(extractedFromReport.portugalRegistrationDate, '2021-05');
  assert.equal(extractedFromReport.portugalRegistrationPrecision, 'month');

  const newVehicleForm: Partial<Vehicle> = {
    plate: 'AA-45-BB',
    currentKm: 58400,
    purchasePrice: 16500,
  };

  const evalPartial = evaluateVehicleDocumentImport({
    openVehicle: newVehicleForm,
    extracted: {
      ...extractedFromReport,
      // Attempt to smuggle protected fields in raw payload
      currentKm: 999999,
      purchasePrice: 1,
    },
    source: 'checkviatura_pdf',
    documentRef: 'checkviatura_AA45BB.pdf',
  });

  assert.equal(evalPartial.blocked, false);
  const appliedPartial = applySelectedVehicleImportFields({
    currentForm: newVehicleForm,
    evaluation: evalPartial,
    selectedFields: evalPartial.diffs.filter((d) => d.selectedByDefault).map((d) => d.field),
    appliedAt: '2026-06-15T10:00:00Z',
  });

  assert.equal(appliedPartial.brand, 'Peugeot');
  assert.equal(appliedPartial.firstRegistrationDate, '2021-03');
  assert.equal(appliedPartial.firstRegistrationPrecision, 'month');
  assert.equal(appliedPartial.currentKm, 58400, 'currentKm must NEVER be overwritten');
  assert.equal(appliedPartial.purchasePrice, 16500, 'purchasePrice must NEVER be overwritten');
  assert.equal(appliedPartial.fieldProvenance?.firstRegistrationDate?.source, 'checkviatura_pdf');

  // Now import official DUA with full exact day (15/03/2021) + VIN -> upgrades precision cleanly
  const duaText = `
    DOCUMENTO ÚNICO AUTOMÓVEL (DUA)
    Matrícula: AA-45-BB
    E. Nº Identificação: VF3UDYHZSMJ123456
    D.1 Marca: Peugeot
    D.3 Denominação Comercial: 2008
    B. Data da primeira matrícula: 15/03/2021
    I. Data da matrícula: 20/05/2021
  `;
  const extractedDua = parseVehicleDocumentText(duaText);
  assert.equal(extractedDua.vin, 'VF3UDYHZSMJ123456');
  assert.equal(extractedDua.firstRegistrationDate, '2021-03-15');
  assert.equal(extractedDua.firstRegistrationPrecision, 'day');

  const evalDua = evaluateVehicleDocumentImport({
    openVehicle: appliedPartial,
    extracted: extractedDua as Record<string, unknown>,
    source: 'dua_pdf',
    documentRef: 'DUA_AA45BB.pdf',
  });
  const firstRegDiff = evalDua.diffs.find((d) => d.field === 'firstRegistrationDate');
  assert.equal(firstRegDiff?.status, 'changed');
  assert.equal(firstRegDiff?.selectedByDefault, true, 'DUA exact day should be selected by default to upgrade month-only date');

  // =========================================================================
  // TEST 2: Mismatched license plate -> BLOCKS applying data
  // =========================================================================
  const evalMismatch = evaluateVehicleDocumentImport({
    openVehicle: { plate: 'ZZ-99-ZZ', brand: 'Toyota', currentKm: 12000, purchasePrice: 22000 },
    extracted: extractedDua as Record<string, unknown>,
    source: 'dua_pdf',
    documentRef: 'DUA_AA45BB.pdf',
  });
  assert.equal(evalMismatch.blocked, true, 'Plate mismatch MUST block applying document');
  assert.ok(evalMismatch.blockReason?.includes('AA-45-BB'));
  assert.throws(() => {
    applySelectedVehicleImportFields({
      currentForm: { plate: 'ZZ-99-ZZ', brand: 'Toyota', currentKm: 12000, purchasePrice: 22000 },
      evaluation: evalMismatch,
      selectedFields: ['brand', 'vin'],
    });
  }, /Matrícula divergente/);

  // =========================================================================
  // TEST 3: Existing vehicle with filled fields -> selective update + hard protection
  //         for currentKm & purchasePrice
  // =========================================================================
  const existingVehicle: Partial<Vehicle> = {
    plate: 'AA-45-BB',
    brand: 'Peugeot',
    model: '2008',
    color: 'Branco Pérola', // Existing color user wants to KEEP
    vin: '',
    currentKm: 81234,
    purchasePrice: 18900,
  };

  const evalExisting = evaluateVehicleDocumentImport({
    openVehicle: existingVehicle,
    extracted: {
      plate: 'AA-45-BB',
      brand: 'Peugeot',
      model: '2008',
      color: 'Cinzento',
      vin: 'VF3UDYHZSMJ123456',
      currentKm: 5000,
      purchasePrice: 9000,
    },
    source: 'checkviatura_pdf',
    documentRef: 'relatorio_2.pdf',
  });

  const colorDiff = evalExisting.diffs.find((d) => d.field === 'color');
  const vinDiff = evalExisting.diffs.find((d) => d.field === 'vin');
  assert.equal(colorDiff?.status, 'changed');
  assert.equal(colorDiff?.selectedByDefault, false, 'Changed existing fields must NOT overwrite by default');
  assert.equal(vinDiff?.status, 'new');
  assert.equal(vinDiff?.selectedByDefault, true, 'Empty fields can be selected by default');

  // User chooses to apply ONLY `vin` (leaving `color` untouched)
  const afterSelective = applySelectedVehicleImportFields({
    currentForm: existingVehicle,
    evaluation: evalExisting,
    selectedFields: ['vin'],
    appliedAt: '2026-06-15T12:00:00Z',
  });

  assert.equal(afterSelective.vin, 'VF3UDYHZSMJ123456');
  assert.equal(afterSelective.color, 'Branco Pérola', 'Unselected existing field must remain intact');
  assert.equal(afterSelective.currentKm, 81234, 'currentKm must remain 100% protected');
  assert.equal(afterSelective.purchasePrice, 18900, 'purchasePrice must remain 100% protected');
  assert.equal(afterSelective.fieldProvenance?.vin?.source, 'checkviatura_pdf');
  assert.equal(afterSelective.fieldProvenance?.vin?.documentRef, 'relatorio_2.pdf');

  console.log('✓ All CheckViatura & DUA Vehicle Import acceptance tests passed!');
}

run();
