import { hasModulePermission, hasScopedModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition, ScopedPermissionsMap } from '../types/erp.ts';

export type FinanceServerAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'approve'
  | 'settle'
  | 'reverse'
  | 'edit_settled'
  | 'reopen_settled'
  | 'export';

export const VALID_FINANCE_ACTIONS: FinanceServerAction[] = [
  'view',
  'create',
  'edit',
  'approve',
  'settle',
  'reverse',
  'edit_settled',
  'reopen_settled',
  'export',
];

const ACTION_TO_PERMISSION: Record<FinanceServerAction, PermissionKey> = {
  view: 'view',
  create: 'create',
  edit: 'edit',
  approve: 'approve',
  settle: 'settle',
  reverse: 'reverse',
  edit_settled: 'edit_settled',
  reopen_settled: 'reopen_settled',
  export: 'export',
};

const ACTION_DENIAL_MESSAGES: Record<FinanceServerAction, string> = {
  view: 'Sem permissão para consultar lançamentos financeiros.',
  create: 'Sem permissão para criar lançamentos financeiros.',
  edit: 'Sem permissão para editar lançamentos financeiros.',
  approve: 'Sem permissão para aprovar contas ou despesas.',
  settle: 'Sem permissão para liquidar (pagar ou receber) lançamentos financeiros.',
  reverse: 'Sem permissão para estornar lançamentos financeiros.',
  edit_settled:
    'Sem permissão para editar/alterar pagamentos já recebidos ou pagos. Solicite acesso ao Superadministrador em Perfis e Permissões.',
  reopen_settled:
    'Sem permissão para voltar/reabrir pagamentos já recebidos ou pagos. Solicite acesso ao Superadministrador em Perfis e Permissões.',
  export: 'Sem permissão para exportar relatórios ou dados financeiros.',
};

export interface FinanceServerAuthInput {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  scopedPermissions?: ScopedPermissionsMap;
  companyId?: string;
  branchId?: string;
  active?: boolean;
  action: FinanceServerAction;
  enforceRoleForTest?: boolean;
}

export interface FinanceServerAuthDecision {
  allowed: boolean;
  status: 200 | 403;
  action: FinanceServerAction;
  requiredPermission: PermissionKey;
  resolvedRoleId: string;
  reason: string;
}

export function evaluateFinanceServerPermission(
  input: FinanceServerAuthInput
): FinanceServerAuthDecision {
  const requiredPermission = ACTION_TO_PERMISSION[input.action];

  if (input.active === false) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredPermission,
      resolvedRoleId: input.roleId || 'employee',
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

  const hasPerm = input.scopedPermissions
    ? hasScopedModulePermission({
        role,
        profile: { scopedPermissions: input.scopedPermissions },
        moduleId: 'finance',
        permission: requiredPermission,
        companyId: input.companyId,
        branchId: input.branchId,
        isSuperAdmin: effectiveIsSuperAdmin,
      })
    : hasModulePermission(role, 'finance', requiredPermission, effectiveIsSuperAdmin);

  if (!hasPerm) {
    return {
      allowed: false,
      status: 403,
      action: input.action,
      requiredPermission,
      resolvedRoleId: role.id,
      reason: `${ACTION_DENIAL_MESSAGES[input.action]} (Perfil: ${role.name})`,
    };
  }

  return {
    allowed: true,
    status: 200,
    action: input.action,
    requiredPermission,
    resolvedRoleId: role.id,
    reason: 'Autorizado.',
  };
}
