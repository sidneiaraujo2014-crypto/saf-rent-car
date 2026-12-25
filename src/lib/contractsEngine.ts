import {
  BillingCycle,
  Client,
  CompanyConfig,
  Contract,
  ContractExtraItem,
  ContractPaymentInstallment,
  ContractTemplateConfig,
  ContractType,
  DepositRecord,
  Party,
  RentalModality,
  Transaction,
  Vehicle,
} from '../types/erp';
import {
  LEGAL_CONTRACT_TEMPLATES,
  LEGAL_VALIDATION_NOTICE,
  interpolateContractBody,
} from './contractTemplates';
import type { ContractPdfPayload } from './exportUtils';

export const RENTAL_MODALITIES: Array<{
  id: RentalModality;
  label: string;
  shortLabel: string;
  description: string;
  defaultBillingCycle: BillingCycle;
  defaultDepositKey: 'defaultRentalDeposit' | 'defaultTvdeDeposit';
}> = [
  {
    id: 'rental',
    label: 'Aluguer Particular',
    shortLabel: 'Particular',
    description: 'Locação diária, semanal ou mensal a particulares ou empresas (Rent-a-Car).',
    defaultBillingCycle: 'daily',
    defaultDepositKey: 'defaultRentalDeposit',
  },
  {
    id: 'tvde',
    label: 'Aluguer TVDE (Uber / Bolt)',
    shortLabel: 'TVDE',
    description: 'Locação semanal/mensal para atividade TVDE com operador e motorista responsável.',
    defaultBillingCycle: 'weekly',
    defaultDepositKey: 'defaultTvdeDeposit',
  },
  {
    id: 'slot',
    label: 'Locação SLOT / Frota',
    shortLabel: 'SLOT',
    description: 'Exploração em regime de SLOT / parceiro com operador contratante e motorista associado.',
    defaultBillingCycle: 'weekly',
    defaultDepositKey: 'defaultTvdeDeposit',
  },
];

export const TEMPLATE_MINUTA_NOTICE =
  'MINUTA INICIAL EDITÁVEL — Rever e validar com o apoio jurídico da SAF Rent a Car antes de utilização definitiva.';

export interface ManagedContractTemplate extends ContractTemplateConfig {
  version: number;
  status: 'active' | 'archived';
  isDefault: boolean;
  isBuiltIn?: boolean;
  category?: 'operational' | 'commercial' | 'sale' | 'handover' | 'rental' | 'tvde';
}

/**
 * Returns the unified, versioned contract template catalog for the company.
 * Preserves all 17 built-in SAF minutas (with Particular, TVDE and SLOT marked as initial defaults)
 * while allowing company overrides, new templates, duplication, default reassignment and archiving.
 */
export function getManagedContractTemplates(
  companyTemplates: ContractTemplateConfig[] = []
): ManagedContractTemplate[] {
  const byId = new Map<string, ManagedContractTemplate>();

  // 1. Seed built-in templates (first template of each type is default unless overridden)
  const seenTypeDefault = new Set<string>();
  for (const tpl of LEGAL_CONTRACT_TEMPLATES) {
    const isInitialModality = tpl.type === 'rental' || tpl.type === 'tvde' || tpl.type === 'slot';
    const isDefault = !seenTypeDefault.has(tpl.type);
    if (isDefault) seenTypeDefault.add(tpl.type);
    byId.set(tpl.id, {
      id: tpl.id,
      name: tpl.name,
      type: tpl.type,
      body: tpl.body,
      active: true,
      status: 'active',
      version: 1,
      isDefault,
      isDraftMinuta: isInitialModality,
      legalReviewNote: isInitialModality ? TEMPLATE_MINUTA_NOTICE : LEGAL_VALIDATION_NOTICE,
      isBuiltIn: true,
      category: tpl.category,
      versionHistory: [],
    });
  }

  // 2. Overlay company-managed templates (both overrides of built-ins and newly created/imported ones)
  for (const raw of companyTemplates) {
    if (!raw || !raw.id) continue;
    const normalizedStatus: 'active' | 'archived' =
      raw.status === 'archived' || raw.active === false ? 'archived' : 'active';
    const existing = byId.get(raw.id);
    byId.set(raw.id, {
      ...existing,
      ...raw,
      active: normalizedStatus === 'active',
      status: normalizedStatus,
      version: Math.max(1, Number(raw.version) || 1),
      isDefault: Boolean(raw.isDefault ?? existing?.isDefault ?? false),
      versionHistory: Array.isArray(raw.versionHistory) ? raw.versionHistory : existing?.versionHistory || [],
    });
  }

  const list = Array.from(byId.values());

  // 3. Enforce at most one active default per type; if company explicitly set a default on a type,
  //    unset built-in default for that same type so the company's choice wins cleanly.
  const explicitCompanyDefaultTypes = new Set<string>();
  for (const raw of companyTemplates) {
    const normalizedStatus = raw.status === 'archived' || raw.active === false ? 'archived' : 'active';
    if (raw.isDefault && normalizedStatus === 'active') {
      explicitCompanyDefaultTypes.add(raw.type);
    }
  }

  const companyIds = new Set(companyTemplates.map((t) => t.id));
  const resolved = list.map((tpl) => {
    if (tpl.status === 'archived') {
      return { ...tpl, isDefault: false, active: false };
    }
    if (explicitCompanyDefaultTypes.has(tpl.type) && !companyIds.has(tpl.id)) {
      return { ...tpl, isDefault: false };
    }
    return tpl;
  });

  // Ensure every type that has at least one active template has a default
  const typesWithDefault = new Set(
    resolved.filter((t) => t.status === 'active' && t.isDefault).map((t) => t.type)
  );
  for (const tpl of resolved) {
    if (tpl.status === 'active' && !typesWithDefault.has(tpl.type)) {
      tpl.isDefault = true;
      typesWithDefault.add(tpl.type);
    }
  }

  return resolved;
}

/**
 * Filter active templates compatible with a given contract modality/type.
 */
