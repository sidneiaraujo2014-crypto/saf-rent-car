import { Timestamp, deleteField, serverTimestamp } from 'firebase/firestore';

/**
 * Exact key allowlist matching firestore.rules `isValidVehicleCore(data)`.
 * Any key outside this set is stripped before writing so Firestore `hasOnly()` never rejects a document.
 */
export const VEHICLE_FIRESTORE_ALLOWED_KEYS = new Set<string>([
  'companyId', 'branchId', 'deletedAt', 'deletedBy', 'deletedByName', 'updatedBy', 'updatedByName',
  'ownerType', 'ownerCompanyId', 'ownerCompanyName', 'ownerCompanyNif', 'custodyStatus',
  'loanedToCompanyId', 'loanedToCompanyName', 'loanStartDate', 'loanExpectedReturnDate', 'loanReason', 'interCompanyTransfers',
  'internalCode', 'plate', 'plateCountry', 'plateHistory', 'firstRegistrationDate', 'firstRegistrationPrecision', 'portugalRegistrationDate', 'portugalRegistrationPrecision', 'fieldProvenance',
  'brand', 'model', 'version', 'year', 'color', 'bodyType', 'vin', 'category', 'fuelType', 'hybridCombustionFuel',
  'engineDisplacement', 'powerHp', 'transmission', 'doors', 'seats', 'status', 'authorizedUses',
  'currentKm', 'initialKm', 'odometerOffsetKm', 'mileageHistory',
  'dailyRate', 'weeklyRate', 'monthlyRate', 'acquisitionDate', 'supplierPartyId', 'supplier',
  'purchasePrice', 'purchaseCurrency', 'purchaseVatRate', 'purchaseVatAmount', 'purchaseTotalAmount',
  'purchaseInvoiceRef', 'purchaseAttachmentId', 'purchasePaymentMethod', 'purchasePaymentStatus',
  'purchasePaidAmount', 'purchaseInstallmentsCount', 'linkedPayableTransactionId', 'purchaseExpenses',
  'accountingClassification', 'marketValue', 'salePrice', 'financingEntity', 'financingContractRef',
  'financingBalance', 'monthlyInstallment', 'depreciationAnnualPct',
  'insuranceProvider', 'insurancePolicyNumber', 'insuranceExpiry', 'insuranceAttachmentId',
  'iucAmount', 'iucExpiry', 'iucAttachmentId', 'inspectionExpiry', 'inspectionAttachmentId',
  'duaReference', 'duaExpiry', 'duaAttachmentId', 'tvdeLicenseNumber', 'tvdeLicenseExpiry', 'tvdeAttachmentId',
  'tiresSpec', 'tiresCondition', 'lastTireChangeDate', 'nextServiceKm', 'nextServiceDate',
  'gpsLocation', 'media', 'keysAvailable', 'keysNotes', 'equipment', 'externalRefs',
  'bookValue', 'preventivePlans', 'transferHistory', 'workshopBlockedByOrderId', 'workshopBlockedFrom', 'workshopBlockedUntil',
  'notes', 'ownerId', 'createdAt', 'updatedAt',
]);

const OPT_STRING_MAX_LEN: Record<string, number> = {
  companyId: 128,
  deletedAt: 40,
  ownerCompanyId: 128,
  ownerCompanyName: 160,
  ownerCompanyNif: 32,
  loanedToCompanyId: 128,
  loanedToCompanyName: 160,
  loanStartDate: 32,
  loanExpectedReturnDate: 32,
  loanReason: 300,
  internalCode: 40,
  plateCountry: 12,
  firstRegistrationDate: 32,
  portugalRegistrationDate: 32,
  version: 120,
  color: 60,
  bodyType: 32,
  vin: 40,
  category: 80,
  engineDisplacement: 32,
  notes: 1500,
};

const OPT_NUMBER_KEYS = new Set<string>([
  'powerHp', 'doors', 'seats', 'initialKm', 'odometerOffsetKm',
  'weeklyRate', 'monthlyRate', 'purchasePrice',
]);

const OPT_LIST_MAX_LEN: Record<string, number> = {
  interCompanyTransfers: 40,
  plateHistory: 30,
  authorizedUses: 10,
  mileageHistory: 200,
  purchaseExpenses: 40,
  media: 12,
  equipment: 30,
};

