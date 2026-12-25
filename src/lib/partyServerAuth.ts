import { hasModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition } from '../types/erp.ts';

export interface PartyServerAuthInput {
  uid: string;
  email: string;
  isBootstrappedSuperAdmin: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  permission: Extract<PermissionKey, 'view' | 'read_details' | 'create' | 'edit' | 'delete' | 'export' | 'view_attachments' | 'validate_documents'>;
  enforceRoleForTest?: boolean;
}

export interface PartyServerAuthDecision {
  status: 200 | 403;
  allowed: boolean;
  roleId: string;
  roleName: string;
  permission: PermissionKey;
  reason: string;
  verifiedUid: string;
  verifiedEmail: string;
  timestamp: string;
}

export function evaluatePartyServerPermission(
  input: PartyServerAuthInput
): PartyServerAuthDecision {
  const timestamp = new Date().toISOString();
  const useSuper = !input.enforceRoleForTest && input.isBootstrappedSuperAdmin;

  if (input.active === false && !useSuper) {
    return {
      status: 403,
      allowed: false,
      roleId: input.roleId || 'employee',
      roleName: 'Utilizador Bloqueado',
      permission: input.permission,
      reason: 'Acesso negado pelo servidor: utilizador inativo ou bloqueado.',
      verifiedUid: input.uid,
      verifiedEmail: input.email,
      timestamp,
    };
  }

  const effectiveRoleId = useSuper ? 'superadmin' : input.roleId || 'employee';
  const safeCustomRoles = Array.isArray(input.customRoles) ? input.customRoles : [];
  const roleDef = resolveRole(effectiveRoleId, safeCustomRoles);
  const isSuper = useSuper || roleDef.id === 'superadmin' || Boolean(roleDef.isGlobalSuperAdmin);
  const allowed = hasModulePermission(roleDef, 'parties', input.permission, isSuper);

  const actionMessages: Record<string, string> = {
    view_attachments: 'consultar anexos privados de identificação / carta de condução',
    validate_documents: 'validar documentos de identificação / carta de condução',
    export: 'exportar fichas de Pessoas e Empresas',
    delete: 'arquivar fichas de Pessoas e Empresas',
    edit: 'editar fichas de Pessoas e Empresas',
    create: 'criar fichas de Pessoas e Empresas',
    read_details: 'consultar detalhes de Pessoas e Empresas',
    view: 'visualizar Pessoas e Empresas',
  };

  return {
    status: allowed ? 200 : 403,
    allowed,
    roleId: roleDef.id,
    roleName: roleDef.name,
    permission: input.permission,
    reason: allowed
      ? `Autorizado pelo servidor para ${actionMessages[input.permission] || input.permission}.`
      : `Bloqueado pelo servidor (HTTP 403): o perfil "${roleDef.name}" não tem permissão para ${actionMessages[input.permission] || input.permission}.`,
    verifiedUid: input.uid,
    verifiedEmail: input.email,
    timestamp,
  };
}