export function getCompatibleTemplatesForModality(
  templates: ManagedContractTemplate[],
  modality: ContractType
): ManagedContractTemplate[] {
  return templates
    .filter((t) => t.status === 'active' && t.active && t.type === modality)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

/**
 * Returns the suggested default active template for a modality (or first compatible active template).
 */
export function getDefaultTemplateForModality(
  templates: ManagedContractTemplate[],
  modality: ContractType
): ManagedContractTemplate | undefined {
  const compatible = getCompatibleTemplatesForModality(templates, modality);
  return compatible.find((t) => t.isDefault) || compatible[0];
}

/**
 * Validates whether a chosen templateId is active and compatible with the chosen modality.
 * When modality changes, this detects incompatibility and returns the suggested compatible template.
 */
export function reconcileTemplateForModality(params: {
  templates: ManagedContractTemplate[];
  modality: ContractType;
  currentTemplateId?: string;
}): {
  compatibleTemplates: ManagedContractTemplate[];
  isCurrentCompatible: boolean;
  suggestedTemplate?: ManagedContractTemplate;
  warning?: string;
} {
  const compatibleTemplates = getCompatibleTemplatesForModality(params.templates, params.modality);
  const current = compatibleTemplates.find((t) => t.id === params.currentTemplateId);
  const suggestedTemplate = getDefaultTemplateForModality(params.templates, params.modality);

  if (current) {
    return {
      compatibleTemplates,
      isCurrentCompatible: true,
      suggestedTemplate: current,
    };
  }

  return {
    compatibleTemplates,
    isCurrentCompatible: false,
    suggestedTemplate,
    warning:
      compatibleTemplates.length > 0
        ? 'O modelo de contrato anterior não é compatível com a modalidade selecionada. Escolha um modelo ativo compatível antes de gerar o documento.'
        : 'Não existe nenhum modelo de contrato ativo para esta modalidade. Ative ou crie um modelo em Configurações → Modelos de contrato.',
  };
}

/**
 * Helper to create, duplicate, edit (with automatic version bump), set default, or archive a template
 * inside CompanyConfig.contractTemplates cleanly without mutating previous versions.
 */
export function upsertCompanyContractTemplate(params: {
  existingCompanyTemplates: ContractTemplateConfig[];
  template: ContractTemplateConfig;
  actorName: string;
  changeNote?: string;
  bumpVersion?: boolean;
}): ContractTemplateConfig[] {
  const { existingCompanyTemplates, template, actorName, changeNote, bumpVersion = true } = params;
  const nowIso = new Date().toISOString();
  const managed = getManagedContractTemplates(existingCompanyTemplates);
  const prev = managed.find((t) => t.id === template.id);

  const bodyChanged = prev ? prev.body !== template.body || prev.name !== template.name : false;
  const nextVersion = prev
    ? bumpVersion && bodyChanged
      ? (prev.version || 1) + 1
      : prev.version || 1
    : Math.max(1, Number(template.version) || 1);

  const nextHistory = [...(prev?.versionHistory || template.versionHistory || [])];
  if (prev && bumpVersion && bodyChanged) {
    nextHistory.push({
      version: prev.version || 1,
      updatedAt: prev.updatedAt || nowIso,
      updatedBy: prev.updatedBy || actorName,
      note: changeNote || 'Atualização de cláusulas',
      body: prev.body,
    });
  }

  const normalizedStatus: 'active' | 'archived' =
    template.status === 'archived' || template.active === false ? 'archived' : 'active';

  const savedEntry: ContractTemplateConfig = {
    ...template,
    active: normalizedStatus === 'active',
    status: normalizedStatus,
    version: nextVersion,
    isDefault: normalizedStatus === 'active' ? Boolean(template.isDefault) : false,
    versionHistory: nextHistory.slice(-20),
    updatedAt: nowIso,
    updatedBy: actorName,
  };

  let nextList = existingCompanyTemplates.filter((t) => t.id !== savedEntry.id);
  if (savedEntry.isDefault) {
    nextList = nextList.map((t) => (t.type === savedEntry.type ? { ...t, isDefault: false } : t));
  }
  return [...nextList, savedEntry];
}

export function duplicateContractTemplate(
  source: ManagedContractTemplate,
  actorName: string,
  newName?: string
): ContractTemplateConfig {
  return {
    id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: newName || `${source.name} (Cópia)`,
    type: source.type,
    body: source.body,
    active: true,
    status: 'active',
    version: 1,
    isDefault: false,
    isDraftMinuta: source.isDraftMinuta,
    legalReviewNote: source.legalReviewNote,
    versionHistory: [],
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
  };
}

export function buildImportedContractTemplate(params: {
  name: string;
  type: ContractType;
  rawText: string;
  fileName: string;
  actorName: string;
  setAsDefault?: boolean;
}): ContractTemplateConfig {
  const cleanBody = params.rawText.replace(/\r\n/g, '\n').trim().slice(0, 25000);
  return {
    id: `tpl_imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: params.name.trim().slice(0, 120) || `Modelo Importado (${params.fileName})`,
    type: params.type,
    body: cleanBody,
    active: true,
    status: 'active',
    version: 1,
    isDefault: Boolean(params.setAsDefault),
    isDraftMinuta: false,
    legalReviewNote: `Texto contratual aprovado importado de ${params.fileName}.`,
    sourceFileName: params.fileName.slice(0, 120),
    versionHistory: [],
    updatedAt: new Date().toISOString(),
    updatedBy: params.actorName,
  };
}

// =============================================================================
// WEEKLY / PERIODIC AUTO-RENEWAL SCHEDULE (TVDE / PRAZO INDETERMINADO)
// =============================================================================

export interface ContractRenewalSchedule {
  currentCycleStart: string;
  currentCycleEnd: string;
  nextClosingDate: string;
  nextDueDate: string;
  nextCycleStart: string;
  nextCycleEnd: string;
  closingWeekday: number; // 0 = Sunday
  closingWeekdayLabel: string;
  formattedNextClosing: string;
  formattedNextDue: string;
  formattedNextCycleRange: string;
}

const WEEKDAY_SHORT_PT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function formatIsoPt(iso?: string): string {
  if (!iso || iso.length < 10) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function toIsoLocal(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes automatic closing / due / next cycle dates matching TVDE operational weeks (Seg → Dom).
 * Example: On Sat 19/12/2026 with weekly billing, Next Closing = Sun 20/12/2026 (dom),
 * Next Due = Sun 20/12/2026 (dom), Next Cycle = 21/12/2026 à 27/12/2026.
 */
export function computeWeeklyRenewalSchedule(
  startDate: string,
  billingCycle: BillingCycle = 'weekly',
  refDate: Date = new Date(),
  overrides?: { nextClosingDate?: string; nextDueDate?: string }
): ContractRenewalSchedule {
  const isoPattern = /^\d{4}-\d{2}-\d{2}$/;
  const customClosing =
    overrides?.nextClosingDate && isoPattern.test(overrides.nextClosingDate.slice(0, 10))
      ? overrides.nextClosingDate.slice(0, 10)
      : '';
  const customDue =
    overrides?.nextDueDate && isoPattern.test(overrides.nextDueDate.slice(0, 10))
      ? overrides.nextDueDate.slice(0, 10)
      : '';

  if (customClosing) {
    const closeDt = new Date(`${customClosing}T12:00:00`);
    if (!Number.isNaN(closeDt.getTime())) {
      const nextClosingIso = toIsoLocal(closeDt);
      const nextDueIso = customDue || nextClosingIso;

      const curStartDt = new Date(closeDt);
      if (billingCycle === 'monthly') {
        const isLastDayOfMonth =
          new Date(closeDt.getFullYear(), closeDt.getMonth() + 1, 0).getDate() === closeDt.getDate();
        if (isLastDayOfMonth) {
          curStartDt.setDate(1);
        } else {
          curStartDt.setMonth(curStartDt.getMonth() - 1);
          curStartDt.setDate(curStartDt.getDate() + 1);
        }
      } else if (billingCycle === 'daily') {
        // Same day
      } else {
        curStartDt.setDate(closeDt.getDate() - 6);
      }

      const nextStartDt = new Date(closeDt);
      nextStartDt.setDate(closeDt.getDate() + 1);

      const nextEndDt = new Date(nextStartDt);
      if (billingCycle === 'monthly') {
        if (nextStartDt.getDate() === 1) {
          nextEndDt.setMonth(nextStartDt.getMonth() + 1, 0);
        } else {
          nextEndDt.setMonth(nextStartDt.getMonth() + 1);
          nextEndDt.setDate(nextEndDt.getDate() - 1);
        }
      } else if (billingCycle === 'daily') {
        // Same day
      } else {
        nextEndDt.setDate(nextStartDt.getDate() + 6);
      }

      const curStartIso = toIsoLocal(curStartDt);
      const nextStartIso = toIsoLocal(nextStartDt);
      const nextEndIso = toIsoLocal(nextEndDt);

      return {
        currentCycleStart: curStartIso,
        currentCycleEnd: nextClosingIso,
        nextClosingDate: nextClosingIso,
        nextDueDate: nextDueIso,
        nextCycleStart: nextStartIso,
        nextCycleEnd: nextEndIso,
        closingWeekday: closeDt.getDay(),
        closingWeekdayLabel: WEEKDAY_SHORT_PT[closeDt.getDay()] || 'dom',
        formattedNextClosing: formatIsoPt(nextClosingIso),
        formattedNextDue: formatIsoPt(nextDueIso),
        formattedNextCycleRange: `${formatIsoPt(nextStartIso)} à ${formatIsoPt(nextEndIso)}`,
      };
    }
  }

  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 12, 0, 0);
  const startParsed = startDate && startDate.length >= 10
    ? new Date(`${startDate.slice(0, 10)}T12:00:00`)
    : today;
  const anchor = !Number.isNaN(startParsed.getTime()) && startParsed.getTime() > today.getTime()
    ? startParsed
    : today;

  if (billingCycle === 'daily') {
    const curIso = toIsoLocal(anchor);
    const nextDt = new Date(anchor);
    nextDt.setDate(anchor.getDate() + 1);
    const nextIso = toIsoLocal(nextDt);
    const dueIso = customDue || curIso;
    return {
      currentCycleStart: curIso,
      currentCycleEnd: curIso,
      nextClosingDate: curIso,
      nextDueDate: dueIso,
      nextCycleStart: nextIso,
      nextCycleEnd: nextIso,
      closingWeekday: anchor.getDay(),
      closingWeekdayLabel: WEEKDAY_SHORT_PT[anchor.getDay()] || 'dom',
      formattedNextClosing: formatIsoPt(curIso),
      formattedNextDue: formatIsoPt(dueIso),
      formattedNextCycleRange: `${formatIsoPt(nextIso)} à ${formatIsoPt(nextIso)}`,
    };
  }

  if (billingCycle === 'monthly') {
    const curStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12, 0, 0);
    const curEnd = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 12, 0, 0);
    const nextStart = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 12, 0, 0);
    const nextEnd = new Date(anchor.getFullYear(), anchor.getMonth() + 2, 0, 12, 0, 0);
    const nextClosingIso = toIsoLocal(curEnd);
    const dueIso = customDue || nextClosingIso;
    const nextCycleStartIso = toIsoLocal(nextStart);
    const nextCycleEndIso = toIsoLocal(nextEnd);
    return {
      currentCycleStart: toIsoLocal(curStart),
      currentCycleEnd: nextClosingIso,
      nextClosingDate: nextClosingIso,
      nextDueDate: dueIso,
      nextCycleStart: nextCycleStartIso,
      nextCycleEnd: nextCycleEndIso,
      closingWeekday: curEnd.getDay(),
      closingWeekdayLabel: WEEKDAY_SHORT_PT[curEnd.getDay()] || 'dom',
      formattedNextClosing: formatIsoPt(nextClosingIso),
      formattedNextDue: formatIsoPt(dueIso),
      formattedNextCycleRange: `${formatIsoPt(nextCycleStartIso)} à ${formatIsoPt(nextCycleEndIso)}`,
    };
  }

  // Standard TVDE Monday -> Sunday operational week
  const dayOfWeek = anchor.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const curMonday = new Date(anchor);
  curMonday.setDate(anchor.getDate() + diffToMonday);
  const curSunday = new Date(curMonday);
  curSunday.setDate(curMonday.getDate() + 6);

  const nextMonday = new Date(curSunday);
  nextMonday.setDate(curSunday.getDate() + 1);
  const nextSunday = new Date(nextMonday);
  nextSunday.setDate(nextMonday.getDate() + 6);

  const curStartIso = toIsoLocal(curMonday);
  const curEndIso = toIsoLocal(curSunday);
  const dueIso = customDue || curEndIso;
  const nextStartIso = toIsoLocal(nextMonday);
  const nextEndIso = toIsoLocal(nextSunday);

  return {
    currentCycleStart: curStartIso,
    currentCycleEnd: curEndIso,
    nextClosingDate: curEndIso,
    nextDueDate: dueIso,
    nextCycleStart: nextStartIso,
    nextCycleEnd: nextEndIso,
    closingWeekday: 0,
    closingWeekdayLabel: 'dom',
    formattedNextClosing: formatIsoPt(curEndIso),
    formattedNextDue: formatIsoPt(dueIso),
    formattedNextCycleRange: `${formatIsoPt(nextStartIso)} à ${formatIsoPt(nextEndIso)}`,
  };
}

// =============================================================================
// DATE + TIME AVAILABILITY / OVERLAP CHECK
// =============================================================================

export function combineDateTimeMs(dateIso: string, timeStr?: string, fallbackTime = '09:00'): number {
  const safeDate = (dateIso || '').slice(0, 10);
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr || '') ? timeStr! : fallbackTime;
  const parsed = new Date(`${safeDate}T${safeTime}:00`).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function findDateTimeContractOverlap(params: {
  contracts: Contract[];
  vehicleId: string;
  startDate: string;
  startTime?: string;
  endDate: string;
  endTime?: string;
  excludeContractId?: string;
  indefiniteDuration?: boolean;
}): Contract | undefined {
  const reqStart = combineDateTimeMs(params.startDate, params.startTime, '09:00');
  const reqEnd = params.indefiniteDuration
    ? Number.MAX_SAFE_INTEGER
    : combineDateTimeMs(params.endDate, params.endTime, '18:00');
  if (!reqStart || !reqEnd) return undefined;

  return params.contracts.find((c) => {
    if (c.id === params.excludeContractId) return false;
    if (c.vehicleId !== params.vehicleId) return false;
    if (c.status !== 'active' && c.status !== 'reserved') return false;
    const cStart = combineDateTimeMs(c.startDate, c.startTime, '00:00');
    const cEnd =
      c.indefiniteDuration && c.status === 'active'
        ? Number.MAX_SAFE_INTEGER
        : combineDateTimeMs(c.endDate, c.endTime, '23:59');
    return reqStart < cEnd && reqEnd > cStart;
  });
}

// =============================================================================
// PRICING & INSTALLMENT SCHEDULE (SEPARATING RENTAL, DEPOSIT, INITIAL TOTAL)
// =============================================================================

export interface RentalPricingSummary {
  dailyCount: number;
  baseSubtotal: number;
  discountAmount: number;
  extrasTotal: number;
  closingCharges: number;
  subtotalBeforeVat: number;
  vatAmount: number;
  rentalTotal: number; // Valor da locação (c/ IVA) — NUNCA inclui caução
  depositAmount: number; // Caução reembolsável (separada da receita)
  initialTotalDue: number; // Total inicial (1.ª parcela/locação inicial + caução - já pago)
  alreadyPaid: number;
  remainingRentalDue: number;
  paymentSchedule: ContractPaymentInstallment[];
}

export function computeRentalPricingAndSchedule(params: {
  startDate: string;
  endDate: string;
  billingCycle: BillingCycle;
  rateAmount: number;
  discountAmount?: number;
  additionalItems?: ContractExtraItem[];
  closingCharges?: number;
  vatRate: number;
  depositAmount: number;
  alreadyPaid?: number;
  installmentsCount?: number;
  indefiniteDuration?: boolean;
}): RentalPricingSummary {
  const s = new Date(`${params.startDate}T12:00:00`).getTime();
  const e = new Date(`${params.endDate}T12:00:00`).getTime();
  const dailyCount = params.indefiniteDuration
    ? params.billingCycle === 'monthly'
      ? 30
      : params.billingCycle === 'weekly'
        ? 7
        : 1
    : Number.isNaN(s) || Number.isNaN(e) || e < s
      ? 1
      : Math.max(1, Math.round((e - s) / 86400000));

  const rate = Math.max(0, Number(params.rateAmount) || 0);
  let periodCount = 1;
  if (params.indefiniteDuration) {
    // Open-ended contract: charge 1 recurring cycle (e.g. 1 week at €250/week) per renewal period
    periodCount = 1;
  } else if (params.billingCycle === 'daily') {
    periodCount = dailyCount;
  } else if (params.billingCycle === 'weekly') {
    periodCount = Math.max(1, Math.ceil(dailyCount / 7));
  } else {
    periodCount = Math.max(1, Math.ceil(dailyCount / 30));
  }

  const baseSubtotal = Math.round(periodCount * rate * 100) / 100;
  const discountAmount = Math.max(0, Number(params.discountAmount) || 0);
  const extrasTotal = Math.round(
    (params.additionalItems || []).reduce((acc, it) => acc + Math.max(0, Number(it.amount) || 0), 0) * 100
  ) / 100;
  const closingCharges = Math.max(0, Number(params.closingCharges) || 0);
  const subtotalBeforeVat = Math.max(
    0,
    Math.round((baseSubtotal - discountAmount + extrasTotal + closingCharges) * 100) / 100
  );
  const vatPct = Math.max(0, Number(params.vatRate) || 0);
  const vatAmount = Math.round(subtotalBeforeVat * (vatPct / 100) * 100) / 100;
  const rentalTotal = Math.round((subtotalBeforeVat + vatAmount) * 100) / 100;
  const depositAmount = Math.max(0, Math.round((Number(params.depositAmount) || 0) * 100) / 100);
  const alreadyPaid = Math.max(0, Math.round((Number(params.alreadyPaid) || 0) * 100) / 100);
  const remainingRentalDue = Math.max(0, Math.round((rentalTotal - alreadyPaid) * 100) / 100);

  const defaultInstallments = params.indefiniteDuration
    ? 1
    : params.billingCycle === 'weekly'
      ? Math.min(12, periodCount)
      : params.billingCycle === 'monthly'
        ? Math.min(12, periodCount)
        : 1;
  const count = params.indefiniteDuration
    ? 1
    : Math.max(1, Math.min(24, Number(params.installmentsCount) || defaultInstallments));
  const stepDays = params.billingCycle === 'weekly' ? 7 : params.billingCycle === 'monthly' ? 30 : Math.max(1, Math.floor(dailyCount / count));

  const baseInstallment = Math.floor((rentalTotal / count) * 100) / 100;
  let residualPaid = alreadyPaid;
  const paymentSchedule: ContractPaymentInstallment[] = [];

  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const instAmount = isLast
      ? Math.round((rentalTotal - baseInstallment * (count - 1)) * 100) / 100
      : baseInstallment;
    const dueDateObj = new Date(`${params.startDate}T12:00:00`);
    if (!Number.isNaN(dueDateObj.getTime())) {
      dueDateObj.setDate(dueDateObj.getDate() + i * stepDays);
    }
    const dueDate = Number.isNaN(dueDateObj.getTime())
      ? params.startDate
      : dueDateObj.toISOString().slice(0, 10);

    const appliedPaid = Math.min(instAmount, Math.max(0, Math.round(residualPaid * 100) / 100));
    residualPaid = Math.max(0, Math.round((residualPaid - appliedPaid) * 100) / 100);

    const instStatus: ContractPaymentInstallment['status'] =
      appliedPaid >= instAmount && instAmount > 0
        ? 'paid'
        : appliedPaid > 0
          ? 'partially_paid'
          : 'pending';

    paymentSchedule.push({
      id: `inst_${i + 1}`,
      number: i + 1,
      label:
        count === 1
          ? 'Pagamento Integral da Locação'
          : params.billingCycle === 'weekly'
            ? `Semana ${i + 1}/${count}`
            : params.billingCycle === 'monthly'
              ? `Mensalidade ${i + 1}/${count}`
              : `Parcela ${i + 1}/${count}`,
      dueDate,
      amount: instAmount,
      status: instStatus,
      paidAmount: appliedPaid,
    });
  }

  const firstInstallmentDue = paymentSchedule[0]?.amount ?? rentalTotal;
  const initialTotalDue = Math.round((firstInstallmentDue + depositAmount) * 100) / 100;

  return {
    dailyCount,
    baseSubtotal,
    discountAmount,
    extrasTotal,
    closingCharges,
    subtotalBeforeVat,
    vatAmount,
    rentalTotal,
    depositAmount,
    initialTotalDue,
    alreadyPaid,
    remainingRentalDue,
    paymentSchedule,
  };
}

// =============================================================================
// REQUIRED-FIELD VALIDATION FOR CHOSEN TEMPLATE (BEFORE GENERATION / SIGNATURE)
// =============================================================================

const PLACEHOLDER_LABELS: Record<string, string> = {
  numero_contrato: 'Número do contrato',
  empresa: 'Denominação da empresa SAF',
  nif_empresa: 'NIF da empresa SAF',
  cliente: 'Cliente / Outorgante',
  nif_cliente: 'NIF/NIPC do cliente',
  morada_cliente: 'Morada do cliente',
  telefone_cliente: 'Telefone do cliente',
  carta_cliente: 'Carta de condução do condutor',
  operador_contratante: 'Empresa ou operador contratante (TVDE/SLOT)',
  motorista_responsavel: 'Motorista responsável (TVDE/SLOT)',
  carta_motorista_responsavel: 'Carta de condução do motorista responsável',
  viatura: 'Viatura (marca/modelo)',
  matricula: 'Matrícula da viatura',
  vin: 'Número de chassis (VIN)',
  inicio: 'Data e hora de entrega',
  fim: 'Data e hora de devolução',
  valor: 'Valor da locação',
  valor_total: 'Valor total da locação',
  caucao: 'Valor da caução',
  franquia: 'Valor da franquia',
  politica_km: 'Limite de quilómetros',
  politica_combustivel: 'Política de combustível',
  local_entrega: 'Local de entrega',
  local_recolha: 'Local de devolução',
};

export interface ContractValidationResult {
  valid: boolean;
  missingFields: string[];
  warnings: string[];
}

export function validateContractBeforeGeneration(params: {
  company: CompanyConfig;
  contract: Partial<Contract>;
  template?: ManagedContractTemplate;
  vehicle?: Vehicle;
  client?: Client;
  party?: Party;
  responsibleDriverParty?: Party;
}): ContractValidationResult {
  const { company, contract, template, vehicle, client, party, responsibleDriverParty } = params;
  const missing: string[] = [];
  const warnings: string[] = [];

  if (!template) {
    missing.push('Modelo de contrato (obrigatório)');
  } else {
    if (template.status === 'archived' || !template.active) {
      missing.push(`Modelo de contrato "${template.name}" está arquivado — selecione um modelo ativo`);
    }
    if (contract.type && template.type !== contract.type) {
      missing.push(
        `Modelo "${template.name}" não corresponde à modalidade selecionada (${contract.type})`
      );
    }
  }

  if (!company.companyName?.trim()) missing.push(PLACEHOLDER_LABELS.empresa);
  if (!company.taxId?.trim()) missing.push(PLACEHOLDER_LABELS.nif_empresa);

  const clientName = contract.clientName?.trim() || party?.name || client?.name;
  const clientTaxId =
    contract.clientTaxIdSnapshot?.trim() || party?.taxId || client?.nif || client?.cpfCnpj;
  const clientAddress =
    contract.clientAddressSnapshot?.trim() ||
    party?.address?.street?.trim() ||
    client?.address?.trim();

  if (!clientName) missing.push(PLACEHOLDER_LABELS.cliente);
  if (!clientTaxId) missing.push(PLACEHOLDER_LABELS.nif_cliente);
  if (!clientAddress) warnings.push('Morada do cliente não preenchida na ficha.');

  if (!contract.vehicleId || !(contract.vehiclePlate || vehicle?.plate)) {
    missing.push(PLACEHOLDER_LABELS.matricula);
  }
  if (!contract.startDate) missing.push(PLACEHOLDER_LABELS.inicio);
  if (!contract.indefiniteDuration) {
    if (!contract.endDate) missing.push(PLACEHOLDER_LABELS.fim);
    if (contract.startDate && contract.endDate) {
      const startMs = combineDateTimeMs(contract.startDate, contract.startTime, '09:00');
      const endMs = combineDateTimeMs(contract.endDate, contract.endTime, '18:00');
      if (endMs <= startMs) {
        missing.push('Data/hora de devolução deve ser posterior à data/hora de entrega');
      }
    }
  }
  if ((Number(contract.totalValue) || 0) <= 0) {
    missing.push(PLACEHOLDER_LABELS.valor);
  }
  if (!contract.fuelPolicy?.trim()) {
    missing.push(PLACEHOLDER_LABELS.politica_combustivel);
  }

  // Modality-specific mandatory requirements
  if (contract.type === 'tvde' || contract.type === 'slot') {
    const respDriver =
      contract.responsibleDriverName?.trim() || responsibleDriverParty?.name;
    if (!respDriver) {
      missing.push(PLACEHOLDER_LABELS.motorista_responsavel);
    }
    const respLicense =
      contract.responsibleDriverLicense?.trim() ||
      responsibleDriverParty?.drivingLicense?.number;
    if (!respLicense) {
      warnings.push('Carta de condução do motorista responsável por preencher antes da entrega.');
    }
  } else if (contract.driverWillDrive !== false) {
    const primaryLicense =
      contract.primaryDriverLicense?.trim() ||
      party?.drivingLicense?.number ||
      client?.drivingLicense?.number ||
      client?.licenseNumber;
    if (!primaryLicense) {
      warnings.push('Carta de condução do condutor principal por preencher (obrigatória na entrega).');
    }
  }

  // Check explicit template required placeholders if present in body
  if (template?.body) {
    const matches = template.body.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || [];
    const usedKeys = new Set(matches.map((m) => m.slice(2, -2).toLowerCase()));
    if (usedKeys.has('vin') && !(vehicle?.vin || contract.vehicleSnapshot?.vin)) {
      warnings.push('Número de chassis (VIN) ausente na ficha da viatura.');
    }
    if (usedKeys.has('local_entrega') && !contract.pickupLocation?.trim()) {
      missing.push(PLACEHOLDER_LABELS.local_entrega);
    }
    if (usedKeys.has('local_recolha') && !contract.returnLocation?.trim()) {
      missing.push(PLACEHOLDER_LABELS.local_recolha);
    }
  }

  return {
    valid: missing.length === 0,
    missingFields: Array.from(new Set(missing)),
    warnings: Array.from(new Set(warnings)),
  };
}

// =============================================================================
// IMMUTABLE SIGNED SNAPSHOT & PDF PAYLOAD BUILDER
// =============================================================================

export function computeContractTextHash(text: string): string {
  // Deterministic lightweight FNV-1a 64-bit hex fingerprint (browser + Node safe)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.toUpperCase();
}

export function buildSignedContractSnapshot(params: {
  company: CompanyConfig;
  contract: Partial<Contract>;
  template: ManagedContractTemplate;
  vehicle?: Vehicle;
  client?: Client;
  party?: Party;
  formatMoney: (value: number) => string;
  customClauseBody?: string;
}): {
  signedTemplateId: string;
  signedTemplateName: string;
  signedTemplateVersion: number;
  signedClauseBody: string;
  signedDocumentHash: string;
} {
  const renderedBody =
    params.customClauseBody?.trim() ||
    interpolateContractBody(params.template.body, {
      company: params.company,
      contract: {
        ...params.contract,
        templateName: params.template.name,
        templateVersion: params.template.version,
      },
      vehicle: params.vehicle,
      client: params.client,
      party: params.party,
      formatMoney: params.formatMoney,
    });

  return {
    signedTemplateId: params.template.id,
    signedTemplateName: params.template.name,
    signedTemplateVersion: params.template.version || 1,
    signedClauseBody: renderedBody,
    signedDocumentHash: computeContractTextHash(
      `${params.template.id}|v${params.template.version || 1}|${renderedBody}`
    ),
  };
}

/**
 * Builds the PDF payload for a contract.
 * CRITICAL INVARIANT: If the contract is ALREADY SIGNED (`signedAt` & `signedClauseBody`),
 * it ALWAYS uses the frozen `signedClauseBody`, `signedTemplateName`, and `signedTemplateVersion`,
 * completely ignoring any subsequent edits made to the live contract template!
 */
export function buildContractPdfPayload(params: {
  company: CompanyConfig;
  contract: Contract;
  liveTemplate?: ManagedContractTemplate;
  vehicle?: Vehicle;
  client?: Client;
  party?: Party;
  formatMoney: (value: number) => string;
}): ContractPdfPayload {
  const { company, contract, liveTemplate, vehicle, client, party, formatMoney } = params;
  const isSigned = Boolean(contract.signedAt);

  const templateName = isSigned
    ? contract.signedTemplateName || contract.templateName || liveTemplate?.name || 'Contrato SAF'
    : liveTemplate?.name || contract.templateName || 'Contrato SAF';

  const templateVersion = isSigned
    ? contract.signedTemplateVersion || contract.templateVersion || 1
    : liveTemplate?.version || contract.templateVersion || 1;

  const clauseBody = isSigned
    ? contract.signedClauseBody || contract.clauseBody || ''
    : contract.clauseBody ||
      (liveTemplate
        ? interpolateContractBody(liveTemplate.body, {
            company,
            contract: {
              ...contract,
              templateName,
              templateVersion,
            },
            vehicle,
            client,
            party,
            formatMoney,
          })
        : '');

  const statusLabels: Record<Contract['status'], string> = {
    draft: 'Rascunho',
    reserved: 'Reservado',
    active: 'Ativo / Em Curso',
    completed: 'Concluído',
    cancelled: 'Cancelado',
  };

  const snapParty = contract.signedPartySnapshot;
  const snapVeh = contract.signedVehicleSnapshot || contract.vehicleSnapshot;
  const renewal = computeWeeklyRenewalSchedule(contract.startDate, contract.billingCycle, new Date(), {
    nextClosingDate: contract.nextClosingDate,
    nextDueDate: contract.nextDueDate,
  });
  const cycleUnit =
    contract.billingCycle === 'weekly'
      ? 'Por Semana'
      : contract.billingCycle === 'monthly'
        ? 'Por Mês'
        : 'Por Dia';
  const cycleUpper =
    contract.billingCycle === 'weekly'
      ? 'SEMANAL'
      : contract.billingCycle === 'monthly'
        ? 'MENSAL'
        : 'DIÁRIO';
  const resolvedAddress =
    snapParty?.fullAddress ||
    contract.clientAddressSnapshot ||
    (party?.address
      ? [party.address.street, party.address.number, party.address.postalCode, party.address.city]
          .filter(Boolean)
          .join(', ')
      : '') ||
    (client
      ? [client.address, client.streetNumber, client.postalCode, client.city].filter(Boolean).join(', ')
      : '');
  const resolvedTaxId =
    snapParty?.taxId || contract.clientTaxIdSnapshot || party?.taxId || client?.nif || client?.cpfCnpj || '—';
  const resolvedPhone =
    snapParty?.phone || party?.phone || party?.whatsapp || client?.phone || client?.whatsapp || '—';
  const resolvedEmail = snapParty?.email || party?.email || client?.email || '—';
  const resolvedLicense =
    snapParty?.licenseNumber ||
    contract.responsibleDriverLicense ||
    contract.primaryDriverLicense ||
    party?.drivingLicense?.number ||
    client?.drivingLicense?.number ||
    client?.licenseNumber ||
    '—';
  const vehModelLabel = [
    snapVeh?.brand || vehicle?.brand,
    snapVeh?.model || vehicle?.model,
    snapVeh?.version || vehicle?.version,
  ]
    .filter(Boolean)
    .join(' ');
  const startDtDisplay = contract.startDate
    ? `${formatIsoPt(contract.startDate)}${contract.startTime ? ` ÀS ${contract.startTime} h` : ''}`
    : '—';
  const returnDtDisplay = contract.indefiniteDuration
    ? 'INDETERMINADO'
    : contract.endDate
      ? `${formatIsoPt(contract.endDate)}${contract.endTime ? ` ÀS ${contract.endTime} h` : ''}`
      : '—';

  return {
    companyName: company.companyName,
    companyTradeName: company.tradeName || 'SAF Rent a Car',
    companyTaxId: company.taxId,
    companyAddress: [company.address, company.postalCode, company.city].filter(Boolean).join(', '),
    companyPhone: company.phone,
    companyEmail: company.email,
    companyLogoUrl: company.logoUrl,
    contractNumber: contract.contractNumber,
    templateName,
    templateVersion,
    version: contract.version || 1,
    statusLabel: statusLabels[contract.status] || contract.status,
    clientName: snapParty?.name || contract.clientName,
    clientTaxId: resolvedTaxId,
    clientAddress: resolvedAddress || '—',
    clientPhone: resolvedPhone,
    clientEmail: resolvedEmail,
    clientLicense: resolvedLicense,
    vehiclePlate: snapVeh?.plate || contract.vehiclePlate,
    vehicleModel: vehModelLabel || snapVeh?.plate || contract.vehiclePlate,
    vehicleVin: snapVeh?.vin || vehicle?.vin || '—',
    vehicleColor: snapVeh?.color || vehicle?.color || '—',
    vehicleRegDate: vehicle?.firstRegistrationDate ? formatIsoPt(vehicle.firstRegistrationDate) : '—',
    startDateTimeLabel: startDtDisplay,
    returnDateTimeLabel: returnDtDisplay,
    startKmLabel: String(contract.startKm ?? vehicle?.currentKm ?? 0),
    fuelLevelOutLabel: contract.fuelPolicy || '8/8 (Cheio)',
    baseRentFormatted: `${formatMoney(Number(contract.rateAmount) || 0)} ${cycleUnit}`,
    billingCycleLabel: cycleUpper,
    nextDueDateLabel: formatIsoPt(contract.nextDueDate || contract.nextClosingDate || renewal.nextClosingDate),
    vatFormatted: formatMoney(Number(contract.vatAmount) || 0),
    totalWithVatFormatted: formatMoney(Number(contract.totalValue) || 0),
    depositFormatted: formatMoney(Number(contract.depositAmount) || 0),
    fleetCardNumber: contract.fuelCardNumber || contract.electricCardNumber || '—',
    franchiseFormatted: formatMoney(Number(contract.franchiseAmount) || 1200),
    indefiniteDuration: Boolean(contract.indefiniteDuration),
    clauseBody,
    legalNotice:
      liveTemplate?.legalReviewNote ||
      LEGAL_VALIDATION_NOTICE,
    signatureTypeLabel:
      contract.signatureType === 'qualified_electronic'
        ? 'Assinatura Eletrónica Qualificada (QES)'
        : 'Assinatura Digital Simples (Traço Capturado)',
    signatureMetaNote: contract.signedDocumentHash
      ? `Modelo: ${templateName} (v${templateVersion}) · Selo Integridade: ${contract.signedDocumentHash}`
      : `Modelo: ${templateName} (v${templateVersion})`,
    clientSignatureUrl: contract.clientSignatureUrl,
    companySignatureUrl: contract.companySignatureUrl || company.signatureUrl,
    signedAt: contract.signedAt,
    addenda: (contract.addenda || []).map((a) => ({
      number: a.number,
      date: a.date,
      title: a.title,
      body: a.body,
      valueDeltaFormatted: `${a.valueDelta >= 0 ? '+' : ''}${formatMoney(a.valueDelta)}`,
    })),
  };
}

// =============================================================================
// IDEMPOTENT FINANCIAL POSTING PLANNER (NO DUPLICATES + SEPARATE DEPOSIT)
// =============================================================================

export interface PlannedContractReceivable {
  id: string;
  installmentNumber: number;
  reference: string;
  category: Transaction['category'];
  description: string;
  amount: number;
  paidAmount: number;
  date: string;
  dueDate: string;
  status: Transaction['status'];
}

export interface PlannedContractDeposit {
  id: string;
  depositNumber: string;
  amount: number;
  status: DepositRecord['status'];
  expectedRefundDate: string;
  returnAfterDays: number;
}

export interface IdempotentFinancePlan {
  receivablesToCreate: PlannedContractReceivable[];
  skippedReceivableIds: string[];
  depositToCreate?: PlannedContractDeposit;
  skippedDepositId?: string;
  reusedReservationPaymentAmount: number;
}

/**
 * Computes the exact Accounts Receivable transactions and separate Deposit record to post
 * upon confirming a rental.
 * - Uses deterministic IDs (`tx_ctr_${contractId}_p${installmentNumber}` and `dep_ctr_${contractId}`)
 *   so repeating confirmation NEVER duplicates transactions or deposits!
 * - Reuses payments already linked to `sourceReservationId` or `contractId` so converting a reservation
 *   into an active rental NEVER double-charges!
 * - Keeps refundable deposit (`caução`) strictly separate in `deposits` (NEVER as revenue transaction!).
 */
export function buildIdempotentFinancePlan(params: {
  contractId: string;
  contract: Partial<Contract>;
  company: CompanyConfig;
  existingTransactions: Transaction[];
  existingDeposits: DepositRecord[];
}): IdempotentFinancePlan {
  const { contractId, contract, company, existingTransactions, existingDeposits } = params;
  const contractNumber = contract.contractNumber || contractId;
  const isSale = [
    'sale_warranty',
    'sale_b2b',
    'sale_commercial_warranty',
    'pro_resale',
    'sale_damaged',
    'installment_sale',
  ].includes(contract.type || 'rental');

  const txCategory: Transaction['category'] = isSale
    ? 'vehicle_sale'
    : contract.type === 'tvde' || contract.type === 'slot' || contract.type === 'uber_eats'
      ? 'tvde_uber'
      : 'rental';

  // Detect already-posted transactions for this contract OR its source reservation
  const relatedIds = new Set<string>([contractId]);
  if (contract.sourceReservationId) relatedIds.add(contract.sourceReservationId);

  const existingLinkedTxs = existingTransactions.filter(
    (t) =>
      t.type === 'income' &&
      t.category !== 'deposit' &&
      ((t.contractId && relatedIds.has(t.contractId)) ||
        t.id.startsWith(`tx_ctr_${contractId}_`))
  );

  const existingTxIdSet = new Set(existingLinkedTxs.map((t) => t.id));
  const reusedReservationPaymentAmount = Math.round(
    existingLinkedTxs.reduce((sum, t) => sum + (t.status === 'paid' ? Number(t.amount) || 0 : Number(t.paidAmount) || 0), 0) * 100
  ) / 100;
  const existingBilledTotal = Math.round(
    existingLinkedTxs.reduce((sum, t) => sum + (Number(t.amount) || 0), 0) * 100
  ) / 100;

  const schedule: ContractPaymentInstallment[] =
    contract.paymentSchedule && contract.paymentSchedule.length > 0
      ? contract.paymentSchedule
      : [
          {
            id: 'inst_1',
            number: 1,
            label: 'Locação',
            dueDate: contract.endDate || contract.startDate || new Date().toISOString().slice(0, 10),
            amount: Number(contract.totalValue) || 0,
            status: (Number(contract.amountPaid) || 0) >= (Number(contract.totalValue) || 0) ? 'paid' : 'pending',
            paidAmount: Number(contract.amountPaid) || 0,
          },
        ];

  const receivablesToCreate: PlannedContractReceivable[] = [];
  const skippedReceivableIds: string[] = [];

  // If the full contract total is already represented by existing linked transactions (e.g., repeated confirmation or reservation conversion), skip creating duplicates!
  const totalContractValue = Math.round((Number(contract.totalValue) || 0) * 100) / 100;
  const alreadyFullyPosted = existingLinkedTxs.length > 0 && existingBilledTotal >= totalContractValue - 0.01;

  if (alreadyFullyPosted) {
    existingLinkedTxs.forEach((t) => skippedReceivableIds.push(t.id));
  } else {
    let remainingAlreadyBilled = existingBilledTotal;
    for (const inst of schedule) {
      const deterministicId = `tx_ctr_${contractId}_p${inst.number}`;
      if (existingTxIdSet.has(deterministicId) || (inst.transactionId && existingTxIdSet.has(inst.transactionId))) {
        skippedReceivableIds.push(deterministicId);
        continue;
      }
      if (inst.amount <= 0) continue;

      // Account for reservation billing already posted so we only bill the net delta if upgrading a reservation
      let netAmount = inst.amount;
      if (remainingAlreadyBilled > 0) {
        const absorbed = Math.min(netAmount, remainingAlreadyBilled);
        netAmount = Math.round((netAmount - absorbed) * 100) / 100;
        remainingAlreadyBilled = Math.round((remainingAlreadyBilled - absorbed) * 100) / 100;
      }
      if (netAmount <= 0) {
        skippedReceivableIds.push(deterministicId);
        continue;
      }

      const paidVal = Math.min(netAmount, Math.max(0, Number(inst.paidAmount) || 0));
      const isPaid = paidVal >= netAmount;
      receivablesToCreate.push({
        id: deterministicId,
        installmentNumber: inst.number,
        reference: `${company.autoNumbering?.transactionPrefix || 'FT'}-${contractNumber}${
          schedule.length > 1 ? `-P${inst.number}` : ''
        }`.slice(0, 50),
        category: txCategory,
        description: `Locação ${contractNumber} (${inst.label}) — ${contract.vehiclePlate || ''} · ${contract.clientName || ''}`.slice(0, 240),
        amount: netAmount,
        paidAmount: paidVal,
        date: contract.startDate || new Date().toISOString().slice(0, 10),
        dueDate: inst.dueDate || contract.endDate || contract.startDate || new Date().toISOString().slice(0, 10),
        status: isPaid ? 'paid' : 'pending',
      });
    }
  }

  // Separate refundable deposit (Caução) — NEVER mixed with revenue!
  const deterministicDepositId = `dep_ctr_${contractId}`;
  const existingDep = existingDeposits.find(
    (d) =>
      d.id === deterministicDepositId ||
      (d.contractId && relatedIds.has(d.contractId))
  );

  let depositToCreate: PlannedContractDeposit | undefined;
  let skippedDepositId: string | undefined;

  if ((Number(contract.depositAmount) || 0) > 0) {
    if (existingDep) {
      skippedDepositId = existingDep.id;
    } else {
      const returnDays = company.depositConfig?.refundBusinessDays ?? 10;
      const baseDate = new Date(`${contract.endDate || contract.startDate || new Date().toISOString().slice(0, 10)}T00:00:00`);
      const expectedRefundDate = Number.isNaN(baseDate.getTime())
        ? contract.endDate || contract.startDate || new Date().toISOString().slice(0, 10)
        : new Date(baseDate.getTime() + returnDays * 86400000).toISOString().slice(0, 10);

      depositToCreate = {
        id: deterministicDepositId,
        depositNumber: `CAU-${contractNumber}`.slice(0, 40),
        amount: Math.round((Number(contract.depositAmount) || 0) * 100) / 100,
        status: contract.depositStatus === 'held' ? 'held' : 'pre_authorized',
        expectedRefundDate,
        returnAfterDays: returnDays,
      };
    }
  }

  return {
    receivablesToCreate,
    skippedReceivableIds,
    depositToCreate,
    skippedDepositId,
    reusedReservationPaymentAmount,
  };
}

// =============================================================================
// DELIVERY READINESS CHECK (DRIVER DOCS + INSURANCE + DELIVERY CHECKLIST)
// =============================================================================

export interface DeliveryReadinessReport {
  ready: boolean;
  blockers: string[];
  warnings: string[];
  hasDeliveryChecklist: boolean;
  insuranceValid: boolean;
  driverDocsValid: boolean;
}

export function evaluateModalityDeliveryReadiness(params: {
  contract: Partial<Contract>;
  driverParty?: Party;
  insuranceValid: boolean;
  insuranceReason?: string;
  driverDocsAllowed: boolean;
  driverDocsReasons: string[];
  hasDeliveryChecklist: boolean;
}): DeliveryReadinessReport {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!params.insuranceValid) {
    blockers.push(params.insuranceReason || 'Seguro inválido ou expirado para a modalidade desta locação.');
  }

  if (!params.driverDocsAllowed) {
    blockers.push(
      ...(params.driverDocsReasons.length > 0
        ? params.driverDocsReasons
        : ['Documentos obrigatórios do condutor em falta ou caducados.'])
    );
  }

  // TVDE / SLOT additional document verification (Certificado TVDE & Registo Criminal when present on party)
  if (params.contract.type === 'tvde' || params.contract.type === 'slot') {
    const today = new Date().toISOString().slice(0, 10);
    const tvdeProf = params.driverParty?.driverProfile || params.driverParty?.tvdeProfile;
    if (tvdeProf) {
      const certExpiry = tvdeProf.tvdeCertificateExpiry;
      const crimExpiry = tvdeProf.criminalRecordExpiry;
      if (params.contract.type === 'tvde' && !tvdeProf.tvdeCertificateNumber && !params.contract.responsibleDriverTvdeCert) {
        warnings.push('Certificado CMTVDE do motorista responsável não preenchido na ficha.');
      }
      if (certExpiry && certExpiry < today) {
        blockers.push(`Certificado TVDE do motorista expirado em ${certExpiry}.`);
      }
      if (crimExpiry && crimExpiry < today) {
        blockers.push(`Registo criminal TVDE do motorista expirado em ${crimExpiry}.`);
      }
    } else if (!params.contract.responsibleDriverName?.trim()) {
      blockers.push('Motorista responsável obrigatório para entrega em modalidade TVDE/SLOT.');
    }
  }

  if (!params.hasDeliveryChecklist) {
    warnings.push('Checklist digital de entrega ainda não registado — conclua a vistoria de saída.');
  }

  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    hasDeliveryChecklist: params.hasDeliveryChecklist,
    insuranceValid: params.insuranceValid,
    driverDocsValid: params.driverDocsAllowed,
  };
}