const OPT_ENUMS: Record<string, Set<string>> = {
  ownerType: new Set(['group_company', 'external_partner', 'private_owner']),
  custodyStatus: new Set(['own', 'loaned', 'transferred']),
  firstRegistrationPrecision: new Set(['day', 'month', 'year']),
  portugalRegistrationPrecision: new Set(['day', 'month', 'year']),
  hybridCombustionFuel: new Set(['petrol', 'diesel', 'lpg', 'other']),
  transmission: new Set(['manual', 'automatic', 'semi_automatic']),
  purchasePaymentStatus: new Set(['paid', 'partial', 'pending', 'financed']),
  accountingClassification: new Set([
    'fixed_asset_tangible',
    'inventory_merchandise',
    'financial_leasing',
    'operating_lease',
  ]),
};

const VALID_FUEL_TYPES = new Set([
  'diesel', 'petrol', 'lpg', 'hybrid', 'plugin_hybrid', 'electric', 'other',
]);

const VALID_STATUSES = new Set([
  'available', 'reserved', 'rented', 'tvde', 'uber_eats', 'slot',
  'maintenance', 'damaged', 'blocked', 'for_sale', 'sold', 'inactive',
]);

function stripUndefinedDeep(value: unknown): unknown {
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item));
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return value;
}

function isFirestoreTimestamp(val: unknown): val is Timestamp {
  return (
    val instanceof Timestamp ||
    (typeof val === 'object' &&
      val !== null &&
      typeof (val as { seconds?: unknown }).seconds === 'number' &&
      typeof (val as { nanoseconds?: unknown }).nanoseconds === 'number' &&
      typeof (val as { toDate?: unknown }).toDate === 'function')
  );
}

/**
 * Builds a complete, schema-guaranteed Firestore document for `vehicles/{vehicleId}`.
 * Preserves existing `ownerId` and `createdAt` verbatim when valid so `allow create`/`allow update`
 * checks pass, while purging any unknown keys, `null`s, or malformed values.
 */
export function sanitizeVehicleDocForFirestore(params: {
  existingRaw?: Record<string, unknown>;
  mergedFields: Record<string, unknown>;
  fallbackUid: string;
}): Record<string, unknown> {
  const { existingRaw, mergedFields, fallbackUid } = params;
  const combined: Record<string, unknown> = {
    ...(existingRaw || {}),
    ...mergedFields,
  };

  const out: Record<string, unknown> = {};

  for (const [key, rawVal] of Object.entries(combined)) {
    if (!VEHICLE_FIRESTORE_ALLOWED_KEYS.has(key)) continue;
    if (key === 'ownerId' || key === 'createdAt' || key === 'updatedAt') continue;
    if (rawVal === undefined || rawVal === null) continue;

    // Enum-validated optional fields
    if (OPT_ENUMS[key]) {
      if (typeof rawVal === 'string' && OPT_ENUMS[key].has(rawVal)) {
        out[key] = rawVal;
      }
      continue;
    }

    // String-length-validated optional fields
    if (OPT_STRING_MAX_LEN[key] !== undefined) {
      if (typeof rawVal === 'string') {
        const maxLen = OPT_STRING_MAX_LEN[key];
        const trimmed = rawVal.trim();
        if (trimmed.length > 0) {
          out[key] = trimmed.slice(0, maxLen);
        }
      }
      continue;
    }

    // Number-validated optional fields
    if (OPT_NUMBER_KEYS.has(key)) {
      const n = typeof rawVal === 'number' ? rawVal : Number(rawVal);
      if (Number.isFinite(n)) {
        out[key] = n;
      }
      continue;
    }

    // Bounded list optional fields
    if (OPT_LIST_MAX_LEN[key] !== undefined) {
      if (Array.isArray(rawVal)) {
        out[key] = stripUndefinedDeep(rawVal.slice(-OPT_LIST_MAX_LEN[key]));
      }
      continue;
    }

    // Map optional fields
    if (key === 'fieldProvenance') {
      if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
        out[key] = stripUndefinedDeep(rawVal);
      }
      continue;
    }

    // Skip empty strings for optional unvalidated fields
    if (typeof rawVal === 'string' && rawVal.trim() === '') continue;

    out[key] = stripUndefinedDeep(rawVal);
  }

  // Enforce ALL required fields from isValidVehicleCore
  const plateStr = String(combined.plate ?? '').trim().toUpperCase();
  out.plate = (plateStr.length >= 2 ? plateStr : '00-XX-00').slice(0, 24);

  const brandStr = String(combined.brand ?? '').trim();
  out.brand = (brandStr.length >= 1 ? brandStr : 'Por completar').slice(0, 80);

  const modelStr = String(combined.model ?? '').trim();
  out.model = (modelStr.length >= 1 ? modelStr : 'Viatura').slice(0, 100);

  const parsedYear = Number(combined.year);
  out.year =
    Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2100
      ? Math.round(parsedYear)
      : new Date().getFullYear();

  const fuelStr = String(combined.fuelType ?? '');
  out.fuelType = VALID_FUEL_TYPES.has(fuelStr) ? fuelStr : 'other';

  const statusStr = String(combined.status ?? '');
  out.status = VALID_STATUSES.has(statusStr) ? statusStr : 'available';

  const parsedKm = Number(combined.currentKm);
  out.currentKm = Number.isFinite(parsedKm) && parsedKm >= 0 ? parsedKm : 0;

  const parsedDailyRate = Number(combined.dailyRate);
  out.dailyRate = Number.isFinite(parsedDailyRate) && parsedDailyRate >= 0 ? parsedDailyRate : 0;

  // Preserve immutable ownerId & createdAt verbatim from existing Firestore document when valid
  const existingOwner = existingRaw?.ownerId;
  out.ownerId =
    typeof existingOwner === 'string' && existingOwner.trim().length > 0
      ? existingOwner
      : fallbackUid;

  const existingCreated = existingRaw?.createdAt;
  out.createdAt = isFirestoreTimestamp(existingCreated) ? existingCreated : serverTimestamp();
  out.updatedAt = serverTimestamp();

  return out;
}

