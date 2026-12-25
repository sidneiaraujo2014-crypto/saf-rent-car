import { hasModulePermission, resolveRole } from './rbac.ts';
import type { PermissionKey, RoleDefinition } from '../types/erp.ts';

export type WebsiteServerAction =
  | 'view_preview'
  | 'edit_content'
  | 'edit_listings'
  | 'publish_website'
  | 'manage_requests';

export const WEBSITE_ACTION_PERMISSION_MAP: Record<WebsiteServerAction, PermissionKey> = {
  view_preview: 'view',
  edit_content: 'edit',
  edit_listings: 'edit',
  publish_website: 'approve',
  manage_requests: 'edit',
};

export interface WebsiteServerAuthResult {
  allowed: boolean;
  statusCode: number;
  requiredPermission: PermissionKey;
  action: WebsiteServerAction;
  roleName: string;
  reason?: string;
}

export function evaluateWebsiteServerPermission(params: {
  actorUid?: string;
  roleId?: string;
  isBootstrappedSuperAdmin?: boolean;
  active?: boolean;
  customRoles?: RoleDefinition[];
  action: WebsiteServerAction;
}): WebsiteServerAuthResult {
  const {
    actorUid,
    roleId,
    isBootstrappedSuperAdmin = false,
    active = true,
    customRoles = [],
    action,
  } = params;

  const requiredPermission = WEBSITE_ACTION_PERMISSION_MAP[action];

  if (!actorUid) {
    return {
      allowed: false,
      statusCode: 401,
      requiredPermission,
      action,
      roleName: 'Não autenticado',
      reason: 'Autenticação obrigatória para gerir o Website Comercial SAF.',
    };
  }

  if (active === false && !isBootstrappedSuperAdmin) {
    return {
      allowed: false,
      statusCode: 403,
      requiredPermission,
      action,
      roleName: 'Conta desativada',
      reason: 'A conta está desativada ou bloqueada.',
    };
  }

  const role = resolveRole(roleId, customRoles);
  const permitted = hasModulePermission(role, 'website', requiredPermission, isBootstrappedSuperAdmin);

  if (!permitted) {
    return {
      allowed: false,
      statusCode: 403,
      requiredPermission,
      action,
      roleName: role.name,
      reason: `Acesso negado no servidor: o perfil "${role.name}" não tem permissão "${requiredPermission}" no módulo Website.`,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    requiredPermission,
    action,
    roleName: role.name,
  };
}
