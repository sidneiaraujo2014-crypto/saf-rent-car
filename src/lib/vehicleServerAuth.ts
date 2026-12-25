import { hasModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition } from '../types/erp.ts';

export interface VehicleServerAuthInput {
  uid: string;
  email: string;
  isBootstrappedSuperAdmin: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  permission: Extract<
    PermissionKey,
    'view' | 'read_details' | 'create' | 'edit' | 'delete' | 'export' | 'view_financials' | 'access_documents' | 'view_attachments'
  >;
  enforceRoleForTest?: boolean;
}

export interface VehicleServerAuthDecision {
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

export function evaluateVehicleServerPermission(
  input: VehicleServerAuthInput
): VehicleServerAuthDecision {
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
  const allowed = hasModulePermission(roleDef, 'vehicles', input.permission, isSuper);

  const actionMessages: Record<string, string> = {
    view_financials: 'consultar valor de compra, custos e dados financeiros da viatura',
    view_attachments: 'abrir anexos privados e comprovativos de compra da viatura',
    access_documents: 'consultar documentos legais da viatura (DUA, Seguro, IPO, IUC, TVDE)',
    export: 'exportar fichas da frota',
    delete: 'arquivar viaturas',
    edit: 'editar fichas da frota',
    create: 'registar novas viaturas',
    read_details: 'consultar ficha da viatura',
    view: 'visualizar frota',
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
