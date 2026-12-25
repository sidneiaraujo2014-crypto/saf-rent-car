import type {
  FleetCardAssignment,
  IntegrationPlatform,
  IntegrationRecord,
} from '../types/erp.ts';
import { normalizeOccurredAt } from './fleetConnectorsEngine.ts';

export interface AnalyzedCsvSource {
  id: string;
  companyKey: 'sidnei' | 'christianny';
  companyName: string;
  platform: 'uber' | 'bolt' | 'prio_electric';
  label: string;
  publicUrl: string;
  fileName: string;
}

export const ANALYZED_REAL_CSV_SOURCES: AnalyzedCsvSource[] = [
  {
    id: 'src_sidnei_uber',
    companyKey: 'sidnei',
    companyName: 'Sidnei Faria Unipessoal Lda.',
    platform: 'uber',
    label: 'Uber Fleet — Sidnei Faria (07–14 Dez 2026)',
    publicUrl: '/assets/aistudio/20261207-20261214-payments_driver-SIDNEI_FARIA_UNIPESSOAL_LDA_1101ab9d.csv',
    fileName: '20261207-20261214-payments_driver-SIDNEI_FARIA_UNIPESSOAL_LDA.csv',
  },
  {
    id: 'src_sidnei_bolt',
    companyKey: 'sidnei',
    companyName: 'Sidnei Faria Unipessoal Lda.',
    platform: 'bolt',
    label: 'Bolt Frotas — Sidnei Faria (07–13 Dez 2026)',
    publicUrl: '/assets/aistudio/Ganhos_por_motorista-7_dez_2026-13_dez_2026-SIDNEI_FARIA__UNIPESSOAL_LDA_873dffd2.csv',
    fileName: 'Ganhos_por_motorista-7_dez_2026-13_dez_2026-SIDNEI_FARIA_UNIPESSOAL_LDA.csv',
  },
  {
    id: 'src_sidnei_prio',
    companyKey: 'sidnei',
    companyName: 'Sidnei Faria Unipessoal Lda.',
    platform: 'prio_electric',
    label: 'PRIO Elétrico — Sidnei Faria (07–13 Dez 2026)',
    publicUrl: '/assets/aistudio/PRIO_ELETRICO_SIDNEI_-_Transa__es_Detalhadas__30__7273b57e.csv',
    fileName: 'PRIO_ELETRICO_SIDNEI_-_Transacoes_Detalhadas.csv',
  },
  {
    id: 'src_chris_uber',
    companyKey: 'christianny',
    companyName: 'Christianny Carvalho Unipessoal Lda.',
    platform: 'uber',
    label: 'Uber Fleet — Christianny Carvalho (07–14 Dez 2026)',
    publicUrl: '/assets/aistudio/20261207-20261214-payments_driver-CHRISTIANNY_CARVALHO_LDA_f63483f2.csv',
    fileName: '20261207-20261214-payments_driver-CHRISTIANNY_CARVALHO_LDA.csv',
  },
  {
    id: 'src_chris_bolt',
    companyKey: 'christianny',
    companyName: 'Christianny Carvalho Unipessoal Lda.',
    platform: 'bolt',
    label: 'Bolt Frotas — Christianny Carvalho (07–13 Dez 2026)',
    publicUrl: '/assets/aistudio/Ganhos_por_motorista-7_dez_2026-13_dez_2026-CHRISTIANNY_CARVALHO_LDA_b8663355.csv',
    fileName: 'Ganhos_por_motorista-7_dez_2026-13_dez_2026-CHRISTIANNY_CARVALHO_LDA.csv',
  },
  {
    id: 'src_chris_prio',
    companyKey: 'christianny',
    companyName: 'Christianny Carvalho Unipessoal Lda.',
    platform: 'prio_electric',
    label: 'PRIO Elétrico — Christianny Carvalho (07–10 Dez 2026)',
    publicUrl: '/assets/aistudio/PRIO_ELETRICO_CHRIS_-_Transa__es_Detalhadas__31__b6e1893e.csv',
    fileName: 'PRIO_ELETRICO_CHRIS_-_Transacoes_Detalhadas.csv',
  },
];

export interface ExtractedDriverCandidate {
  key: string;
  fullName: string;
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  email?: string;
  phone?: string;
  uberCode?: string;
  boltCode?: string;
  boltIndividualId?: string;
  uberNet: number;
  boltNet: number;
  uberGross: number;
  boltGross: number;
  sources: Array<'uber' | 'bolt'>;
}

export interface ExtractedVehicleCandidate {
  plate: string;
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  fuelType: 'electric' | 'diesel' | 'petrol' | 'hybrid' | 'plugin_hybrid';
  fleetLabel?: string;
  cardCode?: string;
  sessionsCount: number;
  totalKwh: number;
  totalWithVat: number;
}

