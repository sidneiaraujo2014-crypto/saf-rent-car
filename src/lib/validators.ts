import type { Client } from '../types/erp';

export function digitsOnly(value: string): string {
  return (value || '').replace(/\D/g, '');
}

/**
 * Validates a Portuguese NIF/NIPC (9 digits, mod-11 check digit).
 */
export function validatePortugueseNif(raw: string): { valid: boolean; reason?: string } {
  const digits = digitsOnly(raw);
  if (!digits) return { valid: true };
  if (digits.length !== 9) return { valid: false, reason: 'O NIF/NIPC português deve ter 9 dígitos.' };
  const first = digits[0];
  if (!['1', '2', '3', '5', '6', '7', '8', '9'].includes(first)) {
    return { valid: false, reason: 'Prefixo de NIF/NIPC inválido.' };
  }
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    sum += Number(digits[i]) * (9 - i);
  }
  const mod = sum % 11;
  const check = mod < 2 ? 0 : 11 - mod;
  if (check !== Number(digits[8])) {
    return { valid: false, reason: 'Dígito de controlo do NIF/NIPC inválido.' };
  }
  return { valid: true };
}

/**
 * Validates a Brazilian CPF (11 digits, dual check digits).
 */
export function validateBrazilianCpf(raw: string): { valid: boolean; reason?: string } {
  const digits = digitsOnly(raw);
  if (!digits) return { valid: true };
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) {
    return { valid: false, reason: 'CPF inválido (11 dígitos).' };
  }
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(digits[i]) * (10 - i);
  let d1 = (sum * 10) % 11;
  if (d1 === 10) d1 = 0;
  if (d1 !== Number(digits[9])) return { valid: false, reason: 'Dígito verificador do CPF inválido.' };

  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(digits[i]) * (11 - i);
  let d2 = (sum * 10) % 11;
  if (d2 === 10) d2 = 0;
  if (d2 !== Number(digits[10])) return { valid: false, reason: 'Dígito verificador do CPF inválido.' };
  return { valid: true };
}

/**
 * Validates a Brazilian CNPJ (14 digits, dual check digits).
 */
export function validateBrazilianCnpj(raw: string): { valid: boolean; reason?: string } {
  const digits = digitsOnly(raw);
  if (!digits) return { valid: true };
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) {
    return { valid: false, reason: 'CNPJ inválido (14 dígitos).' };
  }
  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * weights1[i];
  const d1 = sum % 11 < 2 ? 0 : 11 - (sum % 11);
  if (d1 !== Number(digits[12])) return { valid: false, reason: 'Dígito verificador do CNPJ inválido.' };

  sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(digits[i]) * weights2[i];
  const d2 = sum % 11 < 2 ? 0 : 11 - (sum % 11);
  if (d2 !== Number(digits[13])) return { valid: false, reason: 'Dígito verificador do CNPJ inválido.' };
  return { valid: true };
}

export function validateCpfOrCnpj(raw: string): { valid: boolean; kind?: 'CPF' | 'CNPJ'; reason?: string } {
  const digits = digitsOnly(raw);
  if (!digits) return { valid: true };
  if (digits.length === 11) {
    const r = validateBrazilianCpf(digits);
    return { ...r, kind: 'CPF' };
  }
  if (digits.length === 14) {
    const r = validateBrazilianCnpj(digits);
    return { ...r, kind: 'CNPJ' };
  }
  return { valid: false, reason: 'Introduza 11 dígitos (CPF) ou 14 dígitos (CNPJ).' };
}

export interface PortugueseBankInfo {
  name: string;
  bic: string;
}

