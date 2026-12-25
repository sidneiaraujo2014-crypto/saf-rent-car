import { hasModulePermission, resolveRole } from './rbac.ts';
import type { RoleDefinition } from '../types/erp.ts';

export type TvdeConnectorAction =
  | 'view_documents'
  | 'import_files'
  | 'edit_attribution'
  | 'approve_settlement'
  | 'liquidate_settlement'
  | 'drive360_search'
  | 'drive360_order';

export interface TvdeServerAuthDecision {
  allowed: boolean;
  status: number;
  reason: string;
  requiredPermission?: string;
}

export function evaluateTvdeConnectorPermission(params: {
  uid: string;
  email?: string;
  isBootstrappedSuperAdmin?: boolean;
  roleId?: string;
  customRoles?: RoleDefinition[];
  active?: boolean;
  action: TvdeConnectorAction;
  enforceRoleForTest?: boolean;
}): TvdeServerAuthDecision {
  if (params.active === false) {
    return {
      allowed: false,
      status: 403,
      reason: 'Conta de utilizador desativada ou suspensa.',
    };
  }

  const effectiveSuperAdmin = Boolean(params.isBootstrappedSuperAdmin) && !params.enforceRoleForTest;
  const roleDef = resolveRole(
    effectiveSuperAdmin ? 'superadmin' : params.roleId || 'employee',
    Array.isArray(params.customRoles) ? params.customRoles : []
  );

  const check = (
    moduleId: 'tvde' | 'integrations' | 'purchasing' | 'maintenance',
    perm: 'view' | 'edit' | 'import' | 'approve' | 'settle' | 'access_documents' | 'create'
  ) => hasModulePermission(roleDef, moduleId, perm, effectiveSuperAdmin);

  switch (params.action) {
    case 'view_documents': {
      const ok = check('integrations', 'access_documents') || check('tvde', 'access_documents') || check('tvde', 'view');
      return ok
        ? { allowed: true, status: 200, reason: 'Acesso autorizado aos documentos de conectores.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para consultar documentos de conectores.', requiredPermission: 'integrations:access_documents' };
    }
    case 'import_files': {
      const ok = check('integrations', 'import') || check('integrations', 'create') || check('tvde', 'import');
      return ok
        ? { allowed: true, status: 200, reason: 'Importação de ficheiros autorizada.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para importar extratos e faturas.', requiredPermission: 'integrations:import' };
    }
    case 'edit_attribution': {
      const ok = check('integrations', 'edit') || check('tvde', 'edit');
      return ok
        ? { allowed: true, status: 200, reason: 'Edição de atribuições autorizada.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para alterar atribuições de movimentos.', requiredPermission: 'tvde:edit' };
    }
    case 'approve_settlement': {
      const ok = check('tvde', 'approve');
      return ok
        ? { allowed: true, status: 200, reason: 'Aprovação de acerto semanal autorizada.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para aprovar acertos semanais.', requiredPermission: 'tvde:approve' };
    }
    case 'liquidate_settlement': {
      const ok = check('tvde', 'settle') || check('tvde', 'approve');
      return ok
        ? { allowed: true, status: 200, reason: 'Liquidação de acerto semanal autorizada.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para liquidar acertos semanais.', requiredPermission: 'tvde:settle' };
    }
    case 'drive360_search': {
      const ok = check('maintenance', 'view') || check('purchasing', 'view');
      return ok
        ? { allowed: true, status: 200, reason: 'Pesquisa de peças Drive360 autorizada.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para pesquisar peças Drive360.', requiredPermission: 'maintenance:view' };
    }
    case 'drive360_order': {
      const ok = check('purchasing', 'approve') || check('purchasing', 'create');
      return ok
        ? { allowed: true, status: 200, reason: 'Envio de encomenda Drive360 autorizado.' }
        : { allowed: false, status: 403, reason: 'Sem permissão para aprovar/enviar encomendas Drive360.', requiredPermission: 'purchasing:approve' };
    }
    default:
      return { allowed: false, status: 400, reason: 'Ação não reconhecida.' };
  }
}

/**
 * Strictly isolates Driver Portal statements, PDF exports, and attached receipts:
 * - A driver user can ONLY view/download statements & documents whose `targetDriverId` / `targetDriverEmail`
 *   matches their own authenticated driver profile.
 * - Any attempt by Driver A to request Driver B's statement, PDF, or attachments is BLOCKED with HTTP 403.
 * - Back-office staff with `tvde:view` / `tvde:access_documents` (non-driver roles) are permitted.
 */
export function evaluateDriverPortalStatementAccess(params: {
  actorUid: string;
  actorEmail: string;
  actorRoleId?: string;
  actorDriverId?: string;
  isBootstrappedSuperAdmin?: boolean;
  customRoles?: RoleDefinition[];
  targetDriverId: string;
  targetDriverEmail?: string;
  resourceKind: 'statement' | 'pdf' | 'attachment';
  enforceRoleForTest?: boolean;
}): TvdeServerAuthDecision {
  const effectiveSuperAdmin = Boolean(params.isBootstrappedSuperAdmin) && !params.enforceRoleForTest;
  const normalizedRole = (params.actorRoleId || '').toLowerCase();

  // Driver / Client portal accounts are STRICTLY locked to their own records
  if (!effectiveSuperAdmin && (normalizedRole === 'driver' || normalizedRole === 'client')) {
    const idMatches = Boolean(params.actorDriverId && params.actorDriverId === params.targetDriverId);
    const emailMatches = Boolean(
      params.actorEmail &&
        params.targetDriverEmail &&
        params.actorEmail.trim().toLowerCase() === params.targetDriverEmail.trim().toLowerCase()
    );

    if (idMatches || emailMatches) {
      return {
        allowed: true,
        status: 200,
        reason: 'Acesso autorizado ao extrato próprio do motorista.',
      };
    }

    return {
      allowed: false,
      status: 403,
      reason: `Acesso bloqueado: um motorista não pode consultar ${
        params.resourceKind === 'pdf'
          ? 'o PDF'
          : params.resourceKind === 'attachment'
            ? 'os anexos'
            : 'o extrato'
      } de outro motorista.`,
    };
  }

  // Staff / Admin roles must have tvde:view (and access_documents for attachments)
  const roleDef = resolveRole(
    effectiveSuperAdmin ? 'superadmin' : params.actorRoleId || 'employee',
    Array.isArray(params.customRoles) ? params.customRoles : []
  );

  const canView =
    params.resourceKind === 'attachment'
      ? hasModulePermission(roleDef, 'tvde', 'access_documents', effectiveSuperAdmin) ||
        hasModulePermission(roleDef, 'integrations', 'access_documents', effectiveSuperAdmin)
      : hasModulePermission(roleDef, 'tvde', 'view', effectiveSuperAdmin);

  if (!canView) {
    return {
      allowed: false,
      status: 403,
      reason: 'Sem permissão no perfil para consultar extratos ou documentos de motoristas.',
    };
  }

  return {
    allowed: true,
    status: 200,
    reason: 'Acesso administrativo autorizado.',
  };
}
