import { hasModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition } from '../types/erp.ts';

/**
 * Server-side permission enforcement for the Compras (Purchasing) module.
 * Enforces the 5 distinct required permissions:
 * - view   (ver)
 * - create (lançar)
 * - edit   (editar)
 * - approve (aprovar)
 * - settle (pagar)
 */
export type PurchasingAction = 'view' | 'create' | 'edit' | 'approve' | 'settle';

const ACTION_TO_PERMISSION: Record<PurchasingAction, PermissionKey> = {
  view: 'view',
  create: 'create',
  edit: 'edit',
  approve: 'approve',
  settle: 'settle',
};

const ACTION_LABELS_PT: Record<PurchasingAction, string> = {
  view: 'ver compras',
  create: 'lançar compras',
  edit: 'editar compras',
  approve: 'aprovar compras',
  settle: 'pagar compras',
};

export interface PurchasingAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  action: PurchasingAction;
  requiredPermission: PermissionKey;
  roleId: string;
  reason?: string;
}

export function evaluatePurchasingActionPermission(params: {
  action: PurchasingAction;
  roleId?: string;
  customRoles?: RoleDefinition[];
  isSuperAdmin?: boolean;
}): PurchasingAuthDecision {
  const { action, roleId, customRoles = [], isSuperAdmin = false } = params;
  const requiredPermission = ACTION_TO_PERMISSION[action];
  const role = resolveRole(roleId, customRoles);
  const allowed = hasModulePermission(role, 'purchasing', requiredPermission, isSuperAdmin);

  if (!allowed) {
    return {
      allowed: false,
      status: 403,
      action,
      requiredPermission,
      roleId: role.id,
      reason: `Permissão negada: o perfil "${role.name}" não tem autorização para ${ACTION_LABELS_PT[action]}.`,
    };
  }

  return {
    allowed: true,
    status: 200,
    action,
    requiredPermission,
    roleId: role.id,
  };
}
