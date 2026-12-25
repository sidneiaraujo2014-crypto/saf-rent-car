import type {
  Vehicle,
  VehicleFieldProvenanceEntry,
  VehicleFieldSource,
  VehicleFuelType,
} from '../types/erp.ts';

export type DatePrecision = 'day' | 'month' | 'year';

export interface ParsedPrecisionDate {
  value: string; // 'YYYY-MM-DD' | 'YYYY-MM' | 'YYYY'
  precision: DatePrecision;
}

export interface ExtractedVehicleDocumentData {
  plate?: string;
  brand?: string;
  model?: string;
  version?: string;
  fuelType?: VehicleFuelType;
  engineDisplacement?: string;
  powerHp?: number;
  color?: string;
  vin?: string;
  year?: number; // Ano de fabrico (separado da 1.ª matrícula e da matrícula PT)
  firstRegistrationDate?: string;
  firstRegistrationPrecision?: DatePrecision;
  portugalRegistrationDate?: string;
  portugalRegistrationPrecision?: DatePrecision;
  // Explicitly ignored even if present in OCR/text — NEVER allowed to overwrite vehicle fields:
  currentKm?: never;
  purchasePrice?: never;
}

export type VehicleImportFieldKey =
  | 'plate'
  | 'brand'
  | 'model'
  | 'version'
  | 'fuelType'
  | 'engineDisplacement'
  | 'powerHp'
  | 'color'
  | 'vin'
  | 'year'
  | 'firstRegistrationDate'
  | 'portugalRegistrationDate';

export interface VehicleImportFieldDiff {
  field: VehicleImportFieldKey;
  label: string;
  currentValue: string;
  proposedValue: string;
  precisionNote?: string;
  status: 'new' | 'changed' | 'unchanged';
  selectedByDefault: boolean;
}

export interface VehicleImportEvaluationResult {
  blocked: boolean;
  blockReason?: string;
  openPlateNormalized: string;
  documentPlateNormalized: string;
  source: VehicleFieldSource;
  documentRef?: string;
  diffs: VehicleImportFieldDiff[];
  extractedClean: ExtractedVehicleDocumentData;
  protectedFieldsNotice: string;
}

export const CHECKVIATURA_URL = 'https://checkviatura.pt/';

const PROTECTED_VEHICLE_FIELDS = new Set(['currentKm', 'purchasePrice', 'purchaseTotalAmount', 'purchasePaidAmount']);

const PT_MONTHS: Record<string, string> = {
  jan: '01',
  janeiro: '01',
  fev: '02',
  fevereiro: '02',
  mar: '03',
  marco: '03',
  março: '03',
  abr: '04',
  abril: '04',
  mai: '05',
  maio: '05',
  jun: '06',
  junho: '06',
  jul: '07',
  julho: '07',
  ago: '08',
  agosto: '08',
  set: '09',
  setembro: '09',
  out: '10',
  outubro: '10',
  nov: '11',
  novembro: '11',
  dez: '12',
  dezembro: '12',
};

