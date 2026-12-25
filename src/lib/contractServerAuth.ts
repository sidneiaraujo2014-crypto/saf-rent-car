import type { PermissionKey, RoleDefinition } from '../types/erp.ts';
import { hasModulePermission, resolveRole } from './rbac.ts';

export type ContractServerAction =
  | 'create'
  | 'edit_prices'
  | 'approve_discounts'
  | 'manage_templates'
  | 'sign'
  | 'cancel';

export interface ContractServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: ContractServerAction;
  /**
   * When true in automated tests, evaluates the explicit `roleId` strictly
   * even if the test token belongs to the bootstrapped superadmin.
   */
  enforceRoleForTest?: boolean;
}

export interface ContractServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  roleId: string;
  action: ContractServerAction;
  requiredModule: 'contracts' | 'settings';
  requiredPermission: PermissionKey;
  reason?: string;
  timestamp: string;
}

const ACTION_PERMISSION_MAP: Record<
  ContractServerAction,
  { module: 'contracts' | 'settings'; permission: PermissionKey; denyMessage: string }
> = {
  create: {
    module: 'contracts',
    permission: 'create',
    denyMessage: 'Acesso negado: o perfil não tem permissão para criar locações.',
  },
  edit_prices: {
    module: 'contracts',
    permission: 'edit_prices',
    denyMessage: 'Acesso negado: o perfil não tem permissão para editar valores/tarifas de locações.',
  },
  approve_discounts: {
    module: 'contracts',
    permission: 'apply_discounts',
    denyMessage: 'Acesso negado: o perfil não tem permissão para aprovar ou aplicar descontos.',
  },
  manage_templates: {
    module: 'contracts',
    permission: 'manage_templates',
    denyMessage: 'Acesso negado: o perfil não tem permissão para gerir modelos de contrato.',
  },
  sign: {
    module: 'contracts',
    permission: 'sign',
    denyMessage: 'Acesso negado: o perfil não tem permissão para assinar contratos.',
  },
  cancel: {
    module: 'contracts',
    permission: 'cancel',
    denyMessage: 'Acesso negado: o perfil não tem permissão para cancelar contratos.',
  },
};

export function evaluateContractServerPermission(
  input: ContractServerAuthInput
): ContractServerAuthDecision {
  const timestamp = new Date().toISOString();
  const mapping = ACTION_PERMISSION_MAP[input.action];

  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      roleId: input.roleId || 'unknown',
      action: input.action,
      requiredModule: mapping.module,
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
      requiredModule: mapping.module,
      requiredPermission: mapping.permission,
      timestamp,
    };
  }

  const resolved = resolveRole(input.roleId || 'employee', input.customRoles || []);
  const allowed =
    input.action === 'manage_templates'
      ? hasModulePermission(resolved, 'contracts', 'manage_templates') ||
        hasModulePermission(resolved, 'settings', 'manage_templates')
      : hasModulePermission(resolved, mapping.module, mapping.permission);

  return {
    allowed,
    status: allowed ? 200 : 403,
    roleId: resolved.id,
    action: input.action,
    requiredModule: mapping.module,
    requiredPermission: mapping.permission,
    reason: allowed ? undefined : mapping.denyMessage,
    timestamp,
  };
}
