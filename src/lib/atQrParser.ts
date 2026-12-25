import { PurchaseTaxBreakdown, SupplierInvoiceDocType } from '../types/erp';

/**
 * Official Portuguese Autoridade Tributária (AT) QR Code Parser
 * Conforms to Portaria n.º 195/2020 and AT Technical Specifications for Fiscal QR Codes.
 *
 * Standard fields:
 * A: NIF do emitente (fornecedor)
 * B: NIF do adquirente (cliente / 999999990 consumidor final)
 * C: País do adquirente (ISO 3166-1-alpha-2, ex. PT)
 * D: Tipo de documento (FT, FS, FR, ND, NC, VD, TV, TD, AA, DA, RP, RE, CS, LD, RA)
 * E: Estado do documento (N - Normal, S - Autofaturação, A - Anulado, R - Resumo, F - Faturado)
 * F: Data do documento (YYYYMMDD)
 * G: Identificação única do documento (ex. FT 2026/00123)
 * H: ATCUD (ex. JJJJJJJJ-123 ou 0-123)
 * I1..I8 / J1..J8 / K1..K8: Espaços fiscais (PT, PT-AC, PT-MA), bases e IVA (isento, reduzido, intermédio, normal)
 * L: Não sujeito / não tributável em IVA
 * M: Imposto do selo
 * N: Total de impostos (IVA)
 * O: Total do documento com impostos
 * P: Retenções na fonte
 * Q: 4 caracteres do Hash
 * R: N.º do certificado
 * S: Outras informações
 */

export interface ParsedAtQrInvoice {
  valid: boolean;
  raw: string;
  errors: string[];
  warnings: string[];
  supplierNif: string;
  buyerNif: string;
  buyerCountry: string;
  atDocType: string;
  mappedDocType: SupplierInvoiceDocType;
  atDocStatus: string;
  isCancelled: boolean;
  issueDate: string; // YYYY-MM-DD
  documentNumber: string;
  atcud: string;
  taxBreakdown: PurchaseTaxBreakdown[];
  nonTaxableAmount: number;
  stampDuty: number;
  subtotalNet: number;
  totalVat: number;
  totalGross: number;
  withholdingTax: number;
  hash4: string;
  certNumber: string;
  otherInfo?: string;
  rawFields: Record<string, string>;
}

