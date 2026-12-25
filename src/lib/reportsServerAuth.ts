import { hasModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition } from '../types/erp.ts';
import {
  buildReport,
  redactReportForPermissions,
} from './reportsEngine.ts';
import type {
  ComputedReportResult,
  ReportDataBundle,
  ReportFilterState,
  ReportId,
  ReportPermissions,
} from './reportsEngine.ts';

export type ReportServerAction = 'view' | 'export' | 'print';

export const VALID_REPORT_ACTIONS: ReportServerAction[] = ['view', 'export', 'print'];

export interface ReportServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: ReportServerAction;
  reportId: ReportId;
  companyId?: string;
  allowedCompanyIds?: string[];
  branchId?: string;
  allowedBranchIds?: string[];
  enforceRoleForTest?: boolean;
}

export interface ReportServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  resolvedRoleId: string;
  permissions: ReportPermissions;
  reason: string;
}

export function evaluateReportServerPermission(
  input: ReportServerAuthInput
): ReportServerAuthDecision {
  const deniedPermissions: ReportPermissions = {
    canViewReports: false,
    canViewFinancials: false,
    canViewAttachments: false,
    canViewAudit: false,
    canExport: false,
  };

  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: input.roleId || 'employee',
      permissions: deniedPermissions,
      reason: 'Utilizador inativo ou bloqueado no ERP.',
    };
  }

  const effectiveIsSuperAdmin = Boolean(
    input.isBootstrappedSuperAdmin && !input.enforceRoleForTest
  );
  const role = resolveRole(
    effectiveIsSuperAdmin ? 'superadmin' : input.roleId || 'employee',
    input.customRoles || []
  );

  // Enforce company & branch scoping on server
  if (
    !effectiveIsSuperAdmin &&
    input.companyId &&
    input.companyId !== 'all' &&
    Array.isArray(input.allowedCompanyIds) &&
    input.allowedCompanyIds.length > 0 &&
    !input.allowedCompanyIds.includes(input.companyId)
  ) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions: deniedPermissions,
      reason: 'Acesso negado: utilizador não autorizado para consultar relatórios desta empresa.',
    };
  }

  if (
    !effectiveIsSuperAdmin &&
    input.branchId &&
    input.branchId !== 'all' &&
    Array.isArray(input.allowedBranchIds) &&
    input.allowedBranchIds.length > 0 &&
    !input.allowedBranchIds.includes(input.branchId)
  ) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions: deniedPermissions,
      reason: 'Acesso negado: utilizador não autorizado para consultar relatórios desta filial.',
    };
  }

  const canViewReports = hasModulePermission(role, 'reports', 'view', effectiveIsSuperAdmin);
  const canViewFinancials =
    hasModulePermission(role, 'reports', 'view_financials', effectiveIsSuperAdmin) &&
    (hasModulePermission(role, 'finance', 'view_financials', effectiveIsSuperAdmin) ||
      hasModulePermission(role, 'dre', 'view_financials', effectiveIsSuperAdmin) ||
      effectiveIsSuperAdmin);
  const canViewAttachments =
    hasModulePermission(role, 'inspections', 'view_attachments', effectiveIsSuperAdmin) ||
    hasModulePermission(role, 'vehicles', 'view_attachments', effectiveIsSuperAdmin);
  const canViewAudit =
    hasModulePermission(role, 'reports', 'view_audit', effectiveIsSuperAdmin) ||
    hasModulePermission(role, 'audit', 'view_audit', effectiveIsSuperAdmin);
  const canExport = hasModulePermission(role, 'reports', 'export', effectiveIsSuperAdmin);
  const canPrint = hasModulePermission(role, 'reports', 'print', effectiveIsSuperAdmin);

  const permissions: ReportPermissions = {
    canViewReports,
    canViewFinancials,
    canViewAttachments,
    canViewAudit,
    canExport,
    allowedCompanyIds: effectiveIsSuperAdmin ? undefined : input.allowedCompanyIds,
    allowedBranchIds: effectiveIsSuperAdmin ? undefined : input.allowedBranchIds,
  };

  const requiredPerm: PermissionKey =
    input.action === 'export' ? 'export' : input.action === 'print' ? 'print' : 'view';

  if (!canViewReports) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions,
      reason: `Sem permissão para aceder ao módulo Relatórios. (Perfil: ${role.name})`,
    };
  }

  if (input.action === 'export' && !canExport) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions,
      reason: `Sem permissão para exportar relatórios. (Perfil: ${role.name})`,
    };
  }

  if (input.action === 'print' && !canPrint) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions,
      reason: `Sem permissão para imprimir relatórios. (Perfil: ${role.name})`,
    };
  }

  // Purely financial report (Financeiro e DRE) requires view_financials
  if (input.reportId === 'finance_dre' && !canViewFinancials) {
    return {
      allowed: false,
      status: 403,
      resolvedRoleId: role.id,
      permissions,
      reason: `Acesso negado ao relatório Financeiro e DRE: perfil "${role.name}" não tem permissão financeira (${requiredPerm}).`,
    };
  }

  return {
    allowed: true,
    status: 200,
    resolvedRoleId: role.id,
    permissions,
    reason: 'Autorizado.',
  };
}

/**
 * Executes a server-side authorized report query, returning either 403 or a strictly redacted
 * report payload where unauthorized financial, attachment, or audit values never leave the server.
 */
export function executeAuthorizedReportQuery(params: {
  auth: ReportServerAuthInput;
  bundle: ReportDataBundle;
  filters: ReportFilterState;
}): {
  decision: ReportServerAuthDecision;
  report?: ComputedReportResult;
} {
  const decision = evaluateReportServerPermission(params.auth);
  if (!decision.allowed) {
    return { decision };
  }
  const raw = buildReport(params.bundle, params.filters, decision.permissions);
  const safe = redactReportForPermissions(raw, decision.permissions);
  return { decision, report: safe };
}