const REQUIRED_VEHICLE_KEYS = [
  'plate',
  'brand',
  'model',
  'year',
  'fuelType',
  'status',
  'currentKm',
  'dailyRate',
] as const;

function valuesRoughlyEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'object') {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Pure client-side mirror of `isValidVehicle(data)` in `firestore.rules`.
 * Returns an empty array when the document satisfies every rule predicate.
 */
export function diagnoseVehicleRuleViolations(doc: Record<string, unknown>): string[] {
  const issues: string[] = [];
  for (const req of [...REQUIRED_VEHICLE_KEYS, 'ownerId', 'createdAt', 'updatedAt']) {
    if (!(req in doc)) issues.push(`missing:${req}`);
  }
  for (const k of Object.keys(doc)) {
    if (!VEHICLE_FIRESTORE_ALLOWED_KEYS.has(k)) issues.push(`disallowed_key:${k}`);
  }
  for (const [k, maxLen] of Object.entries(OPT_STRING_MAX_LEN)) {
    if (k in doc) {
      const v = doc[k];
      if (typeof v !== 'string' || v.length > maxLen) {
        issues.push(`optStr:${k}(type=${typeof v},len=${typeof v === 'string' ? v.length : -1})`);
      }
    }
  }
  for (const k of OPT_NUMBER_KEYS) {
    if (k in doc && (typeof doc[k] !== 'number' || !Number.isFinite(doc[k] as number))) {
      issues.push(`optNum:${k}(type=${typeof doc[k]})`);
    }
  }
  for (const [k, maxLen] of Object.entries(OPT_LIST_MAX_LEN)) {
    if (k in doc) {
      const v = doc[k];
      if (!Array.isArray(v) || v.length > maxLen) {
        issues.push(`optList:${k}(isArr=${Array.isArray(v)},len=${Array.isArray(v) ? v.length : -1})`);
      }
    }
  }
  for (const [k, allowed] of Object.entries(OPT_ENUMS)) {
    if (k in doc && (typeof doc[k] !== 'string' || !allowed.has(doc[k] as string))) {
      issues.push(`optEnum:${k}(val=${String(doc[k])})`);
    }
  }
  if ('fieldProvenance' in doc) {
    const v = doc.fieldProvenance;
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      issues.push('optMap:fieldProvenance');
    }
  }
  if (typeof doc.plate !== 'string' || doc.plate.length < 2 || doc.plate.length > 24) {
    issues.push(`plate:${String(doc.plate)}`);
  }
  if (typeof doc.brand !== 'string' || doc.brand.length < 1 || doc.brand.length > 80) {
    issues.push(`brand:${String(doc.brand)}`);
  }
  if (typeof doc.model !== 'string' || doc.model.length < 1 || doc.model.length > 100) {
    issues.push(`model:${String(doc.model)}`);
  }
  if (typeof doc.year !== 'number' || doc.year < 1950 || doc.year > 2100) {
    issues.push(`year:${String(doc.year)}`);
  }
  if (typeof doc.fuelType !== 'string' || !VALID_FUEL_TYPES.has(doc.fuelType)) {
    issues.push(`fuelType:${String(doc.fuelType)}`);
  }
  if (typeof doc.status !== 'string' || !VALID_STATUSES.has(doc.status)) {
    issues.push(`status:${String(doc.status)}`);
  }
  if (typeof doc.currentKm !== 'number' || doc.currentKm < 0) {
    issues.push(`currentKm:${String(doc.currentKm)}`);
  }
  if (typeof doc.dailyRate !== 'number' || doc.dailyRate < 0) {
    issues.push(`dailyRate:${String(doc.dailyRate)}`);
  }
  if (typeof doc.ownerId !== 'string' || doc.ownerId.trim().length === 0) {
    issues.push(`ownerId:${String(doc.ownerId)}`);
  }
  return issues;
}

