import {
  canModifyOrDeactivateAdmin,
  checkRolePermissionEscalation,
  checkUserRoleAssignment,
  diffRolePermissions,
  hasScopedModulePermission,
  resolveRole,
} from './rbac.ts';
import { evaluateAuditMutationGuard } from './auditEngine.ts';
import type {
  ModuleId,
  ModulePermissionsMap,
  PermissionKey,
  RoleDefinition,
  ScopedPermissionsMap,
  UserAccountStatus,
  UserProfile,
} from '../types/erp.ts';

export interface ServerRbacCheckInput {
  actorUid: string;
  actorEmail?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  accountStatus?: UserAccountStatus;
  archived?: boolean;
  scopedPermissions?: ScopedPermissionsMap;
  moduleId: ModuleId;
  permission: PermissionKey;
  companyId?: string;
  allowedCompanyIds?: string[];
  branchId?: string;
  allowedBranchIds?: string[];
}

export interface ServerRbacCheckResult {
  allowed: boolean;
  statusCode: number;
  reason: string;
  verifiedUid: string;
  verifiedEmail?: string;
  verifiedRole?: string;
  roleName?: string;
  timestamp: string;
}

export function evaluateServerRbacAccess(input: ServerRbacCheckInput): ServerRbacCheckResult {
  const timestamp = new Date().toISOString();
  const isSuperBoot = Boolean(input.isBootstrappedSuperAdmin);

  if (!isSuperBoot) {
    if (input.accountStatus === 'pending_approval') {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Conta pendente de aprovação e atribuição de perfil pelo administrador.',
        verifiedUid: input.actorUid,
        verifiedEmail: input.actorEmail,
        timestamp,
      };
    }
    if (
      input.active === false ||
      input.archived === true ||
      input.accountStatus === 'blocked' ||
      input.accountStatus === 'deactivated' ||
      input.accountStatus === 'archived'
    ) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Conta de utilizador desativada, arquivada ou bloqueada. Acesso revogado.',
        verifiedUid: input.actorUid,
        verifiedEmail: input.actorEmail,
        timestamp,
      };
    }
  }

  const effectiveRoleId = isSuperBoot ? 'superadmin' : input.roleId || 'employee';
  const safeCustomRoles = Array.isArray(input.customRoles) ? input.customRoles : [];
  const roleDef = resolveRole(effectiveRoleId, safeCustomRoles);
  const isSuper = isSuperBoot || roleDef.id === 'superadmin' || Boolean(roleDef.isGlobalSuperAdmin);

  if (!isSuper && input.companyId && Array.isArray(input.allowedCompanyIds) && input.allowedCompanyIds.length > 0) {
    if (!input.allowedCompanyIds.includes(input.companyId)) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Acesso negado: utilizador não autorizado para esta empresa.',
        verifiedUid: input.actorUid,
        verifiedEmail: input.actorEmail,
        verifiedRole: roleDef.id,
        roleName: roleDef.name,
        timestamp,
      };
    }
  }

  if (!isSuper && input.branchId && input.branchId !== 'all' && Array.isArray(input.allowedBranchIds) && input.allowedBranchIds.length > 0) {
    if (!input.allowedBranchIds.includes(input.branchId)) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Acesso negado: utilizador não autorizado para esta filial.',
        verifiedUid: input.actorUid,
        verifiedEmail: input.actorEmail,
        verifiedRole: roleDef.id,
        roleName: roleDef.name,
        timestamp,
      };
    }
  }

  const allowed = hasScopedModulePermission({
    profile: {
      active: input.active ?? true,
      accountStatus: input.accountStatus,
      archived: input.archived,
      allowedCompanyIds: input.allowedCompanyIds,
      allowedBranchIds: input.allowedBranchIds,
      scopedPermissions: input.scopedPermissions,
    },
    role: roleDef,
    moduleId: input.moduleId,
    permission: input.permission,
    companyId: input.companyId,
    branchId: input.branchId,
    isSuperAdmin: isSuper,
  });

  return {
    allowed,
    statusCode: allowed ? 200 : 403,
    reason: allowed
      ? 'Permissão validada pelo servidor.'
      : `Acesso negado: o perfil "${roleDef.name}" não tem permissão "${input.permission}" no módulo "${input.moduleId}" para este contexto.`,
    verifiedUid: input.actorUid,
    verifiedEmail: input.actorEmail,
    verifiedRole: roleDef.id,
    roleName: roleDef.name,
    timestamp,
  };
}

export interface ServerRoleMutationInput {
  actorUid: string;
  actorRoleId?: string;
  isBootstrappedSuperAdmin?: boolean;
  active?: boolean;
  accountStatus?: UserAccountStatus;
  customRoles?: RoleDefinition[];
  targetRoleId: string;
  previousPermissions?: ModulePermissionsMap;
  targetPermissions: ModulePermissionsMap;
  targetIsGlobalSuperAdmin?: boolean;
}

