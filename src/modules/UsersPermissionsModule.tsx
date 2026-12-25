import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Archive,
  Check,
  Clock,
  Grid,
  History,
  KeyRound,
  Link2,
  Lock,
  Mail,
  MonitorSmartphone,
  Plus,
  Save,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import { RgpdConsentBlock } from '../components/RgpdConsentBlock';
import { BackendAuthResult, useErp } from '../context/ErpContext';
import { formatSaveError } from '../lib/firebase';
import {
  EMPTY_RGPD_CONSENT,
  isRgpdConsentComplete,
  resolveLegalCompanyIdentity,
  type RgpdConsentState,
} from '../lib/rgpdConsent';
import {
  ALL_MODULES,
  ALL_PERMISSIONS,
  GRID_PERMISSION_ACTIONS,
  canModifyOrDeactivateAdmin,
  isUserAccountActive,
  resolveRole,
  resolveUserEffectivePanels,
} from '../lib/rbac';
import {
  AccessLog,
  ModuleId,
  PermissionKey,
  PortalPanelId,
  RoleDefinition,
  ScopedPermissionsMap,
  UserProfile,
} from '../types/erp';

type UsersTab = 'users' | 'mfa' | 'sessions' | 'access';
type PermFilterGroup = 'all' | 'core' | 'specific';

interface UsersPermissionsModuleProps {
  mode?: 'users' | 'roles';
}

const ACCESS_EVENT_LABELS: Record<AccessLog['eventType'], string> = {
  login_google: 'Login (Google)',
  login_password: 'Login (Palavra-passe)',
  logout: 'Logout',
  password_reset: 'Recuperação / Convite de Acesso',
  '2fa_enabled': '2FA Ativado',
  '2fa_disabled': '2FA Desativado',
  '2fa_verified': '2FA Verificado',
  '2fa_failed': '2FA Falhado',
  session_revoked: 'Sessão Revogada',
  blocked_attempt: 'Acesso Bloqueado',
};

function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? ts : d.toLocaleString('pt-PT');
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toDate' in ts &&
    typeof (ts as { toDate: () => Date }).toDate === 'function'
  ) {
    return (ts as { toDate: () => Date }).toDate().toLocaleString('pt-PT');
  }
  return '—';
}

