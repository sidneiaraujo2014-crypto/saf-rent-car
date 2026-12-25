import type {
  AuditActionType,
  AuditLog,
  AuditOriginType,
  AuditOutcomeType,
  CompanyConfig,
} from '../types/erp.ts';

// ==================== SECRET STRIPPING & PII MASKING ====================

const FORBIDDEN_SECRET_PATTERNS = [
  'password',
  'passwd',
  'senha',
  'palavrapasse',
  'secret',
  'apikey',
  'api_key',
  'token',
  'accesscode',
  'access_code',
  'backupcode',
  'backup_code',
  'privatekey',
  'private_key',
  'totp',
  'otp',
  'credential',
  'authorization',
  'cookie',
  'pin',
];

const SENSITIVE_MASK_PATTERNS = [
  'address',
  'morada',
  'street',
  'iban',
  'nib',
  'nif',
  'nipc',
  'taxid',
  'cpf',
  'cnpj',
  'email',
  'phone',
  'telefone',
  'whatsapp',
  'mobile',
  'telemovel',
  'documentnumber',
  'iddocument',
  'drivinglicense',
  'licensenumber',
  'cardnumber',
  'bankaccount',
];

function normalizeKeyForSecurityCheck(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

/**
 * Returns true if the field must NEVER be written into audit logs (passwords, API keys, tokens, secrets, codes).
 */
export function isForbiddenAuditSecretKey(key: string): boolean {
  const norm = normalizeKeyForSecurityCheck(key);
  if (!norm) return false;
  return FORBIDDEN_SECRET_PATTERNS.some((p) => norm === p || norm.includes(p));
}

/**
 * Returns true if the field contains PII or sensitive business data that should be masked in before/after audit diffs.
 */
export function isSensitiveAuditMaskKey(key: string): boolean {
  const norm = normalizeKeyForSecurityCheck(key);
  if (!norm) return false;
  return SENSITIVE_MASK_PATTERNS.some((p) => norm === p || norm.includes(p));
}

function maskEmailValue(val: string): string {
  const parts = val.split('@');
  if (parts.length !== 2) return maskGenericString(val);
  const [local, domain] = parts;
  const visibleLocal = local.length <= 2 ? `${local[0] || '*'}*` : `${local.slice(0, 2)}***`;
  return `${visibleLocal}@${domain}`;
}

function maskAddressValue(val: string): string {
  const trimmed = val.trim();
  if (trimmed.length <= 6) return `${trimmed.slice(0, 2)}***`;
  // Mask middle portion of each comma-separated address segment while keeping recognizable start/end
  return trimmed
    .split(',')
    .map((seg, idx) => {
      const s = seg.trim();
      if (!s) return '';
      if (s.length <= 4) return `${s[0] || '*'}***`;
      if (idx === 0) {
        // Street segment: keep first 5 chars + mask middle + keep last 3 chars
        const head = s.slice(0, Math.min(6, Math.max(3, Math.floor(s.length * 0.35))));
        const tail = s.length > 10 ? s.slice(-3) : '';
        return `${head}***${tail}`;
      }
      // City/postal segment: keep first 3 chars + mask rest or preserve postal prefix
      if (/^\d{4}-\d{3}/.test(s)) {
        return `${s.slice(0, 4)}-***`;
      }
      return s.length <= 6 ? `${s.slice(0, 2)}***` : `${s.slice(0, 3)}***${s.slice(-2)}`;
    })
    .filter(Boolean)
    .join(', ');
}

function maskGenericString(val: string): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return `${trimmed[0] || '*'}***`;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 3)}***${trimmed.slice(-3)}`;
}

/**
 * Masks sensitive strings (address, NIF/NIPC, IBAN, phone, email, ID/license numbers) for safe audit storage & display.
 */
export function maskSensitiveAuditValue(fieldKey: string, raw: unknown): unknown {
  if (raw === null || raw === undefined) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    const norm = normalizeKeyForSecurityCheck(fieldKey);
    if (norm.includes('email') && trimmed.includes('@')) {
      return maskEmailValue(trimmed);
    }
    if (norm.includes('address') || norm.includes('morada') || norm.includes('street')) {
      return maskAddressValue(trimmed);
    }
    if (norm.includes('iban') || norm.includes('nib')) {
      const compact = trimmed.replace(/\s+/g, '');
      if (compact.length >= 10) {
        return `${compact.slice(0, 4)} **** **** ${compact.slice(-4)}`;
      }
    }
    return maskGenericString(trimmed);
  }
  if (typeof raw === 'number') {
    return maskGenericString(String(raw));
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const nested: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (isForbiddenAuditSecretKey(k)) continue;
      nested[k] = maskSensitiveAuditValue(k, v);
    }
    return nested;
  }
  return raw;
}

/**
 * Sanitizes and masks a record snapshot for immutable audit storage:
 * - Strips passwords, API keys, tokens, secrets, backup codes, OTPs completely.
 * - Masks sensitive PII (address, NIF, IBAN, email, phone, ID numbers).
 * - Flattens simple values and bounds size for Firestore 1MB safety.
 */
export function sanitizeAndMaskAuditData(
  data?: Record<string, unknown>,
  depth = 0
): Record<string, unknown> | undefined {
  if (!data || depth > 2) return undefined;
  const out: Record<string, unknown> = {};
  let count = 0;

  for (const [k, v] of Object.entries(data)) {
    if (count >= 45) break;
    if (v === undefined) continue;
    if (k === 'createdAt' || k === 'updatedAt' || k === 'logoUrl' || k === 'signatureUrl') continue;
    if (isForbiddenAuditSecretKey(k)) continue;

    if (typeof v === 'string') {
      if (v.startsWith('data:image/') || v.startsWith('data:application/') || v.length > 800) {
        out[k] = '[anexo/conteúdo omitido]';
      } else if (isSensitiveAuditMaskKey(k)) {
        out[k] = maskSensitiveAuditValue(k, v);
      } else {
        out[k] = v.slice(0, 240);
      }
      count++;
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = isSensitiveAuditMaskKey(k) ? maskSensitiveAuditValue(k, v) : v;
      count++;
    } else if (Array.isArray(v)) {
      const safeItems = v
        .slice(0, 20)
        .filter((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
        .map((item) => (isSensitiveAuditMaskKey(k) ? maskSensitiveAuditValue(k, item) : item));
      if (safeItems.length > 0) {
        out[k] = safeItems.join(', ').slice(0, 300);
        count++;
      } else if (v.length > 0) {
        out[k] = `[${v.length} item(s)]`;
        count++;
      }
    } else if (v !== null && typeof v === 'object') {
      // Handle structured address objects cleanly into a masked summary string
      const obj = v as Record<string, unknown>;
      if ('street' in obj || 'postalCode' in obj || 'city' in obj) {
        const parts = [
          obj.street,
          obj.number,
          obj.complement,
          obj.postalCode,
          obj.city,
          obj.country,
        ]
          .filter((x) => typeof x === 'string' && x.trim())
          .join(', ');
        if (parts) {
          out[k] = maskAddressValue(parts);
          count++;
        }
      } else if (depth < 1) {
        const nested = sanitizeAndMaskAuditData(obj, depth + 1);
        if (nested && Object.keys(nested).length > 0) {
          out[k] = nested;
          count++;
        }
      }
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export interface AuditFieldDiff {
  field: string;
  before: string;
  after: string;
}

function formatDiffVal(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function computeAuditFieldDiffs(
  before?: Record<string, unknown>,
  after?: Record<string, unknown>
): { changedFields: string[]; diffs: AuditFieldDiff[] } {
  const keys = new Set<string>([
    ...Object.keys(before || {}),
    ...Object.keys(after || {}),
  ]);
  const changedFields: string[] = [];
  const diffs: AuditFieldDiff[] = [];

  for (const key of keys) {
    const bVal = before?.[key];
    const aVal = after?.[key];
    const bStr = formatDiffVal(bVal);
    const aStr = formatDiffVal(aVal);
    if (bStr !== aStr) {
      changedFields.push(key);
      diffs.push({ field: key, before: bStr, after: aStr });
    }
  }
  return { changedFields: changedFields.slice(0, 50), diffs };
}

// ==================== TIMEZONE & LEGACY DISPLAY ====================

export function resolveCompanyTimezone(company?: Pick<CompanyConfig, 'timezone' | 'country'>): string {
  if (company?.timezone && company.timezone.trim()) return company.timezone.trim();
  if (company?.country === 'BR') return 'America/Sao_Paulo';
  return 'Europe/Lisbon';
}

export function extractUtcIsoString(ts: unknown): string | null {
  if (!ts) return null;
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (ts instanceof Date) {
    return Number.isNaN(ts.getTime()) ? null : ts.toISOString();
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    const d = (ts as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    const d = new Date((ts as { seconds: number }).seconds * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

/**
 * Formats a UTC server timestamp into the company's configured timezone.
 * Returns "Histórico indisponível" if timestamp is missing/invalid.
 */
export function formatAuditDateTime(
  ts: unknown,
  timezone = 'Europe/Lisbon',
  locale = 'pt-PT'
): string {
  const iso = extractUtcIsoString(ts);
  if (!iso) return 'Histórico indisponível';
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return new Date(iso).toLocaleString(locale);
  }
}

/**
 * For legacy records without author or date recorded, displays "Histórico indisponível".
 */
export function getLegacyAuditSummary(record?: {
  updatedByName?: string;
  updatedBy?: string;
  updatedAt?: unknown;
  createdAt?: unknown;
}): { available: boolean; label: string } {
  const author = record?.updatedByName || record?.updatedBy;
  const ts = extractUtcIsoString(record?.updatedAt || record?.createdAt);
  if (!author || !ts) {
    return { available: false, label: 'Histórico indisponível' };
  }
  return { available: true, label: `${author} · ${ts}` };
}

// ==================== IMMUTABILITY GUARD ====================

export interface AuditMutationGuardResult {
  allowed: boolean;
  statusCode: number;
  reason: string;
}

/**
 * Audit logs are strictly append-only. Editing or deleting an audit event is blocked for ALL roles,
 * including Administrator and Superadministrator.
 */
export function evaluateAuditMutationGuard(
  operation: 'create' | 'read' | 'update' | 'delete',
  _actorRoleId?: string
): AuditMutationGuardResult {
  if (operation === 'update' || operation === 'delete') {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Os registos de auditoria são imutáveis e protegidos contra edição e exclusão, inclusive no perfil Administrador.',
    };
  }
  return {
    allowed: true,
    statusCode: 200,
    reason: 'Operação permitida.',
  };
}

// ==================== PAYLOAD BUILDER & FILTERING ====================

export interface BuildAuditEventInput {
  id: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  companyId?: string;
  companyName?: string;
  branchId?: string;
  branchName?: string;
  module: AuditLog['module'];
  recordId: string;
  recordLabel: string;
  action: AuditActionType;
  origin?: AuditOriginType;
  integrationName?: string;
  triggeredByUid?: string;
  triggeredByName?: string;
  outcome?: AuditOutcomeType;
  reason?: string;
  vehiclePlate?: string;
  contractNumber?: string;
  addedPermissions?: string[];
  removedPermissions?: string[];
  details?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  utcNowIso?: string;
}

export function buildAuditEventRecord(input: BuildAuditEventInput): AuditLog {
  const cleanBefore = sanitizeAndMaskAuditData(input.before);
  const cleanAfter = sanitizeAndMaskAuditData(input.after);
  const { changedFields } = computeAuditFieldDiffs(cleanBefore, cleanAfter);
  const utcIso = input.utcNowIso || new Date().toISOString();

  const record: AuditLog = {
    id: input.id,
    actorUid: input.actorUid,
    actorName: (input.actorName || 'Utilizador').slice(0, 120),
    actorEmail: (input.actorEmail || 'sistema@safrentacar.pt').slice(0, 180),
    module: input.module,
    recordId: input.recordId.slice(0, 128),
    recordLabel: input.recordLabel.slice(0, 180),
    action: input.action,
    origin: input.origin || 'user',
    outcome: input.outcome || 'success',
    utcTimestamp: utcIso,
    changedFields,
    createdAt: utcIso,
  };

  if (input.companyId) record.companyId = input.companyId.slice(0, 128);
  if (input.companyName) record.companyName = input.companyName.slice(0, 120);
  if (input.branchId && input.branchId !== 'all') record.branchId = input.branchId.slice(0, 128);
  if (input.branchName) record.branchName = input.branchName.slice(0, 120);
  if (input.integrationName) record.integrationName = input.integrationName.slice(0, 80);
  if (input.triggeredByUid) record.triggeredByUid = input.triggeredByUid.slice(0, 128);
  if (input.triggeredByName) record.triggeredByName = input.triggeredByName.slice(0, 120);
  if (input.reason) record.reason = input.reason.slice(0, 400);
  if (input.vehiclePlate) record.vehiclePlate = input.vehiclePlate.trim().toUpperCase().slice(0, 24);
  if (input.contractNumber) record.contractNumber = input.contractNumber.trim().slice(0, 48);
  if (input.addedPermissions && input.addedPermissions.length > 0) {
    record.addedPermissions = input.addedPermissions.slice(0, 80);
  }
  if (input.removedPermissions && input.removedPermissions.length > 0) {
    record.removedPermissions = input.removedPermissions.slice(0, 80);
  }
  if (input.details) record.details = input.details.slice(0, 600);
  if (cleanBefore) record.beforeData = cleanBefore;
  if (cleanAfter) record.afterData = cleanAfter;

  return record;
}

export interface AuditFilterCriteria {
  search?: string;
  actorUid?: string;
  dateFrom?: string;
  dateTo?: string;
  module?: string;
  action?: string;
  vehiclePlate?: string;
  contractNumber?: string;
  companyId?: string;
  origin?: string;
  recordId?: string;
}

export function filterAuditLogs(logs: AuditLog[], criteria: AuditFilterCriteria): AuditLog[] {
  const q = (criteria.search || '').trim().toLowerCase();
  const plateQ = (criteria.vehiclePlate || '').trim().toUpperCase();
  const contractQ = (criteria.contractNumber || '').trim().toLowerCase();

  return logs.filter((log) => {
    if (criteria.actorUid && criteria.actorUid !== 'all') {
      if (log.actorUid !== criteria.actorUid && log.triggeredByUid !== criteria.actorUid) return false;
    }
    if (criteria.companyId && criteria.companyId !== 'all' && log.companyId !== criteria.companyId) {
      return false;
    }
    if (criteria.module && criteria.module !== 'all' && log.module !== criteria.module) {
      return false;
    }
    if (criteria.action && criteria.action !== 'all' && log.action !== criteria.action) {
      return false;
    }
    if (criteria.origin && criteria.origin !== 'all' && (log.origin || 'user') !== criteria.origin) {
      return false;
    }
    if (criteria.recordId && log.recordId !== criteria.recordId) {
      return false;
    }
    if (plateQ) {
      const normPlateQ = plateQ.replace(/[\s-]/g, '');
      const hay = `${log.vehiclePlate || ''} ${log.recordLabel || ''} ${log.details || ''}`
        .toUpperCase()
        .replace(/[\s-]/g, '');
      if (!hay.includes(normPlateQ)) return false;
    }
    if (contractQ) {
      const hay = `${log.contractNumber || ''} ${log.recordLabel || ''} ${log.details || ''}`.toLowerCase();
      if (!hay.includes(contractQ)) return false;
    }
    if (criteria.dateFrom || criteria.dateTo) {
      const iso = extractUtcIsoString(log.utcTimestamp || log.createdAt);
      if (!iso) return false;
      const day = iso.slice(0, 10);
      if (criteria.dateFrom && day < criteria.dateFrom) return false;
      if (criteria.dateTo && day > criteria.dateTo) return false;
    }
    if (q) {
      const hay = [
        log.actorName,
        log.actorEmail,
        log.triggeredByName || '',
        log.integrationName || '',
        log.recordLabel,
        log.recordId,
        log.module,
        log.action,
        log.vehiclePlate || '',
        log.contractNumber || '',
        log.reason || '',
        log.details || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  create: 'Criação',
  update: 'Alteração',
  archive: 'Arquivo',
  soft_delete: 'Arquivo / Exclusão Recuperável',
  restore: 'Restauro',
  permanent_delete: 'Exclusão Definitiva',
  approve: 'Aprovação',
  cancel: 'Cancelamento',
  import: 'Importação',
  export: 'Exportação',
  settle: 'Liquidação',
  reverse: 'Estorno',
  permission_change: 'Alteração de Permissões',
  access_denied: 'Acesso Negado',
  sensitive_access: 'Acesso a Documento Sensível',
  user_invited: 'Convite de Utilizador',
  user_deactivated: 'Utilizador Desativado',
  user_archived: 'Utilizador Arquivado',
  user_approved: 'Utilizador Aprovado',
  admin_uid_bound: 'Vinculação UID Administrador',
  session_revoked: 'Sessão Encerrada',
};

export const AUDIT_ORIGIN_LABELS: Record<AuditOriginType, string> = {
  user: 'Utilizador',
  integration: 'Integração',
  automation: 'Rotina Automática',
};
