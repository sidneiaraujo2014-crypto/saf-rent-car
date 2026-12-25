import type {
  Contract,
  InsuranceClaim,
  MaintenanceOrder,
  TrafficFineToll,
  Transaction,
  TvdeEarning,
  Vehicle,
  VehicleAccountingClassification,
  VehicleAuthorizedUse,
  VehicleBodyType,
  VehicleCombustionFuel,
  VehicleDocumentSnapshot,
  VehicleFuelType,
  VehicleInspection,
  VehicleMileageReading,
  VehicleMileageSource,
  VehiclePlateHistoryEntry,
  VehicleStatus,
} from '../types/erp';

// ==================== LABELS & OPTIONS ====================

export const VEHICLE_FUEL_LABELS: Record<VehicleFuelType, string> = {
  petrol: 'Gasolina',
  diesel: 'Gasóleo',
  lpg: 'GPL',
  hybrid: 'Híbrido',
  plugin_hybrid: 'Híbrido Plug-in',
  electric: 'Elétrico',
  other: 'Outro',
};

export const VEHICLE_COMBUSTION_FUEL_LABELS: Record<VehicleCombustionFuel, string> = {
  petrol: 'Gasolina',
  diesel: 'Gasóleo',
  lpg: 'GPL',
  other: 'Outro',
};

export const VEHICLE_BODY_TYPE_LABELS: Record<VehicleBodyType, string> = {
  sedan: 'Berlina / Sedan',
  hatchback: 'Utilitário / Hatchback',
  wagon: 'Carrinha / Station Wagon',
  suv: 'SUV / Crossover',
  mpv: 'Monovolume / MPV',
  van: 'Furgão / Van',
  commercial: 'Comercial Ligeiro',
  coupe: 'Coupé',
  convertible: 'Cabriolet',
  pickup: 'Pick-up',
  other: 'Outro',
};

export const VEHICLE_AUTHORIZED_USE_LABELS: Record<VehicleAuthorizedUse, string> = {
  private_rental: 'Aluguer Particular',
  tvde: 'TVDE',
  uber_eats: 'Uber Eats',
  slot: 'SLOT',
};

export const VEHICLE_ACCOUNTING_CLASS_LABELS: Record<VehicleAccountingClassification, string> = {
  fixed_asset_tangible: 'Ativo Fixo Tangível (SNC 433 — Depreciável)',
  inventory_merchandise: 'Mercadoria para Revenda (SNC 32 — Stand)',
  financial_leasing: 'Locação Financeira / Leasing (SNC 433-L)',
  operating_lease: 'Aluguer Operacional / Renting (SNC 6261)',
};

export const VEHICLE_MILEAGE_SOURCE_LABELS: Record<VehicleMileageSource, string> = {
  purchase: 'Aquisição / Compra',
  manual: 'Leitura Manual',
  delivery_checklist: 'Checklist de Entrega',
  return_checklist: 'Checklist de Devolução',
  workshop: 'Oficina / Manutenção',
  cartrack: 'Cartrack (Telemetria)',
  odometer_correction: 'Correção Justificada',
  odometer_replacement: 'Substituição de Conta-Quilómetros',
};

export function formatVehicleFuelDisplay(
  fuelType?: VehicleFuelType,
  hybridCombustionFuel?: VehicleCombustionFuel
): string {
  const base = fuelType ? VEHICLE_FUEL_LABELS[fuelType] || fuelType : '—';
  if ((fuelType === 'hybrid' || fuelType === 'plugin_hybrid') && hybridCombustionFuel) {
    return `${base} (${VEHICLE_COMBUSTION_FUEL_LABELS[hybridCombustionFuel] || hybridCombustionFuel})`;
  }
  return base;
}

// ==================== NORMALIZATION & UNIQUENESS VALIDATION ====================