export interface ExtractedCardCandidate {
  provider: FleetCardAssignment['provider'];
  cardCode: string;
  mobileCardLabel: string;
  vehiclePlate?: string;
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  sessionsCount: number;
  totalKwh: number;
  totalWithVat: number;
  firstDate: string;
}

export interface CompanyTransferSummaryRow {
  uuid: string;
  companyLabel: string;
  amount: number;
  fileName?: string;
}

export interface PossibleDriverMergeHint {
  companyName: string;
  driverAName: string;
  driverBName: string;
  reason: string;
}

export interface RealIntegrationBundleAnalysis {
  drivers: ExtractedDriverCandidate[];
  vehicles: ExtractedVehicleCandidate[];
  cards: ExtractedCardCandidate[];
  companyTransferRows: CompanyTransferSummaryRow[];
  possibleMergeHints: PossibleDriverMergeHint[];
  recordsByPlatform: {
    uber: Array<Partial<IntegrationRecord>>;
    bolt: Array<Partial<IntegrationRecord>>;
    prio_electric: Array<Partial<IntegrationRecord>>;
  };
  totals: {
    uberDriversCount: number;
    boltDriversCount: number;
    mergedDriversCount: number;
    vehiclesCount: number;
    cardsCount: number;
    cardsWithoutPlateCount: number;
    uberPayoutTotal: number;
    boltNetTotal: number;
    prioSessionsCount: number;
    prioTotalKwh: number;
    prioTotalWithVat: number;
  };
}

const PT_MONTHS: Record<string, string> = {
  jan: '01',
  fev: '02',
  mar: '03',
  abr: '04',
  mai: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  set: '09',
  out: '10',
  nov: '11',
  dez: '12',
};

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export function normalizeHeaderKey(h: string): string {
  return h
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizePersonName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toProperPortugueseName(raw: string): string {
  const minor = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word, idx) => {
      const low = word.toLowerCase();
      if (idx > 0 && minor.has(low)) return low;
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(' ');
}

export function getFirstAndLastTokens(name: string): { first: string; last: string } {
  const tokens = normalizePersonName(name)
    .split(' ')
    .filter((t) => t.length > 0 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t));
  return {
    first: tokens[0] || '',
    last: tokens.length > 1 ? tokens[tokens.length - 1] : '',
  };
}

export function areNamesUnambiguousMatch(nameA: string, nameB: string): boolean {
  const na = normalizePersonName(nameA);
  const nb = normalizePersonName(nameB);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const minor = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
  const ta = na.split(' ').filter((t) => t.length >= 2 && !minor.has(t));
  const tb = nb.split(' ').filter((t) => t.length >= 2 && !minor.has(t));
  if (ta.length === 0 || tb.length === 0) return false;
  if (ta.join(' ') === tb.join(' ')) return true;
  // Never merge distinct short 2-token names (e.g. "Antonio Filho" vs "Antonio Lima de Oliveira Filho")
  if (ta.length >= 3 && tb.length >= 3 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) {
    const shorter = ta.length <= tb.length ? ta : tb;
    const longer = ta.length <= tb.length ? tb : ta;
    let j = 0;
    for (let i = 0; i < shorter.length; i++) {
      while (j < longer.length && longer[j] !== shorter[i]) j++;
      if (j === longer.length) return false;
      j++;
    }
    return true;
  }
  return false;
}

export function parseNumberStrict(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  let str = String(val).trim().replace(/[€$R\s]/g, '');
  if (!str) return undefined;
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  const num = Number(str);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * RFC-4180 compliant CSV parser (strips BOM, handles quoted commas & escaped quotes).
 */
export function parseCsvText(csvText: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const clean = csvText.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0].map((h) => h.replace(/^\uFEFF/, '').trim());
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const vals = matrix[r];
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (vals[idx] ?? '').trim();
    });
    rows.push(obj);
  }
  return { headers, rows };
}