export const PT_BANK_DIRECTORY: Record<string, PortugueseBankInfo> = {
  '0007': { name: 'Novo Banco', bic: 'BESCPTPL' },
  '0008': { name: 'BAI Europa', bic: 'BAIPPTPL' },
  '0010': { name: 'Banco BPI', bic: 'BBPIPTPL' },
  '0014': { name: 'Banco Invest', bic: 'IVVSPTPL' },
  '0018': { name: 'Santander Totta', bic: 'TOTAPTPL' },
  '0019': { name: 'BBVA Portugal', bic: 'BBVAPTPL' },
  '0023': { name: 'ActivoBank', bic: 'ACTVPTPL' },
  '0025': { name: 'Caixa BI', bic: 'CXBIPTPL' },
  '0032': { name: 'Barclays / Bankinter', bic: 'BKBKPTPL' },
  '0033': { name: 'Millennium BCP', bic: 'BCOMPTPL' },
  '0034': { name: 'BNP Paribas PT', bic: 'BNPAPTPL' },
  '0035': { name: 'Caixa Geral de Depósitos (CGD)', bic: 'CGDIPTPL' },
  '0036': { name: 'Banco Montepio', bic: 'MPIOPTPL' },
  '0038': { name: 'Bankinter Portugal', bic: 'BKBKPTPL' },
  '0043': { name: 'Deutsche Bank PT', bic: 'DEUTPTPL' },
  '0045': { name: 'Crédito Agrícola', bic: 'CCCMPTPL' },
  '0046': { name: 'Banco Popular / Santander', bic: 'CRBNPTPL' },
  '0061': { name: 'Banco BiG', bic: 'BDIGPTPL' },
  '0065': { name: 'Banco Best', bic: 'BESZPTPL' },
  '0079': { name: 'EuroBic / Abanca', bic: 'BPNPPTPL' },
  '0160': { name: 'Novo Banco dos Açores', bic: 'BESAPTPA' },
  '0170': { name: 'Abanca Portugal', bic: 'CAGLPTPL' },
  '0193': { name: 'Banco CTT', bic: 'CTTVPTPL' },
  '0235': { name: 'Banco Carregosa', bic: 'CAOEPTPP' },
  '0269': { name: 'Bankinter Consumer Finance', bic: 'BKBKPTPL' },
  '5180': { name: 'Caixa Económica da Misericórdia', bic: 'CEMAPTPA' },
};

const IBAN_COUNTRY_META: Record<string, { country: string; length: number; digitalHint?: string }> = {
  PT: { country: 'Portugal', length: 25 },
  ES: { country: 'Espanha', length: 24 },
  FR: { country: 'França', length: 27 },
  DE: { country: 'Alemanha', length: 22 },
  IT: { country: 'Itália', length: 27 },
  IE: { country: 'Irlanda', length: 22, digitalHint: 'Irlanda (ex.: Revolut IE / AIB)' },
  LT: { country: 'Lituânia', length: 20, digitalHint: 'Lituânia (ex.: Revolut EU)' },
  BE: { country: 'Bélgica', length: 16, digitalHint: 'Bélgica (ex.: Wise / KBC)' },
  NL: { country: 'Países Baixos', length: 18 },
  GB: { country: 'Reino Unido', length: 22 },
  LU: { country: 'Luxemburgo', length: 20 },
  CH: { country: 'Suíça', length: 21 },
  BR: { country: 'Brasil', length: 29 },
};

export function formatIbanDisplay(raw: string): string {
  const clean = (raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 34);
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

export function convertPortugueseNibToIban(raw: string): string | null {
  const digits = digitsOnly(raw);
  if (digits.length !== 21) return null;
  const candidate = `PT50${digits}`;
  const check = validateIban(candidate);
  return check.valid ? formatIbanDisplay(candidate) : null;
}

export interface SmartIbanAnalysis {
  clean: string;
  formatted: string;
  valid: boolean;
  complete: boolean;
  countryCode?: string;
  countryName?: string;
  expectedLength?: number;
  bankCode?: string;
  bankName?: string;
  bic?: string;
  isPortugueseNibCandidate: boolean;
  convertedFromNib?: string;
  reason?: string;
}

/**
 * Validates an IBAN using ISO 13616 mod-97 algorithm.
 */
export function validateIban(raw: string): { valid: boolean; reason?: string } {
  const clean = (raw || '').replace(/\s+/g, '').toUpperCase();
  if (!clean) return { valid: true };
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) {
    return { valid: false, reason: 'Formato IBAN inválido (ex.: PT50...).' };
  }
  const meta = IBAN_COUNTRY_META[clean.slice(0, 2)];
  if (meta && clean.length !== meta.length) {
    return {
      valid: false,
      reason: `IBAN ${meta.country} (${clean.slice(0, 2)}) deve ter ${meta.length} caracteres (${clean.length}/${meta.length}).`,
    };
  }
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const expanded = code >= 65 && code <= 90 ? String(code - 55) : ch;
    for (const digitChar of expanded) {
      remainder = (remainder * 10 + Number(digitChar)) % 97;
    }
  }
  if (remainder !== 1) {
    return { valid: false, reason: 'Dígitos de controlo IBAN (mod-97) inválidos.' };
  }
  return { valid: true };
}

/**
 * Smart IBAN analyzer: auto-formats, detects Portuguese NIB conversion, identifies PT bank + BIC/SWIFT,
 * and validates ISO 13616 mod-97 checksum and country length.
 */
