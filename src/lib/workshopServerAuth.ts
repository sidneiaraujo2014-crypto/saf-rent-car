import { hasModulePermission, resolveRole } from './rbac.ts';
import type { ModuleId, PermissionKey, RoleDefinition } from '../types/erp.ts';

export type WorkshopServerAction =
  | 'open_order'
  | 'approve_quote'
  | 'manage_stock'
  | 'view_costs'
  | 'close_order';

export const VALID_WORKSHOP_ACTIONS: WorkshopServerAction[] = [
  'open_order',
  'approve_quote',
  'manage_stock',
  'view_costs',
  'close_order',
];

const ACTION_REQUIREMENTS: Record<
  WorkshopServerAction,
  { moduleId: ModuleId; permission: PermissionKey; denial: string }
> = {
  open_order: {
    moduleId: 'maintenance',
    permission: 'create',
    denial: 'Sem permissão para abrir ordens de oficina.',
  },
  approve_quote: {
    moduleId: 'maintenance',
    permission: 'approve',
    denial: 'Sem permissão para aprovar orçamentos ou linhas adicionais de oficina.',
  },
  manage_stock: {
    moduleId: 'maintenance',
    permission: 'edit',
    denial: 'Sem permissão para reservar, aplicar ou devolver peças de stock.',
  },
  view_costs: {
    moduleId: 'maintenance',
    permission: 'view_financials',
    denial: 'Sem permissão para consultar custos de peças, mão de obra e totais financeiros da oficina.',
  },
  close_order: {
    moduleId: 'maintenance',
    permission: 'edit',
    denial: 'Sem permissão para encerrar ordens de oficina e libertar imobilização.',
  },
};

export interface WorkshopServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: WorkshopServerAction;
  enforceRoleForTest?: boolean;
}

export interface WorkshopServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  action: WorkshopServerAction;
  requiredModule: ModuleId;
  requiredPermission: PermissionKey;
  resolvedRoleId: string;
  canViewCosts: boolean;
  canApproveQuote: boolean;
  reason: string;
}

export function evaluateWorkshopServerPermission(
  input: WorkshopServerAuthInput
): WorkshopServerAuthDecision {
  const req = ACTION_REQUIREMENTS[input.action];

  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredModule: req.moduleId,
      requiredPermission: req.permission,
      resolvedRoleId: input.roleId || 'employee',
      canViewCosts: false,
      canApproveQuote: false,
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

  const canViewCosts = hasModulePermission(role, 'maintenance', 'view_financials', effectiveIsSuperAdmin);
  const canApproveQuote = hasModulePermission(role, 'maintenance', 'approve', effectiveIsSuperAdmin);

  let allowed = hasModulePermission(role, req.moduleId, req.permission, effectiveIsSuperAdmin);
  if (allowed && input.action === 'manage_stock') {
    // Allow if role has maintenance:edit OR purchasing:edit
    allowed =
      hasModulePermission(role, 'maintenance', 'edit', effectiveIsSuperAdmin) ||
      hasModulePermission(role, 'purchasing', 'edit', effectiveIsSuperAdmin);
  }

  if (!allowed) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredModule: req.moduleId,
      requiredPermission: req.permission,
      resolvedRoleId: role.id,
      canViewCosts,
      canApproveQuote,
      reason: `${req.denial} (Perfil: ${role.name})`,
    };
  }

  return {
    allowed: true,
    status: 200,
    action: input.action,
    requiredModule: req.moduleId,
    requiredPermission: req.permission,
    resolvedRoleId: role.id,
    canViewCosts,
    canApproveQuote,
    reason: 'Autorizado.',
  };
}