export function evaluateServerRoleMutation(input: ServerRoleMutationInput): {
  allowed: boolean;
  statusCode: number;
  reason: string;
  addedPermissions: string[];
  removedPermissions: string[];
  exceedingPermissions?: string[];
} {
  const isSuperBoot = Boolean(input.isBootstrappedSuperAdmin);
  if ((input.active === false || input.accountStatus === 'pending_approval') && !isSuperBoot) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Conta de utilizador desativada, pendente ou bloqueada.',
      addedPermissions: [],
      removedPermissions: [],
    };
  }
  const safeCustomRoles = Array.isArray(input.customRoles) ? input.customRoles : [];
  const actorRole = resolveRole(isSuperBoot ? 'superadmin' : input.actorRoleId, safeCustomRoles);
  const check = checkRolePermissionEscalation({
    actorRole,
    isActorSuperAdmin: isSuperBoot || actorRole.id === 'superadmin' || Boolean(actorRole.isGlobalSuperAdmin),
    targetRoleId: input.targetRoleId,
    targetPermissions: input.targetPermissions,
    targetIsGlobalSuperAdmin: input.targetIsGlobalSuperAdmin,
  });
  const diff = diffRolePermissions(input.previousPermissions, input.targetPermissions);
  return {
    allowed: check.allowed,
    statusCode: check.allowed ? 200 : 403,
    reason: check.reason || 'Alteração de perfil validada pelo servidor.',
    addedPermissions: diff.added,
    removedPermissions: diff.removed,
    exceedingPermissions: check.exceedingPermissions,
  };
}

export interface ServerUserAccessMutationInput {
  actorUid: string;
  actorRoleId?: string;
  isBootstrappedSuperAdmin?: boolean;
  actorActive?: boolean;
  actorAccountStatus?: UserAccountStatus;
  customRoles?: RoleDefinition[];
  targetUid: string;
  previousTargetRoleId?: string;
  nextTargetRoleId: string;
  nextActive?: boolean;
  nextArchived?: boolean;
  nextAccountStatus?: UserAccountStatus;
  isDeleting?: boolean;
  usersSnapshot?: Pick<UserProfile, 'uid' | 'id' | 'role' | 'active' | 'accountStatus' | 'archived'>[];
}

export function evaluateServerUserAccessMutation(input: ServerUserAccessMutationInput): {
  allowed: boolean;
  statusCode: number;
  reason: string;
  addedPermissions: string[];
  removedPermissions: string[];
} {
  const isSuperBoot = Boolean(input.isBootstrappedSuperAdmin);
  if ((input.actorActive === false || input.actorAccountStatus === 'pending_approval') && !isSuperBoot) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Conta do operador desativada, pendente ou bloqueada.',
      addedPermissions: [],
      removedPermissions: [],
    };
  }

  if (Array.isArray(input.usersSnapshot) && input.usersSnapshot.length > 0) {
    const lastAdminGuard = canModifyOrDeactivateAdmin({
      users: input.usersSnapshot,
      targetUid: input.targetUid,
      nextRole: input.nextTargetRoleId,
      nextActive: input.nextActive,
      nextArchived: input.nextArchived,
      nextAccountStatus: input.nextAccountStatus,
      isDeleting: input.isDeleting,
    });
    if (!lastAdminGuard.allowed) {
      return {
        allowed: false,
        statusCode: 409,
        reason: lastAdminGuard.reason || 'Não é possível remover ou desativar o último administrador ativo.',
        addedPermissions: [],
        removedPermissions: [],
      };
    }
  }

  const safeCustomRoles = Array.isArray(input.customRoles) ? input.customRoles : [];
  const actorRole = resolveRole(isSuperBoot ? 'superadmin' : input.actorRoleId, safeCustomRoles);
  const prevRole = input.previousTargetRoleId ? resolveRole(input.previousTargetRoleId, safeCustomRoles) : undefined;
  const nextRole = resolveRole(input.nextTargetRoleId, safeCustomRoles);

  const check = checkUserRoleAssignment({
    actorUid: input.actorUid,
    actorRole,
    isActorSuperAdmin: isSuperBoot || actorRole.id === 'superadmin' || Boolean(actorRole.isGlobalSuperAdmin),
    targetUid: input.targetUid,
    previousTargetRole: prevRole,
    nextTargetRole: nextRole,
  });

  const diff = diffRolePermissions(prevRole, nextRole);
  return {
    allowed: check.allowed,
    statusCode: check.allowed ? 200 : 403,
    reason: check.reason || 'Alteração de utilizador validada pelo servidor.',
    addedPermissions: diff.added,
    removedPermissions: diff.removed,
  };
}