export function normalizePlateKey(plate?: string): string {
  return (plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatPortuguesePlate(raw?: string): string {
  const k = normalizePlateKey(raw);
  if (k.length === 6) {
    return `${k.slice(0, 2)}-${k.slice(2, 4)}-${k.slice(4, 6)}`;
  }
  return (raw || '').trim().toUpperCase();
}

/**
 * Parses a registration date preserving its exact precision:
 * - Full date `15/03/2021` or `2021-03-15` -> `{ value: '2021-03-15', precision: 'day' }`
 * - Month + Year `03/2021`, `2021-03`, `Março 2021` -> `{ value: '2021-03', precision: 'month' }` (leaves day blank!)
 * - Year only `2021` -> `{ value: '2021', precision: 'year' }`
 */
export function parseRegistrationDateWithPrecision(raw?: string | null): ParsedPrecisionDate | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD
  const isoDay = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoDay) {
    const [, y, m, d] = isoDay;
    return { value: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, precision: 'day' };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const ptDay = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (ptDay) {
    const [, d, m, y] = ptDay;
    return { value: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, precision: 'day' };
  }

  // YYYY-MM
  const isoMonth = s.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (isoMonth) {
    const [, y, m] = isoMonth;
    const mn = Number(m);
    if (mn >= 1 && mn <= 12) {
      return { value: `${y}-${m.padStart(2, '0')}`, precision: 'month' };
    }
  }

  // MM/YYYY or MM-YYYY
  const ptMonth = s.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (ptMonth) {
    const [, m, y] = ptMonth;
    const mn = Number(m);
    if (mn >= 1 && mn <= 12) {
      return { value: `${y}-${m.padStart(2, '0')}`, precision: 'month' };
    }
  }

  // Month name + Year (e.g., "Março 2021", "mar/2021")
  const namedMonth = s.toLowerCase().match(/([a-zç]+)\s*(?:de\s+|\/|-|\s)\s*(\d{4})/i);
  if (namedMonth) {
    const mCode = PT_MONTHS[namedMonth[1].toLowerCase()];
    if (mCode) {
      return { value: `${namedMonth[2]}-${mCode}`, precision: 'month' };
    }
  }

  // Year only YYYY
  const yearOnly = s.match(/^((?:19|20)\d{2})$/);
  if (yearOnly) {
    return { value: yearOnly[1], precision: 'year' };
  }

  return null;
}

export function normalizeFuelFromDocument(raw?: string): VehicleFuelType | undefined {
  if (!raw) return undefined;
  const f = raw.toLowerCase();
  if (f.includes('plug-in') || f.includes('plugin') || f.includes('phev')) return 'plugin_hybrid';
  if (f.includes('híbrid') || f.includes('hibrid') || f.includes('hybrid')) return 'hybrid';
  if (f.includes('elétric') || f.includes('eletric') || f.includes('electric') || f.includes('bev')) return 'electric';
  if (f.includes('gasóleo') || f.includes('gasoleo') || f.includes('diesel')) return 'diesel';
  if (f.includes('gasolina') || f.includes('petrol') || f.includes('benzin')) return 'petrol';
  if (f.includes('gpl') || f.includes('lpg')) return 'lpg';
  return undefined;
}

/**
 * Extracts vehicle technical fields from embedded PDF text (CheckViatura report or Portuguese DUA)
 * BEFORE resorting to OCR. Never populates `currentKm` or `purchasePrice`.
 */
export function parseVehicleDocumentText(rawText: string): ExtractedVehicleDocumentData {
  const text = (rawText || '').replace(/\r/g, '\n');
  const findLine = (patterns: RegExp[]): string | undefined => {
    for (const re of patterns) {
      const m = text.match(re);
      if (m && m[1] && m[1].trim()) return m[1].trim();
    }
    return undefined;
  };

  const plateRaw = findLine([
    /(?:matr[ií]cula|plate)\s*[:\-]\s*([A-Z0-9]{2}[-\s]?[A-Z0-9]{2}[-\s]?[A-Z0-9]{2})/i,
    /\b([A-Z]{2}-[0-9]{2}-[A-Z]{2}|[0-9]{2}-[A-Z]{2}-[0-9]{2}|[0-9]{2}-[0-9]{2}-[A-Z]{2}|[A-Z]{2}-[0-9]{2}-[0-9]{2})\b/i,
  ]);

  const vinRaw = findLine([
    /(?:vin|chassis|quadro|n[ºo°]\s*quadro|e\.\s*n[ºo°]\s*identifica[çc][ãa]o)\s*[:\-]\s*([A-HJ-NPR-Z0-9]{17})/i,
    /\b([A-HJ-NPR-Z0-9]{17})\b/,
  ]);

  const brand = findLine([
    /(?:marca|d\.1\s*marca)\s*[:\-]\s*([^\n,;]{2,40})/i,
  ]);

  const model = findLine([
    /(?:modelo|d\.3\s*denomina[çc][ãa]o\s*comercial)\s*[:\-]\s*([^\n,;]{1,50})/i,
  ]);

  const version = findLine([
    /(?:vers[ãa]o|variante|d\.2\s*tipo)\s*[:\-]\s*([^\n]{2,70})/i,
  ]);

  const fuelRaw = findLine([
    /(?:combust[ií]vel|p\.3\s*tipo\s*de\s*combust[ií]vel|energia)\s*[:\-]\s*([^\n,;]{3,40})/i,
  ]);

  const ccRaw = findLine([
    /(?:cilindrada|p\.1\s*cilindrada)\s*[:\-]\s*([0-9.\s]{3,6}\s*(?:cc|cm3|cm³)?)/i,
  ]);

  const powerRaw = findLine([
    /(?:pot[êe]ncia|p\.2\s*pot[êe]ncia)\s*[:\-]\s*([0-9.,]+\s*(?:cv|hp|kw)?)/i,
  ]);

  const color = findLine([
    /(?:cor|r\.\s*cor)\s*[:\-]\s*([^\n,;]{3,35})/i,
  ]);

  const yearRaw = findLine([
    /(?:ano\s*de\s*fabrico|ano\s*fabrico|ano\s*modelo)\s*[:\-]\s*((?:19|20)\d{2})/i,
  ]);

  const firstRegRaw = findLine([
    /(?:1\.?[ªa]?\s*matr[ií]cula|data\s*da\s*1\.?[ªa]?\s*matr[ií]cula|b\.\s*data\s*da\s*primeira\s*matr[ií]cula|primeira\s*matr[ií]cula)\s*[:\-]\s*([0-9a-zçA-Z/\-. ]{4,24})/i,
  ]);

  const ptRegRaw = findLine([
    /(?:matr[ií]cula\s*(?:em\s*)?portugal|data\s*matr[ií]cula\s*pt|i\.\s*data\s*da\s*matr[ií]cula)\s*[:\-]\s*([0-9a-zçA-Z/\-. ]{4,24})/i,
  ]);

  let powerHp: number | undefined;
  if (powerRaw) {
    const num = Number(powerRaw.replace(/[^0-9.,]/g, '').replace(',', '.'));
    if (Number.isFinite(num) && num > 0) {
      powerHp = powerRaw.toLowerCase().includes('kw') ? Math.round(num * 1.35962) : Math.round(num);
    }
  }

  let engineDisplacement: string | undefined;
  if (ccRaw) {
    const digits = ccRaw.replace(/[^0-9]/g, '');
    if (digits) engineDisplacement = `${digits} cc`;
  }

  const firstRegParsed = parseRegistrationDateWithPrecision(firstRegRaw);
  const ptRegParsed = parseRegistrationDateWithPrecision(ptRegRaw);
  const yearNum = yearRaw ? Number(yearRaw) : undefined;

  return {
    plate: plateRaw ? formatPortuguesePlate(plateRaw) : undefined,
    brand,
    model,
    version,
    fuelType: normalizeFuelFromDocument(fuelRaw),
    engineDisplacement,
    powerHp,
    color,
    vin: vinRaw ? vinRaw.toUpperCase() : undefined,
    year: yearNum && yearNum >= 1950 && yearNum <= 2035 ? yearNum : undefined,
    firstRegistrationDate: firstRegParsed?.value,
    firstRegistrationPrecision: firstRegParsed?.precision,
    portugalRegistrationDate: ptRegParsed?.value,
    portugalRegistrationPrecision: ptRegParsed?.precision,
  };
}

const FIELD_LABELS: Record<VehicleImportFieldKey, string> = {
  plate: 'Matrícula',
  brand: 'Marca',
  model: 'Modelo',
  version: 'Versão',
  fuelType: 'Combustível',
  engineDisplacement: 'Cilindrada',
  powerHp: 'Potência (cv)',
  color: 'Cor',
  vin: 'VIN / Chassis',
  year: 'Ano de fabrico',
  firstRegistrationDate: 'Data da 1.ª matrícula',
  portugalRegistrationDate: 'Data de matrícula em Portugal',
};

const PRECISION_LABELS: Record<DatePrecision, string> = {
  day: 'Dia completo (exato)',
  month: 'Apenas mês e ano (dia em branco — DUA pode completar)',
  year: 'Apenas ano',
};

/**
 * Evaluates a CheckViatura / DUA document extraction against the currently open vehicle form:
 * 1. BLOCKS applying data if the open vehicle already has a plate AND the document plate differs!
 * 2. Generates a field-by-field diff table (existing vs proposed) with selective checkboxes.
 * 3. NEVER touches `currentKm` or `purchasePrice`.
 */
export function evaluateVehicleDocumentImport(params: {
  openVehicle: Partial<Vehicle>;
  extracted: Record<string, unknown>;
  source: VehicleFieldSource;
  documentRef?: string;
}): VehicleImportEvaluationResult {
  const { openVehicle, source, documentRef } = params;

  // Strip protected fields defensively
  const raw = { ...params.extracted };
  for (const key of PROTECTED_VEHICLE_FIELDS) {
    delete raw[key];
  }

  const firstParsed =
    typeof raw.firstRegistrationDate === 'string'
      ? parseRegistrationDateWithPrecision(raw.firstRegistrationDate)
      : null;
  const ptParsed =
    typeof raw.portugalRegistrationDate === 'string'
      ? parseRegistrationDateWithPrecision(raw.portugalRegistrationDate)
      : null;

  const extractedClean: ExtractedVehicleDocumentData = {
    plate: typeof raw.plate === 'string' && raw.plate.trim() ? formatPortuguesePlate(raw.plate) : undefined,
    brand: typeof raw.brand === 'string' && raw.brand.trim() ? raw.brand.trim() : undefined,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined,
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : undefined,
    fuelType:
      typeof raw.fuelType === 'string'
        ? (['diesel', 'petrol', 'lpg', 'hybrid', 'plugin_hybrid', 'electric', 'other'].includes(raw.fuelType)
            ? (raw.fuelType as VehicleFuelType)
            : normalizeFuelFromDocument(raw.fuelType))
        : undefined,
    engineDisplacement:
      typeof raw.engineDisplacement === 'string' && raw.engineDisplacement.trim()
        ? raw.engineDisplacement.trim()
        : undefined,
    powerHp:
      typeof raw.powerHp === 'number' && Number.isFinite(raw.powerHp) && raw.powerHp > 0
        ? Math.round(raw.powerHp)
        : undefined,
    color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : undefined,
    vin:
      typeof raw.vin === 'string' && raw.vin.trim()
        ? raw.vin.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
        : undefined,
    year:
      typeof raw.year === 'number' && raw.year >= 1950 && raw.year <= 2035
        ? Math.round(raw.year)
        : undefined,
    firstRegistrationDate: firstParsed?.value,
    firstRegistrationPrecision:
      (raw.firstRegistrationPrecision as DatePrecision | undefined) || firstParsed?.precision,
    portugalRegistrationDate: ptParsed?.value,
    portugalRegistrationPrecision:
      (raw.portugalRegistrationPrecision as DatePrecision | undefined) || ptParsed?.precision,
  };

  const openPlateNormalized = normalizePlateKey(openVehicle.plate);
  const documentPlateNormalized = normalizePlateKey(extractedClean.plate);

  const plateMismatch =
    Boolean(openPlateNormalized) &&
    Boolean(documentPlateNormalized) &&
    openPlateNormalized !== documentPlateNormalized;

  const fieldsOrder: VehicleImportFieldKey[] = [
    'plate',
    'brand',
    'model',
    'version',
    'fuelType',
    'engineDisplacement',
    'powerHp',
    'color',
    'vin',
    'year',
    'firstRegistrationDate',
    'portugalRegistrationDate',
  ];

  const diffs: VehicleImportFieldDiff[] = [];

  for (const field of fieldsOrder) {
    const proposedRaw = extractedClean[field];
    if (proposedRaw === undefined || proposedRaw === null || proposedRaw === '') continue;

    const currentRaw = openVehicle[field];
    const currentStr =
      currentRaw === undefined || currentRaw === null || currentRaw === 0 ? '' : String(currentRaw).trim();
    const proposedStr = String(proposedRaw).trim();

    const same =
      field === 'plate' || field === 'vin'
        ? normalizePlateKey(currentStr) === normalizePlateKey(proposedStr)
        : currentStr.toLowerCase() === proposedStr.toLowerCase();

    const status: VehicleImportFieldDiff['status'] = !currentStr
      ? 'new'
      : same
        ? 'unchanged'
        : 'changed';

    // Do not downgrade an exact day-precision registration date with a month/year-only value by default
    let precisionNote: string | undefined;
    let downgradeRisk = false;
    if (field === 'firstRegistrationDate' && extractedClean.firstRegistrationPrecision) {
      precisionNote = PRECISION_LABELS[extractedClean.firstRegistrationPrecision];
      if (
        openVehicle.firstRegistrationPrecision === 'day' &&
        extractedClean.firstRegistrationPrecision !== 'day'
      ) {
        downgradeRisk = true;
      }
    }
    if (field === 'portugalRegistrationDate' && extractedClean.portugalRegistrationPrecision) {
      precisionNote = PRECISION_LABELS[extractedClean.portugalRegistrationPrecision];
      if (
        openVehicle.portugalRegistrationPrecision === 'day' &&
        extractedClean.portugalRegistrationPrecision !== 'day'
      ) {
        downgradeRisk = true;
      }
    }

    diffs.push({
      field,
      label: FIELD_LABELS[field],
      currentValue: currentStr,
      proposedValue: proposedStr,
      precisionNote,
      status,
      // Select empty/new fields automatically; leave changed fields opt-in unless precision upgrade (month -> day via DUA)
      selectedByDefault:
        !plateMismatch &&
        (status === 'new' ||
          (!downgradeRisk &&
            status === 'changed' &&
            ((field === 'firstRegistrationDate' &&
              extractedClean.firstRegistrationPrecision === 'day' &&
              openVehicle.firstRegistrationPrecision !== 'day') ||
              (field === 'portugalRegistrationDate' &&
                extractedClean.portugalRegistrationPrecision === 'day' &&
                openVehicle.portugalRegistrationPrecision !== 'day')))),
    });
  }

  return {
    blocked: plateMismatch,
    blockReason: plateMismatch
      ? `Matrícula divergente: o documento pertence a ${extractedClean.plate}, mas a ficha aberta é ${openVehicle.plate}. Selecione a ficha da viatura correta antes de aplicar os dados.`
      : undefined,
    openPlateNormalized,
    documentPlateNormalized,
    source,
    documentRef,
    diffs,
    extractedClean,
    protectedFieldsNotice:
      'Quilometragem atual (currentKm) e valor de compra (purchasePrice) estão protegidos e nunca são sobrescritos por CheckViatura ou DUA.',
  };
}

/**
 * Applies ONLY user-selected fields from an unblocked evaluation result to the vehicle form,
 * recording per-field provenance (origin, timestamp, document reference) and strictly preserving
 * `currentKm` and `purchasePrice`.
 */
export function applySelectedVehicleImportFields<T extends Partial<Vehicle>>(params: {
  currentForm: T;
  evaluation: VehicleImportEvaluationResult;
  selectedFields: VehicleImportFieldKey[];
  appliedAt?: string;
}): T {
  const { currentForm, evaluation, selectedFields } = params;
  if (evaluation.blocked) {
    throw new Error(evaluation.blockReason || 'Aplicação bloqueada por divergência de matrícula.');
  }

  const timestamp = params.appliedAt || new Date().toISOString();
  const nextForm: Record<string, unknown> = { ...currentForm };
  const nextProvenance: Record<string, VehicleFieldProvenanceEntry> = {
    ...(currentForm.fieldProvenance || {}),
  };

  // Preserve protected fields explicitly
  const preservedKm = currentForm.currentKm;
  const preservedPurchasePrice = currentForm.purchasePrice;

  for (const field of selectedFields) {
    if (PROTECTED_VEHICLE_FIELDS.has(field)) continue;
    const val = evaluation.extractedClean[field];
    if (val === undefined || val === null || val === '') continue;

    nextForm[field] = val;
    if (field === 'firstRegistrationDate' && evaluation.extractedClean.firstRegistrationPrecision) {
      nextForm.firstRegistrationPrecision = evaluation.extractedClean.firstRegistrationPrecision;
    }
    if (field === 'portugalRegistrationDate' && evaluation.extractedClean.portugalRegistrationPrecision) {
      nextForm.portugalRegistrationPrecision = evaluation.extractedClean.portugalRegistrationPrecision;
    }

    nextProvenance[field] = {
      source: evaluation.source,
      updatedAt: timestamp,
      documentRef: evaluation.documentRef,
    };
  }

  nextForm.currentKm = preservedKm;
  nextForm.purchasePrice = preservedPurchasePrice;
  nextForm.fieldProvenance = nextProvenance;

  return nextForm as T;
}