/**
 * Builds a minimal, targeted `updateDoc` patch for an existing `vehicles/{vehicleId}` document.
 * - NEVER touches `ownerId` or `createdAt` when already valid on the server (avoiding Timestamp
 *   round-trip mismatches and immutable-field rejections).
 * - Only writes fields changed by `mergedFields` or repaired from invalid/missing server values.
 * - Deletes ONLY stray/unknown/cleared/malformed keys that actually exist on `existingRaw`.
 */
export function buildVehicleUpdatePatch(params: {
  existingRaw: Record<string, unknown>;
  mergedFields: Record<string, unknown>;
  fallbackUid: string;
}): { patch: Record<string, unknown>; sanitizedPreview: Record<string, unknown> } {
  const { existingRaw, mergedFields, fallbackUid } = params;
  const sanitized = sanitizeVehicleDocForFirestore({ existingRaw, mergedFields, fallbackUid });
  const patch: Record<string, unknown> = {};

  // 1. Apply all fields explicitly targeted by `mergedFields`
  for (const key of Object.keys(mergedFields)) {
    if (key === 'ownerId' || key === 'createdAt' || key === 'updatedAt') continue;
    if (key in sanitized) {
      patch[key] = sanitized[key];
    } else if (key in existingRaw) {
      patch[key] = deleteField();
    }
  }

  // 2. Repair any existing server fields that are invalid, malformed, or outside the allowlist
  for (const existingKey of Object.keys(existingRaw)) {
    if (existingKey === 'ownerId' || existingKey === 'createdAt' || existingKey === 'updatedAt') {
      continue;
    }
    if (existingKey in patch) continue;
    if (!(existingKey in sanitized)) {
      patch[existingKey] = deleteField();
    } else if (!valuesRoughlyEqual(existingRaw[existingKey], sanitized[existingKey])) {
      patch[existingKey] = sanitized[existingKey];
    }
  }

  // 3. Ensure every required field exists and is valid even if missing on legacy server docs
  for (const reqKey of REQUIRED_VEHICLE_KEYS) {
    if (!(reqKey in patch) && !(reqKey in existingRaw)) {
      patch[reqKey] = sanitized[reqKey];
    }
  }

  // 4. Only repair ownerId / createdAt if missing or invalid on the server document
  const existingOwner = existingRaw.ownerId;
  if (typeof existingOwner !== 'string' || existingOwner.trim().length === 0) {
    patch.ownerId = fallbackUid;
  }
  const existingCreated = existingRaw.createdAt;
  if (!isFirestoreTimestamp(existingCreated)) {
    patch.createdAt = serverTimestamp();
  }

  patch.updatedAt = serverTimestamp();
  return { patch, sanitizedPreview: sanitized };
}