export function extractPeriodAndCompanyFromFilename(fileName?: string): {
  periodStart?: string;
  periodEnd?: string;
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
} {
  const fn = fileName || '';
  const upper = fn.toUpperCase();
  let companyKey: 'sidnei' | 'christianny' | 'other' = 'other';
  let companyName = 'SAF Rent a Car';
  if (upper.includes('CHRISTIANNY') || upper.includes('CHRIS')) {
    companyKey = 'christianny';
    companyName = 'Christianny Carvalho Unipessoal Lda.';
  } else if (upper.includes('SIDNEI')) {
    companyKey = 'sidnei';
    companyName = 'Sidnei Faria Unipessoal Lda.';
  }

  // Pattern 1: Uber YYYYMMDD-YYYYMMDD
  // NOTE: Uber Fleet weekly statements span Mon 04:00 -> next Mon 04:00 (7 calendar days, e.g. 20261207-20261214).
  // Operational TVDE week aligns with Bolt & PRIO as Mon..Sun (2026-12-07..2026-12-13), so normalize 7-day end date to Sunday.
  const uberRange = fn.match(/(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})/);
  if (uberRange) {
    const startIso = `${uberRange[1]}-${uberRange[2]}-${uberRange[3]}`;
    let endIso = `${uberRange[4]}-${uberRange[5]}-${uberRange[6]}`;
    const startDt = new Date(`${startIso}T12:00:00Z`);
    const endDt = new Date(`${endIso}T12:00:00Z`);
    if (!Number.isNaN(startDt.getTime()) && !Number.isNaN(endDt.getTime())) {
      const diffDays = Math.round((endDt.getTime() - startDt.getTime()) / 86400000);
      if (diffDays === 7) {
        endDt.setUTCDate(endDt.getUTCDate() - 1);
        endIso = endDt.toISOString().slice(0, 10);
      }
    }
    return {
      periodStart: startIso,
      periodEnd: endIso,
      companyKey,
      companyName,
    };
  }

  // Pattern 2: Bolt "7 dez 2026-13 dez 2026" or "7_dez_2026-13_dez_2026" (spaces OR underscores)
  const boltRange = fn.match(/(\d{1,2})[\s_]+([a-zç]{3,9})[\s_]+(\d{4})[\s_-]+(\d{1,2})[\s_]+([a-zç]{3,9})[\s_]+(\d{4})/i);
  if (boltRange) {
    const m1 = PT_MONTHS[boltRange[2].toLowerCase().slice(0, 3)];
    const m2 = PT_MONTHS[boltRange[5].toLowerCase().slice(0, 3)];
    if (m1 && m2) {
      return {
        periodStart: `${boltRange[3]}-${m1}-${boltRange[1].padStart(2, '0')}`,
        periodEnd: `${boltRange[6]}-${m2}-${boltRange[4].padStart(2, '0')}`,
        companyKey,
        companyName,
      };
    }
  }

  return { companyKey, companyName };
}

export function detectRealPortalCsvFormat(headers: string[], fileName?: string): IntegrationPlatform | null {
  const normList = headers.map(normalizeHeaderKey);
  const normSet = new Set(normList);
  const joined = normList.join(' ');
  const fnUpper = (fileName || '').toUpperCase();

  // 1. Uber Fleet Hub
  if (
    normSet.has('uuid do motorista') &&
    (normSet.has('nome proprio do motorista') || normSet.has('pago a si'))
  ) {
    return 'uber';
  }
  // 2. Bolt Frotas
  if (
    normSet.has('identificador do motorista') &&
    (normSet.has('ganhos brutos total') || normSet.has('ganhos liquidos'))
  ) {
    return 'bolt';
  }
  // 3. PRIO Electric (detailed charging sessions)
  if (
    normSet.has('cardcode') &&
    (normSet.has('idchargingstation') || normSet.has('chargingtotalvalue') || normSet.has('energy'))
  ) {
    return 'prio_electric';
  }
  // 4. Via Verde Empresas (tolls & parks)
  if (
    fnUpper.includes('VIA VERDE') ||
    fnUpper.includes('VIAVERDE') ||
    fnUpper.includes('VV_') ||
    ((joined.includes('entrada') || joined.includes('portico') || joined.includes('barreira') || joined.includes('operador')) &&
      (joined.includes('saida') || joined.includes('matricula') || joined.includes('identificador') || joined.includes('obu')))
  ) {
    return 'via_verde';
  }
  // 5. Cartrack (GPS & telemetry)
  if (
    fnUpper.includes('CARTRACK') ||
    ((joined.includes('odometro') || joined.includes('odometer') || joined.includes('mileage')) &&
      (joined.includes('matricula') || joined.includes('registration') || joined.includes('plate') || joined.includes('latitude')))
  ) {
    return 'cartrack';
  }
  // 6. Galp Frota
  if (
    fnUpper.includes('GALP') &&
    (joined.includes('litro') || joined.includes('posto') || joined.includes('combust') || joined.includes('matricula') || joined.includes('cartao') || joined.includes('valor'))
  ) {
    return 'galp';
  }
  // 7. PRIO Frota (fuel cards)
  if (
    (fnUpper.includes('PRIO') && !fnUpper.includes('ELETRIC') && !fnUpper.includes('ELECTRIC') && !fnUpper.includes('EV')) ||
    ((joined.includes('litros') || joined.includes('liters') || joined.includes('combustivel') || joined.includes('posto')) &&
      (joined.includes('cartao') || joined.includes('card') || joined.includes('matricula') || joined.includes('placa')))
  ) {
    if (fnUpper.includes('GALP')) return 'galp';
    if (fnUpper.includes('ELETRIC') || fnUpper.includes('ELECTRIC') || joined.includes('kwh')) {
      return 'prio_electric';
    }
    return 'prio';
  }
  // 8. Filename fallbacks for Uber / Bolt / PRIO Electric
  if (fnUpper.includes('PAYMENTS_DRIVER') || (fnUpper.includes('UBER') && !fnUpper.includes('EATS'))) {
    return 'uber';
  }
  if (fnUpper.includes('UBER') && fnUpper.includes('EATS')) {
    return 'uber_eats';
  }
  if (fnUpper.includes('GANHOS_POR_MOTORISTA') || fnUpper.includes('BOLT')) {
    return 'bolt';
  }
  if (fnUpper.includes('PRIO') && (fnUpper.includes('ELETRIC') || fnUpper.includes('ELECTRIC'))) {
    return 'prio_electric';
  }
  if (fnUpper.includes('DRIVE360') || fnUpper.includes('BRIGHTMOTIVE')) {
    return 'drive360';
  }
  return null;
}

