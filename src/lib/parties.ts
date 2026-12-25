import type {
  Client,
  Contract,
  Party,
  PartyDocumentSnapshot,
  PartyDocumentStatus,
  PartyDrivingLicenseRecord,
  PartyEntityType,
  PartyIdDocumentRecord,
  PartyLicenseCategoryEntry,
  PartyProfileType,
  PartyStructuredAddress,
  Supplier,
} from '../types/erp';

export const DEFAULT_DOCUMENT_ALERT_DAYS: number[] = [30, 15, 7, 0];

export const LICENSE_CATEGORIES = [
  'AM',
  'A1',
  'A2',
  'A',
  'B1',
  'B',
  'BE',
  'C1',
  'C1E',
  'C',
  'CE',
  'D1',
  'D1E',
  'D',
  'DE',
  'T',
] as const;

export const DRIVING_LICENSE_CATEGORIES = LICENSE_CATEGORIES;

export const ID_DOC_TYPES_ALLOWING_NO_EXPIRY = new Set<PartyIdDocumentRecord['docType']>([
  'BI',
  'Título de Residência',
  'Outro',
]);

export function docTypeAllowsNoExpiry(docType?: PartyIdDocumentRecord['docType']): boolean {
  return Boolean(docType && ID_DOC_TYPES_ALLOWING_NO_EXPIRY.has(docType));
}

// ==================== NORMALIZATION & VALIDATION ====================

export function normalizeCountryCode(country?: string): string {
  const clean = (country || 'PT').trim().toUpperCase();
  if (clean === 'PORTUGAL') return 'PT';
  if (clean === 'BRASIL' || clean === 'BRAZIL') return 'BR';
  if (clean === 'ESPANHA' || clean === 'SPAIN') return 'ES';
  if (clean === 'FRANÇA' || clean === 'FRANCE') return 'FR';
  return clean.slice(0, 8) || 'PT';
}

