import { hasModulePermission, resolveRole } from './rbac.ts';
import type { ModuleId, PermissionKey, RoleDefinition } from '../types/erp.ts';

export type SeminovosServerAction =
  | 'view'
  | 'transfer_to_seminovos'
  | 'return_to_fleet'
  | 'edit_sale'
  | 'confirm_sale'
  | 'publish_website'
  | 'view_financials';

export const VALID_SEMINOVOS_ACTIONS: SeminovosServerAction[] = [
  'view',
  'transfer_to_seminovos',
  'return_to_fleet',
  'edit_sale',
  'confirm_sale',
  'publish_website',
  'view_financials',
];

const ACTION_REQUIREMENTS: Record<
  SeminovosServerAction,
  { moduleId: ModuleId; permission: PermissionKey; denial: string }
> = {
  view: {
    moduleId: 'vehicle_sales',
    permission: 'view',
    denial: 'Sem permissão para consultar o módulo Seminovos.',
  },
  transfer_to_seminovos: {
    moduleId: 'vehicles',
    permission: 'edit',
    denial: 'Sem permissão para transferir viaturas da frota para Seminovos.',
  },
  return_to_fleet: {
    moduleId: 'vehicle_sales',
    permission: 'approve',
    denial: 'Sem permissão para devolver viaturas de Seminovos para a frota de aluguer.',
  },
  edit_sale: {
    moduleId: 'vehicle_sales',
    permission: 'edit',
    denial: 'Sem permissão para editar fichas ou propostas de Seminovos.',
  },
  confirm_sale: {
    moduleId: 'vehicle_sales',
    permission: 'approve',
    denial: 'Sem permissão para confirmar e concluir vendas de viaturas Seminovos.',
  },
  publish_website: {
    moduleId: 'website',
    permission: 'edit',
    denial: 'Sem permissão para publicar ou remover viaturas na página Seminovos do website.',
  },
  view_financials: {
    moduleId: 'vehicle_sales',
    permission: 'view_financials',
    denial: 'Sem permissão para consultar valor de compra, custos de preparação, preço mínimo ou margens.',
  },
};

export interface SeminovosServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: SeminovosServerAction;
  enforceRoleForTest?: boolean;
}

export interface SeminovosServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  action: SeminovosServerAction;
  requiredModule: ModuleId;
  requiredPermission: PermissionKey;
  resolvedRoleId: string;
  canViewFinancials: boolean;
  reason: string;
}

export function evaluateSeminovosServerPermission(
  input: SeminovosServerAuthInput
): SeminovosServerAuthDecision {
  const req = ACTION_REQUIREMENTS[input.action];
  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredModule: req.moduleId,
      requiredPermission: req.permission,
      resolvedRoleId: input.roleId || 'employee',
      canViewFinancials: false,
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

  const canViewFinancials = hasModulePermission(
    role,
    'vehicle_sales',
    'view_financials',
    effectiveIsSuperAdmin
  );

  let allowed = hasModulePermission(role, req.moduleId, req.permission, effectiveIsSuperAdmin);

  // Transferring also requires creating/editing in vehicle_sales
  if (allowed && input.action === 'transfer_to_seminovos') {
    allowed = hasModulePermission(role, 'vehicle_sales', 'create', effectiveIsSuperAdmin);
  }

  if (!allowed) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredModule: req.moduleId,
      requiredPermission: req.permission,
      resolvedRoleId: role.id,
      canViewFinancials,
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
    canViewFinancials,
    reason: 'Autorizado.',
  };
}