function findHeader(headers: string[], exactNorms: string[]): string | undefined {
  const normMap = new Map<string, string>();
  headers.forEach((h) => normMap.set(normalizeHeaderKey(h), h));
  for (const target of exactNorms) {
    const found = normMap.get(target);
    if (found) return found;
  }
  return undefined;
}

/**
 * Normalizes a parsed Uber Fleet Hub CSV (payments_driver-*.csv).
 * Joins Nome próprio + Apelido, separates company bank transfer summary rows, and extracts driver UUIDs.
 */
export function parseUberFleetRows(
  headers: string[],
  rows: Record<string, unknown>[],
  fileName?: string
): {
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  periodStart: string;
  periodEnd: string;
  drivers: Array<{
    fullName: string;
    uberCode: string;
    grossAmount: number;
    serviceFee: number;
    tips: number;
    incentives: number;
    adjustments: number;
    netAmount: number;
  }>;
  companyTransferRows: CompanyTransferSummaryRow[];
  records: Array<Partial<IntegrationRecord>>;
} {
  const meta = extractPeriodAndCompanyFromFilename(fileName);
  const today = new Date().toISOString().slice(0, 10);
  const periodStart = meta.periodStart || today;
  const periodEnd = meta.periodEnd || periodStart;

  const hUuid = findHeader(headers, ['uuid do motorista']);
  const hFirst = findHeader(headers, ['nome proprio do motorista']);
  const hLast = findHeader(headers, ['apelido do motorista']);
  const hPaid = findHeader(headers, ['pago a si']);
  const hEarnings = findHeader(headers, ['pago a si os seus rendimentos']);
  const hFare = findHeader(headers, ['pago a si os seus rendimentos tarifa']);
  const hFee = findHeader(headers, ['pago a si os seus rendimentos taxa de servico']);
  const hTips = findHeader(headers, ['pago a si os seus rendimentos gratificacao']);
  const hPromoAdv = findHeader(headers, ['pago a si os seus rendimentos promocao modo vantagem']);
  const hPromoFare = findHeader(headers, ['pago a si os seus rendimentos promocao tarifa']);
  const hPromoChal = findHeader(headers, ['pago a si os seus rendimentos promocao desafio']);
  const hTollReimb = findHeader(headers, ['pago a si saldo da viagem reembolsos portagem']);
  const hBankTransfer = findHeader(headers, [
    'pago a si saldo da viagem pagamentos transferido para uma conta bancaria',
  ]);

  const drivers: Array<{
    fullName: string;
    uberCode: string;
    grossAmount: number;
    serviceFee: number;
    tips: number;
    incentives: number;
    adjustments: number;
    netAmount: number;
  }> = [];
  const companyTransferRows: CompanyTransferSummaryRow[] = [];
  const records: Array<Partial<IntegrationRecord>> = [];

  for (const r of rows) {
    const uuid = String(hUuid ? r[hUuid] ?? '' : '').trim();
    const first = String(hFirst ? r[hFirst] ?? '' : '').trim();
    const last = String(hLast ? r[hLast] ?? '' : '').trim();
    const rawFullName = `${first} ${last}`.replace(/\s+/g, ' ').trim();
    const paid = parseNumberStrict(hPaid ? r[hPaid] : undefined) ?? 0;
    const earnings = parseNumberStrict(hEarnings ? r[hEarnings] : undefined);
    const bankTransfer = parseNumberStrict(hBankTransfer ? r[hBankTransfer] : undefined);

    const looksLikeCompanyTransfer =
      (bankTransfer !== undefined && bankTransfer !== 0 && earnings === undefined) ||
      /\b(UNIPESSOAL|LDA|LIMITADA|S\.A\.|SA)\b/i.test(rawFullName);

    if (looksLikeCompanyTransfer) {
      companyTransferRows.push({
        uuid,
        companyLabel: rawFullName || meta.companyName,
        amount: round2(bankTransfer ?? paid),
        fileName,
      });
      continue;
    }

    if (!rawFullName && !uuid) continue;

    const fullName = toProperPortugueseName(rawFullName);
    const fare = parseNumberStrict(hFare ? r[hFare] : undefined);
    const grossAmount = round2(fare ?? paid);
    const serviceFee = round2(Math.abs(parseNumberStrict(hFee ? r[hFee] : undefined) ?? 0));
    const tips = round2(parseNumberStrict(hTips ? r[hTips] : undefined) ?? 0);
    const incentives = round2(
      (parseNumberStrict(hPromoAdv ? r[hPromoAdv] : undefined) ?? 0) +
        (parseNumberStrict(hPromoFare ? r[hPromoFare] : undefined) ?? 0) +
        (parseNumberStrict(hPromoChal ? r[hPromoChal] : undefined) ?? 0)
    );
    const adjustments = round2(parseNumberStrict(hTollReimb ? r[hTollReimb] : undefined) ?? 0);
    const netAmount = round2(paid);

    drivers.push({
      fullName,
      uberCode: uuid,
      grossAmount,
      serviceFee,
      tips,
      incentives,
      adjustments,
      netAmount,
    });

    records.push({
      recordDate: periodEnd,
      periodStart,
      periodEnd,
      driverName: fullName,
      driverExternalCode: uuid || undefined,
      externalId: uuid ? `UBER-${periodStart}-${uuid.slice(0, 8)}` : undefined,
      grossAmount,
      feeOrCommission: serviceFee > 0 ? serviceFee : undefined,
      tips: tips > 0 ? tips : undefined,
      incentives: incentives > 0 ? incentives : undefined,
      adjustments: adjustments !== 0 ? adjustments : undefined,
      netAmount,
      companyAccountLabel: meta.companyName,
      sourceDocumentName: fileName,
      notes: `Uber Fleet ${periodStart} a ${periodEnd} (${meta.companyName})`,
    });
  }

  return {
    companyKey: meta.companyKey,
    companyName: meta.companyName,
    periodStart,
    periodEnd,
    drivers,
    companyTransferRows,
    records,
  };
}

