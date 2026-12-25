import type {
  Client,
  Contract,
  DriverSettlement,
  DriverVehicleAssignment,
  FleetCardAssignment,
  IntegrationPlatform,
  IntegrationRecord,
  SupplierInvoice,
  TrafficFineToll,
  Transaction,
  Vehicle,
} from '../types/erp.ts';

export interface FleetConnectorDefinition {
  id: IntegrationPlatform;
  label: string;
  shortLabel: string;
  category:
    | 'TVDE'
    | 'Combustível & Energia'
    | 'Portagens'
    | 'Oficina & Peças'
    | 'Telemetria'
    | 'Cadastro de Viaturas';
  portalUrl: string;
  acceptedFormats: string;
  summary: string;
  requiredEnv: string[];
  supportsApiSync: boolean;
}

export const FLEET_CONNECTORS: FleetConnectorDefinition[] = [
  {
    id: 'uber',
    label: 'Uber Fleet Hub',
    shortLabel: 'Uber',
    category: 'TVDE',
    portalUrl: 'https://fleet.uber.com/',
    acceptedFormats: 'CSV (relatório de pagamentos de motoristas)',
    summary: 'Importa ganhos, taxas de plataforma, ajustes e pagamentos por motorista (ID externo).',
    requiredEnv: ['UBER_FLEET_API_URL', 'UBER_FLEET_ACCESS_TOKEN'],
    supportsApiSync: true,
  },
  {
    id: 'bolt',
    label: 'Bolt Frotas',
    shortLabel: 'Bolt',
    category: 'TVDE',
    portalUrl: 'https://fleets.bolt.eu/',
    acceptedFormats: 'CSV semanal + recibos e faturas PDF',
    summary: 'Importa resumo semanal por motorista e anexa comprovativos e faturas oficiais.',
    requiredEnv: ['BOLT_FLEET_API_URL', 'BOLT_FLEET_ACCESS_TOKEN'],
    supportsApiSync: true,
  },
  {
    id: 'prio',
    label: 'PRIO Frota',
    shortLabel: 'PRIO Frota',
    category: 'Combustível & Energia',
    portalUrl: 'https://www.prio.pt/empresas/',
    acceptedFormats: 'Fatura digital PDF + detalhe CSV/Excel',
    summary: 'Anexa fatura digital e importa abastecimentos (cartão, data/hora, produto, litros, valor).',
    requiredEnv: ['PRIO_API_URL', 'PRIO_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'prio_electric',
    label: 'PRIO Electric',
    shortLabel: 'PRIO Electric',
    category: 'Combustível & Energia',
    portalUrl: 'https://www.prio.pt/mobilidade-eletrica/',
    acceptedFormats: 'Fatura digital PDF + detalhe de carregamentos CSV/Excel',
    summary: 'Anexa fatura digital e importa carregamentos elétricos (cartão/condutor, data/hora, kWh, valor).',
    requiredEnv: ['PRIO_ELECTRIC_API_URL', 'PRIO_ELECTRIC_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'via_verde',
    label: 'Via Verde Empresas',
    shortLabel: 'Via Verde',
    category: 'Portagens',
    portalUrl: 'https://www.viaverde.pt/empresas',
    acceptedFormats: 'Excel/CSV de movimentos + extrato PDF',
    summary: 'Importa movimentos (identificador, data, hora, valor, estado) e concilia com débito bancário.',
    requiredEnv: ['VIAVERDE_API_URL', 'VIAVERDE_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'drive360',
    label: 'Drive360 / Brightmotive',
    shortLabel: 'Drive360',
    category: 'Oficina & Peças',
    portalUrl: 'https://www.brightmotive.com/',
    acceptedFormats: 'Portal CSV/Excel + API (quando autorizada)',
    summary: 'Pesquisa de peças por matrícula/VIN/OE, encomendas em rascunho e receção parcial ligada ao stock.',
    requiredEnv: ['DRIVE360_API_URL', 'DRIVE360_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'uber_eats',
    label: 'Uber Eats',
    shortLabel: 'Uber Eats',
    category: 'TVDE',
    portalUrl: 'https://merchants.ubereats.com/',
    acceptedFormats: 'CSV / Excel',
    summary: 'Importa ganhos, gorjetas e liquidações de estafetas.',
    requiredEnv: ['UBER_EATS_API_URL', 'UBER_EATS_ACCESS_TOKEN'],
    supportsApiSync: true,
  },
  {
    id: 'galp',
    label: 'Galp Frota',
    shortLabel: 'Galp Frota',
    category: 'Combustível & Energia',
    portalUrl: 'https://www.galpfrota.pt/',
    acceptedFormats: 'CSV / Excel / PDF',
    summary: 'Importa abastecimentos e cartões frota Galp.',
    requiredEnv: ['GALP_API_URL', 'GALP_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'cartrack',
    label: 'Cartrack (Telemetria GPS)',
    shortLabel: 'Cartrack',
    category: 'Telemetria',
    portalUrl: 'https://fleetweb-pt.cartrack.com/',
    acceptedFormats: 'CSV / Excel / API',
    summary: 'Sincroniza quilometragem real, localização GPS e alertas de frota.',
    requiredEnv: ['CARTRACK_API_URL', 'CARTRACK_API_KEY'],
    supportsApiSync: true,
  },
  {
    id: 'vehicle_lookup',
    label: 'Consulta de Matrícula (APIVehiculo / CheckViatura)',
    shortLabel: 'Matrícula / VIN',
    category: 'Cadastro de Viaturas',
    portalUrl: 'https://www.checkviatura.pt/',
    acceptedFormats: 'Relatório CheckViatura PDF · DUA PDF · API Server-Side',
    summary: 'Pré-preenchimento técnico da ficha da viatura (marca, modelo, VIN, combustível e ano) sem sobrescrever km ou valor de compra.',
    requiredEnv: ['PLATE_LOOKUP_API_URL', 'PLATE_LOOKUP_API_KEY'],
    supportsApiSync: true,
  },
];

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const normPlate = (p?: string) => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normCode = (c?: string) => (c || '').trim().toLowerCase();
const normCardKey = (c?: string) => (c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const normPersonName = (n?: string) =>
  (n || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(\s*\d+\s*%\s*\)/g, ' ')
    .replace(/-\s*\d+\s*$/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normPtPhoneticToken = (t: string) =>
  t
    .replace(/z/g, 's')
    .replace(/ph/g, 'f')
    .replace(/y/g, 'i')
    .replace(/([bcdfghjklmnpqrstvwx])\1+/g, '$1')
    .replace(/^felipe$/, 'filipe');

const getPtNameTokens = (n?: string): string[] =>
  normPersonName(n)
    .split(' ')
    .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t))
    .map(normPtPhoneticToken);

const extractFirstEmail = (text?: string): string => {
  const m = (text || '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  return m ? m[0].trim().toLowerCase() : '';
};

const hasEmailConflict = (notes?: string, driverEmail?: string): boolean => {
  const noteEmail = extractFirstEmail(notes);
  const drvEmail = (driverEmail || '').trim().toLowerCase();
  if (!noteEmail || !drvEmail || !drvEmail.includes('@')) return false;
  return noteEmail !== drvEmail;
};

/**
 * Checks whether all tokens in `shorter` appear in `longer` in the exact same order.
 */
const isOrderedTokenSubsequence = (shorter: string[], longer: string[]): boolean => {
  let j = 0;
  for (let i = 0; i < shorter.length; i++) {
    while (j < longer.length && longer[j] !== shorter[i]) j++;
    if (j === longer.length) return false;
    j++;
  }
  return true;
};

/**
 * Matches two Portuguese/Brazilian driver names resiliently across spelling variants
 * (e.g. "Andre Felipe Teixeira Alves" vs "ANDRE FELIPE TEIXEIRA ALVEZ - 152")
 * while refusing to merge distinct people that merely share first + last name
 * (e.g. "Antonio Filho" vs "Antonio Lima de Oliveira Filho" or
 * "Antonio Fernando Oliveira Lima" vs "Antonio Lima de Oliveira Filho").
 */
const isSamePersonName = (a?: string, b?: string): boolean => {
  const na = normPersonName(a);
  const nb = normPersonName(b);
  if (!na || !nb || na.length < 4 || nb.length < 4) return false;
  if (na === nb) return true;
  const ta = getPtNameTokens(na);
  const tb = getPtNameTokens(nb);
  if (ta.length === 0 || tb.length === 0) return false;
  if (ta.join(' ') === tb.join(' ')) return true;
  // Never collapse short 2-token names (e.g. "Antonio Filho", "Antonio Lima") onto longer names
  if (ta.length >= 3 && tb.length >= 3 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) {
    const shorter = ta.length <= tb.length ? ta : tb;
    const longer = ta.length <= tb.length ? tb : ta;
    if (isOrderedTokenSubsequence(shorter, longer)) return true;
  }
  return false;
};

/**
 * Normalizes a fleet card / Via Verde OBU identifier stripping provider suffixes
 * such as "/PRIO", "PRIO", "GALP", spaces, hyphens, or masking asterisks.
 */
const stripCardProviderSuffix = (raw?: string): string =>
  (raw || '')
    .toUpperCase()
    .replace(/\/\s*(PRIO|GALP|VIA\s*VERDE|VV|EV|ELETRICO|ELECTRIC|COMBUSTAO|FROTA).*$/i, '')
    .replace(/^(PRIO|GALP|VV|VIAVERDE)[\s\-_:\/]+/i, '')
    .trim();

const extractCardDigitCore = (raw?: string): string =>
  stripCardProviderSuffix(raw).replace(/[^0-9]/g, '');

const cardsMatch = (a?: string, b?: string): boolean => {
  const sa = normCardKey(stripCardProviderSuffix(a));
  const sb = normCardKey(stripCardProviderSuffix(b));
  if (!sa || !sb) return false;
  if (sa === sb) return true;
  const ka = normCardKey(a);
  const kb = normCardKey(b);
  if (ka && kb && ka === kb) return true;
  if (sa.length >= 6 && sb.length >= 6 && (sa.endsWith(sb) || sb.endsWith(sa))) return true;

  const da = extractCardDigitCore(a);
  const db = extractCardDigitCore(b);
  if (da && db) {
    if (da === db && da.length >= 4) return true;
    if (da.length >= 6 && db.length >= 6 && (da.endsWith(db) || db.endsWith(da))) return true;
    // Masked 4-digit card suffix (e.g. "****0014" vs "7824731804790014")
    if (da.length === 4 && db.length >= 8 && db.endsWith(da)) return true;
    if (db.length === 4 && da.length >= 8 && da.endsWith(db)) return true;
  }
  return false;
};

const PT_SHORT_MONTHS: Record<string, string> = {
  jan: '01',
  fev: '02',
  feb: '02',
  mar: '03',
  abr: '04',
  apr: '04',
  mai: '05',
  may: '05',
  jun: '06',
  jul: '07',
  ago: '08',
  aug: '08',
  set: '09',
  sep: '09',
  out: '10',
  oct: '10',
  nov: '11',
  dez: '12',
  dec: '12',
};

function subtractOneDayIso(iso: string): string {
  const dt = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns the true operational TVDE date (`YYYY-MM-DD`) of an IntegrationRecord:
 * - Uber Fleet weekly CSVs span Mon 04:00 -> next Mon 04:00 (e.g. 2026-12-07..2026-12-14).
 *   Aligns 7-day Uber spans to Sunday (`2026-12-13`) so Uber, Bolt and PRIO land in the exact same Mon..Sun week!
 * - Recovers Bolt weekly end dates from filenames with spaces (`7 dez 2026-13 dez 2026`)
 *   when older imports fell back to the upload date.
 */
export function getOperationalRecordDate(
  r: Pick<IntegrationRecord, 'platform' | 'recordDate' | 'periodStart' | 'periodEnd' | 'sourceDocumentName'> & {
    occurredAt?: string;
  }
): string {
  const normalizeIso = (val?: string): string => {
    const s = (val || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const dm = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (dm) return `${dm[3]}-${dm[2]}-${dm[1]}`;
    return s.slice(0, 10);
  };
  const rawDate = normalizeIso(r.recordDate) || normalizeIso(r.occurredAt);
  const pStart = normalizeIso(r.periodStart);
  const pEnd = normalizeIso(r.periodEnd);

  if (r.platform === 'uber' || r.platform === 'uber_eats' || r.platform === 'bolt') {
    if (pStart && pEnd) {
      const sDt = new Date(`${pStart}T12:00:00Z`);
      const eDt = new Date(`${pEnd}T12:00:00Z`);
      if (!Number.isNaN(sDt.getTime()) && !Number.isNaN(eDt.getTime())) {
        const diffDays = Math.round((eDt.getTime() - sDt.getTime()) / 86400000);
        const normalizedEnd =
          (r.platform === 'uber' || r.platform === 'uber_eats') && diffDays === 7
            ? subtractOneDayIso(pEnd)
            : pEnd;
        if (!rawDate || rawDate < pStart || rawDate > normalizedEnd) {
          return normalizedEnd;
        }
        if ((r.platform === 'uber' || r.platform === 'uber_eats') && diffDays === 7 && rawDate === pEnd) {
          return normalizedEnd;
        }
      }
    }
    if ((r.platform === 'uber' || r.platform === 'uber_eats') && r.sourceDocumentName) {
      const m = r.sourceDocumentName.match(/(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})/);
      if (m) {
        const fStart = `${m[1]}-${m[2]}-${m[3]}`;
        const fEnd = `${m[4]}-${m[5]}-${m[6]}`;
        const sDt = new Date(`${fStart}T12:00:00Z`);
        const eDt = new Date(`${fEnd}T12:00:00Z`);
        if (!Number.isNaN(sDt.getTime()) && !Number.isNaN(eDt.getTime())) {
          const diffDays = Math.round((eDt.getTime() - sDt.getTime()) / 86400000);
          const normFEnd = diffDays === 7 ? subtractOneDayIso(fEnd) : fEnd;
          if (!rawDate || rawDate === fEnd || rawDate < fStart || rawDate > normFEnd) {
            return normFEnd;
          }
        }
      }
    }
    if (r.platform === 'bolt' && r.sourceDocumentName) {
      const bm = r.sourceDocumentName.match(
        /(\d{1,2})[\s_]+([a-zç]{3,9})[\s_]+(\d{4})[\s_-]+(\d{1,2})[\s_]+([a-zç]{3,9})[\s_]+(\d{4})/i
      );
      if (bm) {
        const m1 = PT_SHORT_MONTHS[bm[2].toLowerCase().slice(0, 3)];
        const m2 = PT_SHORT_MONTHS[bm[5].toLowerCase().slice(0, 3)];
        if (m1 && m2) {
          const fStart = `${bm[3]}-${m1}-${bm[1].padStart(2, '0')}`;
          const fEnd = `${bm[6]}-${m2}-${bm[4].padStart(2, '0')}`;
          if (!rawDate || rawDate < fStart || rawDate > fEnd) {
            return fEnd;
          }
        }
      }
    }
  }

  return rawDate;
}

function getMondayKeyFromIso(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return '';
  const dt = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate.slice(0, 10);
  const day = dt.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

function scoreIntegrationRecordQuality(r: IntegrationRecord): number {
  let score = 0;
  if (r.matchStatus === 'approved' || r.matchStatus === 'billed') score += 8;
  else if (r.matchStatus === 'matched') score += 4;
  if (r.matchedDriverId) score += 4;
  if (r.attributionStatus === 'attributed') score += 3;
  if (r.matchedVehicleId) score += 2;
  if (r.driverExternalCode) score += 1;
  return score;
}

/**
 * Deduplicates IntegrationRecords across re-imports and multi-company group scopes.
 * Prevents double-counting weekly Uber/Bolt statements or duplicate PRIO/Via Verde rows
 * even when imported under different document IDs, companies, or slightly shifted dates.
 */
export function deduplicateOperationalIntegrationRecords(
  records: IntegrationRecord[]
): {
  unique: IntegrationRecord[];
  duplicateIds: string[];
} {
  const active = records.filter((r) => !r.deletedAt && r.matchStatus !== 'ignored');
  const sorted = [...active].sort((a, b) => {
    const scoreDiff = scoreIntegrationRecordQuality(b) - scoreIntegrationRecordQuality(a);
    if (scoreDiff !== 0) return scoreDiff;
    return (a.id || '').localeCompare(b.id || '');
  });

  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();
  const seenTvdeKeys = new Set<string>();
  const seenExpExtKeys = new Set<string>();
  const seenExpTsKeys = new Set<string>();
  const seenExpDayMap = new Map<string, string>();

  const unique: IntegrationRecord[] = [];
  const duplicateIds: string[] = [];

  for (const r of sorted) {
    if (r.id && seenIds.has(r.id)) continue;
    if (r.id) seenIds.add(r.id);

    const hash = (r.externalHash || '').trim();
    if (hash && seenHashes.has(hash)) {
      if (r.id) duplicateIds.push(r.id);
      continue;
    }

    const opDate = getOperationalRecordDate(r);
    const weekKey = getMondayKeyFromIso(opDate);

    if (r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats') {
      const grossKey = round2(Number(r.grossAmount) || 0).toFixed(2);
      const netKey = round2(Number(r.netAmount ?? r.grossAmount) || 0).toFixed(2);
      const candidateKeys: string[] = [];
      const codeKey = normCode(r.driverExternalCode);
      const nameTokensKey = getPtNameTokens(r.driverName).join(' ');
      const drvIdKey = (r.matchedDriverId || '').trim();
      if (codeKey) candidateKeys.push(`${r.platform}|${weekKey}|c:${codeKey}|${grossKey}|${netKey}`);
      if (nameTokensKey) candidateKeys.push(`${r.platform}|${weekKey}|n:${nameTokensKey}|${grossKey}|${netKey}`);
      if (drvIdKey && r.attributionStatus !== 'unattributed') {
        candidateKeys.push(`${r.platform}|${weekKey}|d:${drvIdKey}|${grossKey}|${netKey}`);
      }
      if (candidateKeys.some((k) => seenTvdeKeys.has(k))) {
        if (r.id) duplicateIds.push(r.id);
        continue;
      }
      for (const k of candidateKeys) {
        seenTvdeKeys.add(k);
      }
    } else if (['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform)) {
      const amtKey = Math.abs(round2(Number(r.netAmount || r.grossAmount) || 0)).toFixed(2);
      const extId = (r.externalId || '').trim().toUpperCase();
      const cardKey = normCardKey(r.cardOrIdentifier);
      const plateKey = normPlate(r.vehiclePlate);
      const ts = (r.occurredAt || '').trim();

      if (extId.length >= 4) {
        const expExtKey = `${r.platform}|${extId}|${amtKey}`;
        if (seenExpExtKeys.has(expExtKey)) {
          if (r.id) duplicateIds.push(r.id);
          continue;
        }
        seenExpExtKeys.add(expExtKey);
      }

      const stationKey = (r.stationOrLocation || '').trim().toUpperCase();
      if (ts.includes(':')) {
        const expTsKey = `${r.platform}|${ts}|${cardKey}|${plateKey}|${stationKey}|${amtKey}`;
        if (seenExpTsKeys.has(expTsKey)) {
          if (r.id) duplicateIds.push(r.id);
          continue;
        }
        seenExpTsKeys.add(expTsKey);
      } else {
        const expDayKey = `${r.platform}|${opDate}|${cardKey}|${plateKey}|${stationKey}|${amtKey}`;
        const prevBatch = seenExpDayMap.get(expDayKey);
        const curBatch = r.syncLogId || '';
        if (prevBatch !== undefined && (!curBatch || !prevBatch || prevBatch !== curBatch)) {
          if (r.id) duplicateIds.push(r.id);
          continue;
        }
        if (prevBatch === undefined) {
          seenExpDayMap.set(expDayKey, curBatch);
        }
      }
    }

    if (hash) seenHashes.add(hash);
    unique.push(r);
  }

  return { unique, duplicateIds };
}

/**
 * Normalizes date + time into ISO local string `YYYY-MM-DDTHH:mm` when time is available,
 * or `YYYY-MM-DD` when only date is available.
 */
export function normalizeOccurredAt(dateVal?: string, timeVal?: string): {
  recordDate: string;
  occurredAt?: string;
  hasExactTime: boolean;
} {
  const rawDate = (dateVal || '').trim();
  const rawTime = (timeVal || '').trim();

  // 1. Check US 12-hour AM/PM datetime (e.g. PRIO Electric: "12/10/2026 5:04:08 PM")
  const usAmPm = rawDate.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i
  );
  if (usAmPm) {
    const month = Number(usAmPm[1]);
    const day = Number(usAmPm[2]);
    const year = usAmPm[3];
    let hour = Number(usAmPm[4]);
    const minute = usAmPm[5];
    const meridiem = usAmPm[7].toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    // If first part > 12 it is actually DD/MM/YYYY; otherwise US MM/DD/YYYY
    const mStr = String(month > 12 ? day : month).padStart(2, '0');
    const dStr = String(month > 12 ? month : day).padStart(2, '0');
    const d = `${year}-${mStr}-${dStr}`;
    const t = `${String(hour).padStart(2, '0')}:${minute}`;
    return { recordDate: d, occurredAt: `${d}T${t}`, hasExactTime: true };
  }

  // 2. Check combined ISO datetime
  const isoDt = rawDate.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s](\d{1,2}):(\d{2})/);
  if (isoDt) {
    const d = `${isoDt[1]}-${isoDt[2].padStart(2, '0')}-${isoDt[3].padStart(2, '0')}`;
    const t = `${isoDt[4].padStart(2, '0')}:${isoDt[5]}`;
    return { recordDate: d, occurredAt: `${d}T${t}`, hasExactTime: true };
  }

  // 3. Check PT/EU datetime DD/MM/YYYY HH:mm (with guard for MM/DD/YYYY when 2nd number > 12)
  const ptDt = rawDate.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[T\s](\d{1,2}):(\d{2})/);
  if (ptDt) {
    const p1 = Number(ptDt[1]);
    const p2 = Number(ptDt[2]);
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    const d = `${ptDt[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const t = `${ptDt[4].padStart(2, '0')}:${ptDt[5]}`;
    return { recordDate: d, occurredAt: `${d}T${t}`, hasExactTime: true };
  }

  let recordDate = new Date().toISOString().slice(0, 10);
  const isoDate = rawDate.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  const ptDate = rawDate.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (isoDate) {
    recordDate = `${isoDate[1]}-${isoDate[2].padStart(2, '0')}-${isoDate[3].padStart(2, '0')}`;
  } else if (ptDate) {
    const p1 = Number(ptDate[1]);
    const p2 = Number(ptDate[2]);
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    recordDate = `${ptDate[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  const timeAmPm = rawTime.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
  if (timeAmPm) {
    let hour = Number(timeAmPm[1]);
    const meridiem = timeAmPm[3].toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    const t = `${String(hour).padStart(2, '0')}:${timeAmPm[2]}`;
    return { recordDate, occurredAt: `${recordDate}T${t}`, hasExactTime: true };
  }

  const timeMatch = rawTime.match(/(\d{1,2}):(\d{2})/);
  if (timeMatch) {
    const t = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
    return { recordDate, occurredAt: `${recordDate}T${t}`, hasExactTime: true };
  }

  return { recordDate, occurredAt: undefined, hasExactTime: false };
}

/**
 * Deterministic deduplication hash per connector movement.
 * Ensures re-importing the same file/invoice NEVER duplicates movements.
 */
export function computeConnectorDedupHash(
  platform: IntegrationPlatform,
  row: Partial<IntegrationRecord>
): string {
  const keyParts = [
    platform,
    row.occurredAt || row.recordDate || '',
    (row.externalId || '').trim().toUpperCase(),
    normPlate(row.vehiclePlate),
    normCode(row.cardOrIdentifier),
    normCode(row.driverExternalCode || row.driverName),
    round2(row.grossAmount || 0).toFixed(2),
    round2(row.netAmount ?? row.grossAmount ?? 0).toFixed(2),
    (row.stationOrLocation || '').trim().toLowerCase(),
    row.fuelLiters ? round2(row.fuelLiters).toFixed(2) : '',
    row.electricKwh ? round2(row.electricKwh).toFixed(2) : '',
  ].join('|');

  let h = 2166136261;
  for (let i = 0; i < keyParts.length; i++) {
    h ^= keyParts.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${platform}_${(h >>> 0).toString(16)}_${(row.recordDate || 'nodate').replace(/-/g, '')}`;
}

export interface AttributionResult {
  matchedVehicleId?: string;
  vehiclePlate?: string;
  matchedDriverId?: string;
  driverName?: string;
  matchedContractId?: string;
  matchedContractNumber?: string;
  attributionStatus: 'attributed' | 'unattributed' | 'manual_override';
  attributionReason: string;
}

/**
 * Resolves the responsible Driver, Vehicle Plate, and Active Contract using:
 * 1. External Uber/Bolt driver codes
 * 2. PRIO / PRIO Electric / Via Verde card/identifier assignment history with start & end date+time
 * 3. Driver-Vehicle shift assignment history with start & end date+time
 * 4. Active contract overlap
 *
 * CRITICAL SAFETY RULE:
 * If two drivers shared the same vehicle on that day and exact timestamp is missing or ambiguous
 * (or overlaps multiple active shifts), marks the movement as `unattributed` ("Por atribuir")
 * so no driver is wrongly charged!
 */
export function attributeMovementByTimestamp(params: {
  platform: IntegrationPlatform;
  recordDate: string;
  occurredAt?: string;
  vehiclePlate?: string;
  driverExternalCode?: string;
  driverName?: string;
  cardOrIdentifier?: string;
  notes?: string;
  vehicles: Vehicle[];
  drivers: Client[];
  driverAssignments: DriverVehicleAssignment[];
  cardAssignments: FleetCardAssignment[];
  contracts: Contract[];
}): AttributionResult {
  const {
    platform,
    recordDate,
    occurredAt,
    vehiclePlate,
    driverExternalCode,
    driverName,
    cardOrIdentifier,
    notes,
    vehicles,
    drivers,
    driverAssignments,
    cardAssignments,
    contracts,
  } = params;

  const hasExactTime = Boolean(occurredAt && occurredAt.includes('T'));
  const tsCheck = hasExactTime ? occurredAt! : `${recordDate}T12:00`;

  const isInRange = (startDt: string, endDt: string | undefined, targetDt: string, dayOnly: boolean) => {
    if (dayOnly) {
      const startDay = startDt.slice(0, 10);
      const endDay = endDt ? endDt.slice(0, 10) : '9999-12-31';
      return startDay <= recordDate && recordDate <= endDay;
    }
    const endBound = endDt || '9999-12-31T23:59';
    return startDt <= targetDt && targetDt <= endBound;
  };

  let resolvedVehicle = vehiclePlate
    ? vehicles.find((v) => !v.deletedAt && normPlate(v.plate) === normPlate(vehiclePlate))
    : undefined;
  let resolvedDriver: Client | undefined;
  let reason = '';

  // 1. Direct Uber / Bolt / Uber Eats external code match
  if (driverExternalCode) {
    const code = normCode(driverExternalCode);
    resolvedDriver = drivers.find((d) => {
      const tp = d.tvdeProfile;
      return (
        normCode(tp?.uberCode) === code ||
        normCode(tp?.boltCode) === code ||
        normCode(tp?.uberEatsCode) === code
      );
    });
    if (resolvedDriver) {
      reason = `Código externo ${driverExternalCode} associado ao motorista ${resolvedDriver.name}.`;
    }
  }

  let resolvedContract: Contract | undefined;

  // 2. Card / Via Verde identifier history match (with start & end date+time)
  // NOTE: Combustão (PRIO/Galp) & Elétrico (PRIO Electric) cards are attached to the DRIVER / CONTRACT (not by plate).
  // Via Verde identifiers remain attached to the vehicle plate.
  if (cardOrIdentifier && ['prio', 'prio_electric', 'via_verde', 'galp'].includes(platform)) {
    const providerMatch = platform === 'prio_electric' ? 'prio_electric' : platform;
    const isFuelOrElectric = platform === 'prio' || platform === 'prio_electric' || platform === 'galp';

    const matchingCards = cardAssignments.filter(
      (ca) =>
        !ca.deletedAt &&
        cardsMatch(ca.cardOrIdentifier, cardOrIdentifier) &&
        (ca.provider === providerMatch ||
          (platform === 'prio_electric' && ca.provider === 'prio') ||
          (platform === 'prio' && ca.provider === 'prio_electric')) &&
        (ca.active || isInRange(ca.startDateTime, ca.endDateTime, tsCheck, !hasExactTime))
    );

    if (matchingCards.length > 1) {
      const uniqueDrvs = Array.from(new Set(matchingCards.map((c) => c.driverId).filter(Boolean)));
      const uniquePlates = Array.from(new Set(matchingCards.map((c) => normPlate(c.vehiclePlate)).filter(Boolean)));
      if (uniqueDrvs.length > 1 || (uniqueDrvs.length === 0 && uniquePlates.length > 1)) {
        return {
          matchedVehicleId: resolvedVehicle?.id,
          vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
          attributionStatus: 'unattributed',
          attributionReason: `Múltiplas atribuições ativas para o cartão/identificador ${cardOrIdentifier} no período — requer revisão manual.`,
        };
      }
    }

    if (matchingCards.length >= 1) {
      const card = matchingCards[0];
      if (!resolvedDriver && card.driverId) {
        resolvedDriver = drivers.find((d) => d.id === card.driverId);
        if (resolvedDriver) {
          reason = `Cartão ${cardOrIdentifier} vinculado ao motorista ${resolvedDriver.name}${card.contractNumber ? ` (Contrato ${card.contractNumber})` : ''}.`;
        }
      }
      if (card.contractId) {
        resolvedContract = contracts.find((ct) => !ct.deletedAt && ct.id === card.contractId);
      }
      // For Via Verde (or if card explicitly specifies a vehicle), also resolve vehicle
      if (!resolvedVehicle && (card.vehicleId || card.vehiclePlate)) {
        resolvedVehicle = vehicles.find(
          (v) =>
            !v.deletedAt &&
            (v.id === card.vehicleId || (card.vehiclePlate && normPlate(v.plate) === normPlate(card.vehiclePlate)))
        );
      }
    }

    // 2B. Direct Contract lookup for fuel / electric cards attached on the contract (by driver)
    if (!resolvedDriver && isFuelOrElectric) {
      const matchingContracts = contracts.filter((ct) => {
        if (ct.deletedAt || ct.status === 'cancelled') return false;
        if (!cardsMatch(ct.fuelCardNumber, cardOrIdentifier) && !cardsMatch(ct.electricCardNumber, cardOrIdentifier)) {
          return false;
        }
        const openEnded = Boolean(ct.indefiniteDuration || ct.autoRenew || ct.status === 'active');
        return isInRange(
          `${ct.startDate}T${ct.startTime || '00:00'}`,
          openEnded ? undefined : ct.endDate ? `${ct.endDate}T${ct.endTime || '23:59'}` : undefined,
          tsCheck,
          true
        );
      });
      if (matchingContracts.length >= 1) {
        const uniqueClients = Array.from(new Set(matchingContracts.map((ct) => ct.clientId)));
        if (uniqueClients.length === 1) {
          const ct = matchingContracts[0];
          resolvedContract = ct;
          resolvedDriver = drivers.find(
            (d) => d.id === ct.clientId || isSamePersonName(d.name, ct.clientName)
          );
          if (!resolvedVehicle && ct.vehicleId) {
            resolvedVehicle = vehicles.find((v) => !v.deletedAt && v.id === ct.vehicleId);
          }
          if (resolvedDriver) {
            reason = `Cartão ${cardOrIdentifier} anexado ao contrato ${ct.contractNumber} do motorista ${resolvedDriver.name}.`;
          }
        }
      }
    }

    // If driver resolved directly from fuel/electric card, return immediately (do not require vehicle shift!)
    if (resolvedDriver && isFuelOrElectric) {
      if (!resolvedContract) {
        resolvedContract = contracts.find((ct) => {
          if (ct.deletedAt || ct.status === 'cancelled') return false;
          if (ct.clientId !== resolvedDriver!.id && !isSamePersonName(ct.clientName, resolvedDriver!.name)) {
            return false;
          }
          const openEnded = Boolean(ct.indefiniteDuration || ct.autoRenew || ct.status === 'active');
          return ct.startDate <= recordDate && (openEnded || !ct.endDate || ct.endDate >= recordDate);
        });
      }
      return {
        matchedVehicleId: resolvedVehicle?.id || resolvedContract?.vehicleId,
        vehiclePlate: resolvedVehicle?.plate || resolvedContract?.vehiclePlate || vehiclePlate,
        matchedDriverId: resolvedDriver.id,
        driverName: resolvedDriver.name,
        matchedContractId: resolvedContract?.id,
        matchedContractNumber: resolvedContract?.contractNumber,
        attributionStatus: 'attributed',
        attributionReason: reason,
      };
    }
  }

  // 3. Name fallback for TVDE platforms (strict Portuguese name match + no email conflict)
  if (!resolvedDriver && driverName && ['uber', 'bolt', 'uber_eats'].includes(platform)) {
    const byStrict = drivers.filter(
      (d) => isSamePersonName(d.name, driverName) && !hasEmailConflict(notes, d.email)
    );
    if (byStrict.length === 1) {
      resolvedDriver = byStrict[0];
      reason = `Nome de motorista correspondido (${resolvedDriver.name}).`;
    }
  }

  // 4. Vehicle -> Driver shift resolution by exact date & time!
  if (!resolvedDriver && (resolvedVehicle || vehiclePlate)) {
    const plateKey = normPlate(resolvedVehicle?.plate || vehiclePlate);
    const sameDayShifts = driverAssignments.filter(
      (a) =>
        !a.deletedAt &&
        ((resolvedVehicle && a.vehicleId === resolvedVehicle.id) || normPlate(a.vehiclePlate) === plateKey) &&
        isInRange(a.startDateTime, a.endDateTime, tsCheck, true)
    );

    if (sameDayShifts.length === 0) {
      // Fallback: check active/overlapping rental contracts for this vehicle plate/id on recordDate
      const vehicleContracts = contracts.filter((ct) => {
        if (ct.deletedAt || ct.status === 'cancelled') return false;
        const matchesVeh =
          (resolvedVehicle && ct.vehicleId === resolvedVehicle.id) ||
          (plateKey && normPlate(ct.vehiclePlate) === plateKey);
        if (!matchesVeh) return false;
        const openEnded = Boolean(ct.indefiniteDuration || ct.autoRenew || ct.status === 'active');
        return ct.startDate <= recordDate && (openEnded || !ct.endDate || ct.endDate >= recordDate);
      });
      const uniqueContractDriverIds = Array.from(new Set(vehicleContracts.map((ct) => ct.clientId).filter(Boolean)));
      if (uniqueContractDriverIds.length === 1) {
        const ct = vehicleContracts[0];
        resolvedContract = ct;
        resolvedDriver = drivers.find(
          (d) => d.id === ct.clientId || isSamePersonName(d.name, ct.clientName)
        );
        if (resolvedDriver) {
          reason = `Contrato ativo ${ct.contractNumber} na viatura ${resolvedVehicle?.plate || ct.vehiclePlate} em ${recordDate}.`;
        }
      }
      if (!resolvedDriver) {
        return {
          matchedVehicleId: resolvedVehicle?.id,
          vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
          attributionStatus: 'unattributed',
          attributionReason: `Sem turno/atribuição de motorista para a matrícula ${resolvedVehicle?.plate || vehiclePlate} em ${recordDate}.`,
        };
      }
    } else if (!hasExactTime) {
      // Distinct drivers sharing the same vehicle on that day without movement timestamp => AMBIGUOUS!
      const uniqueDriverIds = Array.from(new Set(sameDayShifts.map((s) => s.driverId)));
      if (uniqueDriverIds.length > 1) {
        return {
          matchedVehicleId: resolvedVehicle?.id,
          vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
          attributionStatus: 'unattributed',
          attributionReason: `Viatura ${resolvedVehicle?.plate || vehiclePlate} partilhada por ${uniqueDriverIds.length} motoristas em ${recordDate} e o movimento não tem hora exata — marcado como Por atribuir.`,
        };
      }
      resolvedDriver = drivers.find((d) => d.id === uniqueDriverIds[0]);
      if (resolvedDriver) {
        reason = `Motorista único na viatura ${resolvedVehicle?.plate || vehiclePlate} em ${recordDate}.`;
      }
    } else {
      // Exact timestamp match against shift windows!
      const exactShifts = sameDayShifts.filter((a) =>
        isInRange(a.startDateTime, a.endDateTime, occurredAt!, false)
      );
      const uniqueExactDrivers = Array.from(new Set(exactShifts.map((s) => s.driverId)));

      if (uniqueExactDrivers.length === 1) {
        resolvedDriver = drivers.find((d) => d.id === uniqueExactDrivers[0]);
        if (resolvedDriver) {
          reason = `Atribuído pela data e hora exata (${occurredAt!.replace('T', ' ')}) no turno da viatura ${resolvedVehicle?.plate || vehiclePlate}.`;
        }
      } else if (uniqueExactDrivers.length > 1) {
        return {
          matchedVehicleId: resolvedVehicle?.id,
          vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
          attributionStatus: 'unattributed',
          attributionReason: `Sobreposição de turnos em ${occurredAt!.replace('T', ' ')} na viatura ${resolvedVehicle?.plate || vehiclePlate} — marcado como Por atribuir.`,
        };
      } else {
        return {
          matchedVehicleId: resolvedVehicle?.id,
          vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
          attributionStatus: 'unattributed',
          attributionReason: `Hora do movimento (${occurredAt!.replace('T', ' ')}) fora de qualquer turno atribuído para ${resolvedVehicle?.plate || vehiclePlate} — marcado como Por atribuir.`,
        };
      }
    }
  }

  // If we have a driver but no vehicle yet, try finding driver's vehicle shift at timestamp
  if (resolvedDriver && !resolvedVehicle) {
    const drvShift = driverAssignments.find(
      (a) =>
        !a.deletedAt &&
        a.driverId === resolvedDriver!.id &&
        isInRange(a.startDateTime, a.endDateTime, tsCheck, !hasExactTime)
    );
    if (drvShift) {
      resolvedVehicle = vehicles.find((v) => v.id === drvShift.vehicleId);
    } else if (resolvedDriver.tvdeProfile?.currentVehicleId) {
      resolvedVehicle = vehicles.find((v) => v.id === resolvedDriver!.tvdeProfile?.currentVehicleId);
    }
  }

  // Match active contract (for TVDE earnings platforms, NEVER attach a contract solely by vehicle!)
  const isTvdeEarningsPlatform = ['uber', 'bolt', 'uber_eats'].includes(platform);
  const matchedContract =
    resolvedContract ||
    contracts.find((ct) => {
      if (ct.deletedAt || ct.status === 'cancelled') return false;
      const openEnded = Boolean(ct.indefiniteDuration || ct.autoRenew || ct.status === 'active');
      if (ct.startDate > recordDate || (!openEnded && ct.endDate && ct.endDate < recordDate)) return false;
      return (
        (resolvedDriver &&
          (ct.clientId === resolvedDriver.id ||
            (resolvedDriver.partyId && ct.primaryDriverPartyId === resolvedDriver.partyId) ||
            isSamePersonName(ct.clientName, resolvedDriver.name))) ||
        (!isTvdeEarningsPlatform && resolvedVehicle && ct.vehicleId === resolvedVehicle.id)
      );
    });

  if (!resolvedDriver) {
    return {
      matchedVehicleId: resolvedVehicle?.id,
      vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
      matchedContractId: matchedContract?.id,
      matchedContractNumber: matchedContract?.contractNumber,
      attributionStatus: 'unattributed',
      attributionReason: 'Motorista não identificado automaticamente — marcado como Por atribuir.',
    };
  }

  return {
    matchedVehicleId: resolvedVehicle?.id,
    vehiclePlate: resolvedVehicle?.plate || vehiclePlate,
    matchedDriverId: resolvedDriver.id,
    driverName: resolvedDriver.name,
    matchedContractId: matchedContract?.id,
    matchedContractNumber: matchedContract?.contractNumber,
    attributionStatus: 'attributed',
    attributionReason: reason || `Atribuído a ${resolvedDriver.name}.`,
  };
}

export interface DeduplicatedImportBatchResult {
  newRecords: IntegrationRecord[];
  duplicateCount: number;
  unattributedCount: number;
  preservedValidatedCount: number;
}

/**
 * Imports connector rows with strict deduplication:
 * - Already imported movements (same externalHash) are skipped without duplicating or overwriting validated records.
 * - Attributed via timestamp/cards/codes; ambiguous rows become `attributionStatus: 'unattributed'`.
 */
export function prepareDeduplicatedConnectorImport(params: {
  platform: IntegrationPlatform;
  sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
  fileName?: string;
  sourceDocumentUrl?: string;
  sourceDocumentMime?: string;
  supplierInvoiceId?: string;
  supplierInvoiceNumber?: string;
  companyAccountLabel?: string;
  actorName: string;
  ownerId: string;
  rows: Array<Partial<IntegrationRecord> & { recordTime?: string }>;
  existingRecords: IntegrationRecord[];
  vehicles: Vehicle[];
  drivers: Client[];
  driverAssignments: DriverVehicleAssignment[];
  cardAssignments: FleetCardAssignment[];
  contracts: Contract[];
}): DeduplicatedImportBatchResult {
  const existingByHash = new Map<string, IntegrationRecord>();
  for (const r of params.existingRecords) {
    if (!r.deletedAt) {
      existingByHash.set(r.externalHash, r);
    }
  }
  const seenInBatch = new Set<string>();
  const newRecords: IntegrationRecord[] = [];
  let duplicateCount = 0;
  let preservedValidatedCount = 0;
  let unattributedCount = 0;
  const importedAt = new Date().toISOString();

  params.rows.forEach((raw, idx) => {
    const dt = normalizeOccurredAt(raw.occurredAt || raw.recordDate, raw.recordTime);
    const grossAmount = round2(raw.grossAmount ?? raw.netAmount ?? 0);
    const netAmount = round2(raw.netAmount ?? raw.grossAmount ?? 0);

    const hash = computeConnectorDedupHash(params.platform, {
      ...raw,
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
      grossAmount,
      netAmount,
    });

    if (existingByHash.has(hash) || seenInBatch.has(hash)) {
      duplicateCount++;
      const prev = existingByHash.get(hash);
      if (prev && (prev.matchStatus === 'approved' || prev.attributionStatus === 'manual_override')) {
        preservedValidatedCount++;
      }
      return;
    }
    seenInBatch.add(hash);

    const attr = attributeMovementByTimestamp({
      platform: params.platform,
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
      vehiclePlate: raw.vehiclePlate,
      driverExternalCode: raw.driverExternalCode,
      driverName: raw.driverName,
      cardOrIdentifier: raw.cardOrIdentifier,
      vehicles: params.vehicles,
      drivers: params.drivers,
      driverAssignments: params.driverAssignments,
      cardAssignments: params.cardAssignments,
      contracts: params.contracts,
    });

    if (attr.attributionStatus === 'unattributed') {
      unattributedCount++;
    }

    const isCostPlatform = ['prio', 'prio_electric', 'galp', 'via_verde'].includes(params.platform);

    newRecords.push({
      id: `irec_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      platform: params.platform,
      sourceType: params.sourceType,
      externalHash: hash,
      externalId: raw.externalId,
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
      periodStart: raw.periodStart,
      periodEnd: raw.periodEnd,
      vehiclePlate: attr.vehiclePlate || raw.vehiclePlate,
      matchedVehicleId: attr.matchedVehicleId,
      driverName: attr.driverName || raw.driverName,
      driverExternalCode: raw.driverExternalCode,
      matchedDriverId: attr.matchedDriverId,
      matchedContractId: attr.matchedContractId,
      matchedContractNumber: attr.matchedContractNumber,
      grossAmount,
      feeOrCommission: raw.feeOrCommission !== undefined ? round2(raw.feeOrCommission) : undefined,
      tips: raw.tips !== undefined ? round2(raw.tips) : undefined,
      incentives: raw.incentives !== undefined ? round2(raw.incentives) : undefined,
      adjustments: raw.adjustments !== undefined ? round2(raw.adjustments) : undefined,
      netAmount,
      tripsCount: raw.tripsCount,
      fuelLiters: raw.fuelLiters,
      electricKwh: raw.electricKwh,
      fuelTypeLabel: raw.fuelTypeLabel,
      cardOrIdentifier: raw.cardOrIdentifier,
      stationOrLocation: raw.stationOrLocation,
      tollOrParkingType: raw.tollOrParkingType,
      paymentStatus: raw.paymentStatus,
      bankReconciled: raw.bankReconciled,
      odometerKm: raw.odometerKm,
      attributionStatus: attr.attributionStatus,
      attributionReason: attr.attributionReason,
      costBearer: isCostPlatform ? (raw.costBearer || 'driver') : undefined,
      sourceDocumentName: raw.sourceDocumentName || params.fileName,
      sourceDocumentUrl: raw.sourceDocumentUrl || params.sourceDocumentUrl,
      sourceDocumentMime: raw.sourceDocumentMime || params.sourceDocumentMime,
      supplierInvoiceId: raw.supplierInvoiceId || params.supplierInvoiceId,
      supplierInvoiceNumber: raw.supplierInvoiceNumber || params.supplierInvoiceNumber,
      companyAccountLabel: raw.companyAccountLabel || params.companyAccountLabel,
      importedBy: params.actorName,
      importedAt,
      matchStatus: attr.attributionStatus === 'attributed' ? 'matched' : 'unmatched',
      divergenceReason: attr.attributionStatus === 'unattributed' ? attr.attributionReason : undefined,
      notes: raw.notes,
      ownerId: params.ownerId,
    });
  });

  return {
    newRecords,
    duplicateCount,
    unattributedCount,
    preservedValidatedCount,
  };
}

export interface TvdeFleetRuleDefaults {
  vatPct?: number;
  tenantFeePct?: number;
  slotWeeklyFee?: number;
}

export interface DriverOtherExpenseItem {
  id: string;
  date: string;
  category: 'fine' | 'toll' | 'fuel' | 'damage' | 'maintenance' | 'insurance' | 'other';
  source: 'traffic_fines_tolls' | 'finance_transaction' | 'integration_record';
  description: string;
  reference?: string;
  vehiclePlate?: string;
  amount: number;
  companyId?: string;
}

export interface WeeklySettlementCalculationInput {
  driver: Client;
  periodStart: string;
  periodEnd: string;
  records: IntegrationRecord[];
  /** Optional cross-module & cross-company sources for full expense discovery */
  contracts?: Contract[];
  driverAssignments?: DriverVehicleAssignment[];
  fleetCardAssignments?: FleetCardAssignment[];
  trafficFinesTolls?: TrafficFineToll[];
  transactions?: Transaction[];
  /** Optional explicit overrides for weeklyRent / SAF commission / adjustments / advances */
  weeklyRentOverride?: number;
  safCommissionAmountOverride?: number;
  safCommissionPctOverride?: number;
  advances?: number;
  approvedFinesCost?: number;
  discounts?: number;
  otherAdjustments?: number;
  previousBalance?: number;
  platformCommissionAlreadyDeducted?: boolean;
  fleetDefaults?: TvdeFleetRuleDefaults;
}

export interface WeeklySettlementCalculationOutput {
  driverId: string;
  driverName: string;
  vehiclePlate: string;
  periodStart: string;
  periodEnd: string;
  tvdeCategory: 'slot' | 'locatario';
  uberNet: number;
  boltNet: number;
  uberEatsNet: number;
  totalPlatformRevenue: number;
  earningsSourcesLabel: string;
  platformFeesInformational: number;
  platformCommissionAlreadyDeducted: boolean;
  safCommissionAmount: number;
  weeklyRent: number;
  slotWeeklyFee: number;
  vatPct: number;
  vatAmount: number;
  tenantAdminFeePct: number;
  tenantAdminFeeAmount: number;
  rentAndCommissionTotal: number;
  prioFuelDriverCost: number;
  prioElectricDriverCost: number;
  viaVerdeDriverCost: number;
  otherDriverExpensesTotal: number;
  safBorneExpensesTotal: number;
  driverRechargedExpensesTotal: number;
  advances: number;
  approvedFinesCost: number;
  discounts: number;
  otherAdjustments: number;
  totalDeductions: number;
  deductionTags: string[];
  deductionSummaryLabel: string;
  finalBalance: number; // > 0 => pagar ao motorista; < 0 => receber do motorista
  settlementAccountType: 'payable' | 'receivable' | 'zero';
  attributedMovements: IntegrationRecord[];
  unattributedMovements: IntegrationRecord[];
  otherExpenseItems: DriverOtherExpenseItem[];
  resolvedCardCodes: string[];
  resolvedPlates: string[];
}

/**
 * Computes a weekly TVDE Driver Settlement cleanly:
 * - Respects `platformCommissionAlreadyDeducted` so platform fees are NEVER deducted twice.
 * - Separates SAF-borne expenses (`costBearer === 'saf'`) from driver-recharged expenses (`costBearer !== 'saf'`).
 * - Discovers driver expenses across Via Verde, PRIO Frota, PRIO Electric, Galp, Traffic Fines/Tolls,
 *   and Financeiro receivable debits — resolving links via Contracts (attached fleet cards + vehicle plate),
 *   FleetCardAssignments, DriverAssignments, and cross-company records.
 * - Lists remaining unattributed movements separately without silently charging the driver.
 */
export function computeWeeklyDriverSettlementFromRecords(
  input: WeeklySettlementCalculationInput
): WeeklySettlementCalculationOutput {
  const { driver, periodStart, periodEnd, records } = input;
  const tp = driver.tvdeProfile || {};
  const alreadyDeducted =
    input.platformCommissionAlreadyDeducted ?? tp.platformCommissionAlreadyDeducted ?? true;

  const driverNameNorm = normPersonName(driver.name);

  // 1. Resolve driver's active/overlapping Contracts, Fleet Cards, Vehicle IDs, and Vehicle Plates
  const overlappingContracts = (input.contracts || []).filter((c) => {
    if (c.deletedAt || c.status === 'cancelled') return false;
    const belongsToDriver =
      c.clientId === driver.id ||
      (driver.partyId &&
        (c.partyId === driver.partyId ||
          c.responsibleDriverPartyId === driver.partyId ||
          c.primaryDriverPartyId === driver.partyId)) ||
      isSamePersonName(c.clientName, driver.name) ||
      isSamePersonName(c.responsibleDriverName, driver.name) ||
      isSamePersonName(c.primaryDriverName, driver.name);
    if (!belongsToDriver) return false;
    const cStart = (c.startDate || '').slice(0, 10);
    if (c.status === 'active') {
      return !cStart || cStart <= periodEnd;
    }
    if ((c.indefiniteDuration || c.autoRenew) && c.status !== 'completed') {
      return !cStart || cStart <= periodEnd;
    }
    const cEnd = (c.endDate || '9999-12-31').slice(0, 10);
    return (!cStart || cStart <= periodEnd) && (!cEnd || cEnd >= periodStart);
  });

  const driverContractIds = new Set(overlappingContracts.map((c) => c.id));

  const overlappingAssignments = (input.driverAssignments || []).filter((a) => {
    if (a.deletedAt) return false;
    if (a.driverId !== driver.id && !isSamePersonName(a.driverName, driver.name)) {
      return false;
    }
    if (a.active) return true;
    const aStart = (a.startDateTime || '').slice(0, 10);
    const aEnd = (a.endDateTime || '9999-12-31').slice(0, 10);
    return (!aStart || aStart <= periodEnd) && (!aEnd || aEnd >= periodStart);
  });

  const isCardOverlapping = (fc: FleetCardAssignment) => {
    if (fc.active) return true;
    const fStart = (fc.startDateTime || '').slice(0, 10);
    const fEnd = (fc.endDateTime || '9999-12-31').slice(0, 10);
    return (!fStart || fStart <= periodEnd) && (!fEnd || fEnd >= periodStart);
  };

  const directDriverFleetCards = (input.fleetCardAssignments || []).filter((fc) => {
    if (fc.deletedAt) return false;
    const matchesDriver =
      fc.driverId === driver.id ||
      (fc.contractId && driverContractIds.has(fc.contractId)) ||
      isSamePersonName(fc.driverName, driver.name);
    return matchesDriver && isCardOverlapping(fc);
  });

  const plateDisplayList: string[] = [];
  const driverPlateKeys = new Set<string>();
  const driverVehicleIds = new Set<string>();
  const registerPlate = (plate?: string) => {
    const k = normPlate(plate);
    if (!k) return;
    if (!driverPlateKeys.has(k)) {
      driverPlateKeys.add(k);
      plateDisplayList.push((plate || '').trim().toUpperCase());
    }
  };
  const registerVehicleId = (vid?: string) => {
    if (vid && vid.trim()) driverVehicleIds.add(vid.trim());
  };

  registerPlate(tp.currentVehiclePlate);
  registerVehicleId(tp.currentVehicleId);
  for (const c of overlappingContracts) {
    registerPlate(c.vehiclePlate);
    registerVehicleId(c.vehicleId);
  }
  for (const a of overlappingAssignments) {
    registerPlate(a.vehiclePlate);
    registerVehicleId(a.vehicleId);
  }
  for (const fc of directDriverFleetCards) {
    registerPlate(fc.vehiclePlate);
    registerVehicleId(fc.vehicleId);
  }

  // Also include Via Verde OBUs (and unassigned vehicle fleet cards) attached to the driver's vehicle plate/ID!
  const vehicleLinkedFleetCards = (input.fleetCardAssignments || []).filter((fc) => {
    if (fc.deletedAt || !isCardOverlapping(fc)) return false;
    const matchesVeh =
      (fc.vehiclePlate && driverPlateKeys.has(normPlate(fc.vehiclePlate))) ||
      (fc.vehicleId && driverVehicleIds.has(fc.vehicleId));
    if (!matchesVeh) return false;
    // Via Verde OBUs are always bound to the vehicle; PRIO/Galp only if not assigned to another driver
    if (fc.provider === 'via_verde') return true;
    return !fc.driverId || fc.driverId === driver.id || isSamePersonName(fc.driverName, driver.name);
  });

  const driverFleetCardsMap = new Map<string, FleetCardAssignment>();
  for (const fc of [...directDriverFleetCards, ...vehicleLinkedFleetCards]) {
    driverFleetCardsMap.set(fc.id, fc);
  }
  const driverFleetCards = Array.from(driverFleetCardsMap.values());

  const resolvedCardCodes: string[] = [];
  const resolvedCardNormSet = new Set<string>();
  const registerCard = (code?: string) => {
    const raw = (code || '').trim();
    const cleaned = normCardKey(stripCardProviderSuffix(raw));
    if (!cleaned || cleaned.length < 4) return;
    if (!resolvedCardNormSet.has(cleaned)) {
      resolvedCardNormSet.add(cleaned);
      resolvedCardCodes.push(raw);
    }
  };
  for (const c of overlappingContracts) {
    registerCard(c.fuelCardNumber);
    registerCard(c.electricCardNumber);
  }
  for (const fc of driverFleetCards) {
    registerCard(fc.cardOrIdentifier);
  }

  const matchesCardForDriver = (cardOrId?: string) => {
    if (!cardOrId || resolvedCardCodes.length === 0) return false;
    return resolvedCardCodes.some((known) => cardsMatch(known, cardOrId));
  };

  // 1B. Identify fuel/electric cards explicitly assigned to OTHER drivers so plate fallback NEVER steals another driver's PRIO card!
  const otherDriversCardCodes: string[] = [];
  const otherCardNormSet = new Set<string>();
  const registerOtherCard = (code?: string) => {
    const raw = (code || '').trim();
    const cleaned = normCardKey(stripCardProviderSuffix(raw));
    if (!cleaned || cleaned.length < 4) return;
    if (matchesCardForDriver(raw) || otherCardNormSet.has(cleaned)) return;
    otherCardNormSet.add(cleaned);
    otherDriversCardCodes.push(raw);
  };
  for (const fc of input.fleetCardAssignments || []) {
    if (fc.deletedAt || fc.provider === 'via_verde') continue;
    const isThisDriver =
      fc.driverId === driver.id ||
      (fc.contractId && driverContractIds.has(fc.contractId)) ||
      isSamePersonName(fc.driverName, driver.name);
    if (isThisDriver) continue;
    if (isCardOverlapping(fc) && fc.driverId) {
      registerOtherCard(fc.cardOrIdentifier);
    }
  }
  for (const c of input.contracts || []) {
    if (c.deletedAt || c.status === 'cancelled') continue;
    if (
      driverContractIds.has(c.id) ||
      c.clientId === driver.id ||
      isSamePersonName(c.clientName, driver.name) ||
      isSamePersonName(c.responsibleDriverName, driver.name) ||
      isSamePersonName(c.primaryDriverName, driver.name)
    ) {
      continue;
    }
    const isOverlapping =
      c.status === 'active' ||
      ((!(c.startDate || '').slice(0, 10) || (c.startDate || '').slice(0, 10) <= periodEnd) &&
        (!(c.endDate || '').slice(0, 10) || (c.endDate || '').slice(0, 10) >= periodStart));
    if (isOverlapping) {
      registerOtherCard(c.fuelCardNumber);
      registerOtherCard(c.electricCardNumber);
    }
  }

  const cardBelongsToOtherDriver = (cardOrId?: string) => {
    if (!cardOrId || otherDriversCardCodes.length === 0) return false;
    return otherDriversCardCodes.some((otherCode) => cardsMatch(otherCode, cardOrId));
  };

  // Driver external platform codes (Uber / Bolt / Uber Eats UUIDs)
  const driverExternalCodes = new Set(
    [tp.uberCode, tp.boltCode, tp.uberEatsCode]
      .map((c) => normCode(c))
      .filter((c) => c.length >= 4)
  );

  const driverEmailLower = (driver.email || '').trim().toLowerCase();

  // 2. Filter & semantically deduplicate IntegrationRecords in period using operational TVDE week date
  const rawInPeriod = records.filter((r) => {
    if (r.deletedAt || r.matchStatus === 'ignored') return false;
    const opDate = getOperationalRecordDate(r);
    return Boolean(opDate && opDate >= periodStart && opDate <= periodEnd);
  });
  const inPeriod = deduplicateOperationalIntegrationRecords(rawInPeriod).unique;

  const driverAttributed: IntegrationRecord[] = [];
  const attributedIds = new Set<string>();
  const seenDriverTvdeStatement = new Set<string>();

  for (const r of inPeriod) {
    const isTvdePlatform = ['uber', 'bolt', 'uber_eats'].includes(r.platform);
    const isFuelCardPlatform = ['prio', 'prio_electric', 'galp'].includes(r.platform);
    const isExpensePlatform = isFuelCardPlatform || r.platform === 'via_verde';

    const emailConflictsDriver = isTvdePlatform && hasEmailConflict(r.notes, driver.email);
    const samePersonByRecordName = !emailConflictsDriver && isSamePersonName(r.driverName, driver.name);
    const matchedOwnContract = Boolean(r.matchedContractId && driverContractIds.has(r.matchedContractId));
    // CRITICAL: Contracts link EXPENSES (PRIO/Via Verde/Galp) to a driver — NEVER Uber/Bolt/Eats earnings!
    const matchedOwnExpenseContract = isExpensePlatform && matchedOwnContract;
    const isManualOverrideOtherDriver = Boolean(
      r.attributionStatus === 'manual_override' && r.matchedDriverId && r.matchedDriverId !== driver.id
    );

    const isExplicitDriverMatch =
      !isManualOverrideOtherDriver &&
      (r.matchedDriverId === driver.id ||
        (Boolean(r.matchedDriverId) && samePersonByRecordName && !emailConflictsDriver) ||
        matchedOwnExpenseContract) &&
      r.attributionStatus !== 'unattributed';
    const assignedToOtherDriver = Boolean(
      r.matchedDriverId &&
        r.matchedDriverId !== driver.id &&
        !samePersonByRecordName &&
        (!matchedOwnExpenseContract || isManualOverrideOtherDriver) &&
        r.attributionStatus !== 'unattributed'
    );

    const isExternalCodeMatch =
      isTvdePlatform &&
      !assignedToOtherDriver &&
      !emailConflictsDriver &&
      Boolean(r.driverExternalCode && driverExternalCodes.has(normCode(r.driverExternalCode)));

    // Fuel/Electric card explicitly on this driver's contract/assignments wins over stale auto-attribution
    const isCardMatch =
      isExpensePlatform &&
      matchesCardForDriver(r.cardOrIdentifier) &&
      (!assignedToOtherDriver ||
        (isFuelCardPlatform && !isManualOverrideOtherDriver && r.attributionStatus !== 'manual_override'));

    const isContractMatch = isExpensePlatform && !assignedToOtherDriver && matchedOwnExpenseContract;

    // Fuel/Electric cards follow the driver/contract, NOT vehicle plate when card is assigned to another driver!
    const cardOwnedElsewhere = isFuelCardPlatform && cardBelongsToOtherDriver(r.cardOrIdentifier);
    const isPlateOrVehicleMatch =
      isExpensePlatform &&
      !assignedToOtherDriver &&
      !cardOwnedElsewhere &&
      ((driverPlateKeys.size > 0 && driverPlateKeys.has(normPlate(r.vehiclePlate))) ||
        Boolean(r.matchedVehicleId && driverVehicleIds.has(r.matchedVehicleId)));

    const isNameMatch =
      !assignedToOtherDriver &&
      !emailConflictsDriver &&
      samePersonByRecordName &&
      (!r.matchedDriverId || isTvdePlatform || isExpensePlatform);

    const isEmailNoteMatch =
      !isNameMatch &&
      isTvdePlatform &&
      !assignedToOtherDriver &&
      !r.matchedDriverId &&
      driverEmailLower.length >= 5 &&
      driverEmailLower.includes('@') &&
      (r.notes || '').toLowerCase().includes(driverEmailLower);

    if (
      isExplicitDriverMatch ||
      isExternalCodeMatch ||
      isCardMatch ||
      isContractMatch ||
      isPlateOrVehicleMatch ||
      isNameMatch ||
      isEmailNoteMatch
    ) {
      // Extra guard: never double-count the exact same weekly Uber/Bolt/Eats statement for the same driver
      // even if one copy lacked UUID or had a slightly different name spelling.
      if (isTvdePlatform) {
        const grossKey = round2(Number(r.grossAmount) || 0).toFixed(2);
        const netKey = round2(Number(r.netAmount ?? r.grossAmount) || 0).toFixed(2);
        const stmtKey = `${r.platform}|${grossKey}|${netKey}`;
        if (seenDriverTvdeStatement.has(stmtKey)) {
          continue;
        }
        seenDriverTvdeStatement.add(stmtKey);
      }
      driverAttributed.push(r);
      attributedIds.add(r.id);
    }
  }

  // Remaining unattributed expense records relevant to THIS driver only (exclude other drivers' cards and unrelated fleet-wide card-only rows)
  const unattributedForReview = inPeriod.filter((r) => {
    if (attributedIds.has(r.id) || r.attributionStatus !== 'unattributed') return false;
    if (r.matchedDriverId && r.matchedDriverId !== driver.id && !isSamePersonName(r.driverName, driver.name)) {
      return false;
    }
    if (cardBelongsToOtherDriver(r.cardOrIdentifier)) return false;
    const matchesPlate =
      Boolean(normPlate(r.vehiclePlate) && driverPlateKeys.has(normPlate(r.vehiclePlate))) ||
      Boolean(r.matchedVehicleId && driverVehicleIds.has(r.matchedVehicleId));
    const matchesCard = matchesCardForDriver(r.cardOrIdentifier);
    const matchesName = isSamePersonName(r.driverName, driver.name);
    const matchesCode = Boolean(r.driverExternalCode && driverExternalCodes.has(normCode(r.driverExternalCode)));
    return matchesPlate || matchesCard || matchesName || matchesCode;
  });

  let uberNet = 0;
  let boltNet = 0;
  let uberEatsNet = 0;
  let platformFeesInformational = 0;
  let prioFuelDriverCost = 0;
  let prioElectricDriverCost = 0;
  let viaVerdeDriverCost = 0;
  let safBorneExpensesTotal = 0;

  const coveredTxIds = new Set<string>();
  const tollSignatures = new Set<string>();

  for (const r of driverAttributed) {
    if (r.linkedTransactionId) coveredTxIds.add(r.linkedTransactionId);
    if (r.billedToClientTxId) coveredTxIds.add(r.billedToClientTxId);
    if (r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats') {
      const fee = Math.abs(Number(r.feeOrCommission) || 0);
      platformFeesInformational = round2(platformFeesInformational + fee);
      const rev = alreadyDeducted
        ? Number(r.netAmount ?? r.grossAmount) || 0
        : round2((Number(r.grossAmount) || 0) - fee);
      if (r.platform === 'uber') uberNet = round2(uberNet + rev);
      else if (r.platform === 'bolt') boltNet = round2(boltNet + rev);
      else uberEatsNet = round2(uberEatsNet + rev);
    } else if (['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform)) {
      const amt = Math.abs(Number(r.netAmount || r.grossAmount) || 0);
      if (r.costBearer === 'saf') {
        safBorneExpensesTotal = round2(safBorneExpensesTotal + amt);
        continue;
      }
      if (r.platform === 'via_verde') {
        viaVerdeDriverCost = round2(viaVerdeDriverCost + amt);
        tollSignatures.add(`${r.recordDate}:${normPlate(r.vehiclePlate)}:${amt.toFixed(2)}`);
      } else if (r.platform === 'prio_electric' || (r.electricKwh && r.electricKwh > 0)) {
        prioElectricDriverCost = round2(prioElectricDriverCost + amt);
      } else {
        prioFuelDriverCost = round2(prioFuelDriverCost + amt);
      }
    }
  }

  // 3. Pull Traffic Fines & Tolls (Multas e Portagens) for this driver/vehicle in period
  const otherExpenseItems: DriverOtherExpenseItem[] = [];
  let autoFinesCost = 0;

  for (const f of input.trafficFinesTolls || []) {
    if (f.deletedAt) continue;
    if (f.status === 'cancelled' || f.status === 'archived' || f.chargeTarget === 'company_absorbed') {
      continue;
    }
    const fDate = (f.infractionDateTime || f.dueDate || '').slice(0, 10);
    if (!fDate || fDate < periodStart || fDate > periodEnd) continue;

    const assignedToOther = Boolean(
      f.identifiedDriverId &&
        f.identifiedDriverId !== driver.id &&
        !isSamePersonName(f.identifiedDriverName, driver.name) &&
        !(f.contractId && driverContractIds.has(f.contractId))
    );
    if (assignedToOther) continue;

    const matchesDriver =
      f.identifiedDriverId === driver.id ||
      (f.contractId && driverContractIds.has(f.contractId)) ||
      isSamePersonName(f.identifiedDriverName, driver.name) ||
      (!f.identifiedDriverId &&
        ((driverPlateKeys.size > 0 && driverPlateKeys.has(normPlate(f.vehiclePlate))) ||
          Boolean(f.vehicleId && driverVehicleIds.has(f.vehicleId))));
    if (!matchesDriver) continue;

    const chargeAmt = round2(Math.abs(Number(f.totalToCharge ?? f.amount) || 0));
    if (chargeAmt <= 0) continue;
    if (f.receivableTxId) coveredTxIds.add(f.receivableTxId);

    if (f.recordType === 'toll') {
      const sig = `${fDate}:${normPlate(f.vehiclePlate)}:${chargeAmt.toFixed(2)}`;
      if (tollSignatures.has(sig)) continue;
      tollSignatures.add(sig);
      viaVerdeDriverCost = round2(viaVerdeDriverCost + chargeAmt);
      otherExpenseItems.push({
        id: `tft_${f.id}`,
        date: fDate,
        category: 'toll',
        source: 'traffic_fines_tolls',
        description: `${f.authority || 'Via Verde / Portagem'} — ${f.location || f.description || f.processNumber}`,
        reference: f.processNumber,
        vehiclePlate: f.vehiclePlate,
        amount: chargeAmt,
        companyId: f.companyId,
      });
    } else {
      autoFinesCost = round2(autoFinesCost + chargeAmt);
      otherExpenseItems.push({
        id: `tft_${f.id}`,
        date: fDate,
        category: 'fine',
        source: 'traffic_fines_tolls',
        description: `Multa (${f.authority || 'Trânsito'}) — ${f.description || f.processNumber}`,
        reference: f.processNumber,
        vehiclePlate: f.vehiclePlate,
        amount: chargeAmt,
        companyId: f.companyId,
      });
    }
  }

  // 4. Pull Other Driver Expenses from Financeiro (Contas a Receber / Débitos de despesas do motorista)
  let otherDriverExpensesTotal = 0;
  for (const tx of input.transactions || []) {
    if (tx.deletedAt || tx.status === 'cancelled') continue;
    if (coveredTxIds.has(tx.id)) continue;
    const matchesTxDriver =
      tx.clientId === driver.id ||
      (tx.contractId && driverContractIds.has(tx.contractId)) ||
      isSamePersonName(tx.clientName, driver.name);
    if (!matchesTxDriver) continue;
    if (tx.type !== 'income') continue; // receivable / charge to driver
    if (
      tx.sourceDocType === 'tvde_settlement' ||
      tx.category === 'deposit' ||
      tx.category === 'rental' ||
      tx.category === 'tvde_uber' ||
      tx.category === 'tvde_bolt' ||
      tx.category === 'tvde_eats'
    ) {
      continue;
    }
    const txDate = (tx.date || tx.competenceDate || '').slice(0, 10);
    if (!txDate || txDate < periodStart || txDate > periodEnd) continue;
    const amt = round2(Math.abs(Number(tx.amount) || 0));
    if (amt <= 0) continue;

    if (tx.category === 'tolls') {
      const sig = `${txDate}:${normPlate(tx.vehiclePlate)}:${amt.toFixed(2)}`;
      if (tollSignatures.has(sig)) continue;
      tollSignatures.add(sig);
      viaVerdeDriverCost = round2(viaVerdeDriverCost + amt);
      otherExpenseItems.push({
        id: `tx_${tx.id}`,
        date: txDate,
        category: 'toll',
        source: 'finance_transaction',
        description: tx.description || 'Portagem / Via Verde (Financeiro)',
        reference: tx.reference,
        vehiclePlate: tx.vehiclePlate,
        amount: amt,
        companyId: tx.companyId,
      });
    } else if (tx.category === 'fuel') {
      prioFuelDriverCost = round2(prioFuelDriverCost + amt);
      otherExpenseItems.push({
        id: `tx_${tx.id}`,
        date: txDate,
        category: 'fuel',
        source: 'finance_transaction',
        description: tx.description || 'Combustível (Financeiro)',
        reference: tx.reference,
        vehiclePlate: tx.vehiclePlate,
        amount: amt,
        companyId: tx.companyId,
      });
    } else {
      otherDriverExpensesTotal = round2(otherDriverExpensesTotal + amt);
      const descLower = (tx.description || '').toLowerCase();
      const cat: DriverOtherExpenseItem['category'] =
        descLower.includes('multa') || descLower.includes('coima')
          ? 'fine'
          : tx.category === 'maintenance' || tx.category === 'tires' || tx.category === 'parts'
            ? 'maintenance'
            : tx.category === 'insurance'
              ? 'insurance'
              : 'other';
      otherExpenseItems.push({
        id: `tx_${tx.id}`,
        date: txDate,
        category: cat,
        source: 'finance_transaction',
        description: tx.description || `Despesa (${tx.category})`,
        reference: tx.reference,
        vehiclePlate: tx.vehiclePlate,
        amount: amt,
        companyId: tx.companyId,
      });
    }
  }

  const totalPlatformRevenue = round2(uberNet + boltNet + uberEatsNet);
  const tvdeCategory: 'slot' | 'locatario' =
    tp.tvdeCategory ||
    ((tp.slotWeeklyFee ?? 0) > 0 && (tp.weeklyRent ?? 0) <= 0 ? 'slot' : 'locatario');

  const contractWeeklyRentFallback =
    overlappingContracts.find((c) => c.billingCycle === 'weekly' && (Number(c.rateAmount) || 0) > 0)
      ?.rateAmount || 0;

  const weeklyRent =
    tvdeCategory === 'slot'
      ? round2(input.weeklyRentOverride ?? 0)
      : round2(
          input.weeklyRentOverride ??
            ((tp.weeklyRent ?? 0) > 0 ? Number(tp.weeklyRent) : contractWeeklyRentFallback)
        );

  const slotWeeklyFee =
    tvdeCategory === 'slot'
      ? round2(tp.slotWeeklyFee ?? input.fleetDefaults?.slotWeeklyFee ?? 0)
      : 0;

  let safCommissionAmount = 0;
  if (input.safCommissionAmountOverride !== undefined) {
    safCommissionAmount = round2(input.safCommissionAmountOverride);
  } else {
    const pct =
      input.safCommissionPctOverride ??
      (tvdeCategory === 'slot'
        ? 0
        : tp.billingModel === 'rent'
          ? 0
          : tp.companyPct ?? 0);
    safCommissionAmount = round2(totalPlatformRevenue * (pct / 100));
  }

  const vatPct =
    tp.tvdeVatPct !== undefined
      ? Math.max(0, Number(tp.tvdeVatPct) || 0)
      : Math.max(0, Number(input.fleetDefaults?.vatPct) || 0);
  const vatAmount =
    vatPct > 0 && totalPlatformRevenue > 0
      ? round2(totalPlatformRevenue * (vatPct / 100))
      : 0;

  const tenantAdminFeePct =
    tvdeCategory === 'locatario'
      ? tp.tenantAdminFeePct !== undefined
        ? Math.max(0, Number(tp.tenantAdminFeePct) || 0)
        : Math.max(0, Number(input.fleetDefaults?.tenantFeePct) || 0)
      : 0;
  const tenantAdminFeeAmount =
    tenantAdminFeePct > 0 && totalPlatformRevenue > 0
      ? round2(totalPlatformRevenue * (tenantAdminFeePct / 100))
      : 0;

  const rentAndCommissionTotal = round2(
    weeklyRent + slotWeeklyFee + safCommissionAmount + tenantAdminFeeAmount
  );
  const driverRechargedExpensesTotal = round2(
    prioFuelDriverCost + prioElectricDriverCost + viaVerdeDriverCost + otherDriverExpensesTotal
  );
  const advances = round2(input.advances || 0);
  const approvedFinesCost = round2(
    input.approvedFinesCost !== undefined && input.approvedFinesCost > 0
      ? input.approvedFinesCost
      : autoFinesCost
  );
  const discounts = round2(input.discounts || 0);
  const otherAdjustments = round2(input.otherAdjustments || 0);
  const prevBal = round2(input.previousBalance || 0);

  const totalDeductions = round2(
    rentAndCommissionTotal +
      vatAmount +
      driverRechargedExpensesTotal +
      advances +
      approvedFinesCost +
      discounts +
      (otherAdjustments < 0 ? Math.abs(otherAdjustments) : 0)
  );

  const finalBalance = round2(
    totalPlatformRevenue -
      rentAndCommissionTotal -
      vatAmount -
      driverRechargedExpensesTotal -
      advances -
      approvedFinesCost -
      discounts +
      otherAdjustments +
      prevBal
  );

  const earningsSources: string[] = [];
  if (Math.abs(uberNet) > 0.009) earningsSources.push('Uber');
  if (Math.abs(boltNet) > 0.009) earningsSources.push('Bolt');
  if (Math.abs(uberEatsNet) > 0.009) earningsSources.push('Eats');
  const earningsSourcesLabel = earningsSources.length > 0 ? earningsSources.join(' + ') : 'Ganhos';

  const deductionTags: string[] = [];
  if (weeklyRent > 0.009) deductionTags.push('Alug');
  if (advances > 0.009) deductionTags.push('Emp');
  if (prioFuelDriverCost > 0.009) deductionTags.push('Comb');
  if (prioElectricDriverCost > 0.009) deductionTags.push('Energ');
  if (viaVerdeDriverCost > 0.009) deductionTags.push('Port');
  if (slotWeeklyFee > 0.009 || safCommissionAmount > 0.009 || tenantAdminFeeAmount > 0.009) {
    deductionTags.push('Taxa');
  }
  if (vatAmount > 0.009) deductionTags.push('IVA');
  if (approvedFinesCost > 0.009) deductionTags.push('Mult');
  if (otherDriverExpensesTotal > 0.009) deductionTags.push('Outr');
  if (discounts > 0.009 || otherAdjustments < -0.009) deductionTags.push('Desc');

  const deductionSummaryLabel =
    deductionTags.length === 0
      ? 'Sem descontos'
      : deductionTags.length <= 3
        ? deductionTags.join(' + ')
        : `${deductionTags.slice(0, 3).join(' + ')} (+${deductionTags.length - 3})`;

  const plateFromExpenseRecords = driverAttributed.find(
    (r) => r.vehiclePlate && ['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform)
  )?.vehiclePlate;
  const plateFromAnyRecord = driverAttributed.find((r) => r.vehiclePlate)?.vehiclePlate;
  const plateFromRecords =
    plateDisplayList[0] ||
    tp.currentVehiclePlate ||
    plateFromExpenseRecords ||
    plateFromAnyRecord ||
    '—';

  return {
    driverId: driver.id,
    driverName: driver.name,
    vehiclePlate: plateFromRecords,
    periodStart,
    periodEnd,
    tvdeCategory,
    uberNet,
    boltNet,
    uberEatsNet,
    totalPlatformRevenue,
    earningsSourcesLabel,
    platformFeesInformational,
    platformCommissionAlreadyDeducted: alreadyDeducted,
    safCommissionAmount,
    weeklyRent,
    slotWeeklyFee,
    vatPct,
    vatAmount,
    tenantAdminFeePct,
    tenantAdminFeeAmount,
    rentAndCommissionTotal,
    prioFuelDriverCost,
    prioElectricDriverCost,
    viaVerdeDriverCost,
    otherDriverExpensesTotal,
    safBorneExpensesTotal,
    driverRechargedExpensesTotal,
    advances,
    approvedFinesCost,
    discounts,
    otherAdjustments,
    totalDeductions,
    deductionTags,
    deductionSummaryLabel,
    finalBalance,
    settlementAccountType:
      finalBalance > 0.009 ? 'payable' : finalBalance < -0.009 ? 'receivable' : 'zero',
    attributedMovements: driverAttributed,
    unattributedMovements: unattributedForReview,
    otherExpenseItems,
    resolvedCardCodes,
    resolvedPlates: plateDisplayList,
  };
}

/**
 * Ensures a multi-driver supplier invoice (e.g. 300 € PRIO invoice with 10 individual refuelings):
 * 1. Creates ONE single Conta a Pagar of 300 € to PRIO (idempotent on supplier + invoiceNumber).
 * 2. Keeps the 10 individual movements strictly as allocation/recharge lines (NO extra DRE expense!).
 * 3. When filtering a multi-driver invoice for a single driver's statement, returns ONLY movements
 *    attributed to that specific driver.
 */
export function buildSingleSupplierInvoicePayableForBatch(params: {
  supplierInvoice: SupplierInvoice;
  detailMovements: IntegrationRecord[];
  existingTransactions: Transaction[];
}): {
  payableTransaction: Transaction;
  createdNew: boolean;
  duplicatePrevented: boolean;
  movementsTotal: number;
  invoiceDifference: number;
} {
  const { supplierInvoice, detailMovements, existingTransactions } = params;
  const sourceEventKey = `connector_supplier_invoice:${normCode(supplierInvoice.supplierNif || supplierInvoice.supplierName)}:${normCode(supplierInvoice.documentNumber)}`;

  const existing = existingTransactions.find(
    (tx) =>
      !tx.deletedAt &&
      tx.status !== 'cancelled' &&
      (tx.supplierInvoiceId === supplierInvoice.id || tx.sourceEventKey === sourceEventKey)
  );

  const movementsTotal = round2(
    detailMovements.reduce((s, m) => s + Math.abs(Number(m.netAmount || m.grossAmount) || 0), 0)
  );

  const payableTransaction: Transaction = existing || {
    id: `tx_sup_batch_${supplierInvoice.id}`,
    reference: `AP-${supplierInvoice.documentNumber}`,
    type: 'expense',
    category: supplierInvoice.supplierName.toLowerCase().includes('via verde') ? 'tolls' : 'fuel',
    description: `Fatura ${supplierInvoice.supplierName} (${supplierInvoice.documentNumber}) — ${detailMovements.length} movimentos`,
    amount: round2(supplierInvoice.totalGross),
    date: supplierInvoice.issueDate,
    dueDate: supplierInvoice.dueDate,
    status: supplierInvoice.alreadyPaid ? 'paid' : 'pending',
    paymentMethod: 'direct_debit',
    supplierId: supplierInvoice.supplierId,
    supplierName: supplierInvoice.supplierName,
    invoiceNumber: supplierInvoice.documentNumber,
    supplierInvoiceId: supplierInvoice.id,
    sourceDocType: 'supplier_invoice',
    sourceDocId: supplierInvoice.id,
    sourceEventKey,
    coveredIntegrationRecordIds: detailMovements.map((m) => m.id),
    ownerId: supplierInvoice.ownerId,
  };

  return {
    payableTransaction,
    createdNew: !existing,
    duplicatePrevented: Boolean(existing),
    movementsTotal,
    invoiceDifference: round2(supplierInvoice.totalGross - movementsTotal),
  };
}

/**
 * Strictly scopes multi-driver invoice movements to a single driver so no driver sees
 * another driver's refuelings, charges, or tolls.
 */
export function filterMultiDriverMovementsForDriver(
  movements: IntegrationRecord[],
  driverId: string
): IntegrationRecord[] {
  return movements.filter(
    (m) => !m.deletedAt && m.matchedDriverId === driverId && m.attributionStatus !== 'unattributed'
  );
}

export interface Frota360SettlementGridRow {
  driverId: string;
  driverName: string;
  driverEmail?: string;
  driverPhotoUrl?: string;
  companyId?: string;
  vehiclePlate: string;
  tvdeCategory: 'slot' | 'locatario';
  vatPct: number;
  companyPct: number;
  weeklyRent: number;
  slotWeeklyFee: number;
  tenantAdminFeePct: number;
  uber: number;
  bolt: number;
  uberEats: number;
  totalEarnings: number;
  earningsSourcesLabel: string;
  prioFrota: number;
  prioElectric: number;
  viaVerde: number;
  otherExpenses: number;
  approvedFinesCost: number;
  depositDeduction: number;
  damageCost: number;
  advances: number;
  vatAmount: number;
  txAdmTotal: number;
  discounts: number;
  otherAdjustments: number;
  totalCredits: number;
  extraDebits: number;
  otherDebitsTotal: number;
  previousBalance: number;
  rentAndSlotTotal: number;
  adminAndCommissionTotal: number;
  rentAndSafCommission: number;
  totalDeductions: number;
  deductionTags: string[];
  deductionSummaryLabel: string;
  finalBalance: number;
  statusLabel: string;
  statusKey: 'draft' | 'pending' | 'approved' | 'settled' | 'closed';
  paymentBucket: 'pending' | 'paid' | 'no_movement';
  isNegative: boolean;
  isUnconfirmed: boolean;
  isCustomRule: boolean;
  hasIntegration: boolean;
  hasLiveRecalcDiff: boolean;
  settlement?: DriverSettlement;
  calc: WeeklySettlementCalculationOutput;
}

/**
 * Produces the Frota360-style "Pagamentos / Acertos de Motoristas" grid rows for a given week.
 * Guarantees mathematical identity on EVERY row:
 *   finalBalance === round2(totalEarnings + totalCredits - totalDeductions + previousBalance)
 */
export function buildFrota360SettlementGrid(params: {
  drivers: Client[];
  periodStart: string;
  periodEnd: string;
  records: IntegrationRecord[];
  existingSettlements: DriverSettlement[];
  fleetDefaults?: TvdeFleetRuleDefaults;
  contracts?: Contract[];
  driverAssignments?: DriverVehicleAssignment[];
  fleetCardAssignments?: FleetCardAssignment[];
  trafficFinesTolls?: TrafficFineToll[];
  transactions?: Transaction[];
}): Frota360SettlementGridRow[] {
  return params.drivers
    .filter((d) => !d.deletedAt && (d.type === 'driver' || d.type === 'both' || Boolean(d.tvdeProfile)))
    .map((driver) => {
      const tp = driver.tvdeProfile || {};
      const existing = params.existingSettlements.find(
        (s) =>
          !s.deletedAt &&
          s.driverId === driver.id &&
          s.periodStart === params.periodStart &&
          s.periodEnd === params.periodEnd
      );

      const calc = computeWeeklyDriverSettlementFromRecords({
        driver,
        periodStart: params.periodStart,
        periodEnd: params.periodEnd,
        records: params.records,
        contracts: params.contracts,
        driverAssignments: params.driverAssignments,
        fleetCardAssignments: params.fleetCardAssignments,
        trafficFinesTolls: params.trafficFinesTolls,
        transactions: params.transactions,
        advances: existing?.advances,
        approvedFinesCost: existing?.approvedFinesCost,
        discounts: existing?.discounts,
        otherAdjustments: existing?.otherAdjustments,
        previousBalance: existing?.previousBalance,
        fleetDefaults: params.fleetDefaults,
      });

      const uber = existing ? round2(existing.uberGross) : calc.uberNet;
      const bolt = existing ? round2(existing.boltGross) : calc.boltNet;
      const uberEats = existing ? round2(existing.uberEatsGross || 0) : calc.uberEatsNet;
      const totalEarnings = round2(uber + bolt + uberEats);

      const prioFrota = existing ? round2(existing.fuelPrioCost ?? existing.fuelCost) : calc.prioFuelDriverCost;
      const prioElectric = existing ? round2(existing.electricChargingCost || 0) : calc.prioElectricDriverCost;
      const viaVerde = existing ? round2(existing.viaVerdeCost ?? existing.tollsCost) : calc.viaVerdeDriverCost;
      const otherExpenses = existing
        ? Math.max(
            0,
            round2(
              (existing.driverRechargedExpensesTotal || 0) -
                prioFrota -
                prioElectric -
                viaVerde
            )
          )
        : calc.otherDriverExpensesTotal;
      const approvedFinesCost = existing ? round2(existing.approvedFinesCost || 0) : calc.approvedFinesCost;
      const depositDeduction = existing ? round2(existing.depositDeduction || 0) : 0;
      const damageCost = existing ? round2(existing.damageCost || 0) : 0;
      const weeklyRent = existing ? round2(existing.weeklyRent || 0) : calc.weeklyRent;
      const advances = existing ? round2(existing.advances || 0) : calc.advances;
      const discounts = existing ? round2(existing.discounts || 0) : calc.discounts;
      const otherAdjustments = existing ? round2(existing.otherAdjustments || 0) : calc.otherAdjustments;
      const totalCredits =
        existing && existing.otherCredits !== undefined
          ? round2(Math.max(0, existing.otherCredits))
          : otherAdjustments > 0
            ? round2(otherAdjustments)
            : 0;
      const extraDebits = round2(discounts + (otherAdjustments < 0 ? Math.abs(otherAdjustments) : 0));
      const otherDebitsTotal = round2(approvedFinesCost + otherExpenses + extraDebits);
      const previousBalance = existing ? round2(existing.previousBalance || 0) : 0;

      const rentAndSafCommission = existing
        ? round2((existing.weeklyRent || 0) + (existing.companyShare || 0))
        : calc.rentAndCommissionTotal;

      const isSlot = calc.tvdeCategory === 'slot';
      const hasExplicitManualClosing = Boolean(
        existing &&
          (existing.adminFeeAmount !== undefined ||
            existing.depositDeduction !== undefined ||
            existing.damageCost !== undefined ||
            existing.otherCredits !== undefined ||
            existing.otherDebits !== undefined)
      );
      const slotWeeklyFee = existing
        ? hasExplicitManualClosing
          ? 0
          : isSlot
            ? round2(Math.min(existing.companyShare || 0, calc.slotWeeklyFee || existing.companyShare || 0))
            : 0
        : calc.slotWeeklyFee;
      const rentAndSlotTotal = round2(weeklyRent + slotWeeklyFee);
      const adminAndCommissionTotal = Math.max(0, round2(rentAndSafCommission - rentAndSlotTotal));

      // Exact VAT reconciliation: for an already-saved settlement, recover the exact VAT baked into
      // existing.netSettlement so Ganhos + Créditos - Descontos + SaldoAnt === Líquido ALWAYS holds!
      const baseDeductionsWithoutVat = round2(
        rentAndSafCommission +
          prioFrota +
          prioElectric +
          viaVerde +
          otherExpenses +
          advances +
          approvedFinesCost +
          depositDeduction +
          damageCost +
          extraDebits
      );

      let vatAmount = calc.vatAmount;
      if (existing) {
        const impliedVat = round2(
          totalEarnings + totalCredits + previousBalance - baseDeductionsWithoutVat - round2(existing.netSettlement)
        );
        vatAmount = impliedVat >= -0.02 ? Math.max(0, impliedVat) : 0;
      }

      const txAdmTotal = round2(vatAmount + adminAndCommissionTotal);
      const totalDeductions = round2(baseDeductionsWithoutVat + vatAmount);
      const finalBalance = existing
        ? round2(existing.netSettlement)
        : round2(totalEarnings + totalCredits - totalDeductions + previousBalance);

      const isOpenSettlement = Boolean(existing) && existing?.status !== 'settled' && !existing?.weekClosed;
      const hasLiveRecalcDiff =
        isOpenSettlement &&
        !hasExplicitManualClosing &&
        (Math.abs(round2(existing!.netSettlement) - calc.finalBalance) > 0.01 ||
          Math.abs(uber - calc.uberNet) > 0.01 ||
          Math.abs(bolt - calc.boltNet) > 0.01 ||
          Math.abs(prioFrota - calc.prioFuelDriverCost) > 0.01 ||
          Math.abs(prioElectric - calc.prioElectricDriverCost) > 0.01 ||
          Math.abs(viaVerde - calc.viaVerdeDriverCost) > 0.01 ||
          Math.abs(vatAmount - calc.vatAmount) > 0.01);

      const earningsSources: string[] = [];
      if (Math.abs(uber) > 0.009) earningsSources.push('Uber');
      if (Math.abs(bolt) > 0.009) earningsSources.push('Bolt');
      if (Math.abs(uberEats) > 0.009) earningsSources.push('Eats');
      if (totalCredits > 0.009) earningsSources.push('Outros+');
      const earningsSourcesLabel = earningsSources.length > 0 ? earningsSources.join(' + ') : 'Ganhos';

      const dTags: string[] = [];
      if (rentAndSlotTotal > 0.009) dTags.push(slotWeeklyFee > 0.009 ? 'Slot' : 'Locação');
      if (txAdmTotal > 0.009) dTags.push('Tx Adm');
      if (prioFrota > 0.009) dTags.push('Cartão');
      if (prioElectric > 0.009) dTags.push('EV');
      if (viaVerde > 0.009) dTags.push('Via');
      if (depositDeduction > 0.009) dTags.push('Cau');
      if (damageCost > 0.009) dTags.push('Avaria');
      if (advances > 0.009) dTags.push('Emp');
      if (otherDebitsTotal > 0.009) dTags.push('Outros-');

      const deductionSummaryLabel =
        dTags.length === 0
          ? 'Sem descontos'
          : dTags.length <= 3
            ? dTags.join(' + ')
            : `${dTags.slice(0, 3).join(' + ')} (+${dTags.length - 3})`;

      let statusKey: Frota360SettlementGridRow['statusKey'] = 'draft';
      let statusLabel = 'Por gerar';
      if (existing) {
        if (existing.weekClosed) {
          statusKey = 'closed';
          statusLabel = 'Fechado';
        } else if (existing.status === 'settled') {
          statusKey = 'settled';
          statusLabel = 'Pago';
        } else if (existing.approvalStatus === 'approved') {
          statusKey = 'approved';
          statusLabel = 'Confirmado';
        } else {
          statusKey = 'pending';
          statusLabel = 'Pendente';
        }
      }

      const hasZeroActivity =
        Math.abs(totalEarnings) < 0.01 &&
        Math.abs(totalCredits) < 0.01 &&
        Math.abs(totalDeductions) < 0.01 &&
        Math.abs(finalBalance) < 0.01;

      let paymentBucket: 'pending' | 'paid' | 'no_movement' = 'pending';
      if (statusKey === 'settled' || statusKey === 'closed') {
        paymentBucket = hasZeroActivity && statusKey === 'closed' ? 'no_movement' : 'paid';
      } else if (hasZeroActivity) {
        paymentBucket = 'no_movement';
      } else {
        paymentBucket = 'pending';
      }

      const isNegative = finalBalance < -0.009;
      const isUnconfirmed = !existing || (statusKey !== 'approved' && statusKey !== 'settled' && statusKey !== 'closed');
      const isCustomRule = Boolean(
        tp.customRulesEnabled ||
          tp.slotWeeklyFee !== undefined ||
          tp.tvdeVatPct !== undefined ||
          tp.tenantAdminFeePct !== undefined ||
          (tp.companyPct !== undefined && tp.companyPct > 0)
      );
      const hasIntegration = Boolean(
        tp.uberCode || tp.boltCode || tp.uberEatsCode || calc.attributedMovements.length > 0
      );

      return {
        driverId: driver.id,
        driverName: driver.name,
        driverEmail: driver.email,
        driverPhotoUrl: driver.photoUrl,
        companyId: driver.companyId,
        vehiclePlate: existing?.vehiclePlate && existing.vehiclePlate !== '—' ? existing.vehiclePlate : calc.vehiclePlate,
        tvdeCategory: calc.tvdeCategory,
        vatPct: calc.vatPct,
        companyPct: tp.companyPct ?? 0,
        weeklyRent,
        slotWeeklyFee,
        tenantAdminFeePct: calc.tenantAdminFeePct,
        uber,
        bolt,
        uberEats,
        totalEarnings,
        earningsSourcesLabel,
        prioFrota,
        prioElectric,
        viaVerde,
        otherExpenses,
        approvedFinesCost,
        depositDeduction,
        damageCost,
        advances,
        vatAmount,
        txAdmTotal,
        discounts,
        otherAdjustments,
        totalCredits,
        extraDebits,
        otherDebitsTotal,
        previousBalance,
        rentAndSlotTotal,
        adminAndCommissionTotal,
        rentAndSafCommission,
        totalDeductions,
        deductionTags: dTags,
        deductionSummaryLabel,
        finalBalance,
        statusLabel,
        statusKey,
        paymentBucket,
        isNegative,
        isUnconfirmed,
        isCustomRule,
        hasIntegration,
        hasLiveRecalcDiff,
        settlement: existing,
        calc,
      };
    });
}
