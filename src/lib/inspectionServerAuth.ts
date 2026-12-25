import type { PermissionKey, RoleDefinition } from '../types/erp.ts';
import { hasModulePermission, resolveRole } from './rbac.ts';

export type InspectionAttachmentAction = 'view' | 'add' | 'export' | 'approve_charges';

export interface InspectionServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: InspectionAttachmentAction;
  /**
   * When true in automated tests, evaluates the explicit `roleId` strictly
   * even if the test token belongs to the bootstrapped superadmin.
   */
  enforceRoleForTest?: boolean;
}

export interface InspectionServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  roleId: string;
  action: InspectionAttachmentAction;
  requiredPermission: PermissionKey;
  reason?: string;
  timestamp: string;
}

const INSPECTION_ACTION_MAP: Record<
  InspectionAttachmentAction,
  { permission: PermissionKey; fallbackPerm?: PermissionKey; denyMessage: string }
> = {
  view: {
    permission: 'view_attachments',
    fallbackPerm: 'access_documents',
    denyMessage: 'Acesso negado: o perfil não tem permissão para consultar comprovativos, fotos ou vídeos de vistorias.',
  },
  add: {
    permission: 'create',
    fallbackPerm: 'edit',
    denyMessage: 'Acesso negado: o perfil não tem permissão para adicionar fotos, vídeos ou comprovativos de vistorias.',
  },
  export: {
    permission: 'export',
    denyMessage: 'Acesso negado: o perfil não tem permissão para exportar relatórios PDF ou comprovativos de vistorias.',
  },
  approve_charges: {
    permission: 'approve',
    denyMessage: 'Acesso negado: o perfil não tem permissão para aprovar cobranças de danos, limpeza, combustível ou km extra.',
  },
};

export function evaluateInspectionServerPermission(
  input: InspectionServerAuthInput
): InspectionServerAuthDecision {
  const timestamp = new Date().toISOString();
  const mapping = INSPECTION_ACTION_MAP[input.action];

  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      roleId: input.roleId || 'unknown',
      action: input.action,
      requiredPermission: mapping.permission,
      reason: 'Conta de utilizador inativa ou bloqueada.',
      timestamp,
    };
  }

  if (input.isBootstrappedSuperAdmin && !input.enforceRoleForTest) {
    return {
      allowed: true,
      status: 200,
      roleId: 'superadmin',
      action: input.action,
      requiredPermission: mapping.permission,
      timestamp,
    };
  }

  const resolved = resolveRole(input.roleId || 'employee', input.customRoles || []);

  let allowed = false;
  if (input.action === 'view') {
    allowed =
      hasModulePermission(resolved, 'inspections', 'view_attachments') ||
      hasModulePermission(resolved, 'inspections', 'access_documents');
  } else if (input.action === 'add') {
    allowed =
      (hasModulePermission(resolved, 'inspections', 'create') ||
        hasModulePermission(resolved, 'inspections', 'edit')) &&
      (hasModulePermission(resolved, 'inspections', 'view_attachments') ||
        hasModulePermission(resolved, 'inspections', 'access_documents'));
  } else if (input.action === 'export') {
    allowed =
      hasModulePermission(resolved, 'inspections', 'export') &&
      (hasModulePermission(resolved, 'inspections', 'view_attachments') ||
        hasModulePermission(resolved, 'inspections', 'access_documents'));
  } else if (input.action === 'approve_charges') {
    allowed =
      hasModulePermission(resolved, 'inspections', 'approve') ||
      hasModulePermission(resolved, 'finance', 'approve');
  }

  return {
    allowed,
    status: allowed ? 200 : 403,
    roleId: resolved.id,
    action: input.action,
    requiredPermission: mapping.permission,
    reason: allowed ? undefined : mapping.denyMessage,
    timestamp,
  };
}