/**
 * Normalizes a parsed Bolt Frotas CSV (Ganhos_por_motorista-*.csv).
 * Extracts driver email, phone, Bolt Driver UUID, Individual ID, and weekly earnings.
 */
export function parseBoltFleetRows(
  headers: string[],
  rows: Record<string, unknown>[],
  fileName?: string
): {
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  periodStart: string;
  periodEnd: string;
  drivers: Array<{
    fullName: string;
    email?: string;
    phone?: string;
    boltCode: string;
    boltIndividualId?: string;
    grossAmount: number;
    serviceFee: number;
    tips: number;
    incentives: number;
    tolls: number;
    netAmount: number;
  }>;
  records: Array<Partial<IntegrationRecord>>;
} {
  const meta = extractPeriodAndCompanyFromFilename(fileName);
  const today = new Date().toISOString().slice(0, 10);
  const periodStart = meta.periodStart || today;
  const periodEnd = meta.periodEnd || periodStart;

  const hDriver = findHeader(headers, ['motorista']);
  const hEmail = findHeader(headers, ['email']);
  const hPhone = findHeader(headers, ['telemovel', 'telefone']);
  const hGross = findHeader(headers, ['ganhos brutos total']);
  const hFees = findHeader(headers, ['total de taxas', 'comissoes']);
  const hTips = findHeader(headers, ['gorjetas dos passageiros']);
  const hCampaign = findHeader(headers, ['ganhos da campanha']);
  const hTolls = findHeader(headers, ['portagens']);
  const hNet = findHeader(headers, ['ganhos liquidos', 'pagamento previsto']);
  const hDriverId = findHeader(headers, ['identificador do motorista']);
  const hIndivId = findHeader(headers, ['identificador individual']);

  const drivers: Array<{
    fullName: string;
    email?: string;
    phone?: string;
    boltCode: string;
    boltIndividualId?: string;
    grossAmount: number;
    serviceFee: number;
    tips: number;
    incentives: number;
    tolls: number;
    netAmount: number;
  }> = [];
  const records: Array<Partial<IntegrationRecord>> = [];

  for (const r of rows) {
    const rawName = String(hDriver ? r[hDriver] ?? '' : '').trim();
    const boltCode = String(hDriverId ? r[hDriverId] ?? '' : '').trim();
    if (!rawName && !boltCode) continue;

    const fullName = toProperPortugueseName(rawName);
    const email = String(hEmail ? r[hEmail] ?? '' : '').trim() || undefined;
    const phone = String(hPhone ? r[hPhone] ?? '' : '').trim() || undefined;
    const boltIndividualId = String(hIndivId ? r[hIndivId] ?? '' : '').trim() || undefined;
    const grossAmount = round2(parseNumberStrict(hGross ? r[hGross] : undefined) ?? 0);
    const serviceFee = round2(Math.abs(parseNumberStrict(hFees ? r[hFees] : undefined) ?? 0));
    const tips = round2(parseNumberStrict(hTips ? r[hTips] : undefined) ?? 0);
    const incentives = round2(parseNumberStrict(hCampaign ? r[hCampaign] : undefined) ?? 0);
    const tolls = round2(parseNumberStrict(hTolls ? r[hTolls] : undefined) ?? 0);
    const netAmount = round2(parseNumberStrict(hNet ? r[hNet] : undefined) ?? grossAmount);

    drivers.push({
      fullName,
      email,
      phone,
      boltCode,
      boltIndividualId,
      grossAmount,
      serviceFee,
      tips,
      incentives,
      tolls,
      netAmount,
    });

    records.push({
      recordDate: periodEnd,
      periodStart,
      periodEnd,
      driverName: fullName,
      driverExternalCode: boltCode || undefined,
      externalId: boltCode ? `BOLT-${periodStart}-${boltCode.slice(0, 8)}` : undefined,
      grossAmount,
      feeOrCommission: serviceFee > 0 ? serviceFee : undefined,
      tips: tips > 0 ? tips : undefined,
      incentives: incentives > 0 ? incentives : undefined,
      adjustments: tolls > 0 ? tolls : undefined,
      netAmount,
      companyAccountLabel: meta.companyName,
      sourceDocumentName: fileName,
      notes: `Bolt Frotas ${periodStart} a ${periodEnd} (${meta.companyName})${email ? ` · ${email}` : ''}`,
    });
  }

  return {
    companyKey: meta.companyKey,
    companyName: meta.companyName,
    periodStart,
    periodEnd,
    drivers,
    records,
  };
}