const VALID_AT_DOC_TYPES = new Set([
  'FT', 'FS', 'FR', 'ND', 'NC', 'VD', 'TV', 'TD', 'AA', 'DA', 'RP', 'RE', 'CS', 'LD', 'RA',
]);

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function parseAtNumber(val: string | undefined): number {
  if (!val) return 0;
  const cleaned = val.trim().replace(/\s+/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? round2(num) : 0;
}

function parseAtDate(val: string | undefined): string {
  if (!val) return '';
  const digits = val.replace(/\D/g, '');
  if (digits.length === 8) {
    const y = digits.slice(0, 4);
    const m = digits.slice(4, 6);
    const d = digits.slice(6, 8);
    const yi = Number(y);
    const mi = Number(m);
    const di = Number(d);
    if (yi >= 2000 && yi <= 2100 && mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
    return val.trim();
  }
  return '';
}

export function mapAtDocTypeToSupplierInvoiceType(atDocType: string): SupplierInvoiceDocType {
  const code = (atDocType || '').trim().toUpperCase();
  if (code === 'NC') return 'credit_note';
  return 'invoice';
}

export function parsePortugueseAtQrCode(rawInput: string): ParsedAtQrInvoice {
  const raw = (rawInput || '').trim();
  const errors: string[] = [];
  const warnings: string[] = [];
  const rawFields: Record<string, string> = {};

  if (!raw) {
    return {
      valid: false,
      raw,
      errors: ['Código QR vazio ou ilegível.'],
      warnings,
      supplierNif: '',
      buyerNif: '',
      buyerCountry: '',
      atDocType: '',
      mappedDocType: 'invoice',
      atDocStatus: 'N',
      isCancelled: false,
      issueDate: '',
      documentNumber: '',
      atcud: '',
      taxBreakdown: [],
      nonTaxableAmount: 0,
      stampDuty: 0,
      subtotalNet: 0,
      totalVat: 0,
      totalGross: 0,
      withholdingTax: 0,
      hash4: '',
      certNumber: '',
      rawFields,
    };
  }

  // AT QR code separates fields by '*' and key:value by ':'
  const segments = raw.split('*').map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const colonIdx = seg.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = seg.slice(0, colonIdx).trim().toUpperCase();
    const val = seg.slice(colonIdx + 1).trim();
    if (key) {
      rawFields[key] = val;
    }
  }

  const supplierNif = (rawFields['A'] || '').replace(/\s+/g, '');
  const buyerNif = (rawFields['B'] || '').replace(/\s+/g, '');
  const buyerCountry = (rawFields['C'] || 'PT').toUpperCase();
  const atDocType = (rawFields['D'] || '').toUpperCase();
  const atDocStatus = (rawFields['E'] || 'N').toUpperCase();
  const issueDate = parseAtDate(rawFields['F']);
  const documentNumber = (rawFields['G'] || '').trim();
  const atcud = (rawFields['H'] || '').trim();

  if (!supplierNif || !/^\d{9}$/.test(supplierNif)) {
    errors.push('Campo A (NIF do emitente) em falta ou inválido no QR Code AT.');
  }
  if (!atDocType || !VALID_AT_DOC_TYPES.has(atDocType)) {
    errors.push(`Campo D (Tipo de documento AT "${atDocType || '-'}") em falta ou não reconhecido.`);
  }
  if (!issueDate) {
    errors.push('Campo F (Data do documento) em falta ou formato inválido no QR Code AT.');
  }
  if (!documentNumber) {
    errors.push('Campo G (Identificação única do documento) em falta no QR Code AT.');
  }
  if (!atcud) {
    warnings.push('Campo H (ATCUD) não encontrado no QR Code.');
  }
  if (!('O' in rawFields)) {
    errors.push('Campo O (Total do documento com impostos) em falta no QR Code AT.');
  }
  if (!('N' in rawFields)) {
    warnings.push('Campo N (Total de impostos/IVA) em falta — assumido 0,00 €.');
  }

  const isCancelled = atDocStatus === 'A';
  if (isCancelled) {
    warnings.push('O estado AT deste documento é ANULADO (E:A). Reveja antes de confirmar.');
  }

  // Extract tax spaces I, J, K
  const taxBreakdown: PurchaseTaxBreakdown[] = [];
  for (const prefix of ['I', 'J', 'K'] as const) {
    const fiscalSpace = rawFields[`${prefix}1`];
    if (!fiscalSpace) continue;
    taxBreakdown.push({
      fiscalSpace,
      exemptBase: parseAtNumber(rawFields[`${prefix}2`]),
      reducedBase: parseAtNumber(rawFields[`${prefix}3`]),
      reducedVat: parseAtNumber(rawFields[`${prefix}4`]),
      intermediateBase: parseAtNumber(rawFields[`${prefix}5`]),
      intermediateVat: parseAtNumber(rawFields[`${prefix}6`]),
      standardBase: parseAtNumber(rawFields[`${prefix}7`]),
      standardVat: parseAtNumber(rawFields[`${prefix}8`]),
    });
  }

  const nonTaxableAmount = parseAtNumber(rawFields['L']);
  const stampDuty = parseAtNumber(rawFields['M']);
  const totalVat = parseAtNumber(rawFields['N']);
  const totalGross = parseAtNumber(rawFields['O']);
  const withholdingTax = parseAtNumber(rawFields['P']);
  const hash4 = rawFields['Q'] || '';
  const certNumber = rawFields['R'] || '';
  const otherInfo = rawFields['S'];

  const sumBasesFromSpaces = round2(
    taxBreakdown.reduce(
      (sum, tb) => sum + tb.exemptBase + tb.reducedBase + tb.intermediateBase + tb.standardBase,
      0
    ) + nonTaxableAmount
  );

  // If bases are declared in I/J/K, prefer them; otherwise derive net = gross - vat - stampDuty
  const subtotalNet =
    sumBasesFromSpaces > 0
      ? sumBasesFromSpaces
      : round2(Math.max(0, totalGross - totalVat - stampDuty));

  // Cross-check bases + IVA vs totalGross
  if (sumBasesFromSpaces > 0 && Math.abs(round2(sumBasesFromSpaces + totalVat + stampDuty) - totalGross) > 0.1) {
    warnings.push(
      `Soma das bases (${sumBasesFromSpaces.toFixed(2)}) + IVA (${totalVat.toFixed(2)}) difere ligeiramente do Total O (${totalGross.toFixed(2)}).`
    );
  }

  return {
    valid: errors.length === 0,
    raw,
    errors,
    warnings,
    supplierNif,
    buyerNif,
    buyerCountry,
    atDocType,
    mappedDocType: mapAtDocTypeToSupplierInvoiceType(atDocType),
    atDocStatus,
    isCancelled,
    issueDate,
    documentNumber,
    atcud,
    taxBreakdown,
    nonTaxableAmount,
    stampDuty,
    subtotalNet,
    totalVat,
    totalGross,
    withholdingTax,
    hash4,
    certNumber,
    otherInfo,
    rawFields,
  };
}

export interface QrVsOcrComparisonResult {
  hasDivergence: boolean;
  details: string[];
}

export interface OcrComparableInvoice {
  supplierNif?: string;
  buyerNif?: string;
  documentNumber?: string;
  issueDate?: string;
  atcud?: string;
  totalGross?: number;
  totalVat?: number;
}

function normDigits(v?: string): string {
  return (v || '').replace(/\D/g, '');
}

function normDoc(v?: string): string {
  return (v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Compares AT QR Code data against PDF/Image OCR extracted fields.
 * Any material divergence requires keeping the purchase in 'draft' (rascunho) for manual verification.
 */
export function compareQrWithOcr(
  qr: ParsedAtQrInvoice,
  ocr: OcrComparableInvoice
): QrVsOcrComparisonResult {
  const details: string[] = [];

  if (!qr.valid) {
    details.push('QR Code não legível ou incompleto — manter em rascunho até validação manual.');
    return { hasDivergence: true, details };
  }

  if (ocr.supplierNif && normDigits(ocr.supplierNif) && normDigits(ocr.supplierNif) !== normDigits(qr.supplierNif)) {
    details.push(`NIF do fornecedor diverge: QR (${qr.supplierNif}) vs OCR (${ocr.supplierNif}).`);
  }

  if (
    ocr.buyerNif &&
    normDigits(ocr.buyerNif) &&
    qr.buyerNif &&
    normDigits(ocr.buyerNif) !== normDigits(qr.buyerNif)
  ) {
    details.push(`NIF do adquirente diverge: QR (${qr.buyerNif}) vs OCR (${ocr.buyerNif}).`);
  }

  if (ocr.documentNumber && normDoc(ocr.documentNumber) && normDoc(ocr.documentNumber) !== normDoc(qr.documentNumber)) {
    details.push(`Número do documento diverge: QR (${qr.documentNumber}) vs OCR (${ocr.documentNumber}).`);
  }

  if (ocr.issueDate && ocr.issueDate.slice(0, 10) !== qr.issueDate.slice(0, 10)) {
    details.push(`Data de emissão diverge: QR (${qr.issueDate}) vs OCR (${ocr.issueDate}).`);
  }

  if (
    ocr.atcud &&
    qr.atcud &&
    ocr.atcud.trim().toUpperCase() !== qr.atcud.trim().toUpperCase()
  ) {
    details.push(`ATCUD diverge: QR (${qr.atcud}) vs OCR (${ocr.atcud}).`);
  }

  if (typeof ocr.totalGross === 'number' && ocr.totalGross > 0) {
    const diff = Math.abs(round2(ocr.totalGross) - round2(qr.totalGross));
    if (diff > 0.05) {
      details.push(`Total com IVA diverge: QR (${qr.totalGross.toFixed(2)} €) vs OCR (${ocr.totalGross.toFixed(2)} €).`);
    }
  }

  if (typeof ocr.totalVat === 'number' && ocr.totalVat >= 0 && qr.totalVat > 0) {
    const diffVat = Math.abs(round2(ocr.totalVat) - round2(qr.totalVat));
    if (diffVat > 0.1) {
      details.push(`Total de IVA diverge: QR (${qr.totalVat.toFixed(2)} €) vs OCR (${ocr.totalVat.toFixed(2)} €).`);
    }
  }

  return {
    hasDivergence: details.length > 0,
    details,
  };
}