export function analyzeSmartIban(raw: string): SmartIbanAnalysis {
  const clean = (raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const formatted = formatIbanDisplay(clean);
  if (!clean) {
    return { clean: '', formatted: '', valid: true, complete: false, isPortugueseNibCandidate: false };
  }

  // Detect 21-digit Portuguese NIB pasted without PT50 prefix
  const onlyDigits = /^\d+$/.test(clean);
  if (onlyDigits && clean.length === 21) {
    const converted = convertPortugueseNibToIban(clean);
    const bankInfo = PT_BANK_DIRECTORY[clean.slice(0, 4)];
    return {
      clean,
      formatted,
      valid: false,
      complete: false,
      countryCode: 'PT',
      countryName: 'Portugal',
      expectedLength: 25,
      bankCode: clean.slice(0, 4),
      bankName: bankInfo?.name,
      bic: bankInfo?.bic,
      isPortugueseNibCandidate: Boolean(converted),
      convertedFromNib: converted || undefined,
      reason: converted
        ? 'NIB português detetado — clique para converter em IBAN PT50.'
        : 'NIB de 21 dígitos inválido (adicione PT50 e confirme os dígitos).',
    };
  }

  const countryCode = clean.length >= 2 && /^[A-Z]{2}/.test(clean) ? clean.slice(0, 2) : undefined;
  const meta = countryCode ? IBAN_COUNTRY_META[countryCode] : undefined;
  const bankCode = countryCode === 'PT' && clean.length >= 8 ? clean.slice(4, 8) : undefined;
  const ptBank = bankCode ? PT_BANK_DIRECTORY[bankCode] : undefined;
  const validation = validateIban(clean);
  const complete = meta ? clean.length === meta.length : clean.length >= 15;

  return {
    clean,
    formatted,
    valid: validation.valid,
    complete,
    countryCode,
    countryName: meta?.country,
    expectedLength: meta?.length,
    bankCode,
    bankName: ptBank?.name || (countryCode === 'LT' && clean.slice(4, 9) === '32500' ? 'Revolut Bank UAB' : meta?.digitalHint),
    bic: ptBank?.bic || (countryCode === 'LT' && clean.slice(4, 9) === '32500' ? 'REVOLT21' : undefined),
    isPortugueseNibCandidate: false,
    reason: validation.reason,
  };
}

/**
 * Curated, lean list of nationalities for Portugal Rent-a-Car & TVDE operations.
 */
export const NATIONALITY_OPTIONS = [
  'Portuguesa',
  'Brasileira',
  'Angolana',
  'Cabo-verdiana',
  'Moçambicana',
  'Guineense',
  'Santomense',
  'Espanhola',
  'Francesa',
  'Italiana',
  'Alemã',
  'Britânica',
  'Indiana',
  'Paquistanesa',
  'Nepalesa',
  'Bangladeshi',
  'Ucraniana',
  'Romena',
] as const;

const NATIONALITY_SYNONYMS: Record<string, string> = {
  pt: 'Portuguesa',
  portugal: 'Portuguesa',
  portugues: 'Portuguesa',
  portuguesa: 'Portuguesa',
  br: 'Brasileira',
  brasil: 'Brasileira',
  brasileiro: 'Brasileira',
  brasileira: 'Brasileira',
  ao: 'Angolana',
  angola: 'Angolana',
  angolano: 'Angolana',
  angolana: 'Angolana',
  cv: 'Cabo-verdiana',
  'cabo verde': 'Cabo-verdiana',
  'cabo-verdiano': 'Cabo-verdiana',
  'cabo-verdiana': 'Cabo-verdiana',
  caboverdiano: 'Cabo-verdiana',
  caboverdiana: 'Cabo-verdiana',
  mz: 'Moçambicana',
  mocambique: 'Moçambicana',
  mocambicano: 'Moçambicana',
  mocambicana: 'Moçambicana',
  gw: 'Guineense',
  guine: 'Guineense',
  'guine-bissau': 'Guineense',
  guineense: 'Guineense',
  st: 'Santomense',
  'sao tome': 'Santomense',
  santomense: 'Santomense',
  es: 'Espanhola',
  espanha: 'Espanhola',
  espanhol: 'Espanhola',
  espanhola: 'Espanhola',
  fr: 'Francesa',
  franca: 'Francesa',
  frances: 'Francesa',
  francesa: 'Francesa',
  it: 'Italiana',
  italia: 'Italiana',
  italiano: 'Italiana',
  italiana: 'Italiana',
  de: 'Alemã',
  alemanha: 'Alemã',
  alemao: 'Alemã',
  alema: 'Alemã',
  gb: 'Britânica',
  uk: 'Britânica',
  ingles: 'Britânica',
  inglesa: 'Britânica',
  britanico: 'Britânica',
  britanica: 'Britânica',
  in: 'Indiana',
  india: 'Indiana',
  indiano: 'Indiana',
  indiana: 'Indiana',
  pk: 'Paquistanesa',
  paquistao: 'Paquistanesa',
  paquistanes: 'Paquistanesa',
  paquistanesa: 'Paquistanesa',
  np: 'Nepalesa',
  nepal: 'Nepalesa',
  nepales: 'Nepalesa',
  nepalesa: 'Nepalesa',
  bd: 'Bangladeshi',
  bangladesh: 'Bangladeshi',
  bangladeshi: 'Bangladeshi',
  ua: 'Ucraniana',
  ucrania: 'Ucraniana',
  ucraniano: 'Ucraniana',
  ucraniana: 'Ucraniana',
  ro: 'Romena',
  romenia: 'Romena',
  romeno: 'Romena',
  romena: 'Romena',
};

export function normalizeNationality(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const key = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return NATIONALITY_SYNONYMS[key] || trimmed;
}

export function isSafeImageSrc(src?: string): boolean {
  if (!src) return false;
  return (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(src) ||
    /^https:\/\//i.test(src)
  );
}

export function isSafeAttachmentSrc(src?: string): boolean {
  if (!src) return false;
  return (
    isSafeImageSrc(src) ||
    /^data:application\/pdf;base64,/i.test(src)
  );
}

/**
 * Compresses an uploaded image file client-side via Canvas so Firestore documents remain lightweight.
 */
export async function compressImageToDataUrl(
  file: File,
  maxDimension = 760,
  quality = 0.74
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('Formato de imagem não suportado. Utilize JPG, PNG ou WebP.');
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler o ficheiro de imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Não foi possível processar a imagem selecionada.'));
    el.src = rawDataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível para processamento de imagem.');
  ctx.drawImage(img, 0, 0, width, height);

  const mimeType: 'image/jpeg' = 'image/jpeg';
  const dataUrl = canvas.toDataURL(mimeType, quality);
  const base64 = dataUrl.split(',')[1] || '';
  return { dataUrl, mimeType, base64 };
}

export interface DuplicateMatch {
  clientId: string;
  clientName: string;
  clientCode?: string;
  matchedFields: string[];
}

export function findDuplicateClients(
  candidate: {
    nif?: string;
    cpfCnpj?: string;
    email?: string;
    phone?: string;
    idDocNumber?: string;
    licenseNumber?: string;
    uberCode?: string;
    boltCode?: string;
  },
  allClients: Client[],
  excludeId?: string
): DuplicateMatch[] {
  const norm = (s?: string) => (s || '').trim().toLowerCase();
  const normDigits = (s?: string) => digitsOnly(s || '');

  const cNif = normDigits(candidate.nif);
  const cCpfCnpj = normDigits(candidate.cpfCnpj);
  const cEmail = norm(candidate.email);
  const cPhone = normDigits(candidate.phone);
  const cIdDoc = norm(candidate.idDocNumber);
  const cLicense = norm(candidate.licenseNumber);
  const cUber = norm(candidate.uberCode);
  const cBolt = norm(candidate.boltCode);

  const matches: DuplicateMatch[] = [];

  for (const existing of allClients) {
    if (excludeId && existing.id === excludeId) continue;
    const fields: string[] = [];

    if (cNif.length >= 6 && normDigits(existing.nif) === cNif) fields.push('NIF/NIPC');
    if (cCpfCnpj.length >= 11 && normDigits(existing.cpfCnpj) === cCpfCnpj) fields.push('CPF/CNPJ');
    if (cEmail.length >= 5 && norm(existing.email) === cEmail) fields.push('E-mail');
    if (cPhone.length >= 8 && normDigits(existing.phone) === cPhone) fields.push('Telefone');
    if (cIdDoc.length >= 4 && norm(existing.idDocument?.number) === cIdDoc) fields.push('Doc. Identificação');
    if (
      cLicense.length >= 4 &&
      (norm(existing.drivingLicense?.number) === cLicense || norm(existing.licenseNumber) === cLicense)
    ) {
      fields.push('Carta de Condução');
    }
    if (cUber.length >= 3 && norm(existing.tvdeProfile?.uberCode) === cUber) fields.push('Código Uber');
    if (cBolt.length >= 3 && norm(existing.tvdeProfile?.boltCode) === cBolt) fields.push('Código Bolt');

    if (fields.length > 0) {
      matches.push({
        clientId: existing.id,
        clientName: existing.name,
        clientCode: existing.clientCode,
        matchedFields: fields,
      });
    }
  }

  return matches;
}

/**
 * Adds a configurable number of months to an ISO YYYY-MM-DD date string.
 */
export function addMonthsToDate(dateStr: string, months: number): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + Math.max(1, Math.round(months || 3)), d));
  return dt.toISOString().slice(0, 10);
}