export function evaluatePrivateFileAccess(params: {
  actorUid: string;
  actorEmail?: string;
  roleId?: string;
  isBootstrappedSuperAdmin?: boolean;
  active?: boolean;
  accountStatus?: UserAccountStatus;
  archived?: boolean;
  companyId?: string;
  allowedCompanyIds?: string[];
  moduleId: ModuleId;
  linkedClientId?: string;
  linkedDriverId?: string;
  resourceOwnerClientId?: string;
  resourceOwnerDriverId?: string;
  scopedPermissions?: ScopedPermissionsMap;
  customRoles?: RoleDefinition[];
}): { allowed: boolean; statusCode: number; reason: string } {
  const isSuperBoot = Boolean(params.isBootstrappedSuperAdmin);
  if (!isSuperBoot) {
    if (params.accountStatus === 'pending_approval') {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Conta pendente de aprovação não pode aceder a ficheiros privados.',
      };
    }
    if (
      params.active === false ||
      params.archived === true ||
      params.accountStatus === 'blocked' ||
      params.accountStatus === 'deactivated' ||
      params.accountStatus === 'archived'
    ) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Conta desativada ou bloqueada não pode aceder a ficheiros privados.',
      };
    }
  }

  if (
    !isSuperBoot &&
    params.companyId &&
    Array.isArray(params.allowedCompanyIds) &&
    params.allowedCompanyIds.length > 0 &&
    !params.allowedCompanyIds.includes(params.companyId)
  ) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Acesso negado: utilizador não autorizado para ficheiros desta empresa.',
    };
  }

  // Client / Driver owner check for their own private files
  if (params.roleId === 'client') {
    if (params.linkedClientId && params.resourceOwnerClientId && params.linkedClientId === params.resourceOwnerClientId) {
      return { allowed: true, statusCode: 200, reason: 'Acesso autorizado ao ficheiro do próprio cliente.' };
    }
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Acesso negado: o cliente apenas pode aceder aos seus próprios documentos e ficheiros.',
    };
  }

  if (params.roleId === 'driver') {
    if (params.linkedDriverId && params.resourceOwnerDriverId && params.linkedDriverId === params.resourceOwnerDriverId) {
      return { allowed: true, statusCode: 200, reason: 'Acesso autorizado ao ficheiro do próprio motorista.' };
    }
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Acesso negado: o motorista apenas pode aceder aos seus próprios documentos e checklists.',
    };
  }

  const attachmentCheck = evaluateServerRbacAccess({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    isBootstrappedSuperAdmin: isSuperBoot,
    roleId: params.roleId,
    customRoles: params.customRoles,
    active: params.active,
    accountStatus: params.accountStatus,
    archived: params.archived,
    scopedPermissions: params.scopedPermissions,
    moduleId: params.moduleId,
    permission: 'view_attachments',
    companyId: params.companyId,
    allowedCompanyIds: params.allowedCompanyIds,
  });

  if (attachmentCheck.allowed) {
    return { allowed: true, statusCode: 200, reason: attachmentCheck.reason };
  }

  const docsCheck = evaluateServerRbacAccess({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    isBootstrappedSuperAdmin: isSuperBoot,
    roleId: params.roleId,
    customRoles: params.customRoles,
    active: params.active,
    accountStatus: params.accountStatus,
    archived: params.archived,
    scopedPermissions: params.scopedPermissions,
    moduleId: params.moduleId,
    permission: 'access_documents',
    companyId: params.companyId,
    allowedCompanyIds: params.allowedCompanyIds,
  });

  return {
    allowed: docsCheck.allowed,
    statusCode: docsCheck.allowed ? 200 : 403,
    reason: docsCheck.allowed ? docsCheck.reason : attachmentCheck.reason,
  };
}

export function evaluateServerAuditAccess(params: {
  actorUid: string;
  actorEmail?: string;
  actorRoleId?: string;
  isBootstrappedSuperAdmin?: boolean;
  active?: boolean;
  accountStatus?: UserAccountStatus;
  customRoles?: RoleDefinition[];
  operation: 'view' | 'export' | 'update' | 'delete';
}): { allowed: boolean; statusCode: number; reason: string } {
  if (params.operation === 'update' || params.operation === 'delete') {
    const imm = evaluateAuditMutationGuard(params.operation, params.actorRoleId);
    return { allowed: imm.allowed, statusCode: imm.statusCode, reason: imm.reason };
  }
  const perm: PermissionKey = params.operation === 'export' ? 'export_audit' : 'view_audit';
  const res = evaluateServerRbacAccess({
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    isBootstrappedSuperAdmin: params.isBootstrappedSuperAdmin,
    roleId: params.actorRoleId,
    customRoles: params.customRoles,
    active: params.active,
    accountStatus: params.accountStatus,
    moduleId: 'audit',
    permission: perm,
  });
  return { allowed: res.allowed, statusCode: res.statusCode, reason: res.reason };
}