export function normalizeTaxId(taxId?: string): string {
  return (taxId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function buildTaxIdDuplicateKey(country: string, taxId: string): string {
  const normCountry = normalizeCountryCode(country);
  const normTax = normalizeTaxId(taxId);
  if (!normTax) return '';
  return `${normCountry}:${normTax}`;
}

export interface TaxIdValidationResult {
  valid: boolean;
  normalized: string;
  label: string;
  error?: string;
  reason?: string;
}

/**
 * Validates Portuguese NIF (pessoa singular) and NIPC (pessoa coletiva) using official Mod-11 check digit.
 * For non-PT countries, performs clean minimum-length structural validation.
 */
export function validateTaxId(
  taxId: string,
  country: string,
  entityType: PartyEntityType
): TaxIdValidationResult {
  const normCountry = normalizeCountryCode(country);
  const rawDigits = normalizeTaxId(taxId);
  const label = normCountry === 'PT' ? (entityType === 'company' ? 'NIPC' : 'NIF') : 'Identificação Fiscal';

  if (!rawDigits) {
    const err = `${label} obrigatório.`;
    return { valid: false, normalized: '', label, error: err, reason: err };
  }

  if (normCountry !== 'PT') {
    if (rawDigits.length < 5 || rawDigits.length > 24) {
      const err = `${label} inválido (deve ter entre 5 e 24 caracteres alfanuméricos).`;
      return { valid: false, normalized: rawDigits, label, error: err, reason: err };
    }
    return { valid: true, normalized: rawDigits, label };
  }

  const digits = rawDigits.startsWith('PT') ? rawDigits.slice(2) : rawDigits;
  if (!/^\d{9}$/.test(digits)) {
    const err = `${label} português inválido: deve conter exatamente 9 dígitos numéricos.`;
    return { valid: false, normalized: digits, label, error: err, reason: err };
  }

  const first1 = digits.slice(0, 1);
  const first2 = digits.slice(0, 2);
  const singularPrefixes = new Set(['1', '2', '3']);
  const singularTwoDigit = new Set(['45']);
  const companyPrefixes = new Set(['5', '6', '8', '9']);
  const companyTwoDigit = new Set(['70', '71', '72', '74', '75', '77', '78', '79', '90', '91', '98', '99']);

  const isSingularPrefix = singularPrefixes.has(first1) || singularTwoDigit.has(first2);
  const isCompanyPrefix = companyPrefixes.has(first1) || companyTwoDigit.has(first2);

  if (!isSingularPrefix && !isCompanyPrefix) {
    const err = `Prefixo de ${label} português não reconhecido (${first2}...).`;
    return { valid: false, normalized: digits, label, error: err, reason: err };
  }

  if (entityType === 'individual' && !isSingularPrefix) {
    const err = 'NIF de pessoa singular em Portugal deve começar por 1, 2, 3 ou 45.';
    return { valid: false, normalized: digits, label, error: err, reason: err };
  }

  if (entityType === 'company' && !isCompanyPrefix) {
    const err = 'NIPC de empresa em Portugal deve começar por 5, 6, 7 (70-79), 8 ou 9.';
    return { valid: false, normalized: digits, label, error: err, reason: err };
  }

  let sum = 0;
  for (let i = 0; i < 8; i++) {
    sum += Number(digits[i]) * (9 - i);
  }
  const mod11 = sum % 11;
  const expectedCheck = mod11 < 2 ? 0 : 11 - mod11;
  const actualCheck = Number(digits[8]);

  if (actualCheck !== expectedCheck) {
    const err = `Dígito de controlo do ${label} inválido (esperado ${expectedCheck}, recebido ${actualCheck}).`;
    return { valid: false, normalized: digits, label, error: err, reason: err };
  }

  return { valid: true, normalized: digits, label };
}

export interface PostalCodeValidationResult {
  valid: boolean;
  formatted: string;
  error?: string;
  reason?: string;
}

export function validatePostalCode(postalCode: string, country: string): PostalCodeValidationResult {
  const normCountry = normalizeCountryCode(country);
  const trimmed = (postalCode || '').trim();
  if (!trimmed) {
    const err = 'Código postal obrigatório.';
    return { valid: false, formatted: '', error: err, reason: err };
  }

  if (normCountry === 'PT') {
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (/^\d{4}-\d{3}$/.test(trimmed)) {
      return { valid: true, formatted: trimmed };
    }
    if (/^\d{7}$/.test(digitsOnly)) {
      return { valid: true, formatted: `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4)}` };
    }
    const err = 'Código postal português inválido. Use o formato XXXX-XXX (ex: 4700-000).';
    return { valid: false, formatted: trimmed, error: err, reason: err };
  }

  if (normCountry === 'BR') {
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (/^\d{5}-\d{3}$/.test(trimmed)) return { valid: true, formatted: trimmed };
    if (/^\d{8}$/.test(digitsOnly)) return { valid: true, formatted: `${digitsOnly.slice(0, 5)}-${digitsOnly.slice(5)}` };
    const err = 'CEP brasileiro inválido. Use o formato XXXXX-XXX.';
    return { valid: false, formatted: trimmed, error: err, reason: err };
  }

  if (trimmed.length < 3 || trimmed.length > 20) {
    const err = 'Código postal inválido.';
    return { valid: false, formatted: trimmed, error: err, reason: err };
  }
  return { valid: true, formatted: trimmed };
}

export function formatStructuredAddress(addr?: Partial<PartyStructuredAddress> | null): string {
  if (!addr) return '';
  const line1 = [
    addr.street?.trim(),
    addr.number?.trim() ? `n.º ${addr.number.trim()}` : '',
    addr.complement?.trim(),
  ]
    .filter(Boolean)
    .join(', ');
  const line2 = [addr.postalCode?.trim(), addr.city?.trim()].filter(Boolean).join(' ');
  const country = addr.country?.trim();
  return [line1, line2, country && country !== 'PT' ? country : 'Portugal']
    .filter(Boolean)
    .join(', ');
}

// ==================== DUPLICATE DETECTION & LEGACY PROJECTION ====================

export function findDuplicatePartyByTaxId(
  parties: Party[],
  country: string,
  taxId: string,
  ignorePartyId?: string
): Party | undefined {
  const key = buildTaxIdDuplicateKey(country, taxId);
  if (!key) return undefined;
  return parties.find((p) => {
    if (p.id === ignorePartyId) return false;
    if (p.status === 'archived' || p.deletedAt) return false;
    const pKey = p.normalizedTaxKey || buildTaxIdDuplicateKey(p.taxCountry || p.address?.country || 'PT', p.taxId);
    return pKey === key;
  });
}

export interface LegacyDuplicateGroup {
  key: string;
  duplicateKey: string;
  country: string;
  taxCountry: string;
  taxId: string;
  parties: Party[];
  clients: Client[];
  suppliers: Supplier[];
  entries: Array<{
    source: 'party' | 'client' | 'supplier';
    id: string;
    name: string;
    profiles: PartyProfileType[];
    address: string;
    phone?: string;
    email?: string;
    entityType: PartyEntityType;
  }>;
}

/**
 * Finds duplicate records sharing the same normalized (country + taxId) across legacy clients, suppliers, and parties.
 */
export function detectLegacyDuplicateGroups(
  parties: Party[],
  clients: Client[],
  suppliers: Supplier[]
): LegacyDuplicateGroup[] {
  const map = new Map<string, LegacyDuplicateGroup>();

  const linkedClientIds = new Set(parties.map((p) => p.linkedClientId).filter(Boolean) as string[]);
  const linkedSupplierIds = new Set(parties.map((p) => p.linkedSupplierId).filter(Boolean) as string[]);

  const getOrCreate = (country: string, taxId: string): LegacyDuplicateGroup | null => {
    const key = buildTaxIdDuplicateKey(country, taxId);
    if (!key) return null;
    let existing = map.get(key);
    if (!existing) {
      const normCountry = normalizeCountryCode(country);
      existing = {
        key,
        duplicateKey: key,
        country: normCountry,
        taxCountry: normCountry,
        taxId: normalizeTaxId(taxId),
        parties: [],
        clients: [],
        suppliers: [],
        entries: [],
      };
      map.set(key, existing);
    }
    return existing;
  };

  for (const p of parties) {
    if (p.deletedAt || p.status === 'archived') continue;
    const g = getOrCreate(p.taxCountry || p.address?.country || 'PT', p.taxId);
    if (!g) continue;
    if (!g.parties.some((x) => x.id === p.id)) g.parties.push(p);
    if (!g.entries.some((e) => e.source === 'party' && e.id === p.id)) {
      g.entries.push({
        source: 'party',
        id: p.id,
        name: p.name,
        profiles: p.profiles,
        address: formatStructuredAddress(p.address),
        phone: p.phone,
        email: p.email,
        entityType: p.entityType,
      });
    }
  }

  for (const c of clients) {
    if (c.deletedAt || linkedClientIds.has(c.id)) continue;
    const tax = c.nif || c.cpfCnpj || '';
    const country = c.country || (c.cpfCnpj && !c.nif ? 'BR' : 'PT');
    const g = getOrCreate(country, tax);
    if (!g) continue;
    const profiles: PartyProfileType[] =
      c.type === 'both' ? ['client', 'driver'] : c.type === 'driver' ? ['driver'] : ['client'];
    if (!g.clients.some((x) => x.id === c.id)) g.clients.push(c);
    if (!g.entries.some((e) => e.source === 'client' && e.id === c.id)) {
      g.entries.push({
        source: 'client',
        id: c.id,
        name: c.name,
        profiles,
        address: [c.address, c.postalCode, c.city].filter(Boolean).join(', '),
        phone: c.phone,
        email: c.email,
        entityType: c.entityKind || 'individual',
      });
    }
  }

  for (const s of suppliers) {
    if (s.deletedAt || linkedSupplierIds.has(s.id)) continue;
    const country = s.country || 'PT';
    const g = getOrCreate(country, s.nif || '');
    if (!g) continue;
    if (!g.suppliers.some((x) => x.id === s.id)) g.suppliers.push(s);
    if (!g.entries.some((e) => e.source === 'supplier' && e.id === s.id)) {
      g.entries.push({
        source: 'supplier',
        id: s.id,
        name: s.name,
        profiles: ['supplier'],
        address: [s.address, s.postalCode, s.city].filter(Boolean).join(', '),
        phone: s.phone,
        email: s.email,
        entityType: 'company',
      });
    }
  }

  return Array.from(map.values()).filter((g) => g.entries.length > 1);
}

/**
 * Projects persisted parties + unlinked legacy clients & suppliers into a single unified list
 * without losing any legacy record or breaking historical foreign keys.
 */
export function buildUnifiedPartyList(
  persistedParties: Party[],
  clients: Client[],
  suppliers: Supplier[]
): Array<Party & { isLegacyProjection?: boolean }> {
  const result: Array<Party & { isLegacyProjection?: boolean }> = [...persistedParties];
  const linkedClientIds = new Set(persistedParties.map((p) => p.linkedClientId).filter(Boolean) as string[]);
  const linkedSupplierIds = new Set(persistedParties.map((p) => p.linkedSupplierId).filter(Boolean) as string[]);

  for (const c of clients) {
    if (c.deletedAt || linkedClientIds.has(c.id)) continue;
    const profiles: PartyProfileType[] =
      c.type === 'both' ? ['client', 'driver'] : c.type === 'driver' ? ['driver'] : ['client'];
    const tax = c.nif || c.cpfCnpj || '';
    const country = normalizeCountryCode(c.country || (c.cpfCnpj && !c.nif ? 'BR' : 'PT'));
    const rawCats = (c.drivingLicense?.categories || '')
      .split(/[,;/\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);

    result.push({
      id: c.partyId || `legacy_cli_${c.id}`,
      partyCode: c.clientCode,
      entityType: c.entityKind || 'individual',
      profiles,
      name: c.name,
      taxId: tax,
      taxCountry: country,
      normalizedTaxKey: buildTaxIdDuplicateKey(country, tax) || undefined,
      address: {
        street: c.address || '',
        number: c.streetNumber || '',
        complement: c.addressComplement || '',
        postalCode: c.postalCode || '',
        city: c.city || '',
        country,
      },
      phone: c.phone,
      whatsapp: c.whatsapp,
      email: c.email,
      primaryContactName: c.primaryContactName || c.emergencyContactName,
      iban: c.iban,
      nationality: c.nationality,
      birthDate: c.birthDate,
      idDocument: c.idDocument?.number
        ? {
            docType: (['CC', 'Passaporte', 'Título de Residência', 'BI', 'Outro'].includes(
              c.idDocument.docType || ''
            )
              ? c.idDocument.docType
              : 'CC') as PartyIdDocumentRecord['docType'],
            number: c.idDocument.number,
            issuingCountry: c.idDocument.issuingCountry || country,
            issueDate: c.idDocument.issueDate,
            expiryDate: c.idDocument.expiryDate,
          }
        : undefined,
      drivingLicense:
        c.drivingLicense?.number || c.licenseNumber
          ? {
              number: c.drivingLicense?.number || c.licenseNumber || '',
              issuingCountry: c.drivingLicense?.issuingCountry || country,
              issueDate: c.drivingLicense?.issueDate,
              expiryDate: c.drivingLicense?.expiryDate || c.licenseExpiry,
              categories: rawCats.length > 0 ? rawCats : ['B'],
              restrictions: c.drivingLicense?.restrictions,
            }
          : undefined,
      creditLimit: c.creditLimit,
      tvdeProfile: c.tvdeProfile,
      linkedClientId: c.id,
      status: c.status,
      notes: c.notes,
      companyId: c.companyId,
      ownerId: c.ownerId,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      isLegacyProjection: true,
    });
  }

  for (const s of suppliers) {
    if (s.deletedAt || linkedSupplierIds.has(s.id)) continue;
    const country = normalizeCountryCode(s.country || 'PT');
    const tax = s.nif || '';
    result.push({
      id: s.partyId || `legacy_sup_${s.id}`,
      partyCode: s.code,
      entityType: 'company',
      profiles: ['supplier'],
      name: s.name,
      taxId: tax,
      taxCountry: country,
      normalizedTaxKey: buildTaxIdDuplicateKey(country, tax) || undefined,
      address: {
        street: s.address || '',
        number: s.streetNumber || '',
        complement: s.addressComplement || '',
        postalCode: s.postalCode || '',
        city: s.city || '',
        country,
      },
      phone: s.phone,
      whatsapp: s.whatsapp,
      email: s.email,
      primaryContactName: s.contactPerson,
      iban: s.iban,
      supplierCategory: s.category,
      paymentTerms: s.paymentTerms,
      supplierRating: s.rating,
      linkedSupplierId: s.id,
      status: s.active === false ? 'archived' : 'active',
      notes: s.notes,
      companyId: s.companyId,
      ownerId: s.ownerId,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      isLegacyProjection: true,
    });
  }

  return result;
}

// ==================== DOCUMENT EXPIRY & COMPLIANCE ENGINE ====================

export function normalizeAlertDays(alertDays?: number[]): number[] {
  if (!Array.isArray(alertDays) || alertDays.length === 0) {
    return [...DEFAULT_DOCUMENT_ALERT_DAYS];
  }
  const cleaned = Array.from(
    new Set(
      alertDays
        .map((n) => Math.max(0, Math.min(365, Math.floor(Number(n)))))
        .filter((n) => Number.isFinite(n))
    )
  ).sort((a, b) => b - a);
  return cleaned.length > 0 ? cleaned : [...DEFAULT_DOCUMENT_ALERT_DAYS];
}

export function diffDaysIso(targetDateIso: string, refDateIso: string): number {
  const t = new Date(`${targetDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const r = new Date(`${refDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(t) || Number.isNaN(r)) return 0;
  return Math.round((t - r) / (1000 * 60 * 60 * 24));
}

export interface DocumentStatusEvaluation {
  status: PartyDocumentStatus;
  label: 'Em falta' | 'Válido' | 'A vencer' | 'Vencido';
  daysRemaining?: number;
  daysUntilExpiry?: number;
  expiryDate?: string;
  alertThresholdHit?: number; // e.g. 30, 15, 7, 0
  reason?: string;
}

export function evaluateIdDocumentStatus(
  idDoc?: PartyIdDocumentRecord,
  refDateIso = new Date().toISOString().slice(0, 10),
  alertDaysInput?: number[]
): DocumentStatusEvaluation {
  if (!idDoc || !idDoc.number?.trim()) {
    return { status: 'missing', label: 'Em falta', reason: 'Documento de identificação não registado.' };
  }
  if (idDoc.noExpiry && ID_DOC_TYPES_ALLOWING_NO_EXPIRY.has(idDoc.docType)) {
    return { status: 'valid', label: 'Válido', reason: 'Documento sem data de validade.' };
  }
  if (!idDoc.expiryDate?.trim()) {
    return { status: 'missing', label: 'Em falta', reason: 'Data de validade do documento em falta.' };
  }
  return evaluateExpiryDateStatus(idDoc.expiryDate, refDateIso, alertDaysInput, 'Documento de identificação');
}

export function evaluateDrivingLicenseStatus(
  license?: PartyDrivingLicenseRecord,
  refDateIso = new Date().toISOString().slice(0, 10),
  alertDaysInput?: number[],
  requiredCategory?: string
): DocumentStatusEvaluation {
  if (!license || !license.number?.trim()) {
    return { status: 'missing', label: 'Em falta', reason: 'Carta de condução não registada.' };
  }

  const normalizedReqCat = requiredCategory?.trim().toUpperCase();
  const cats = normalizeLicenseCategoriesArray(license.categories);
  const detailed = Array.isArray(license.categoriesDetailed) ? license.categoriesDetailed : [];

  if (normalizedReqCat) {
    const hasCat =
      cats.includes(normalizedReqCat) ||
      detailed.some((d) => d.category.trim().toUpperCase() === normalizedReqCat);
    if (!hasCat) {
      return {
        status: 'missing',
        label: 'Em falta',
        reason: `Categoria obrigatória "${normalizedReqCat}" não habilitada na carta de condução.`,
      };
    }
    const catEntry = detailed.find((d) => d.category.trim().toUpperCase() === normalizedReqCat);
    if (catEntry?.expiryDate?.trim()) {
      const catEval = evaluateExpiryDateStatus(
        catEntry.expiryDate,
        refDateIso,
        alertDaysInput,
        `Categoria ${normalizedReqCat} da carta de condução`
      );
      if (catEval.status === 'expired' || catEval.status === 'expiring') {
        return catEval;
      }
    }
  }

  if (!license.expiryDate?.trim()) {
    // Fallback to earliest category expiry date if overall expiry is omitted
    const catExpiries = detailed
      .map((d) => d.expiryDate?.trim())
      .filter(Boolean) as string[];
    if (catExpiries.length === 0) {
      return { status: 'missing', label: 'Em falta', reason: 'Data de validade da carta de condução em falta.' };
    }
    catExpiries.sort();
    return evaluateExpiryDateStatus(catExpiries[0], refDateIso, alertDaysInput, 'Carta de condução');
  }

  return evaluateExpiryDateStatus(license.expiryDate, refDateIso, alertDaysInput, 'Carta de condução');
}

function evaluateExpiryDateStatus(
  expiryDate: string,
  refDateIso: string,
  alertDaysInput: number[] | undefined,
  docLabel: string
): DocumentStatusEvaluation {
  const alertDays = normalizeAlertDays(alertDaysInput);
  const maxWindow = Math.max(...alertDays, 30);
  const daysRemaining = diffDaysIso(expiryDate, refDateIso);

  if (daysRemaining < 0) {
    return {
      status: 'expired',
      label: 'Vencido',
      daysRemaining,
      daysUntilExpiry: daysRemaining,
      expiryDate,
      alertThresholdHit: 0,
      reason: `${docLabel} vencido há ${Math.abs(daysRemaining)} dia(s) (expirou em ${expiryDate}).`,
    };
  }

  if (daysRemaining === 0) {
    return {
      status: 'expiring',
      label: 'A vencer',
      daysRemaining: 0,
      daysUntilExpiry: 0,
      expiryDate,
      alertThresholdHit: 0,
      reason: `${docLabel} vence hoje (${expiryDate}).`,
    };
  }

  if (daysRemaining <= maxWindow) {
    // Smallest threshold >= daysRemaining (e.g., 7, 15, 30)
    const asc = [...alertDays].filter((d) => d > 0).sort((a, b) => a - b);
    const hit = asc.find((d) => daysRemaining <= d) ?? maxWindow;
    return {
      status: 'expiring',
      label: 'A vencer',
      daysRemaining,
      daysUntilExpiry: daysRemaining,
      expiryDate,
      alertThresholdHit: hit,
      reason: `${docLabel} vence em ${daysRemaining} dia(s) (${expiryDate}).`,
    };
  }

  return {
    status: 'valid',
    label: 'Válido',
    daysRemaining,
    daysUntilExpiry: daysRemaining,
    expiryDate,
  };
}

export interface PartyComplianceSummary {
  idDocument: DocumentStatusEvaluation;
  drivingLicense: DocumentStatusEvaluation;
  overallStatus: PartyDocumentStatus;
  overallLabel: 'Em falta' | 'Válido' | 'A vencer' | 'Vencido';
  requiresDrivingLicense: boolean;
}

export function evaluatePartyCompliance(
  party: Pick<Party, 'entityType' | 'profiles' | 'idDocument' | 'drivingLicense'>,
  refDateIso = new Date().toISOString().slice(0, 10),
  alertDays?: number[]
): PartyComplianceSummary {
  // Companies don't hold individual ID/driving license documents
  if (party.entityType === 'company') {
    const valid: DocumentStatusEvaluation = { status: 'valid', label: 'Válido' };
    return {
      idDocument: valid,
      drivingLicense: valid,
      overallStatus: 'valid',
      overallLabel: 'Válido',
      requiresDrivingLicense: false,
    };
  }

  const isDriver = party.profiles.includes('driver');
  const isClient = party.profiles.includes('client');
  const isSupplierOnly =
    party.profiles.includes('supplier') && !isDriver && !isClient;

  const idEval = evaluateIdDocumentStatus(party.idDocument, refDateIso, alertDays);
  const licEval = evaluateDrivingLicenseStatus(party.drivingLicense, refDateIso, alertDays);

  // A supplier-only individual does NOT require a driving license just for being a supplier
  const requiresDrivingLicense = isDriver;
  const relevant: DocumentStatusEvaluation[] = isSupplierOnly
    ? [idEval.status === 'missing' ? { status: 'valid', label: 'Válido' } : idEval]
    : requiresDrivingLicense
      ? [idEval, licEval]
      : [idEval, ...(party.drivingLicense?.number ? [licEval] : [])];

  const rank: Record<PartyDocumentStatus, number> = {
    expired: 4,
    missing: 3,
    expiring: 2,
    valid: 1,
  };
  let worst = relevant[0] || idEval;
  for (const ev of relevant) {
    if (rank[ev.status] > rank[worst.status]) {
      worst = ev;
    }
  }

  return {
    idDocument: idEval,
    drivingLicense: licEval,
    overallStatus: worst.status,
    overallLabel: worst.label,
    requiresDrivingLicense,
  };
}

// ==================== OPERATION-SPECIFIC COMPLIANCE GATE ====================

export interface DriverHandoverEligibilityResult {
  allowed: boolean;
  blockingReasons: string[];
  warnings: string[];
  idEvaluation?: DocumentStatusEvaluation;
  licenseEvaluation?: DocumentStatusEvaluation;
}

/**
 * Enforces operation-specific document requirements:
 * - Supplier registration/operations: no driver's license required.
 * - Reservation: ALLOWED even if license is missing/expired, but returns warnings.
 * - Vehicle delivery/handover to client-driver OR assigning a vehicle to a driver:
 *   BLOCKS if driving license is missing, expired on operationDate, or lacks required category.
 * - Also WARNS if ID document or driving license expires during [operationDate, rentalEndDate].
 */
export function checkDriverHandoverEligibility(params: {
  party?: Pick<
    Party,
    'name' | 'entityType' | 'profiles' | 'idDocument' | 'drivingLicense'
  > | null;
  operation: 'reservation' | 'delivery' | 'driver_assignment';
  operationDate?: string;
  rentalEndDate?: string;
  driverWillDrive?: boolean;
  requiredCategory?: string;
  alertDays?: number[];
}): DriverHandoverEligibilityResult {
  const {
    party,
    operation,
    operationDate = new Date().toISOString().slice(0, 10),
    rentalEndDate,
    driverWillDrive = true,
    requiredCategory = 'B',
    alertDays,
  } = params;

  if (!party) {
    return { allowed: true, blockingReasons: [], warnings: [] };
  }

  // If client will not drive (e.g. company contract with separate driver or pure supplier), do not block on client license
  if (operation !== 'driver_assignment' && !driverWillDrive) {
    return { allowed: true, blockingReasons: [], warnings: [] };
  }

  // Company entity on rental contract: company itself has no personal driving license unless driver assigned
  if (party.entityType === 'company' && operation !== 'driver_assignment') {
    return { allowed: true, blockingReasons: [], warnings: [] };
  }

  const refDate = operationDate.slice(0, 10);
  const idEval = evaluateIdDocumentStatus(party.idDocument, refDate, alertDays);
  const licEval = evaluateDrivingLicenseStatus(
    party.drivingLicense,
    refDate,
    alertDays,
    requiredCategory
  );

  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  if (licEval.status === 'missing') {
    const msg = `Carta de condução em falta ou sem categoria "${requiredCategory}" para ${party.name}. Atualize a ficha em Pessoas e Empresas → Documentos.`;
    if (operation === 'reservation') warnings.push(msg);
    else blockingReasons.push(`Entrega/Atribuição bloqueada: ${msg}`);
  } else if (licEval.status === 'expired') {
    const msg = `Carta de condução vencida (${licEval.expiryDate}) para ${party.name}. Atualize o documento em Pessoas e Empresas → Documentos antes de entregar a viatura.`;
    if (operation === 'reservation') warnings.push(msg);
    else blockingReasons.push(`Entrega/Atribuição bloqueada: ${msg}`);
  } else if (licEval.status === 'expiring') {
    warnings.push(
      `Atenção: a carta de condução de ${party.name} vence em ${licEval.daysRemaining} dia(s) (${licEval.expiryDate}).`
    );
  }

  if (idEval.status === 'expired') {
    const msg = `Documento de identificação (${party.idDocument?.docType || 'ID'}) vencido em ${idEval.expiryDate} para ${party.name}.`;
    if (operation === 'reservation') warnings.push(msg);
    else blockingReasons.push(`Entrega/Atribuição bloqueada: ${msg}`);
  } else if (idEval.status === 'expiring') {
    warnings.push(
      `Atenção: o documento de identificação de ${party.name} vence em ${idEval.daysRemaining} dia(s) (${idEval.expiryDate}).`
    );
  }

  // Mid-rental expiry warning: valid on delivery date, but expires before rentalEndDate
  if (rentalEndDate && rentalEndDate.slice(0, 10) > refDate) {
    const endIso = rentalEndDate.slice(0, 10);
    if (
      licEval.status !== 'expired' &&
      licEval.status !== 'missing' &&
      party.drivingLicense?.expiryDate &&
      party.drivingLicense.expiryDate.slice(0, 10) < endIso
    ) {
      warnings.push(
        `Aviso de vigência: a carta de condução de ${party.name} expira em ${party.drivingLicense.expiryDate} (durante o período de aluguer até ${endIso}).`
      );
    }
    if (
      idEval.status !== 'expired' &&
      idEval.status !== 'missing' &&
      !party.idDocument?.noExpiry &&
      party.idDocument?.expiryDate &&
      party.idDocument.expiryDate.slice(0, 10) < endIso
    ) {
      warnings.push(
        `Aviso de vigência: o documento de identificação de ${party.name} expira em ${party.idDocument.expiryDate} (durante o período de aluguer até ${endIso}).`
      );
    }
  }

  return {
    allowed: blockingReasons.length === 0,
    blockingReasons,
    warnings,
    idEvaluation: idEval,
    licenseEvaluation: licEval,
  };
}

// ==================== IMMUTABLE DOCUMENT SNAPSHOTS ====================

export function buildPartySnapshot(
  party: Pick<
    Party,
    'id' | 'linkedClientId' | 'entityType' | 'name' | 'taxId' | 'address' | 'phone' | 'email' | 'drivingLicense'
  >,
  capturedAt = new Date().toISOString()
): PartyDocumentSnapshot {
  return {
    partyId: party.id,
    clientId: party.linkedClientId,
    entityType: party.entityType,
    name: party.name,
    taxId: party.taxId,
    fullAddress: formatStructuredAddress(party.address),
    postalCode: party.address?.postalCode || '',
    city: party.address?.city || '',
    country: party.address?.country || 'PT',
    phone: party.phone || '',
    email: party.email || '',
    licenseNumber: party.drivingLicense?.number || '',
    capturedAt,
  };
}

export function buildPartySnapshotFromClient(
  client: Client,
  capturedAt = new Date().toISOString()
): PartyDocumentSnapshot {
  const fullAddress = formatStructuredAddress({
    street: client.address || '',
    number: client.streetNumber || '',
    complement: client.addressComplement || '',
    postalCode: client.postalCode || '',
    city: client.city || '',
    country: client.country || 'PT',
  });
  return {
    partyId: client.partyId,
    clientId: client.id,
    entityType: client.entityKind || 'individual',
    name: client.name,
    taxId: client.nif || client.cpfCnpj || '',
    fullAddress,
    postalCode: client.postalCode || '',
    city: client.city || '',
    country: client.country || 'PT',
    phone: client.phone || client.whatsapp || '',
    email: client.email || '',
    licenseNumber: client.drivingLicense?.number || client.licenseNumber || '',
    capturedAt,
  };
}

/**
 * Resolves the effective client snapshot for rendering a contract PDF/text.
 * If the contract is already signed, it ALWAYS returns the frozen snapshot captured at signing time
 * so subsequent address/data edits in Pessoas e Empresas never alter already signed contracts.
 */
export function resolveContractPartySnapshot(
  contract: Pick<Contract, 'signedAt' | 'signedPartySnapshot' | 'clientAddressSnapshot' | 'clientTaxIdSnapshot' | 'clientName'>,
  currentPartyOrClient?: Party | Client
): PartyDocumentSnapshot | undefined {
  if (contract.signedAt && contract.signedPartySnapshot) {
    return contract.signedPartySnapshot;
  }
  if (contract.signedAt && contract.clientAddressSnapshot) {
    return {
      name: contract.clientName,
      taxId: contract.clientTaxIdSnapshot,
      fullAddress: contract.clientAddressSnapshot,
      capturedAt: contract.signedAt,
    };
  }
  if (!currentPartyOrClient) return contract.signedPartySnapshot;
  if ('entityType' in currentPartyOrClient && 'profiles' in currentPartyOrClient) {
    return buildPartySnapshot(currentPartyOrClient);
  }
  return buildPartySnapshotFromClient(currentPartyOrClient);
}

/**
 * Searches parties by name, NIF/NIPC, postal code, or phone (case/diacritic/punctuation insensitive).
 */
export function matchesPartySearch(party: Party, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const qDigits = q.replace(/[^a-z0-9]/g, '');
  const haystacks = [
    party.name,
    party.partyCode,
    party.taxId,
    party.address?.postalCode,
    party.address?.city,
    party.address?.street,
    party.phone,
    party.whatsapp,
    party.email,
    party.primaryContactName,
    party.employerCompanyName,
    party.tvdeProfile?.uberCode,
    party.tvdeProfile?.boltCode,
  ]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase());

  if (haystacks.some((h) => h.includes(q))) return true;
  if (qDigits.length >= 3) {
    const digitHaystacks = [
      party.taxId,
      party.address?.postalCode,
      party.phone,
      party.whatsapp,
    ]
      .filter(Boolean)
      .map((s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (digitHaystacks.some((h) => h.includes(qDigits))) return true;
  }
  return false;
}

export function normalizeLicenseCategoriesArray(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(/[,;/\s]+/)
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    );
  }
  if (Array.isArray(raw)) {
    const out = new Set<string>();
    for (const item of raw) {
      if (typeof item === 'string') {
        for (const token of item.split(/[,;/\s]+/)) {
          const clean = token.trim().toUpperCase();
          if (clean) out.add(clean);
        }
      } else if (item && typeof item === 'object' && 'category' in item) {
        const cat = String((item as { category?: unknown }).category || '')
          .trim()
          .toUpperCase();
        if (cat) out.add(cat);
      }
    }
    return Array.from(out);
  }
  return [];
}

export function buildCategoriesString(
  categories: string[] | string | undefined,
  detailed?: PartyLicenseCategoryEntry[]
): string {
  const set = new Set<string>(normalizeLicenseCategoriesArray(categories));
  for (const d of Array.isArray(detailed) ? detailed : []) {
    if (d?.category?.trim()) set.add(d.category.trim().toUpperCase());
  }
  return Array.from(set).join(', ');
}