export function normalizePlate(plate?: string): string {
  return (plate || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function normalizeVin(vin?: string): string {
  return (vin || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function normalizePlateCountry(country?: string): string {
  const c = (country || 'PT').trim().toUpperCase();
  if (c === 'PORTUGAL') return 'PT';
  if (c === 'BRASIL' || c === 'BRAZIL') return 'BR';
  if (c === 'ESPANHA' || c === 'SPAIN') return 'ES';
  if (c === 'FRANÇA' || c === 'FRANCE') return 'FR';
  return c.slice(0, 8) || 'PT';
}

export interface VehicleUniquenessCheckResult {
  valid: boolean;
  error?: string;
  conflictVehicleId?: string;
  conflictField?: 'vin' | 'plate';
}

/**
 * Validates uniqueness of VIN across all non-deleted vehicles AND uniqueness of active plate per country.
 * Inactive/sold vehicles do not block re-registration of an active plate if needed,
 * while active fleet vehicles cannot share the same (plateCountry + normalizedPlate) or VIN.
 */
export function validateVehicleUniqueness(params: {
  vehicles: Vehicle[];
  plate: string;
  plateCountry?: string;
  vin?: string;
  status?: VehicleStatus;
  ignoreVehicleId?: string;
}): VehicleUniquenessCheckResult {
  const normPlate = normalizePlate(params.plate);
  const normCountry = normalizePlateCountry(params.plateCountry);
  const normVin = normalizeVin(params.vin);
  const isCandidateActive = params.status !== 'sold' && params.status !== 'inactive';

  if (!normPlate) {
    return { valid: false, error: 'Matrícula obrigatória.', conflictField: 'plate' };
  }

  for (const v of params.vehicles) {
    if (v.deletedAt) continue;
    if (params.ignoreVehicleId && v.id === params.ignoreVehicleId) continue;

    // 1. VIN uniqueness across all registered vehicles
    if (normVin && normVin.length >= 6) {
      const existingVin = normalizeVin(v.vin);
      if (existingVin && existingVin === normVin) {
        return {
          valid: false,
          error: `Número de chassis (VIN) "${normVin}" já está registado noutra viatura (${v.plate} — ${v.brand} ${v.model}).`,
          conflictVehicleId: v.id,
          conflictField: 'vin',
        };
      }
    }

    // 2. Active plate uniqueness per country
    const existingActive = v.status !== 'sold' && v.status !== 'inactive';
    if (isCandidateActive && existingActive) {
      const existingPlate = normalizePlate(v.plate);
      const existingCountry = normalizePlateCountry(v.plateCountry);
      if (existingPlate === normPlate && existingCountry === normCountry) {
        return {
          valid: false,
          error: `A matrícula ativa "${params.plate.trim().toUpperCase()}" (${normCountry}) já está atribuída à viatura ${v.brand} ${v.model} (${v.internalCode || v.id}).`,
          conflictVehicleId: v.id,
          conflictField: 'plate',
        };
      }
    }
  }

  return { valid: true };
}

/**
 * Searches vehicles by plate (current or historical), VIN, brand, model, version, or permanent internalCode.
 */
export function matchesVehicleSearch(v: Vehicle, query: string): boolean {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const qNorm = q.replace(/[^a-z0-9]/g, '');
  const hay = [
    v.internalCode,
    v.plate,
    v.plateCountry,
    v.vin,
    v.brand,
    v.model,
    v.version,
    v.color,
    v.category,
    ...(v.plateHistory || []).map((h) => h.plate),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (hay.includes(q)) return true;
  if (qNorm.length >= 3) {
    const normPlate = normalizePlate(v.plate).toLowerCase();
    const normVin = normalizeVin(v.vin).toLowerCase();
    const histMatch = (v.plateHistory || []).some((h) => normalizePlate(h.plate).toLowerCase().includes(qNorm));
    return normPlate.includes(qNorm) || normVin.includes(qNorm) || histMatch;
  }
  return false;
}

/**
 * Maintains immutable plate history whenever a vehicle's plate or plateCountry changes.
 */
export function updatePlateHistory(params: {
  existingHistory?: VehiclePlateHistoryEntry[];
  previousPlate?: string;
  previousCountry?: string;
  newPlate: string;
  newCountry?: string;
  firstRegistrationDate?: string;
  portugalRegistrationDate?: string;
  changedBy?: string;
  reason?: string;
  nowIso?: string;
}): VehiclePlateHistoryEntry[] {
  const nowDate = (params.nowIso || new Date().toISOString()).slice(0, 10);
  const newPlateClean = params.newPlate.trim().toUpperCase();
  const newCountryClean = normalizePlateCountry(params.newCountry);
  const history: VehiclePlateHistoryEntry[] = (params.existingHistory || []).map((h) => ({ ...h }));

  if (history.length === 0) {
    if (params.previousPlate && normalizePlate(params.previousPlate) !== normalizePlate(newPlateClean)) {
      history.push({
        plate: params.previousPlate.trim().toUpperCase(),
        country: normalizePlateCountry(params.previousCountry),
        fromDate: params.firstRegistrationDate || nowDate,
        toDate: nowDate,
        changedBy: params.changedBy,
        reason: params.reason || 'Alteração de matrícula',
      });
    }
    history.push({
      plate: newPlateClean,
      country: newCountryClean,
      fromDate: params.portugalRegistrationDate || params.firstRegistrationDate || nowDate,
      changedBy: params.changedBy,
      reason: params.previousPlate ? params.reason || 'Nova matrícula ativa' : 'Registo inicial',
    });
    return history;
  }

  const last = history[history.length - 1];
  if (
    normalizePlate(last.plate) !== normalizePlate(newPlateClean) ||
    normalizePlateCountry(last.country) !== newCountryClean
  ) {
    last.toDate = nowDate;
    history.push({
      plate: newPlateClean,
      country: newCountryClean,
      fromDate: nowDate,
      changedBy: params.changedBy,
      reason: params.reason || 'Alteração de matrícula',
    });
  }
  return history;
}

// ==================== MILEAGE LEDGER & DISCREPANCY ENGINE ====================

export function getLastValidMileageKm(vehicle: Pick<Vehicle, 'currentKm' | 'initialKm' | 'mileageHistory'>): number {
  const validReadings = (vehicle.mileageHistory || []).filter(
    (r) => !r.discrepancyFlag || r.reviewStatus === 'resolved'
  );
  if (validReadings.length > 0) {
    // Most recent resolved/valid reading (supports odometer replacement where new counter starts lower)
    const sorted = [...validReadings].sort((a, b) => a.dateTime.localeCompare(b.dateTime));
    return sorted[sorted.length - 1].km;
  }
  return Number(vehicle.currentKm ?? vehicle.initialKm ?? 0) || 0;
}

export interface AppendMileageResult {
  reading: VehicleMileageReading;
  nextHistory: VehicleMileageReading[];
  nextCurrentKm: number;
  nextOdometerOffsetKm: number;
  discrepancyDetected: boolean;
  warningMessage?: string;
}

/**
 * Records a mileage reading with date, time, source, and responsible actor.
 * - Flags readings lower than last valid km as discrepancy (`pending_review`) and does NOT reduce `currentKm`.
 * - Supports authorized `odometer_correction` (requires justification) and `odometer_replacement` (accumulates offset).
 */
export function recordVehicleMileageReading(params: {
  vehicle: Pick<Vehicle, 'currentKm' | 'initialKm' | 'odometerOffsetKm' | 'mileageHistory'>;
  km: number;
  source: VehicleMileageSource;
  recordedBy: string;
  recordedByUid?: string;
  dateTime?: string;
  referenceId?: string;
  referenceLabel?: string;
  notes?: string;
  justification?: string;
  previousOdometerFinalKm?: number;
  newOdometerStartKm?: number;
  idGenerator?: () => string;
}): AppendMileageResult {
  const kmVal = Math.max(0, Math.round(Number(params.km) || 0));
  const dateTime = params.dateTime || new Date().toISOString();
  const prevValidKm = getLastValidMileageKm(params.vehicle);
  const prevOffset = Number(params.vehicle.odometerOffsetKm) || 0;
  const id = params.idGenerator ? params.idGenerator() : `km_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  let discrepancyDetected = false;
  let discrepancyDelta: number | undefined;
  let reviewStatus: VehicleMileageReading['reviewStatus'] = 'valid';
  let nextCurrentKm = Math.max(Number(params.vehicle.currentKm) || 0, kmVal);
  let nextOdometerOffsetKm = prevOffset;
  let warningMessage: string | undefined;

  if (params.source === 'odometer_replacement') {
    const oldFinal = Math.max(prevValidKm, Number(params.previousOdometerFinalKm ?? prevValidKm) || 0);
    const newStart = Math.max(0, Math.round(Number(params.newOdometerStartKm ?? kmVal) || 0));
    nextOdometerOffsetKm = prevOffset + oldFinal;
    nextCurrentKm = newStart;
    reviewStatus = 'resolved';
  } else if (params.source === 'odometer_correction') {
    if (!params.justification?.trim()) {
      throw new Error('Uma correção de quilometragem exige justificação obrigatória.');
    }
    nextCurrentKm = kmVal;
    reviewStatus = 'resolved';
  } else if (kmVal < prevValidKm) {
    discrepancyDetected = true;
    discrepancyDelta = kmVal - prevValidKm;
    reviewStatus = 'pending_review';
    // Keep last valid currentKm intact until reviewed/corrected
    nextCurrentKm = prevValidKm;
    warningMessage = `Divergência de quilometragem detetada: leitura de ${kmVal.toLocaleString('pt-PT')} km é inferior à última leitura válida (${prevValidKm.toLocaleString('pt-PT')} km). Sinalizada para revisão.`;
  }

  const reading: VehicleMileageReading = {
    id,
    km: kmVal,
    dateTime,
    source: params.source,
    recordedBy: params.recordedBy,
    recordedByUid: params.recordedByUid,
    referenceId: params.referenceId,
    referenceLabel: params.referenceLabel,
    notes: params.notes,
    discrepancyFlag: discrepancyDetected || undefined,
    discrepancyDelta,
    reviewStatus,
    justification: params.justification,
    odometerReplaced: params.source === 'odometer_replacement' ? true : undefined,
    previousOdometerFinalKm:
      params.source === 'odometer_replacement'
        ? Math.max(prevValidKm, Number(params.previousOdometerFinalKm ?? prevValidKm) || 0)
        : undefined,
    newOdometerStartKm:
      params.source === 'odometer_replacement'
        ? Math.max(0, Math.round(Number(params.newOdometerStartKm ?? kmVal) || 0))
        : undefined,
  };

  const existing = [...(params.vehicle.mileageHistory || [])];
  const nextHistory = [...existing, reading].slice(-200);

  return {
    reading,
    nextHistory,
    nextCurrentKm,
    nextOdometerOffsetKm,
    discrepancyDetected,
    warningMessage,
  };
}

// ==================== IMMUTABLE SNAPSHOTS & CHECKLIST COMPARISON ====================

export function buildVehicleSnapshot(
  vehicle: Pick<
    Vehicle,
    | 'id'
    | 'internalCode'
    | 'plate'
    | 'plateCountry'
    | 'vin'
    | 'brand'
    | 'model'
    | 'version'
    | 'year'
    | 'color'
    | 'fuelType'
    | 'hybridCombustionFuel'
  >,
  capturedAt = new Date().toISOString()
): VehicleDocumentSnapshot {
  return {
    vehicleId: vehicle.id,
    internalCode: vehicle.internalCode,
    plate: vehicle.plate,
    plateCountry: vehicle.plateCountry || 'PT',
    vin: vehicle.vin,
    brand: vehicle.brand,
    model: vehicle.model,
    version: vehicle.version,
    year: vehicle.year,
    color: vehicle.color,
    fuelType: vehicle.fuelType,
    hybridCombustionFuel: vehicle.hybridCombustionFuel,
    capturedAt,
  };
}

export interface ChecklistRentalComparison {
  deliveryKm: number;
  returnKm: number;
  kmDriven: number;
  kmDiscrepancy: boolean;
  fuelDropPct: number;
  batteryDropPct: number;
  newDamagesCount: number;
  cleanlinessWorsened: boolean;
  proposedExtras: Array<{
    code: 'excess_km' | 'fuel_refill' | 'cleaning' | 'new_damage';
    label: string;
    detail: string;
    suggestedAmount: number;
  }>;
  totalSuggestedExtras: number;
}

export function compareDeliveryAndReturnChecklists(params: {
  delivery: Pick<
    VehicleInspection,
    'odometerKm' | 'fuelLevelPct' | 'batteryLevelPct' | 'cleanlinessState' | 'damageMarkers'
  >;
  returnInspection: Pick<
    VehicleInspection,
    'odometerKm' | 'fuelLevelPct' | 'batteryLevelPct' | 'cleanlinessState' | 'damageMarkers'
  >;
  contract?: Pick<Contract, 'includedKm' | 'extraKmRate'> | null;
}): ChecklistRentalComparison {
  const deliveryKm = Number(params.delivery.odometerKm) || 0;
  const returnKm = Number(params.returnInspection.odometerKm) || 0;
  const kmDiscrepancy = returnKm < deliveryKm;
  const kmDriven = kmDiscrepancy ? 0 : returnKm - deliveryKm;

  const fuelDropPct = Math.max(0, (Number(params.delivery.fuelLevelPct) || 0) - (Number(params.returnInspection.fuelLevelPct) || 0));
  const batteryDropPct =
    params.delivery.batteryLevelPct !== undefined && params.returnInspection.batteryLevelPct !== undefined
      ? Math.max(0, params.delivery.batteryLevelPct - params.returnInspection.batteryLevelPct)
      : 0;

  const deliveryMarkers = params.delivery.damageMarkers || [];
  const returnMarkers = params.returnInspection.damageMarkers || [];
  const newDamages = returnMarkers.filter(
    (rm) =>
      !deliveryMarkers.some(
        (dm) => dm.view === rm.view && Math.hypot(dm.x - rm.x, dm.y - rm.y) <= 8
      )
  );

  const cleanlinessRank: Record<VehicleInspection['cleanlinessState'], number> = {
    clean: 1,
    normal: 2,
    dirty: 3,
    very_dirty: 4,
  };
  const cleanlinessWorsened =
    cleanlinessRank[params.returnInspection.cleanlinessState] >
    cleanlinessRank[params.delivery.cleanlinessState] &&
    (params.returnInspection.cleanlinessState === 'dirty' ||
      params.returnInspection.cleanlinessState === 'very_dirty');

  const proposedExtras: ChecklistRentalComparison['proposedExtras'] = [];

  if (params.contract?.includedKm && params.contract.includedKm > 0 && kmDriven > params.contract.includedKm) {
    const excess = kmDriven - params.contract.includedKm;
    const rate = Number(params.contract.extraKmRate) || 0.25;
    proposedExtras.push({
      code: 'excess_km',
      label: 'Quilómetros excedentes',
      detail: `${excess} km acima do limite de ${params.contract.includedKm} km (${rate.toFixed(2)} €/km)`,
      suggestedAmount: Number((excess * rate).toFixed(2)),
    });
  }

  if (fuelDropPct >= 10) {
    // Estimated refill fee (~1.25 € per % of tank) for operator review before billing
    const est = Number((fuelDropPct * 1.25).toFixed(2));
    proposedExtras.push({
      code: 'fuel_refill',
      label: 'Diferença de combustível',
      detail: `Entrega ${params.delivery.fuelLevelPct}% → Devolução ${params.returnInspection.fuelLevelPct}% (-${fuelDropPct}%)`,
      suggestedAmount: est,
    });
  }

  if (cleanlinessWorsened) {
    proposedExtras.push({
      code: 'cleaning',
      label: 'Limpeza extraordinária',
      detail: `Estado alterado para "${params.returnInspection.cleanlinessState === 'very_dirty' ? 'Muito sujo' : 'Sujo'}"`,
      suggestedAmount: params.returnInspection.cleanlinessState === 'very_dirty' ? 45 : 25,
    });
  }

  if (newDamages.length > 0) {
    proposedExtras.push({
      code: 'new_damage',
      label: `${newDamages.length} novo(s) dano(s) detetado(s)`,
      detail: newDamages.map((d) => d.description || d.damageType).join('; '),
      suggestedAmount: 0, // Operator enters confirmed appraisal value before charging
    });
  }

  const totalSuggestedExtras = Number(
    proposedExtras.reduce((s, e) => s + e.suggestedAmount, 0).toFixed(2)
  );

  return {
    deliveryKm,
    returnKm,
    kmDriven,
    kmDiscrepancy,
    fuelDropPct,
    batteryDropPct,
    newDamagesCount: newDamages.length,
    cleanlinessWorsened,
    proposedExtras,
    totalSuggestedExtras,
  };
}

// ==================== FINANCIAL PROTECTION & PROFITABILITY ENGINE ====================

export const VEHICLE_FINANCIAL_KEYS: Array<keyof Vehicle> = [
  'purchasePrice',
  'purchaseCurrency',
  'purchaseVatRate',
  'purchaseVatAmount',
  'purchaseTotalAmount',
  'purchaseInvoiceRef',
  'purchaseAttachmentId',
  'purchasePaymentMethod',
  'purchasePaymentStatus',
  'purchasePaidAmount',
  'purchaseInstallmentsCount',
  'linkedPayableTransactionId',
  'purchaseExpenses',
  'marketValue',
  'salePrice',
  'financingEntity',
  'financingContractRef',
  'financingBalance',
  'monthlyInstallment',
  'depreciationAnnualPct',
  'iucAmount',
];

/**
 * Strips all purchase prices, acquisition expenses, financing, and valuation fields
 * when the active user lacks `vehicles:view_financials`.
 */
export function sanitizeVehicleForPermissions(
  vehicle: Vehicle,
  canViewFinancials: boolean
): Vehicle {
  if (canViewFinancials) return vehicle;
  const copy: Vehicle = { ...vehicle };
  for (const key of VEHICLE_FINANCIAL_KEYS) {
    delete copy[key];
  }
  return copy;
}

export interface VehicleFinancialMetrics {
  totalRevenue: number;
  operatingCosts: number;
  maintenanceCosts: number;
  finesAndClaimsCosts: number;
  purchaseBase: number;
  purchaseVat: number;
  purchaseTotalDocument: number;
  purchaseExtraExpensesTotal: number;
  totalAcquisitionCost: number;
  accountingClassification: VehicleAccountingClassification;
  operationalMargin: number;
  totalKmDrivenSincePurchase: number;
  costPerKm: number;
  pendingPurchaseBalance: number;
}

export function computeVehicleFinancialMetrics(params: {
  vehicle: Vehicle;
  transactions: Transaction[];
  tvdeEarnings: TvdeEarning[];
  maintenances: MaintenanceOrder[];
  finesTolls?: TrafficFineToll[];
  claims?: InsuranceClaim[];
}): VehicleFinancialMetrics {
  const { vehicle, transactions, tvdeEarnings, maintenances, finesTolls = [], claims = [] } = params;

  const vTx = transactions.filter((t) => !t.deletedAt && t.vehicleId === vehicle.id && t.status !== 'cancelled');
  const txRevenue = vTx
    .filter((t) => t.type === 'income' && t.category !== 'deposit')
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const tvdeRev = tvdeEarnings
    .filter((e) => !e.deletedAt && e.vehicleId === vehicle.id)
    .reduce((s, e) => s + (Number(e.netAmount ?? e.grossAmount) || 0), 0);
  const totalRevenue = Number((txRevenue + tvdeRev).toFixed(2));

  const maintenanceCosts = maintenances
    .filter((m) => !m.deletedAt && m.vehicleId === vehicle.id)
    .reduce((s, m) => s + (Number(m.cost) || 0), 0);

  const operatingTxExpenses = vTx
    .filter((t) => t.type === 'expense' && t.category !== 'purchase' && t.category !== 'maintenance')
    .reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const finesCost = finesTolls
    .filter((f) => !f.deletedAt && f.vehicleId === vehicle.id && f.status !== 'cancelled')
    .reduce((s, f) => s + (Number(f.amount) || 0), 0);

  const claimsCost = claims
    .filter((c) => !c.deletedAt && c.vehicleId === vehicle.id)
    .reduce((s, c) => s + (Number(c.estimatedRepairCost) || 0), 0);

  const finesAndClaimsCosts = Number((finesCost + claimsCost).toFixed(2));
  const operatingCosts = Number((operatingTxExpenses + maintenanceCosts).toFixed(2));

  const purchaseBase = Number(vehicle.purchasePrice) || 0;
  const purchaseVat =
    vehicle.purchaseVatAmount !== undefined
      ? Number(vehicle.purchaseVatAmount) || 0
      : Number(((purchaseBase * (Number(vehicle.purchaseVatRate) || 0)) / 100).toFixed(2));
  const purchaseTotalDocument =
    vehicle.purchaseTotalAmount !== undefined && vehicle.purchaseTotalAmount > 0
      ? Number(vehicle.purchaseTotalAmount)
      : Number((purchaseBase + purchaseVat).toFixed(2));
  const purchaseExtraExpensesTotal = Number(
    (vehicle.purchaseExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0).toFixed(2)
  );
  const totalAcquisitionCost = Number((purchaseTotalDocument + purchaseExtraExpensesTotal).toFixed(2));

  const accountingClassification: VehicleAccountingClassification =
    vehicle.accountingClassification || 'fixed_asset_tangible';

  // For merchandise inventory, acquisition cost is direct COGS; for fixed assets, operational margin excludes CapEx (depreciation handled separately)
  const operationalMargin =
    accountingClassification === 'inventory_merchandise'
      ? Number((totalRevenue - operatingCosts - totalAcquisitionCost).toFixed(2))
      : Number((totalRevenue - operatingCosts).toFixed(2));

  const effectiveTotalKm = (Number(vehicle.odometerOffsetKm) || 0) + (Number(vehicle.currentKm) || 0);
  const startKm = Number(vehicle.initialKm) || 0;
  const totalKmDrivenSincePurchase = Math.max(0, effectiveTotalKm - startKm);
  const costPerKm =
    totalKmDrivenSincePurchase > 0
      ? Number((operatingCosts / totalKmDrivenSincePurchase).toFixed(4))
      : 0;

  const paid = Number(vehicle.purchasePaidAmount) || (vehicle.purchasePaymentStatus === 'paid' ? purchaseTotalDocument : 0);
  const pendingPurchaseBalance = Math.max(0, Number((purchaseTotalDocument - paid).toFixed(2)));

  return {
    totalRevenue,
    operatingCosts,
    maintenanceCosts: Number(maintenanceCosts.toFixed(2)),
    finesAndClaimsCosts,
    purchaseBase,
    purchaseVat,
    purchaseTotalDocument,
    purchaseExtraExpensesTotal,
    totalAcquisitionCost,
    accountingClassification,
    operationalMargin,
    totalKmDrivenSincePurchase,
    costPerKm,
    pendingPurchaseBalance,
  };
}

// ==================== VEHICLE DOCUMENT & SERVICE ALERTS ====================

export interface VehicleRenewalAlert {
  kind: 'dua' | 'insurance' | 'ipo' | 'iuc' | 'tvde' | 'service_date' | 'service_km' | 'km_discrepancy';
  label: string;
  severity: 'critical' | 'warning';
  detail: string;
  dueDate?: string;
}

export function evaluateVehicleAlerts(
  vehicle: Vehicle,
  refDateIso = new Date().toISOString().slice(0, 10),
  alertWindowDays = 30
): VehicleRenewalAlert[] {
  if (vehicle.deletedAt || vehicle.status === 'sold' || vehicle.status === 'inactive') {
    return [];
  }
  const alerts: VehicleRenewalAlert[] = [];
  const refMs = new Date(`${refDateIso.slice(0, 10)}T00:00:00Z`).getTime();

  const checkDate = (
    kind: VehicleRenewalAlert['kind'],
    label: string,
    dateStr?: string
  ) => {
    if (!dateStr?.trim()) return;
    const targetMs = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(targetMs)) return;
    const days = Math.round((targetMs - refMs) / (1000 * 60 * 60 * 24));
    if (days < 0) {
      alerts.push({
        kind,
        label,
        severity: 'critical',
        detail: `${label} vencido há ${Math.abs(days)} dia(s) (${dateStr}).`,
        dueDate: dateStr,
      });
    } else if (days <= alertWindowDays) {
      alerts.push({
        kind,
        label,
        severity: days <= 7 ? 'critical' : 'warning',
        detail: days === 0 ? `${label} vence hoje (${dateStr}).` : `${label} vence em ${days} dia(s) (${dateStr}).`,
        dueDate: dateStr,
      });
    }
  };

  checkDate('dua', 'DUA', vehicle.duaExpiry);
  checkDate('insurance', 'Seguro', vehicle.insuranceExpiry);
  checkDate('ipo', 'Inspeção Periódica (IPO)', vehicle.inspectionExpiry);
  checkDate('iuc', 'IUC', vehicle.iucExpiry);
  if (vehicle.authorizedUses?.includes('tvde') || vehicle.tvdeLicenseNumber || vehicle.tvdeLicenseExpiry) {
    checkDate('tvde', 'Documentação TVDE', vehicle.tvdeLicenseExpiry);
  }
  checkDate('service_date', 'Revisão por Data', vehicle.nextServiceDate);

  if (vehicle.nextServiceKm && vehicle.nextServiceKm > 0) {
    const kmLeft = vehicle.nextServiceKm - (Number(vehicle.currentKm) || 0);
    if (kmLeft <= 0) {
      alerts.push({
        kind: 'service_km',
        label: 'Revisão por Quilometragem',
        severity: 'critical',
        detail: `Revisão ultrapassada em ${Math.abs(kmLeft).toLocaleString('pt-PT')} km (prevista aos ${vehicle.nextServiceKm.toLocaleString('pt-PT')} km).`,
      });
    } else if (kmLeft <= 1500) {
      alerts.push({
        kind: 'service_km',
        label: 'Revisão por Quilometragem',
        severity: 'warning',
        detail: `Faltam ${kmLeft.toLocaleString('pt-PT')} km para a revisão (${vehicle.nextServiceKm.toLocaleString('pt-PT')} km).`,
      });
    }
  }

  const pendingDiscrepancies = (vehicle.mileageHistory || []).filter(
    (r) => r.discrepancyFlag && r.reviewStatus === 'pending_review'
  );
  if (pendingDiscrepancies.length > 0) {
    alerts.push({
      kind: 'km_discrepancy',
      label: 'Divergência de Quilometragem',
      severity: 'critical',
      detail: `${pendingDiscrepancies.length} leitura(s) inferior(es) à última quilometragem válida aguarda(m) revisão.`,
    });
  }

  return alerts;
}