export const UsersPermissionsModule: React.FC<UsersPermissionsModuleProps> = ({
  mode = 'users',
}) => {
  const {
    user,
    userProfile,
    isAdmin,
    isSuperAdmin,
    users,
    clients,
    companies,
    activeCompanyId,
    activeBranchId,
    allRoles,
    customRoles,
    hasPermission,
    getIdToken,
    verifyBackendPermission,
    createManagedUser,
    updateUserAccess,
    archiveOrDeleteUser,
    bindAdminFirebaseUid,
    saveRole,
    deleteRole,
    sendPasswordReset,
    mfaConfig,
    setup2FA,
    confirmEnable2FA,
    disable2FA,
    sessions,
    currentSessionId,
    revokeSession,
    accessLogs,
  } = useErp();

  const canManageUsers =
    isSuperAdmin ||
    isAdmin ||
    hasPermission('users', 'edit') ||
    hasPermission('users', 'manage_permissions');
  const canCreateUsers =
    isSuperAdmin || isAdmin || hasPermission('users', 'create');
  const canDeleteUsers =
    isSuperAdmin || isAdmin || hasPermission('users', 'delete');
  const canManageRoles =
    isSuperAdmin ||
    isAdmin ||
    hasPermission('roles', 'edit') ||
    hasPermission('roles', 'manage_permissions') ||
    hasPermission('users', 'manage_permissions');

  const [tab, setTab] = useState<UsersTab>('users');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setErrorMsg(null);
    setNotice(msg);
    setTimeout(() => setNotice(null), 6000);
  };

  // ==================== USERS TAB STATE ====================
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'inactive'>('all');
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [editUserForm, setEditUserForm] = useState({
    displayName: '',
    role: 'consulta',
    jobTitle: '',
    department: '',
    active: true,
    accountStatus: 'active' as NonNullable<UserProfile['accountStatus']>,
    blockedReason: '',
    reason: '',
    allowedCompanyIds: [] as string[],
    allowedBranchIds: [] as string[],
    authorizedPanels: ['erp'] as PortalPanelId[],
    linkedClientId: '',
    linkedDriverId: '',
  });

  // Per-user Company x Branch x Module 7-Action Scoped Permissions Grid modal
  const [gridUser, setGridUser] = useState<UserProfile | null>(null);
  const [gridDraft, setGridDraft] = useState<ScopedPermissionsMap>({});
  const [gridCompanyId, setGridCompanyId] = useState<string>('all');
  const [gridBranchId, setGridBranchId] = useState<string>('all');
  const [savingGrid, setSavingGrid] = useState(false);

  // Privileged Admin Firebase UID Binding modal
  const [bindUidModal, setBindUidModal] = useState(false);
  const [bindingUid, setBindingUid] = useState(false);
  const [bindUidForm, setBindUidForm] = useState({
    confirmedFirebaseUid: '',
    email: '',
    displayName: '',
    role: 'admin' as 'admin' | 'superadmin',
    adminLinkSecret: '',
  });

  // Create new managed user modal
  const [newUserModal, setNewUserModal] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    displayName: '',
    email: '',
    jobTitle: '',
    department: '',
    role: 'commercial',
    active: true,
    sendInvite: true,
    allowedCompanyIds: [] as string[],
    allowedBranchIds: [] as string[],
    authorizedPanels: ['erp'] as PortalPanelId[],
    linkedClientId: '',
    linkedDriverId: '',
  });
  const [newUserRgpd, setNewUserRgpd] = useState<RgpdConsentState>({ ...EMPTY_RGPD_CONSENT });
  const [editUserRgpd, setEditUserRgpd] = useState<RgpdConsentState>({ ...EMPTY_RGPD_CONSENT });

  const currentCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) || companies[0] || null,
    [companies, activeCompanyId]
  );

  const clientOptions = useMemo(
    () => clients.filter((c) => c.type !== 'driver'),
    [clients]
  );
  const driverOptions = useMemo(
    () => clients.filter((c) => c.type === 'driver' || c.type === 'both' || Boolean(c.tvdeProfile)),
    [clients]
  );
  const clientNameById = useMemo(
    () => new Map(clients.map((c) => [c.id, c.name])),
    [clients]
  );

  const openEditUser = (u: UserProfile) => {
    setErrorMsg(null);
    setEditingUser(u);
    setEditUserRgpd({ ...EMPTY_RGPD_CONSENT });
    const defaultPanels =
      u.authorizedPanels && u.authorizedPanels.length > 0
        ? u.authorizedPanels
        : u.role === 'client'
          ? (['client'] as PortalPanelId[])
          : u.role === 'driver'
            ? (['driver'] as PortalPanelId[])
            : (['erp'] as PortalPanelId[]);
    setEditUserForm({
      displayName: u.displayName || '',
      role: u.role || 'consulta',
      jobTitle: u.jobTitle || '',
      department: u.department || '',
      active: u.accountStatus === 'pending_approval' ? true : u.active,
      accountStatus:
        u.accountStatus === 'pending_approval'
          ? 'active'
          : u.accountStatus || (u.active ? 'active' : 'deactivated'),
      blockedReason: u.blockedReason || '',
      reason: u.accountStatus === 'pending_approval' ? 'Aprovação de registo público' : '',
      allowedCompanyIds: u.allowedCompanyIds || [],
      allowedBranchIds: u.allowedBranchIds || [],
      authorizedPanels: defaultPanels,
      linkedClientId: u.linkedClientId || '',
      linkedDriverId: u.linkedDriverId || '',
    });
  };

  const openPermissionGrid = (u: UserProfile) => {
    setErrorMsg(null);
    setGridUser(u);
    setGridDraft(JSON.parse(JSON.stringify(u.scopedPermissions || {})) as ScopedPermissionsMap);
    const initialCompany =
      u.allowedCompanyIds && u.allowedCompanyIds.length > 0
        ? u.allowedCompanyIds[0]
        : activeCompanyId || companies[0]?.id || 'all';
    setGridCompanyId(initialCompany);
    setGridBranchId('all');
  };

  const toggleGridAction = (moduleId: ModuleId, actionKey: PermissionKey) => {
    if (!gridUser) return;
    setGridDraft((prev) => {
      const next: ScopedPermissionsMap = JSON.parse(JSON.stringify(prev || {}));
      if (!next[gridCompanyId]) next[gridCompanyId] = {};
      if (!next[gridCompanyId][gridBranchId]) next[gridCompanyId][gridBranchId] = {};

      const roleDef = resolveRole(gridUser.role, customRoles);
      const currentExplicit = next[gridCompanyId][gridBranchId][moduleId];
      const baseList: PermissionKey[] = Array.isArray(currentExplicit)
        ? [...currentExplicit]
        : [...(roleDef.permissions?.[moduleId] || [])];

      const hasIt = baseList.includes(actionKey);
      next[gridCompanyId][gridBranchId][moduleId] = hasIt
        ? baseList.filter((k) => k !== actionKey)
        : Array.from(new Set([...baseList, actionKey]));
      return next;
    });
  };

  const resetGridScopeToRoleDefaults = () => {
    setGridDraft((prev) => {
      const next: ScopedPermissionsMap = JSON.parse(JSON.stringify(prev || {}));
      if (next[gridCompanyId]?.[gridBranchId]) {
        delete next[gridCompanyId][gridBranchId];
        if (Object.keys(next[gridCompanyId]).length === 0) {
          delete next[gridCompanyId];
        }
      }
      return next;
    });
  };

  const handleSavePermissionGrid = async () => {
    if (!gridUser) return;
    setSavingGrid(true);
    setErrorMsg(null);
    try {
      const res = await updateUserAccess(
        gridUser.uid || gridUser.id,
        {
          role: gridUser.role,
          active: gridUser.active,
          accountStatus: gridUser.accountStatus,
          jobTitle: gridUser.jobTitle,
          department: gridUser.department,
          allowedCompanyIds: gridUser.allowedCompanyIds || [],
          allowedBranchIds: gridUser.allowedBranchIds || [],
          authorizedPanels: gridUser.authorizedPanels,
          linkedClientId: gridUser.linkedClientId,
          linkedDriverId: gridUser.linkedDriverId,
          scopedPermissions: gridDraft,
          reason: `Atualização da grelha de permissões (${gridCompanyId} / ${gridBranchId})`,
        },
        gridUser.email
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível guardar a grelha de permissões.');
        return;
      }
      setGridUser(null);
      showNotice(`Grelha de permissões por empresa/filial/módulo de ${gridUser.displayName} guardada na base de dados.`);
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao guardar grelha de permissões.'));
    } finally {
      setSavingGrid(false);
    }
  };

  const handleBindAdminUid = async (e: React.FormEvent) => {
    e.preventDefault();
    setBindingUid(true);
    setErrorMsg(null);
    try {
      const res = await bindAdminFirebaseUid({
        confirmedFirebaseUid: bindUidForm.confirmedFirebaseUid.trim(),
        email: bindUidForm.email.trim(),
        displayName: bindUidForm.displayName.trim(),
        role: bindUidForm.role,
        adminLinkSecret: bindUidForm.adminLinkSecret.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível vincular o UID administrativo.');
        return;
      }
      setBindUidModal(false);
      setBindUidForm({
        confirmedFirebaseUid: '',
        email: '',
        displayName: '',
        role: 'admin',
        adminLinkSecret: '',
      });
      showNotice('UID Firebase administrativo vinculado com sucesso em admins/{uid} e users/{uid}.');
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao vincular UID administrativo.'));
    } finally {
      setBindingUid(false);
    }
  };

  const handleCreateManagedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateUsers) return;
    setCreatingUser(true);
    setErrorMsg(null);
    try {
      const res = await createManagedUser({
        displayName: newUserForm.displayName.trim(),
        email: newUserForm.email.trim(),
        role: newUserForm.role,
        jobTitle: newUserForm.jobTitle.trim() || undefined,
        department: newUserForm.department.trim() || undefined,
        allowedCompanyIds: newUserForm.allowedCompanyIds,
        allowedBranchIds: newUserForm.allowedBranchIds,
        authorizedPanels: newUserForm.authorizedPanels,
        linkedClientId: newUserForm.linkedClientId || undefined,
        linkedDriverId: newUserForm.linkedDriverId || undefined,
        active: newUserForm.active,
        sendInvite: newUserForm.sendInvite,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível criar o utilizador.');
        return;
      }
      const rgpdDone = isRgpdConsentComplete(newUserRgpd);
      const { legalName, nif } = resolveLegalCompanyIdentity(currentCompany);
      setNewUserModal(false);
      setNewUserRgpd({ ...EMPTY_RGPD_CONSENT });
      setNewUserForm({
        displayName: '',
        email: '',
        jobTitle: '',
        department: '',
        role: 'commercial',
        active: true,
        sendInvite: true,
        allowedCompanyIds: [],
        allowedBranchIds: [],
        authorizedPanels: ['erp'],
        linkedClientId: '',
        linkedDriverId: '',
      });
      showNotice(
        (res.inviteSent
          ? 'Utilizador cadastrado e convite para definir palavra-passe enviado por e-mail.'
          : 'Utilizador cadastrado com sucesso na base de dados.') +
          (rgpdDone ? ` Declarações RGPD/Portagens (3/3) aceites para ${legalName} (NIF ${nif}).` : '')
      );
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao criar utilizador.'));
    } finally {
      setCreatingUser(false);
    }
  };

  const handleSaveUserAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUser(true);
    setErrorMsg(null);
    try {
      const rgpdCount =
        Number(editUserRgpd.privacyPolicyAccepted) +
        Number(editUserRgpd.dataAccuracyAccepted) +
        Number(editUserRgpd.tollsJointProcessingAccepted);
      const { legalName: empName, nif: empNif } = resolveLegalCompanyIdentity(currentCompany);
      const rgpdSuffix =
        rgpdCount > 0 ? ` [RGPD/Portagens ${rgpdCount}/3 aceite · ${empName} NIF ${empNif}]` : '';
      const combinedReason = `${editUserForm.reason.trim()}${rgpdSuffix}`.trim() || undefined;
      const res = await updateUserAccess(
        editingUser.uid || editingUser.id,
        {
          displayName: editUserForm.displayName.trim() || editingUser.displayName,
          role: editUserForm.role,
          jobTitle: editUserForm.jobTitle.trim() || undefined,
          department: editUserForm.department.trim() || undefined,
          active: editUserForm.active,
          archived: false,
          accountStatus: editUserForm.active
            ? editUserForm.accountStatus === 'invited'
              ? 'invited'
              : 'active'
            : editUserForm.accountStatus === 'blocked'
              ? 'blocked'
              : 'deactivated',
          blockedReason: editUserForm.active ? '' : editUserForm.blockedReason.trim(),
          allowedCompanyIds: editUserForm.allowedCompanyIds,
          allowedBranchIds: editUserForm.allowedBranchIds,
          authorizedPanels: editUserForm.authorizedPanels,
          linkedClientId: editUserForm.linkedClientId,
          linkedDriverId: editUserForm.linkedDriverId,
          reason: combinedReason,
        },
        editingUser.email
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Alteração de acessos rejeitada.');
        return;
      }
      const revokedText =
        !editUserForm.active && (res.revokedSessions || 0) > 0
          ? ` ${res.revokedSessions} sessão(ões) ativa(s) encerrada(s) imediatamente.`
          : !editUserForm.active
            ? ' Acesso bloqueado imediatamente (identidade preservada no histórico).'
            : '';
      setEditingUser(null);
      showNotice(
        `Acessos de ${editUserForm.displayName || editingUser.displayName} atualizados.${revokedText}`
      );
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao atualizar acessos do utilizador.'));
    } finally {
      setSavingUser(false);
    }
  };

  const handleQuickToggleUserStatus = async (u: UserProfile) => {
    if (!canManageUsers) return;
    setErrorMsg(null);
    try {
      const nextActive = !u.active;
      const res = await updateUserAccess(
        u.uid || u.id,
        {
          role: u.role,
          jobTitle: u.jobTitle,
          department: u.department,
          active: nextActive,
          archived: false,
          accountStatus: nextActive ? 'active' : 'deactivated',
          blockedReason: nextActive ? '' : 'Conta desativada pelo administrador',
          allowedCompanyIds: u.allowedCompanyIds || [],
          allowedBranchIds: u.allowedBranchIds || [],
          authorizedPanels: u.authorizedPanels,
          linkedClientId: u.linkedClientId,
          linkedDriverId: u.linkedDriverId,
          reason: nextActive
            ? 'Reativação manual da conta'
            : 'Desativação imediata da conta e encerramento de sessões ativas',
        },
        u.email
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível alterar o estado da conta.');
        return;
      }
      if (!nextActive) {
        showNotice(
          `Conta de ${u.displayName} desativada. ${res.revokedSessions || 0} sessão(ões) ativa(s) encerrada(s). A identidade permanece preservada na auditoria.`
        );
      } else {
        showNotice(`Conta de ${u.displayName} reativada com sucesso.`);
      }
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao alterar estado do utilizador.'));
    }
  };

  const handleArchiveOrDeleteUser = async (u: UserProfile) => {
    if (!canDeleteUsers) return;
    setErrorMsg(null);
    try {
      const res = await archiveOrDeleteUser(
        u.uid || u.id,
        'Ação solicitada pelo administrador no menu Utilizadores'
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível arquivar/excluir esta conta.');
        return;
      }
      if (res.mode === 'archived') {
        showNotice(
          `Conta de ${u.displayName} arquivada com acesso revogado (histórico e autoria das operações anteriores preservados).`
        );
      } else {
        showNotice(`Conta sem histórico de ${u.displayName} excluída permanentemente.`);
      }
    } catch (err) {
      setErrorMsg(formatSaveError(err, 'Erro ao arquivar/excluir utilizador.'));
    }
  };

  const handleSendReset = async (email: string) => {
    try {
      await sendPasswordReset(email);
      showNotice(`Convite / ligação de definição de palavra-passe enviado para ${email}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar o e-mail de definição de palavra-passe.'
      );
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'pending' && u.accountStatus !== 'pending_approval') return false;
      if (statusFilter === 'active' && !isUserAccountActive(u)) return false;
      if (statusFilter === 'inactive' && (isUserAccountActive(u) || u.accountStatus === 'pending_approval')) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q) ||
        (u.jobTitle || '').toLowerCase().includes(q) ||
        (u.department || '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, statusFilter]);

  // ==================== ROLES & RBAC MATRIX STATE ====================
  const [selectedRoleId, setSelectedRoleId] = useState<string>(
    allRoles.find((r) => r.id === 'admin')?.id || allRoles[0]?.id || 'superadmin'
  );
  const [roleDraft, setRoleDraft] = useState<RoleDefinition | null>(null);
  const [permFilter, setPermFilter] = useState<PermFilterGroup>('all');
  const [roleSaveReason, setRoleSaveReason] = useState('');
  const [newRoleModal, setNewRoleModal] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [savingRole, setSavingRole] = useState(false);

  // Backend RBAC live verifier
  const [testModule, setTestModule] = useState<ModuleId>('finance');
  const [testPerm, setTestPerm] = useState<PermissionKey>('settle');
  const [testCompanyId, setTestCompanyId] = useState<string>(activeCompanyId || '');
  const [testBranchId, setTestBranchId] = useState<string>(
    activeBranchId && activeBranchId !== 'all' ? activeBranchId : ''
  );
  const [backendResult, setBackendResult] = useState<BackendAuthResult | null>(null);
  const [testingBackend, setTestingBackend] = useState(false);

  useEffect(() => {
    if (!testCompanyId && activeCompanyId) {
      setTestCompanyId(activeCompanyId);
    }
  }, [activeCompanyId, testCompanyId]);

  useEffect(() => {
    const found = allRoles.find((r) => r.id === selectedRoleId) || allRoles[0];
    if (found) {
      setRoleDraft(JSON.parse(JSON.stringify(found)) as RoleDefinition);
    }
  }, [selectedRoleId, allRoles]);

  const visiblePermissions = useMemo(() => {
    if (permFilter === 'all') return ALL_PERMISSIONS;
    return ALL_PERMISSIONS.filter((p) => p.group === permFilter);
  }, [permFilter]);

  const canActorGrantPermission = (moduleId: ModuleId, perm: PermissionKey): boolean => {
    if (isSuperAdmin) return true;
    return hasPermission(moduleId, perm);
  };

  const togglePerm = (moduleId: ModuleId, perm: PermissionKey) => {
    if (!roleDraft || !canManageRoles || roleDraft.id === 'superadmin') return;
    const current = roleDraft.permissions[moduleId] || [];
    const isCurrentlyChecked = current.includes(perm);
    if (!isCurrentlyChecked && !canActorGrantPermission(moduleId, perm)) {
      setErrorMsg(
        'Não pode conceder uma permissão que o seu próprio perfil não possui.'
      );
      return;
    }
    const next = isCurrentlyChecked
      ? current.filter((p) => p !== perm)
      : [...current, perm];
    setRoleDraft({
      ...roleDraft,
      permissions: { ...roleDraft.permissions, [moduleId]: next },
    });
  };

  const toggleAllModulePerms = (moduleId: ModuleId) => {
    if (!roleDraft || !canManageRoles || roleDraft.id === 'superadmin') return;
    const current = roleDraft.permissions[moduleId] || [];
    const allowedKeys = visiblePermissions
      .map((p) => p.key)
      .filter((k) => canActorGrantPermission(moduleId, k));
    const allVisibleChecked = allowedKeys.every((k) => current.includes(k));
    const next = allVisibleChecked
      ? current.filter((k) => !allowedKeys.includes(k))
      : Array.from(new Set([...current, ...allowedKeys]));
    setRoleDraft({
      ...roleDraft,
      permissions: { ...roleDraft.permissions, [moduleId]: next },
    });
  };

  const handleSaveRoleDraft = async () => {
    if (!roleDraft || !canManageRoles) return;
    setSavingRole(true);
    setErrorMsg(null);
    try {
      const res = await saveRole(
        {
          id: roleDraft.id,
          name: roleDraft.name,
          description: roleDraft.description,
          isSystem: roleDraft.isSystem,
          isGlobalSuperAdmin: roleDraft.isGlobalSuperAdmin,
          permissions: roleDraft.permissions,
        },
        roleSaveReason.trim() || undefined
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Alteração de perfil rejeitada.');
        return;
      }
      const added = res.addedPermissions?.length || 0;
      const removed = res.removedPermissions?.length || 0;
      setRoleSaveReason('');
      showNotice(
        `Perfil "${roleDraft.name}" guardado e auditado (+${added} adicionadas / -${removed} retiradas).`
      );
    } finally {
      setSavingRole(false);
    }
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || !canManageRoles) return;
    setErrorMsg(null);
    const id = `custom_${newRoleName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 28)}_${Date.now().toString(36).slice(-4)}`;
    const res = await saveRole(
      {
        id,
        name: newRoleName.trim(),
        description: newRoleDesc.trim() || 'Perfil personalizado criado no ERP.',
        isSystem: false,
        permissions: {
          dashboard: ['view', 'read_details'],
        },
      },
      'Criação de perfil personalizado'
    );
    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível criar o perfil personalizado.');
      return;
    }
    setSelectedRoleId(id);
    setNewRoleModal(false);
    setNewRoleName('');
    setNewRoleDesc('');
    showNotice('Perfil personalizado criado e registado na auditoria.');
  };

  const handleDeleteCustomRole = async (roleId: string) => {
    if (!canManageRoles) return;
    await deleteRole(roleId);
    setSelectedRoleId('admin');
    showNotice('Perfil personalizado removido.');
  };

  const handleTestBackendRbac = async () => {
    setTestingBackend(true);
    try {
      const customScope =
        (testCompanyId && testCompanyId !== activeCompanyId) ||
        (testBranchId && testBranchId !== (activeBranchId === 'all' ? '' : activeBranchId));
      if (!customScope) {
        const res = await verifyBackendPermission(testModule, testPerm);
        setBackendResult(res);
      } else {
        const token = await getIdToken();
        if (!token) {
          setBackendResult({ allowed: false, reason: 'Utilizador não autenticado.' });
          return;
        }
        const resp = await fetch('/api/rbac/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            roleId: userProfile?.role || 'consulta',
            customRoles,
            moduleId: testModule,
            permission: testPerm,
            companyId: testCompanyId || activeCompanyId,
            allowedCompanyIds: userProfile?.allowedCompanyIds || [],
            branchId: testBranchId || undefined,
            allowedBranchIds: userProfile?.allowedBranchIds || [],
            active: userProfile?.active ?? true,
          }),
        });
        const data = (await resp.json()) as BackendAuthResult;
        setBackendResult(data);
      }
    } finally {
      setTestingBackend(false);
    }
  };

  // ==================== 2FA TOTP STATE ====================
  const [mfaSetupData, setMfaSetupData] = useState<{
    secret: string;
    otpauthUrl: string;
    backupCodes: string[];
    qrDataUrl: string;
  } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  const handleInit2FA = async () => {
    setMfaBusy(true);
    setErrorMsg(null);
    try {
      const setup = await setup2FA();
      const qrDataUrl = await QRCode.toDataURL(setup.otpauthUrl, {
        width: 220,
        margin: 1,
        color: { dark: '#0B0B0D', light: '#FFFFFF' },
      });
      setMfaSetupData({ ...setup, qrDataUrl });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao configurar 2FA.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleConfirm2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaSetupData) return;
    setMfaBusy(true);
    setErrorMsg(null);
    try {
      const res = await confirmEnable2FA(
        mfaSetupData.secret,
        mfaCodeInput,
        mfaSetupData.backupCodes
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Código 2FA inválido.');
      } else {
        setMfaSetupData(null);
        setMfaCodeInput('');
        showNotice('Autenticação em dois fatores (2FA) ativada na sua conta.');
      }
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    setErrorMsg(null);
    try {
      const res = await disable2FA(mfaDisableCode);
      if (!res.ok) {
        setErrorMsg(res.error || 'Código inválido.');
      } else {
        setMfaDisableCode('');
        showNotice('Autenticação em dois fatores (2FA) desativada.');
      }
    } finally {
      setMfaBusy(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 text-sm bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 rounded-md focus:outline-none focus:border-[#C5A059]';

  const allBranches = useMemo(
    () =>
      companies.flatMap((c) =>
        c.branches.map((b) => ({
          ...b,
          companyId: c.id,
          companyName: c.tradeName,
        }))
      ),
    [companies]
  );

  const companyNameById = useMemo(
    () => new Map(companies.map((c) => [c.id, c.tradeName])),
    [companies]
  );
  const branchNameById = useMemo(
    () => new Map(allBranches.map((b) => [b.id, b.name])),
    [allBranches]
  );

  const pendingUsersCount = users.filter((u) => u.accountStatus === 'pending_approval').length;
  const activeUsersCount = users.filter((u) => isUserAccountActive(u)).length;
  const inactiveUsersCount = users.filter(
    (u) => !isUserAccountActive(u) && u.accountStatus !== 'pending_approval'
  ).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-md bg-neutral-900 dark:bg-neutral-800 border border-[#C5A059]/40 flex items-center justify-center shrink-0">
              {mode === 'roles' ? (
                <ShieldCheck className="w-5 h-5 text-[#C5A059]" />
              ) : (
                <Users className="w-5 h-5 text-[#C5A059]" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                {mode === 'roles'
                  ? 'Perfis e Permissões (Matriz RBAC)'
                  : 'Utilizadores, Acessos, 2FA & Sessões'}
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                {mode === 'roles'
                  ? 'Perfis iniciais (Administrador, Gerente, Financeiro, Contabilista, Comercial, Gestor de Frota, Oficina e Consulta) + perfis personalizados com validação no servidor e bloqueio de elevação de privilégios.'
                  : 'Contas individuais por colaborador, convites para definição de palavra-passe, restrição por empresa/filial e encerramento imediato de sessões ao desativar uma conta.'}
              </p>
            </div>
          </div>
          <div className="text-xs text-neutral-500 flex items-center gap-3">
            <span>
              Perfil ativo:{' '}
              <strong className="text-[#C5A059]">
                {allRoles.find((r) => r.id === userProfile?.role)?.name || userProfile?.role}
              </strong>
            </span>
            {isSuperAdmin && (
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Gestão Global Superadmin
              </span>
            )}
          </div>
        </div>

        {notice && (
          <div className="mt-3 px-3 py-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 px-3 py-2 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}
      </div>

      {/* ==================== MODE: USERS ==================== */}
      {mode === 'users' && (
        <>
          <div className="flex items-center gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800 pb-1">
            {(
              [
                { id: 'users', label: `Utilizadores (${users.length})`, icon: Users },
                { id: 'mfa', label: 'Segurança & 2FA', icon: KeyRound },
                {
                  id: 'sessions',
                  label: `Sessões Ativas (${sessions.filter((s) => !s.revoked).length})`,
                  icon: MonitorSmartphone,
                },
                { id: 'access', label: `Histórico de Acessos (${accessLogs.length})`, icon: History },
              ] as { id: UsersTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-md border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'border-[#C5A059] text-[#C5A059]'
                      : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* TAB: USERS LIST */}
          {tab === 'users' && (
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
                  <div className="relative max-w-sm w-full">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Pesquisar por nome, e-mail, função ou perfil..."
                      className={`${inputCls} pl-9`}
                    />
                  </div>
                  <div className="inline-flex flex-wrap rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden text-xs">
                    {(
                      [
                        { id: 'all', label: `Todos (${users.length})` },
                        { id: 'pending', label: `Pendentes (${pendingUsersCount})` },
                        { id: 'active', label: `Ativos (${activeUsersCount})` },
                        { id: 'inactive', label: `Inativos/Arq. (${inactiveUsersCount})` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStatusFilter(opt.id)}
                        className={`px-3 py-1.5 cursor-pointer transition-colors ${
                          statusFilter === opt.id
                            ? 'bg-[#C5A059] text-black font-semibold'
                            : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {(isSuperAdmin || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setBindUidModal(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#C5A059]/50 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C5A059]/10 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Vincular UID Admin
                    </button>
                  )}
                  {canCreateUsers && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setNewUserModal(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Novo Utilizador
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs text-neutral-500">
                      <th className="py-2 pr-3 font-medium">Utilizador & Vínculos</th>
                      <th className="py-2 pr-3 font-medium">Perfil & Painéis</th>
                      <th className="py-2 pr-3 font-medium">Empresa / Filial</th>
                      <th className="py-2 pr-3 font-medium">2FA</th>
                      <th className="py-2 pr-3 font-medium">Último Acesso</th>
                      <th className="py-2 pr-3 font-medium">Estado</th>
                      <th className="py-2 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {filteredUsers.map((u) => {
                      const roleObj = allRoles.find((r) => r.id === u.role);
                      const isSelf = u.uid === user?.uid || u.id === user?.uid;
                      const isPending = u.accountStatus === 'pending_approval';
                      const isAccountActiveNow = isUserAccountActive(u);
                      const panels = resolveUserEffectivePanels(u, u.role === 'superadmin');
                      const lastAdminCheck = canModifyOrDeactivateAdmin({
                        users,
                        targetUid: u.uid || u.id,
                        nextActive: false,
                      });
                      const isProtectedLastAdmin = !lastAdminCheck.allowed;
                      const companyLabels = (u.allowedCompanyIds || [])
                        .map((cid) => companyNameById.get(cid) || cid)
                        .slice(0, 2);
                      const branchLabels = (u.allowedBranchIds || [])
                        .map((bid) => branchNameById.get(bid) || bid)
                        .slice(0, 2);
                      const statusLabel = isPending
                        ? 'Pendente Aprovação'
                        : u.archived || u.accountStatus === 'archived'
                          ? 'Arquivado'
                          : !u.active
                            ? u.accountStatus === 'blocked'
                              ? 'Bloqueado'
                              : 'Desativado'
                            : u.accountStatus === 'invited'
                              ? 'Convidado'
                              : 'Ativo';
                      return (
                        <tr key={u.id} className={!isAccountActiveNow && !isPending ? 'opacity-70' : ''}>
                          <td className="py-3 pr-3">
                            <p className="font-medium text-neutral-900 dark:text-white">
                              {u.displayName}
                              {isSelf && (
                                <span className="ml-1.5 text-[11px] text-[#C5A059]">(Você)</span>
                              )}
                            </p>
                            <p className="text-xs text-neutral-500">{u.email}</p>
                            {(u.jobTitle || u.department) && (
                              <p className="text-[11px] text-neutral-500 mt-0.5">
                                {[u.jobTitle, u.department].filter(Boolean).join(' · ')}
                              </p>
                            )}
                            {(u.linkedClientId || u.linkedDriverId) && (
                              <p className="text-[11px] text-[#9A7732] dark:text-[#D4AF37] mt-0.5">
                                {u.linkedClientId
                                  ? `Cliente: ${clientNameById.get(u.linkedClientId) || u.linkedClientId}`
                                  : ''}
                                {u.linkedClientId && u.linkedDriverId ? ' · ' : ''}
                                {u.linkedDriverId
                                  ? `Motorista: ${clientNameById.get(u.linkedDriverId) || u.linkedDriverId}`
                                  : ''}
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            <span className="text-xs font-semibold text-[#C5A059]">
                              {roleObj?.name || u.role}
                            </span>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {(panels.length > 0 ? panels : (u.authorizedPanels || [])).map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-0.5 rounded text-[10px] border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                                >
                                  {p === 'erp' ? 'ERP' : p === 'client' ? 'Cliente' : 'Motorista'}
                                </span>
                              ))}
                              {u.scopedPermissions && Object.keys(u.scopedPermissions).length > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#C5A059]/15 text-[#9A7732] dark:text-[#D4AF37]">
                                  Grelha Custom
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 pr-3 text-xs text-neutral-600 dark:text-neutral-400">
                            {u.role === 'superadmin' ? (
                              <span>Global (Todas as Empresas)</span>
                            ) : (
                              <div className="space-y-0.5">
                                <p>
                                  {companyLabels.length > 0
                                    ? `${companyLabels.join(', ')}${
                                        (u.allowedCompanyIds?.length || 0) > 2 ? '…' : ''
                                      }`
                                    : 'Todas as empresas'}
                                </p>
                                {branchLabels.length > 0 && (
                                  <p className="text-[11px] text-neutral-500">
                                    Filiais: {branchLabels.join(', ')}
                                    {(u.allowedBranchIds?.length || 0) > 2 ? '…' : ''}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-xs">
                            <span
                              className={
                                u.twoFactorEnabled
                                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                  : 'text-neutral-500'
                              }
                            >
                              {u.twoFactorEnabled ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-xs tabular-nums text-neutral-500">
                            {formatTimestamp(u.lastLoginAt)}
                          </td>
                          <td className="py-3 pr-3 text-xs">
                            {isPending ? (
                              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                                <Clock className="w-3 h-3" />
                                {statusLabel}
                              </span>
                            ) : isAccountActiveNow ? (
                              <span
                                className={
                                  u.accountStatus === 'invited'
                                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                                    : 'text-emerald-600 dark:text-emerald-400 font-medium'
                                }
                              >
                                {statusLabel}
                              </span>
                            ) : (
                              <div>
                                <span className="text-red-600 dark:text-red-400 font-medium">
                                  {statusLabel}
                                </span>
                                {u.blockedReason && (
                                  <p className="text-[10px] text-neutral-500 max-w-[140px] truncate">
                                    {u.blockedReason}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                              {canManageUsers && (
                                <button
                                  type="button"
                                  onClick={() => openEditUser(u)}
                                  className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                                    isPending
                                      ? 'border-[#C5A059] bg-[#C5A059] text-black font-semibold'
                                      : 'border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059]'
                                  }`}
                                >
                                  {isPending ? 'Aprovar / Atribuir' : 'Editar'}
                                </button>
                              )}
                              {canManageUsers && u.role !== 'superadmin' && (
                                <button
                                  type="button"
                                  onClick={() => openPermissionGrid(u)}
                                  title="Grelha de permissões por empresa, filial e módulo"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-[#C5A059]/40 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C5A059]/10 cursor-pointer"
                                >
                                  <Grid className="w-3 h-3" />
                                  Permissões
                                </button>
                              )}
                              {canManageUsers && !isSelf && (
                                <button
                                  type="button"
                                  disabled={u.active && isProtectedLastAdmin}
                                  onClick={() => handleQuickToggleUserStatus(u)}
                                  title={
                                    u.active && isProtectedLastAdmin
                                      ? 'Protegido: último administrador ativo do sistema'
                                      : u.active
                                        ? 'Desativar conta e encerrar todas as sessões ativas imediatamente'
                                        : 'Reativar conta do utilizador'
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs rounded border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                    u.active
                                      ? 'border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                                      : 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                                  }`}
                                >
                                  {u.active ? (
                                    <>
                                      <UserX className="w-3 h-3" />
                                      Desativar
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="w-3 h-3" />
                                      Reativar
                                    </>
                                  )}
                                </button>
                              )}
                              {canDeleteUsers && !isSelf && (
                                <button
                                  type="button"
                                  disabled={isProtectedLastAdmin}
                                  onClick={() => handleArchiveOrDeleteUser(u)}
                                  title={
                                    isProtectedLastAdmin
                                      ? 'Protegido: último administrador ativo do sistema'
                                      : 'Arquivar (se tiver histórico) ou excluir conta sem histórico'
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-red-500/50 hover:text-red-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Archive className="w-3 h-3" />
                                  Arq./Excluir
                                </button>
                              )}
                              {canManageUsers && u.email && (
                                <button
                                  type="button"
                                  onClick={() => handleSendReset(u.email)}
                                  title="Enviar convite ou e-mail para definir palavra-passe"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                                >
                                  <Mail className="w-3 h-3" />
                                  Convite
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-xs text-neutral-500">
                          Nenhum utilizador encontrado para os filtros selecionados.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: SECURITY & 2FA */}
          {tab === 'mfa' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#C5A059]" />
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                      Autenticação em Dois Fatores (2FA TOTP)
                    </h3>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      mfaConfig?.enabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-neutral-500'
                    }`}
                  >
                    {mfaConfig?.enabled ? 'ATIVO' : 'INATIVO'}
                  </span>
                </div>

                <p className="text-xs text-neutral-500">
                  Proteja o acesso à sua conta ({user?.email}) com códigos temporários de 6 dígitos (Google Authenticator, Microsoft Authenticator ou Authy) validados no servidor.
                </p>

                {!mfaConfig?.enabled ? (
                  !mfaSetupData ? (
                    <button
                      type="button"
                      onClick={handleInit2FA}
                      disabled={mfaBusy}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {mfaBusy ? 'A gerar chave segura...' : 'Ativar Autenticação em Dois Fatores'}
                    </button>
                  ) : (
                    <form onSubmit={handleConfirm2FA} className="space-y-4">
                      <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0D0D0F]">
                        <img
                          src={mfaSetupData.qrDataUrl}
                          alt="Código QR 2FA"
                          className="w-44 h-44 rounded bg-white p-2 border border-neutral-200"
                        />
                        <div className="space-y-2 text-xs">
                          <p className="font-semibold text-neutral-900 dark:text-white">
                            1. Leia o QR Code na sua app autenticadora
                          </p>
                          <p className="text-neutral-500">Ou introduza manualmente a chave secreta:</p>
                          <code className="block px-2.5 py-1.5 rounded bg-neutral-900 text-[#C5A059] font-mono text-xs break-all">
                            {mfaSetupData.secret}
                          </code>
                        </div>
                      </div>

                      <div className="p-3 rounded-md border border-amber-500/30 bg-amber-500/5 space-y-2">
                        <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                          2. Guarde os seus 6 códigos de recuperação (uso único)
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {mfaSetupData.backupCodes.map((c) => (
                            <code
                              key={c}
                              className="text-center py-1 rounded bg-white dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 font-mono text-xs"
                            >
                              {c}
                            </code>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs text-neutral-500 mb-1">
                          3. Introduza o código de 6 dígitos da app para confirmar
                        </label>
                        <div className="flex gap-2">
                          <input
                            required
                            maxLength={6}
                            value={mfaCodeInput}
                            onChange={(e) => setMfaCodeInput(e.target.value.replace(/\D/g, ''))}
                            placeholder="000000"
                            className={`${inputCls} font-mono tracking-widest text-center max-w-[180px]`}
                          />
                          <button
                            type="submit"
                            disabled={mfaBusy || mfaCodeInput.length !== 6}
                            className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
                          >
                            Confirmar & Ativar
                          </button>
                          <button
                            type="button"
                            onClick={() => setMfaSetupData(null)}
                            className="px-3 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    </form>
                  )
                ) : (
                  <form onSubmit={handleDisable2FA} className="space-y-3 pt-2">
                    <div className="p-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
                      A sua conta está protegida por 2FA TOTP. Códigos de recuperação disponíveis:{' '}
                      <strong>{mfaConfig.backupCodes?.length || 0}</strong>.
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-500 mb-1">
                        Para desativar o 2FA, confirme com um código atual da app ou de recuperação:
                      </label>
                      <div className="flex gap-2">
                        <input
                          required
                          value={mfaDisableCode}
                          onChange={(e) => setMfaDisableCode(e.target.value)}
                          placeholder="Código 6 dígitos ou XXXX-XXXX"
                          className={`${inputCls} max-w-[220px] font-mono`}
                        />
                        <button
                          type="submit"
                          disabled={mfaBusy}
                          className="px-4 py-2 text-xs font-semibold rounded-md border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          Desativar 2FA
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#C5A059]" />
                  Recuperação de Acesso & Palavra-Passe
                </h3>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  Caso pretenda redefinir a palavra-passe da sua conta ({user?.email || '—'}), pode solicitar imediatamente uma ligação segura enviada para o seu endereço de e-mail registado.
                </p>
                {user?.email && (
                  <button
                    type="button"
                    onClick={() => handleSendReset(user.email!)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                  >
                    Enviar E-mail de Recuperação de Palavra-Passe
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB: ACTIVE SESSIONS */}
          {tab === 'sessions' && (
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                  Controlo de Sessões
                </h3>
                <p className="text-xs text-neutral-500">
                  Monitorize dispositivos ligados e revogue sessões remotamente em tempo real. Ao desativar um utilizador, todas as sessões ativas são encerradas automaticamente.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs text-neutral-500">
                      <th className="py-2 pr-3 font-medium">Utilizador</th>
                      <th className="py-2 pr-3 font-medium">Dispositivo</th>
                      <th className="py-2 pr-3 font-medium">Início</th>
                      <th className="py-2 pr-3 font-medium">Última Atividade</th>
                      <th className="py-2 pr-3 font-medium">Estado</th>
                      <th className="py-2 text-right font-medium">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {sessions.map((s) => {
                      const isMine = s.id === currentSessionId;
                      return (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-3">
                            <p className="font-medium text-neutral-900 dark:text-white">
                              {s.userName}{' '}
                              {isMine && <span className="text-[#C5A059] text-xs">(Atual)</span>}
                            </p>
                            <p className="text-xs text-neutral-500">{s.userEmail}</p>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-neutral-600 dark:text-neutral-400">
                            {s.deviceLabel}
                          </td>
                          <td className="py-2.5 pr-3 text-xs tabular-nums text-neutral-500">
                            {formatTimestamp(s.startedAt)}
                          </td>
                          <td className="py-2.5 pr-3 text-xs tabular-nums text-neutral-500">
                            {formatTimestamp(s.lastSeenAt)}
                          </td>
                          <td className="py-2.5 pr-3 text-xs">
                            {s.revoked ? (
                              <span className="text-neutral-500">Terminada</span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Ativa
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-right">
                            {!s.revoked && (canManageUsers || s.uid === user?.uid) && (
                              <button
                                type="button"
                                onClick={() => revokeSession(s.id)}
                                className="px-2.5 py-1 text-xs rounded border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                              >
                                Terminar Sessão
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {sessions.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-neutral-500">
                          Sem sessões registadas.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB: ACCESS HISTORY */}
          {tab === 'access' && (
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Histórico de Acessos & Eventos de Segurança
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs text-neutral-500">
                      <th className="py-2 pr-3 font-medium">Data / Hora</th>
                      <th className="py-2 pr-3 font-medium">Utilizador</th>
                      <th className="py-2 pr-3 font-medium">Evento</th>
                      <th className="py-2 pr-3 font-medium">Dispositivo</th>
                      <th className="py-2 font-medium">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {accessLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-3 text-xs tabular-nums text-neutral-500 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="text-xs font-medium text-neutral-900 dark:text-white">
                            {log.userName}
                          </p>
                          <p className="text-[11px] text-neutral-500">{log.userEmail}</p>
                        </td>
                        <td className="py-2.5 pr-3 text-xs font-medium text-[#C5A059]">
                          {ACCESS_EVENT_LABELS[log.eventType] || log.eventType}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-neutral-500">{log.deviceLabel}</td>
                        <td className="py-2.5 text-xs text-neutral-600 dark:text-neutral-400">
                          {log.details || '—'}
                        </td>
                      </tr>
                    ))}
                    {accessLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-xs text-neutral-500">
                          Sem registos de acesso ainda.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== MODE: ROLES & PERMISSIONS ==================== */}
      {mode === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Role List */}
          <div className="lg:col-span-3 bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Perfis ({allRoles.length})
              </h3>
              {canManageRoles && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setNewRoleModal(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Novo
                </button>
              )}
            </div>
            <div className="space-y-1 max-h-[600px] overflow-y-auto pr-1">
              {allRoles.map((r) => {
                const active = r.id === selectedRoleId;
                const assignedCount = users.filter((u) => u.role === r.id).length;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setSelectedRoleId(r.id);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                      active
                        ? 'border-[#C5A059] bg-[#C5A059]/10 text-neutral-900 dark:text-white font-semibold'
                        : 'border-transparent hover:bg-neutral-100 dark:hover:bg-neutral-900 text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{r.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {assignedCount > 0 && (
                          <span className="text-[10px] text-neutral-400 tabular-nums">
                            {assignedCount}
                          </span>
                        )}
                        {!r.isSystem && (
                          <span className="text-[10px] text-[#C5A059] uppercase">Custom</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Role Permission Matrix */}
          <div className="lg:col-span-9 space-y-5">
            {roleDraft && (
              <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                      {roleDraft.name}
                    </h3>
                    <p className="text-xs text-neutral-500 mt-0.5">{roleDraft.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {canManageRoles &&
                      !roleDraft.isSystem &&
                      customRoles.some((c) => c.id === roleDraft.id) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomRole(roleDraft.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs text-red-500 border border-red-500/30 rounded-md hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remover
                        </button>
                      )}
                  </div>
                </div>

                {roleDraft.id === 'superadmin' && (
                  <p className="text-xs text-[#C5A059] bg-[#C5A059]/10 border border-[#C5A059]/30 rounded-md px-3 py-2">
                    O perfil Superadministrador possui acesso global permanente a todos os módulos, empresas e ações do sistema.
                  </p>
                )}

                {/* Filter group + Save bar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                  <div className="inline-flex rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden text-xs">
                    {(
                      [
                        { id: 'all', label: `Todas (${ALL_PERMISSIONS.length})` },
                        {
                          id: 'core',
                          label: `Ações Base (${ALL_PERMISSIONS.filter((p) => p.group === 'core').length})`,
                        },
                        {
                          id: 'specific',
                          label: `Específicas (${ALL_PERMISSIONS.filter((p) => p.group === 'specific').length})`,
                        },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setPermFilter(g.id)}
                        className={`px-3 py-1.5 cursor-pointer transition-colors ${
                          permFilter === g.id
                            ? 'bg-[#C5A059] text-black font-semibold'
                            : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  {canManageRoles && roleDraft.id !== 'superadmin' && (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        value={roleSaveReason}
                        onChange={(e) => setRoleSaveReason(e.target.value)}
                        placeholder="Motivo da alteração (auditoria)..."
                        className="px-3 py-1.5 text-xs bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 rounded-md focus:outline-none focus:border-[#C5A059] min-w-[220px]"
                      />
                      <button
                        type="button"
                        onClick={handleSaveRoleDraft}
                        disabled={savingRole}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingRole ? 'A guardar...' : 'Guardar Matriz'}
                      </button>
                    </div>
                  )}
                </div>

                {!isSuperAdmin && canManageRoles && (
                  <p className="text-[11px] text-neutral-500 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-[#C5A059] shrink-0" />
                    Regra anti-elevação ativa: só pode conceder permissões que o seu próprio perfil já possui.
                  </p>
                )}

                <div className="overflow-x-auto border border-neutral-200 dark:border-neutral-800 rounded-md">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-neutral-50 dark:bg-neutral-900/60 border-b border-neutral-200 dark:border-neutral-800">
                        <th className="py-2.5 px-3 text-left font-semibold text-neutral-700 dark:text-neutral-300 sticky left-0 bg-neutral-50 dark:bg-[#16161A] min-w-[175px] z-10">
                          Módulo
                        </th>
                        {visiblePermissions.map((p) => (
                          <th
                            key={p.key}
                            title={p.label}
                            className={`py-2 px-1.5 text-center font-medium min-w-[78px] ${
                              p.group === 'specific'
                                ? 'text-[#C5A059]'
                                : 'text-neutral-500'
                            }`}
                          >
                            <span className="block leading-tight">{p.shortLabel || p.label}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {ALL_MODULES.map((mod) => {
                        const modPerms = roleDraft.permissions[mod.id] || [];
                        return (
                          <tr
                            key={mod.id}
                            className="hover:bg-neutral-50 dark:hover:bg-neutral-900/30"
                          >
                            <td className="py-2 px-3 font-medium text-neutral-900 dark:text-white sticky left-0 bg-white dark:bg-[#111114] border-r border-neutral-200 dark:border-neutral-800 z-10">
                              <button
                                type="button"
                                disabled={!canManageRoles || roleDraft.id === 'superadmin'}
                                onClick={() => toggleAllModulePerms(mod.id)}
                                title="Alternar permissões visíveis deste módulo"
                                className="text-left hover:text-[#C5A059] cursor-pointer disabled:cursor-default"
                              >
                                {mod.label}
                              </button>
                            </td>
                            {visiblePermissions.map((perm) => {
                              const checked =
                                roleDraft.id === 'superadmin' || modPerms.includes(perm.key);
                              const escalationLocked =
                                !checked && !canActorGrantPermission(mod.id, perm.key);
                              return (
                                <td
                                  key={perm.key}
                                  className="py-2 px-1.5 text-center"
                                  title={
                                    escalationLocked
                                      ? 'Bloqueado: o seu perfil não possui esta permissão.'
                                      : perm.label
                                  }
                                >
                                  <input
                                    type="checkbox"
                                    disabled={
                                      !canManageRoles ||
                                      roleDraft.id === 'superadmin' ||
                                      escalationLocked
                                    }
                                    checked={checked}
                                    onChange={() => togglePerm(mod.id, perm.key)}
                                    className="accent-[#C5A059] w-3.5 h-3.5 cursor-pointer disabled:opacity-45"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Backend RBAC Live Enforcement Verification */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#C5A059]" />
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                  Validação de Permissões no Servidor (/api/rbac/authorize)
                </h3>
              </div>
              <p className="text-xs text-neutral-500">
                Valida o token da sessão ativa no servidor e testa a combinação de perfil, módulo, ação, empresa e filial autorizadas.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Módulo</label>
                  <select
                    value={testModule}
                    onChange={(e) => setTestModule(e.target.value as ModuleId)}
                    className={inputCls}
                  >
                    {ALL_MODULES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Permissão</label>
                  <select
                    value={testPerm}
                    onChange={(e) => setTestPerm(e.target.value as PermissionKey)}
                    className={inputCls}
                  >
                    {ALL_PERMISSIONS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Empresa</label>
                  <select
                    value={testCompanyId}
                    onChange={(e) => setTestCompanyId(e.target.value)}
                    className={inputCls}
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.tradeName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Filial</label>
                  <select
                    value={testBranchId}
                    onChange={(e) => setTestBranchId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Todas / Geral</option>
                    {allBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.companyName})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleTestBackendRbac}
                  disabled={testingBackend}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-neutral-900 dark:bg-neutral-800 text-white border border-[#C5A059]/50 hover:border-[#C5A059] cursor-pointer disabled:opacity-50"
                >
                  {testingBackend ? 'A validar...' : 'Validar no Servidor'}
                </button>
              </div>
              {backendResult && (
                <div
                  className={`p-3 rounded-md border text-xs ${
                    backendResult.allowed
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                  }`}
                >
                  <p className="font-semibold">
                    {backendResult.allowed ? 'AUTORIZADO PELO SERVIDOR' : 'NEGADO PELO SERVIDOR'}
                  </p>
                  <p className="mt-0.5">{backendResult.reason}</p>
                  {backendResult.verifiedEmail && (
                    <p className="mt-1 opacity-80">
                      Identidade verificada: {backendResult.verifiedEmail} · Perfil:{' '}
                      {backendResult.roleName || backendResult.verifiedRole}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== CREATE MANAGED USER MODAL ==================== */}
      <Modal
        open={newUserModal}
        onClose={() => setNewUserModal(false)}
        title="Novo Utilizador — Cadastro Individual"
      >
        <form onSubmit={handleCreateManagedUser} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Nome Completo *</label>
              <input
                required
                value={newUserForm.displayName}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, displayName: e.target.value })
                }
                placeholder="Ex: Ana Sofia Mendes"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">E-mail de Acesso *</label>
              <input
                required
                type="email"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                placeholder="ana.mendes@safrentacar.pt"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Função / Cargo</label>
              <input
                value={newUserForm.jobTitle}
                onChange={(e) => setNewUserForm({ ...newUserForm, jobTitle: e.target.value })}
                placeholder="Ex: Gestora Comercial"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Departamento</label>
              <input
                value={newUserForm.department}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, department: e.target.value })
                }
                placeholder="Ex: Balcão Braga"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Perfil de Permissões *</label>
              <select
                value={newUserForm.role}
                onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })}
                className={inputCls}
              >
                {allRoles
                  .filter((r) => isSuperAdmin || r.id !== 'superadmin')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Estado Inicial</label>
              <select
                value={newUserForm.active ? 'active' : 'inactive'}
                onChange={(e) =>
                  setNewUserForm({ ...newUserForm, active: e.target.value === 'active' })
                }
                className={inputCls}
              >
                <option value="active">Ativo (com acesso)</option>
                <option value="inactive">Inativo / Bloqueado</option>
              </select>
            </div>
          </div>

          {companies.length > 0 && newUserForm.role !== 'superadmin' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Empresas Autorizadas (vazio = todas)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {companies.map((c) => {
                  const checked = newUserForm.allowedCompanyIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 p-2 rounded border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? newUserForm.allowedCompanyIds.filter((id) => id !== c.id)
                            : [...newUserForm.allowedCompanyIds, c.id];
                          setNewUserForm({ ...newUserForm, allowedCompanyIds: next });
                        }}
                        className="accent-[#C5A059]"
                      />
                      <span>
                        {c.tradeName} ({c.country})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {allBranches.length > 0 && newUserForm.role !== 'superadmin' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Filiais Autorizadas (vazio = todas)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto">
                {allBranches.map((b) => {
                  const checked = newUserForm.allowedBranchIds.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className="flex items-center gap-2 p-2 rounded border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? newUserForm.allowedBranchIds.filter((id) => id !== b.id)
                            : [...newUserForm.allowedBranchIds, b.id];
                          setNewUserForm({ ...newUserForm, allowedBranchIds: next });
                        }}
                        className="accent-[#C5A059]"
                      />
                      <span className="truncate">
                        {b.name} — {b.companyName}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Authorized Panels & Client/Driver Links */}
          <div className="space-y-2 p-3 rounded-md border border-neutral-200 dark:border-neutral-800">
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              Painéis Autorizados (pode selecionar mais de um)
            </label>
            <div className="flex flex-wrap gap-3 text-xs">
              {(
                [
                  ['erp', 'Painel Interno ERP'],
                  ['client', 'Portal do Cliente'],
                  ['driver', 'Portal do Motorista'],
                ] as [PortalPanelId, string][]
              ).map(([pid, label]) => {
                const checked = newUserForm.authorizedPanels.includes(pid);
                return (
                  <label key={pid} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? newUserForm.authorizedPanels.filter((p) => p !== pid)
                          : [...newUserForm.authorizedPanels, pid];
                        setNewUserForm({
                          ...newUserForm,
                          authorizedPanels: next.length > 0 ? next : [pid],
                        });
                      }}
                      className="accent-[#C5A059]"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">
                  Vincular a Cliente já cadastrado
                </label>
                <select
                  value={newUserForm.linkedClientId}
                  onChange={(e) => setNewUserForm({ ...newUserForm, linkedClientId: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Sem vínculo de cliente</option>
                  {clientOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.email || c.nif || c.id.slice(-6)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">
                  Vincular a Motorista já cadastrado
                </label>
                <select
                  value={newUserForm.linkedDriverId}
                  onChange={(e) => setNewUserForm({ ...newUserForm, linkedDriverId: e.target.value })}
                  className={inputCls}
                >
                  <option value="">Sem vínculo de motorista</option>
                  {driverOptions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.email || d.nif || d.id.slice(-6)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 p-3 rounded-md border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0D0D0F] text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={newUserForm.sendInvite}
              onChange={(e) =>
                setNewUserForm({ ...newUserForm, sendInvite: e.target.checked })
              }
              className="accent-[#C5A059]"
            />
            <span>
              Enviar convite por e-mail para o utilizador definir a sua palavra-passe individual
            </span>
          </label>

          <RgpdConsentBlock
            value={newUserRgpd}
            onChange={setNewUserRgpd}
            company={currentCompany}
            subjectLabel="Funcionário / Colaborador"
            compact
          />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewUserModal(false)}
              className="px-4 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creatingUser}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
            >
              {creatingUser ? 'A cadastrar...' : 'Criar Utilizador'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== EDIT USER MODAL ==================== */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={`Gerir Utilizador — ${editingUser?.displayName || ''}`}
      >
        {editingUser && (
          <form onSubmit={handleSaveUserAccess} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Nome de Exibição</label>
                <input
                  value={editUserForm.displayName}
                  onChange={(e) => setEditUserForm({ ...editUserForm, displayName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Perfil de Permissões</label>
                <select
                  value={editUserForm.role}
                  onChange={(e) => setEditUserForm({ ...editUserForm, role: e.target.value })}
                  className={inputCls}
                >
                  {allRoles
                    .filter((r) => isSuperAdmin || r.id !== 'superadmin' || r.id === editingUser.role)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Função / Cargo</label>
                <input
                  value={editUserForm.jobTitle}
                  onChange={(e) =>
                    setEditUserForm({ ...editUserForm, jobTitle: e.target.value })
                  }
                  placeholder="Ex: Gestor de Frota"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Departamento</label>
                <input
                  value={editUserForm.department}
                  onChange={(e) =>
                    setEditUserForm({ ...editUserForm, department: e.target.value })
                  }
                  placeholder="Ex: Frota, Financeiro, Balcão"
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-neutral-500 mb-1">
                  Motivo da Alteração (Auditoria)
                </label>
                <input
                  value={editUserForm.reason}
                  onChange={(e) => setEditUserForm({ ...editUserForm, reason: e.target.value })}
                  placeholder="Ex: Aprovação de registo / Mudança de filial / Promoção"
                  className={inputCls}
                />
              </div>
            </div>

            {/* Authorized Panels & Client/Driver Links */}
            <div className="space-y-2 p-3 rounded-md border border-neutral-200 dark:border-neutral-800">
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Painéis Autorizados (contas com mais de um perfil permitem escolher o painel)
              </label>
              <div className="flex flex-wrap gap-3 text-xs">
                {(
                  [
                    ['erp', 'Painel Interno ERP'],
                    ['client', 'Portal do Cliente'],
                    ['driver', 'Portal do Motorista'],
                  ] as [PortalPanelId, string][]
                ).map(([pid, label]) => {
                  const checked = editUserForm.authorizedPanels.includes(pid);
                  return (
                    <label key={pid} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? editUserForm.authorizedPanels.filter((p) => p !== pid)
                            : [...editUserForm.authorizedPanels, pid];
                          setEditUserForm({
                            ...editUserForm,
                            authorizedPanels: next.length > 0 ? next : [pid],
                          });
                        }}
                        className="accent-[#C5A059]"
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">
                    Vincular a Cliente já cadastrado
                  </label>
                  <select
                    value={editUserForm.linkedClientId}
                    onChange={(e) => setEditUserForm({ ...editUserForm, linkedClientId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Sem vínculo de cliente</option>
                    {clientOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.email || c.nif || c.id.slice(-6)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">
                    Vincular a Motorista já cadastrado
                  </label>
                  <select
                    value={editUserForm.linkedDriverId}
                    onChange={(e) => setEditUserForm({ ...editUserForm, linkedDriverId: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Sem vínculo de motorista</option>
                    {driverOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.email || d.nif || d.id.slice(-6)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Block / Deactivate */}
            <div className="p-3 rounded-md border border-neutral-200 dark:border-neutral-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-900 dark:text-white flex items-center gap-1.5">
                  {editUserForm.active ? (
                    <Unlock className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
                  )}
                  Estado da Conta
                </span>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editUserForm.active}
                    onChange={(e) =>
                      setEditUserForm({
                        ...editUserForm,
                        active: e.target.checked,
                        accountStatus: e.target.checked ? 'active' : 'deactivated',
                      })
                    }
                    className="accent-[#C5A059]"
                  />
                  {editUserForm.active ? 'Conta Ativa' : 'Conta Desativada / Bloqueada'}
                </label>
              </div>
              {!editUserForm.active && (
                <>
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Ao guardar como desativada, todas as sessões ativas deste utilizador serão encerradas imediatamente, mantendo-se a sua identidade no histórico de auditoria.
                  </p>
                  <input
                    value={editUserForm.blockedReason}
                    onChange={(e) =>
                      setEditUserForm({ ...editUserForm, blockedReason: e.target.value })
                    }
                    placeholder="Motivo da desativação ou bloqueio"
                    className={inputCls}
                  />
                </>
              )}
            </div>

            {/* Company & Branch restrictions */}
            {editUserForm.role !== 'superadmin' && (
              <>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                    Restrição por Empresa (vazio = acesso a todas)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {companies.map((c) => {
                      const checked = editUserForm.allowedCompanyIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className="flex items-center gap-2 p-2 rounded border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked
                                ? editUserForm.allowedCompanyIds.filter((id) => id !== c.id)
                                : [...editUserForm.allowedCompanyIds, c.id];
                              setEditUserForm({ ...editUserForm, allowedCompanyIds: next });
                            }}
                            className="accent-[#C5A059]"
                          />
                          <span>
                            {c.tradeName} ({c.country})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {allBranches.length > 0 && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      Restrição por Filial (vazio = acesso a todas)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                      {allBranches.map((b) => {
                        const checked = editUserForm.allowedBranchIds.includes(b.id);
                        return (
                          <label
                            key={b.id}
                            className="flex items-center gap-2 p-2 rounded border border-neutral-200 dark:border-neutral-800 text-xs cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? editUserForm.allowedBranchIds.filter((id) => id !== b.id)
                                  : [...editUserForm.allowedBranchIds, b.id];
                                setEditUserForm({ ...editUserForm, allowedBranchIds: next });
                              }}
                              className="accent-[#C5A059]"
                            />
                            <span className="truncate">
                              {b.name} — {b.companyName}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            <RgpdConsentBlock
              value={editUserRgpd}
              onChange={setEditUserRgpd}
              company={currentCompany}
              subjectLabel="Funcionário / Colaborador"
              compact
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingUser}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
              >
                {savingUser ? 'A guardar...' : 'Guardar Acessos'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== PER-USER SCOPED PERMISSION GRID MODAL ==================== */}
      <Modal
        open={Boolean(gridUser)}
        onClose={() => setGridUser(null)}
        title={`Grelha de Permissões (Empresa × Filial × Módulo) — ${gridUser?.displayName || ''}`}
      >
        {gridUser && (
          <div className="space-y-4">
            <p className="text-xs text-neutral-500">
              Defina permissões granulares para <strong>{gridUser.email}</strong> (perfil base:{' '}
              <strong>{allRoles.find((r) => r.id === gridUser.role)?.name || gridUser.role}</strong>) por empresa, filial e módulo. As alterações são guardadas na base de dados e aplicadas no cliente e no servidor.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Empresa</label>
                <select
                  value={gridCompanyId}
                  onChange={(e) => {
                    setGridCompanyId(e.target.value);
                    setGridBranchId('all');
                  }}
                  className={inputCls}
                >
                  <option value="all">Todas as Empresas</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.tradeName} ({c.country})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-neutral-500 mb-1">Filial</label>
                <select
                  value={gridBranchId}
                  onChange={(e) => setGridBranchId(e.target.value)}
                  className={inputCls}
                >
                  <option value="all">Todas as Filiais</option>
                  {(gridCompanyId === 'all'
                    ? allBranches
                    : allBranches.filter((b) => b.companyId === gridCompanyId)
                  ).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code ? `[${b.code}] ` : ''}{b.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={resetGridScopeToRoleDefaults}
                className="px-3 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
              >
                Repor Padrão do Perfil
              </button>
            </div>

            <div className="overflow-x-auto max-h-[420px] border border-neutral-200 dark:border-neutral-800 rounded-md">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10 bg-neutral-50 dark:bg-[#16161A] border-b border-neutral-200 dark:border-neutral-800">
                  <tr>
                    <th className="py-2 px-3 text-left font-semibold min-w-[165px]">Módulo</th>
                    {GRID_PERMISSION_ACTIONS.map((act) => (
                      <th key={act.key} className="py-2 px-2 text-center font-medium">
                        {act.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {ALL_MODULES.map((mod) => {
                    const roleDef = resolveRole(gridUser.role, customRoles);
                    const explicitList = gridDraft[gridCompanyId]?.[gridBranchId]?.[mod.id];
                    const effectiveList: PermissionKey[] = Array.isArray(explicitList)
                      ? explicitList
                      : roleDef.permissions?.[mod.id] || [];
                    return (
                      <tr key={mod.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/30">
                        <td className="py-2 px-3 font-medium text-neutral-900 dark:text-white">
                          {mod.label}
                          {Array.isArray(explicitList) && (
                            <span className="ml-1.5 text-[10px] text-[#C5A059]">●</span>
                          )}
                        </td>
                        {GRID_PERMISSION_ACTIONS.map((act) => {
                          const checked = effectiveList.includes(act.key);
                          return (
                            <td key={act.key} className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleGridAction(mod.id, act.key)}
                                className="accent-[#C5A059] w-3.5 h-3.5 cursor-pointer"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGridUser(null)}
                className="px-4 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingGrid}
                onClick={handleSavePermissionGrid}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingGrid ? 'A guardar...' : 'Guardar Grelha na Base de Dados'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== PRIVILEGED ADMIN FIREBASE UID BINDING MODAL ==================== */}
      <Modal
        open={bindUidModal}
        onClose={() => setBindUidModal(false)}
        title="Vincular Conta Administrativa por UID Firebase"
      >
        <form onSubmit={handleBindAdminUid} className="space-y-4">
          <p className="text-xs text-neutral-500 leading-relaxed">
            Operação privilegiada validada no servidor (<code className="font-mono">/api/admin/bind-uid</code>) para associar um UID já confirmado em <strong>Firebase Console → Authentication → Users</strong> a uma conta administrativa ativa (<code className="font-mono">admins/{'{uid}'}</code> e <code className="font-mono">users/{'{uid}'}</code>).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-neutral-500 mb-1">UID Confirmado no Firebase *</label>
              <input
                required
                value={bindUidForm.confirmedFirebaseUid}
                onChange={(e) => setBindUidForm({ ...bindUidForm, confirmedFirebaseUid: e.target.value })}
                placeholder="Ex: uGZ893KQ9WY8MMv1UgKKMQggdtG2"
                className={`${inputCls} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">E-mail da Conta *</label>
              <input
                required
                type="email"
                value={bindUidForm.email}
                onChange={(e) => setBindUidForm({ ...bindUidForm, email: e.target.value })}
                placeholder="admin@safrentacar.pt"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Nome Completo *</label>
              <input
                required
                value={bindUidForm.displayName}
                onChange={(e) => setBindUidForm({ ...bindUidForm, displayName: e.target.value })}
                placeholder="Nome do Administrador"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Nível Administrativo</label>
              <select
                value={bindUidForm.role}
                onChange={(e) =>
                  setBindUidForm({ ...bindUidForm, role: e.target.value as 'admin' | 'superadmin' })
                }
                className={inputCls}
              >
                <option value="admin">Administrador</option>
                {isSuperAdmin && <option value="superadmin">Superadministrador</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">
                Segredo Privilegiado (opcional se já for Superadmin)
              </label>
              <input
                type="password"
                value={bindUidForm.adminLinkSecret}
                onChange={(e) => setBindUidForm({ ...bindUidForm, adminLinkSecret: e.target.value })}
                placeholder="ADMIN_LINK_SECRET (se exigido)"
                className={inputCls}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBindUidModal(false)}
              className="px-4 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={bindingUid}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer disabled:opacity-50"
            >
              {bindingUid ? 'A validar e vincular...' : 'Confirmar Vinculação UID'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== CREATE CUSTOM ROLE MODAL ==================== */}
      <Modal
        open={newRoleModal}
        onClose={() => setNewRoleModal(false)}
        title="Criar Perfil Personalizado"
      >
        <form onSubmit={handleCreateCustomRole} className="space-y-4">
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Nome do Perfil *</label>
            <input
              required
              value={newRoleName}
              onChange={(e) => setNewRoleName(e.target.value)}
              placeholder="Ex: Supervisor TVDE Braga"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Descrição</label>
            <textarea
              rows={2}
              value={newRoleDesc}
              onChange={(e) => setNewRoleDesc(e.target.value)}
              placeholder="Descreva o âmbito de responsabilidade deste perfil..."
              className={inputCls}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewRoleModal(false)}
              className="px-4 py-2 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
            >
              Criar Perfil
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