/**
 * Normalizes a parsed PRIO Electric CSV (Transações Detalhadas).
 * Correctly converts US AM/PM StartDate, extracts license plate (MobileRegistration) and CardCode/MobileCard.
 */
export function parsePrioElectricRows(
  headers: string[],
  rows: Record<string, unknown>[],
  fileName?: string
): {
  companyKey: 'sidnei' | 'christianny' | 'other';
  companyName: string;
  vehicles: ExtractedVehicleCandidate[];
  cards: ExtractedCardCandidate[];
  records: Array<Partial<IntegrationRecord>>;
} {
  const meta = extractPeriodAndCompanyFromFilename(fileName);
  const hDate = findHeader(headers, ['startdate']);
  const hCardCode = findHeader(headers, ['cardcode']);
  const hMobileCard = findHeader(headers, ['mobilecard']);
  const hPlate = findHeader(headers, ['mobileregistration']);
  const hUsage = findHeader(headers, ['idusage']);
  const hStation = findHeader(headers, ['idchargingstation']);
  const hDuration = findHeader(headers, ['totalduration']);
  const hEnergy = findHeader(headers, ['energy']);
  const hNet = findHeader(headers, ['chargingtotalvalue']);
  const hTotalVat = findHeader(headers, ['totalvaluewithtaxes']);

  const vehicleMap = new Map<string, ExtractedVehicleCandidate>();
  const cardMap = new Map<string, ExtractedCardCandidate>();
  const records: Array<Partial<IntegrationRecord>> = [];

  for (const r of rows) {
    const rawDate = String(hDate ? r[hDate] ?? '' : '').trim();
    const cardCode = String(hCardCode ? r[hCardCode] ?? '' : '').trim();
    if (!rawDate && !cardCode) continue;

    const dt = normalizeOccurredAt(rawDate);
    const mobileCard = String(hMobileCard ? r[hMobileCard] ?? '' : '').trim();
    const plate = String(hPlate ? r[hPlate] ?? '' : '').trim().toUpperCase() || undefined;
    const idUsage = String(hUsage ? r[hUsage] ?? '' : '').trim() || undefined;
    const station = String(hStation ? r[hStation] ?? '' : '').trim() || undefined;
    const durationMin = parseNumberStrict(hDuration ? r[hDuration] : undefined);
    const kwh = round2(parseNumberStrict(hEnergy ? r[hEnergy] : undefined) ?? 0);
    const withoutVat = round2(parseNumberStrict(hNet ? r[hNet] : undefined) ?? 0);
    const withVat = round2(parseNumberStrict(hTotalVat ? r[hTotalVat] : undefined) ?? withoutVat);

    if (plate) {
      const existingV = vehicleMap.get(plate);
      if (existingV) {
        existingV.sessionsCount += 1;
        existingV.totalKwh = round2(existingV.totalKwh + kwh);
        existingV.totalWithVat = round2(existingV.totalWithVat + withVat);
      } else {
        vehicleMap.set(plate, {
          plate,
          companyKey: meta.companyKey,
          companyName: meta.companyName,
          fuelType: 'electric',
          fleetLabel: mobileCard || undefined,
          cardCode: cardCode || undefined,
          sessionsCount: 1,
          totalKwh: kwh,
          totalWithVat: withVat,
        });
      }
    }

    if (cardCode) {
      const existingC = cardMap.get(cardCode);
      if (existingC) {
        existingC.sessionsCount += 1;
        existingC.totalKwh = round2(existingC.totalKwh + kwh);
        existingC.totalWithVat = round2(existingC.totalWithVat + withVat);
        if (!existingC.vehiclePlate && plate) existingC.vehiclePlate = plate;
        if (dt.recordDate < existingC.firstDate) existingC.firstDate = dt.recordDate;
      } else {
        cardMap.set(cardCode, {
          provider: 'prio_electric',
          cardCode,
          mobileCardLabel: mobileCard || cardCode,
          vehiclePlate: plate,
          companyKey: meta.companyKey,
          companyName: meta.companyName,
          sessionsCount: 1,
          totalKwh: kwh,
          totalWithVat: withVat,
          firstDate: dt.recordDate,
        });
      }
    }

    records.push({
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
      vehiclePlate: plate,
      cardOrIdentifier: cardCode || undefined,
      externalId: idUsage,
      stationOrLocation: station,
      electricKwh: kwh,
      fuelTypeLabel: 'Energia Elétrica (PRIO)',
      grossAmount: withoutVat,
      netAmount: withVat,
      companyAccountLabel: meta.companyName,
      sourceDocumentName: fileName,
      notes: [
        mobileCard ? `Cartão: ${mobileCard}` : '',
        durationMin !== undefined ? `Duração: ${durationMin} min` : '',
        `s/IVA ${withoutVat.toFixed(2)} € · c/IVA ${withVat.toFixed(2)} €`,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }

  return {
    companyKey: meta.companyKey,
    companyName: meta.companyName,
    vehicles: Array.from(vehicleMap.values()),
    cards: Array.from(cardMap.values()),
    records,
  };
}

/**
 * Full cross-file analysis combining Uber, Bolt, and PRIO Electric CSV files across companies.
 * Produces deduplicated driver candidates (Uber + Bolt merged), vehicles, PRIO cards,
 * company bank-transfer rows (excluded from drivers), possible merge hints, and all normalized records.
 */
export function analyzeRealIntegrationFiles(
  files: Array<{ fileName: string; csvText: string; platformHint?: 'uber' | 'bolt' | 'prio_electric' }>
): RealIntegrationBundleAnalysis {
  const drivers: ExtractedDriverCandidate[] = [];
  const vehicleMap = new Map<string, ExtractedVehicleCandidate>();
  const cardMap = new Map<string, ExtractedCardCandidate>();
  const companyTransferRows: CompanyTransferSummaryRow[] = [];
  const possibleMergeHints: PossibleDriverMergeHint[] = [];
  const recordsByPlatform: RealIntegrationBundleAnalysis['recordsByPlatform'] = {
    uber: [],
    bolt: [],
    prio_electric: [],
  };

  let uberDriversCount = 0;
  let boltDriversCount = 0;
  let uberPayoutTotal = 0;
  let boltNetTotal = 0;
  let prioSessionsCount = 0;
  let prioTotalKwh = 0;
  let prioTotalWithVat = 0;

  for (const file of files) {
    const parsed = parseCsvText(file.csvText);
    const detected = file.platformHint || detectRealPortalCsvFormat(parsed.headers);
    if (detected === 'uber') {
      const res = parseUberFleetRows(parsed.headers, parsed.rows, file.fileName);
      companyTransferRows.push(...res.companyTransferRows);
      recordsByPlatform.uber.push(...res.records);
      uberDriversCount += res.drivers.length;
      for (const d of res.drivers) {
        uberPayoutTotal = round2(uberPayoutTotal + d.netAmount);
        const existing = drivers.find(
          (item) =>
            item.companyKey === res.companyKey &&
            ((d.uberCode && item.uberCode === d.uberCode) ||
              areNamesUnambiguousMatch(item.fullName, d.fullName))
        );
        if (existing) {
          if (d.fullName.length > existing.fullName.length) existing.fullName = d.fullName;
          existing.uberCode = existing.uberCode || d.uberCode;
          existing.uberNet = round2(existing.uberNet + d.netAmount);
          existing.uberGross = round2(existing.uberGross + d.grossAmount);
          if (!existing.sources.includes('uber')) existing.sources.push('uber');
        } else {
          drivers.push({
            key: `${res.companyKey}_${normalizePersonName(d.fullName)}`,
            fullName: d.fullName,
            companyKey: res.companyKey,
            companyName: res.companyName,
            uberCode: d.uberCode || undefined,
            uberNet: d.netAmount,
            boltNet: 0,
            uberGross: d.grossAmount,
            boltGross: 0,
            sources: ['uber'],
          });
        }
      }
    } else if (detected === 'bolt') {
      const res = parseBoltFleetRows(parsed.headers, parsed.rows, file.fileName);
      recordsByPlatform.bolt.push(...res.records);
      boltDriversCount += res.drivers.length;
      for (const d of res.drivers) {
        boltNetTotal = round2(boltNetTotal + d.netAmount);
        const existing = drivers.find(
          (item) =>
            item.companyKey === res.companyKey &&
            ((d.boltCode && item.boltCode === d.boltCode) ||
              (d.email && item.email?.toLowerCase() === d.email.toLowerCase()) ||
              areNamesUnambiguousMatch(item.fullName, d.fullName))
        );
        if (existing) {
          existing.boltCode = existing.boltCode || d.boltCode;
          existing.boltIndividualId = existing.boltIndividualId || d.boltIndividualId;
          existing.email = existing.email || d.email;
          existing.phone = existing.phone || d.phone;
          existing.boltNet = round2(existing.boltNet + d.netAmount);
          existing.boltGross = round2(existing.boltGross + d.grossAmount);
          if (!existing.sources.includes('bolt')) existing.sources.push('bolt');
        } else {
          drivers.push({
            key: `${res.companyKey}_${normalizePersonName(d.fullName)}`,
            fullName: d.fullName,
            companyKey: res.companyKey,
            companyName: res.companyName,
            email: d.email,
            phone: d.phone,
            boltCode: d.boltCode || undefined,
            boltIndividualId: d.boltIndividualId,
            uberNet: 0,
            boltNet: d.netAmount,
            uberGross: 0,
            boltGross: d.grossAmount,
            sources: ['bolt'],
          });
        }
      }
    } else if (detected === 'prio_electric') {
      const res = parsePrioElectricRows(parsed.headers, parsed.rows, file.fileName);
      recordsByPlatform.prio_electric.push(...res.records);
      prioSessionsCount += res.records.length;
      for (const r of res.records) {
        prioTotalKwh = round2(prioTotalKwh + (r.electricKwh || 0));
        prioTotalWithVat = round2(prioTotalWithVat + (r.netAmount || 0));
      }
      for (const v of res.vehicles) {
        const prev = vehicleMap.get(v.plate);
        if (prev) {
          prev.sessionsCount += v.sessionsCount;
          prev.totalKwh = round2(prev.totalKwh + v.totalKwh);
          prev.totalWithVat = round2(prev.totalWithVat + v.totalWithVat);
        } else {
          vehicleMap.set(v.plate, { ...v });
        }
      }
      for (const c of res.cards) {
        const prev = cardMap.get(c.cardCode);
        if (prev) {
          prev.sessionsCount += c.sessionsCount;
          prev.totalKwh = round2(prev.totalKwh + c.totalKwh);
          prev.totalWithVat = round2(prev.totalWithVat + c.totalWithVat);
          if (!prev.vehiclePlate && c.vehiclePlate) prev.vehiclePlate = c.vehiclePlate;
        } else {
          cardMap.set(c.cardCode, { ...c });
        }
      }
    }
  }

  // Detect possible single-platform first-name overlaps within the same company (e.g. António Filho ↔ António Lima)
  const uberOnly = drivers.filter((d) => d.sources.length === 1 && d.sources[0] === 'uber');
  const boltOnly = drivers.filter((d) => d.sources.length === 1 && d.sources[0] === 'bolt');
  for (const u of uberOnly) {
    const uf = getFirstAndLastTokens(u.fullName).first;
    for (const b of boltOnly) {
      if (u.companyKey !== b.companyKey) continue;
      const bf = getFirstAndLastTokens(b.fullName).first;
      if (uf && bf && uf === bf) {
        possibleMergeHints.push({
          companyName: u.companyName,
          driverAName: u.fullName,
          driverBName: b.fullName,
          reason: `Mesmo primeiro nome ("${uf}") em Uber e Bolt — confirmar se são a mesma pessoa antes de fundir.`,
        });
      }
    }
  }

  drivers.sort((a, b) => a.companyName.localeCompare(b.companyName) || a.fullName.localeCompare(b.fullName));
  const vehicles = Array.from(vehicleMap.values()).sort((a, b) => a.plate.localeCompare(b.plate));
  const cards = Array.from(cardMap.values()).sort((a, b) => a.cardCode.localeCompare(b.cardCode));

  return {
    drivers,
    vehicles,
    cards,
    companyTransferRows,
    possibleMergeHints,
    recordsByPlatform,
    totals: {
      uberDriversCount,
      boltDriversCount,
      mergedDriversCount: drivers.length,
      vehiclesCount: vehicles.length,
      cardsCount: cards.length,
      cardsWithoutPlateCount: cards.filter((c) => !c.vehiclePlate).length,
      uberPayoutTotal: round2(uberPayoutTotal),
      boltNetTotal: round2(boltNetTotal),
      prioSessionsCount,
      prioTotalKwh: round2(prioTotalKwh),
      prioTotalWithVat: round2(prioTotalWithVat),
    },
  };
}
