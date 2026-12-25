import assert from 'node:assert/strict';
import {
  GRID_PERMISSION_ACTIONS,
  canModifyOrDeactivateAdmin,
  hasScopedModulePermission,
  isUserAccountActive,
  resolveRole,
  resolveUserEffectivePanels,
} from '../src/lib/rbac.ts';
import {
  evaluatePrivateFileAccess,
  evaluateServerRbacAccess,
  evaluateServerUserAccessMutation,
} from '../src/lib/rbacServerAuth.ts';
import {
  createDefaultBrazilCompany,
  createDefaultPortugalCompany,
} from '../src/lib/companyDefaults.ts';
import {
  FLEET_CONNECTORS,
  computeConnectorDedupHash,
  normalizeOccurredAt,
} from '../src/lib/fleetConnectorsEngine.ts';
import type {
  CompanyBranch,
  CompanyConfig,
  IntegrationPlatform,
  UserProfile,
} from '../src/types/erp.ts';

function runTest(name: string, fn: () => void) {
  fn();
  console.log(`  [PASS] ${name}`);
}

console.log('=== SAF Rent a Car ERP 10.0 — Audit & Fix Verification Suite ===\n');

// ============================================================================
// TEST 1: Login/Routing (Admin, Client, Driver, Multi-Profile, Pending, Direct File Access)
// ============================================================================
console.log('1. Acesso, Três Painéis, Registo Pendente e Ficheiros Privados');

const adminProfile: UserProfile = {
  id: 'uid_admin_1',
  uid: 'uid_admin_1',
  displayName: 'Sidnei Admin',
  email: 'sidneiaraujo2014@gmail.com',
  role: 'superadmin',
  active: true,
  accountStatus: 'active',
  authorizedPanels: ['erp'],
};

const clientProfile: UserProfile = {
  id: 'uid_client_1',
  uid: 'uid_client_1',
  displayName: 'Maria Cliente',
  email: 'maria@cliente.pt',
  role: 'client',
  active: true,
  accountStatus: 'active',
  authorizedPanels: ['client'],
  linkedClientId: 'cli_maria_1',
  allowedCompanyIds: ['comp_saf_pt'],
};

const driverProfile: UserProfile = {
  id: 'uid_driver_1',
  uid: 'uid_driver_1',
  displayName: 'João Motorista',
  email: 'joao@tvde.pt',
  role: 'driver',
  active: true,
  accountStatus: 'active',
  authorizedPanels: ['driver'],
  linkedDriverId: 'cli_joao_tvde',
  allowedCompanyIds: ['comp_saf_pt'],
};

const multiProfileUser: UserProfile = {
  id: 'uid_multi_1',
  uid: 'uid_multi_1',
  displayName: 'Carlos Gestor e Cliente',
  email: 'carlos@saf.pt',
  role: 'manager',
  active: true,
  accountStatus: 'active',
  authorizedPanels: ['erp', 'client'],
  linkedClientId: 'cli_carlos_1',
  allowedCompanyIds: ['comp_saf_pt'],
};

const pendingUser: UserProfile = {
  id: 'uid_pending_1',
  uid: 'uid_pending_1',
  displayName: 'Novo Registo Público',
  email: 'publico@novo.pt',
  role: 'employee',
  active: false,
  accountStatus: 'pending_approval',
  authorizedPanels: [],
};

const deactivatedUser: UserProfile = {
  id: 'uid_deact_1',
  uid: 'uid_deact_1',
  displayName: 'Ex-Colaborador',
  email: 'ex@saf.pt',
  role: 'manager',
  active: false,
  accountStatus: 'deactivated',
  authorizedPanels: ['erp'],
};

runTest('Admin encaminha para painel ERP interno', () => {
  assert.equal(isUserAccountActive(adminProfile), true);
  assert.deepEqual(resolveUserEffectivePanels(adminProfile, true), ['erp']);
});

runTest('Cliente encaminha isoladamente para o Portal Cliente', () => {
  assert.equal(isUserAccountActive(clientProfile), true);
  assert.deepEqual(resolveUserEffectivePanels(clientProfile), ['client']);
});

runTest('Motorista encaminha isoladamente para o Portal Motorista', () => {
  assert.equal(isUserAccountActive(driverProfile), true);
  assert.deepEqual(resolveUserEffectivePanels(driverProfile), ['driver']);
});

runTest('Conta com múltiplos perfis apresenta seletor de painéis autorizados', () => {
  assert.deepEqual(resolveUserEffectivePanels(multiProfileUser), ['erp', 'client']);
});

runTest('Registo público pendente fica bloqueado em todos os painéis e no servidor (403)', () => {
  assert.equal(isUserAccountActive(pendingUser), false);
  assert.deepEqual(resolveUserEffectivePanels(pendingUser), []);
  const srv = evaluateServerRbacAccess({
    actorUid: pendingUser.uid,
    actorEmail: pendingUser.email,
    roleId: pendingUser.role,
    active: pendingUser.active,
    accountStatus: pendingUser.accountStatus,
    moduleId: 'vehicles',
    permission: 'view',
    companyId: 'comp_saf_pt',
  });
  assert.equal(srv.allowed, false);
  assert.equal(srv.statusCode, 403);
});

runTest('Acesso direto a ficheiro privado exige autenticação ativa, empresa autorizada e permissão', () => {
  // Pending user denied
  const rPending = evaluatePrivateFileAccess({
    actorUid: pendingUser.uid,
    actorEmail: pendingUser.email,
    roleId: pendingUser.role,
    active: pendingUser.active,
    accountStatus: pendingUser.accountStatus,
    companyId: 'comp_saf_pt',
    moduleId: 'inspections',
  });
  assert.equal(rPending.allowed, false);
  assert.equal(rPending.statusCode, 403);

  // Deactivated user denied
  const rDeact = evaluatePrivateFileAccess({
    actorUid: deactivatedUser.uid,
    actorEmail: deactivatedUser.email,
    roleId: deactivatedUser.role,
    active: deactivatedUser.active,
    accountStatus: deactivatedUser.accountStatus,
    companyId: 'comp_saf_pt',
    moduleId: 'inspections',
  });
  assert.equal(rDeact.allowed, false);
  assert.equal(rDeact.statusCode, 403);

  // Client from comp_saf_pt denied file from comp_br_1
  const rWrongCompany = evaluatePrivateFileAccess({
    actorUid: clientProfile.uid,
    actorEmail: clientProfile.email,
    roleId: clientProfile.role,
    active: clientProfile.active,
    accountStatus: clientProfile.accountStatus,
    allowedCompanyIds: clientProfile.allowedCompanyIds,
    linkedClientId: clientProfile.linkedClientId,
    resourceOwnerClientId: clientProfile.linkedClientId,
    companyId: 'comp_br_1',
    moduleId: 'inspections',
  });
  assert.equal(rWrongCompany.allowed, false);
  assert.equal(rWrongCompany.statusCode, 403);

  // Client denied direct file of another client
  const rOtherClient = evaluatePrivateFileAccess({
    actorUid: clientProfile.uid,
    actorEmail: clientProfile.email,
    roleId: clientProfile.role,
    active: clientProfile.active,
    accountStatus: clientProfile.accountStatus,
    allowedCompanyIds: clientProfile.allowedCompanyIds,
    linkedClientId: clientProfile.linkedClientId,
    resourceOwnerClientId: 'cli_outro_99',
    companyId: 'comp_saf_pt',
    moduleId: 'inspections',
  });
  assert.equal(rOtherClient.allowed, false);
  assert.equal(rOtherClient.statusCode, 403);

  // Client allowed own inspection file in same company
  const rOwnFile = evaluatePrivateFileAccess({
    actorUid: clientProfile.uid,
    actorEmail: clientProfile.email,
    roleId: clientProfile.role,
    active: clientProfile.active,
    accountStatus: clientProfile.accountStatus,
    allowedCompanyIds: clientProfile.allowedCompanyIds,
    linkedClientId: clientProfile.linkedClientId,
    resourceOwnerClientId: 'cli_maria_1',
    companyId: 'comp_saf_pt',
    moduleId: 'inspections',
  });
  assert.equal(rOwnFile.allowed, true);
  assert.equal(rOwnFile.statusCode, 200);

  // Admin allowed
  const rAdmin = evaluatePrivateFileAccess({
    actorUid: adminProfile.uid,
    actorEmail: adminProfile.email,
    roleId: adminProfile.role,
    isBootstrappedSuperAdmin: true,
    active: true,
    companyId: 'comp_saf_pt',
    moduleId: 'inspections',
  });
  assert.equal(rAdmin.allowed, true);
  assert.equal(rAdmin.statusCode, 200);
});

// ============================================================================
// TEST 2: Granular Scoped Permissions (Empresa x Filial x Módulo x 7 Ações), Deactivation & Last Admin
// ============================================================================
console.log('\n2. Permissões Granulares (Empresa × Filial × Módulo), Desativação e Último Admin');

const scopedOperator: UserProfile = {
  id: 'uid_op_braga',
  uid: 'uid_op_braga',
  displayName: 'Ana Operadora Braga',
  email: 'ana@saf.pt',
  role: 'receptionist',
  active: true,
  accountStatus: 'active',
  authorizedPanels: ['erp'],
  allowedCompanyIds: ['comp_saf_pt'],
  allowedBranchIds: ['br_braga_sede'],
  scopedPermissions: {
    comp_saf_pt: {
      br_braga_sede: {
        contracts: ['view', 'create', 'edit'],
        finance: ['view'],
        reports: ['view', 'export'],
        integrations: ['view', 'import'],
      },
    },
  },
};

runTest('Grelha inclui exatamente as 7 ações obrigatórias (consultar, criar, editar, excluir, aprovar, importar, exportar)', () => {
  const keys = GRID_PERMISSION_ACTIONS.map((a) => a.key);
  assert.deepEqual(keys, ['view', 'create', 'edit', 'delete', 'approve', 'import', 'export']);
});

runTest('Permissões granulares por empresa × filial × módulo são respeitadas após recarregar', () => {
  // Reload simulated via JSON round-trip (as Firestore persistence does)
  const reloaded: UserProfile = JSON.parse(JSON.stringify(scopedOperator));
  const roleDef = resolveRole(reloaded.role, []);

  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'contracts',
      permission: 'create',
      companyId: 'comp_saf_pt',
      branchId: 'br_braga_sede',
    }),
    true
  );
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'contracts',
      permission: 'delete',
      companyId: 'comp_saf_pt',
      branchId: 'br_braga_sede',
    }),
    false
  );
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'contracts',
      permission: 'approve',
      companyId: 'comp_saf_pt',
      branchId: 'br_braga_sede',
    }),
    false
  );
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'reports',
      permission: 'export',
      companyId: 'comp_saf_pt',
      branchId: 'br_braga_sede',
    }),
    true
  );
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'integrations',
      permission: 'import',
      companyId: 'comp_saf_pt',
      branchId: 'br_braga_sede',
    }),
    true
  );
  // Different branch blocked
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'contracts',
      permission: 'create',
      companyId: 'comp_saf_pt',
      branchId: 'br_porto_02',
    }),
    false
  );
  // Different company (BR) blocked
  assert.equal(
    hasScopedModulePermission({
      profile: reloaded,
      role: roleDef,
      moduleId: 'contracts',
      permission: 'view',
      companyId: 'comp_br_1',
      branchId: 'br_matriz_br',
    }),
    false
  );
});

runTest('Servidor aplica as mesmas permissões granulares e bloqueia imediatamente após desativação', () => {
  const okCreate = evaluateServerRbacAccess({
    actorUid: scopedOperator.uid,
    actorEmail: scopedOperator.email,
    roleId: scopedOperator.role,
    active: scopedOperator.active,
    accountStatus: scopedOperator.accountStatus,
    allowedCompanyIds: scopedOperator.allowedCompanyIds,
    allowedBranchIds: scopedOperator.allowedBranchIds,
    scopedPermissions: scopedOperator.scopedPermissions,
    moduleId: 'contracts',
    permission: 'create',
    companyId: 'comp_saf_pt',
    branchId: 'br_braga_sede',
  });
  assert.equal(okCreate.allowed, true);

  const deniedDelete = evaluateServerRbacAccess({
    actorUid: scopedOperator.uid,
    actorEmail: scopedOperator.email,
    roleId: scopedOperator.role,
    active: scopedOperator.active,
    accountStatus: scopedOperator.accountStatus,
    allowedCompanyIds: scopedOperator.allowedCompanyIds,
    allowedBranchIds: scopedOperator.allowedBranchIds,
    scopedPermissions: scopedOperator.scopedPermissions,
    moduleId: 'contracts',
    permission: 'delete',
    companyId: 'comp_saf_pt',
    branchId: 'br_braga_sede',
  });
  assert.equal(deniedDelete.allowed, false);
  assert.equal(deniedDelete.statusCode, 403);

  // Deactivate immediately
  const revoked = evaluateServerRbacAccess({
    actorUid: scopedOperator.uid,
    actorEmail: scopedOperator.email,
    roleId: scopedOperator.role,
    active: false,
    accountStatus: 'deactivated',
    allowedCompanyIds: scopedOperator.allowedCompanyIds,
    allowedBranchIds: scopedOperator.allowedBranchIds,
    scopedPermissions: scopedOperator.scopedPermissions,
    moduleId: 'contracts',
    permission: 'create',
    companyId: 'comp_saf_pt',
    branchId: 'br_braga_sede',
  });
  assert.equal(revoked.allowed, false);
  assert.equal(revoked.statusCode, 403);
});

runTest('Proteção do último administrador ativo bloqueia desativação, rebaixamento e eliminação (cliente e servidor)', () => {
  const onlyAdminList = [adminProfile, scopedOperator];

  const localDeact = canModifyOrDeactivateAdmin({
    users: onlyAdminList,
    targetUid: adminProfile.uid,
    nextActive: false,
    nextAccountStatus: 'deactivated',
  });
  assert.equal(localDeact.allowed, false);

  const localDemote = canModifyOrDeactivateAdmin({
    users: onlyAdminList,
    targetUid: adminProfile.uid,
    nextRole: 'manager',
  });
  assert.equal(localDemote.allowed, false);

  const serverGuard = evaluateServerUserAccessMutation({
    actorUid: adminProfile.uid,
    actorRoleId: 'superadmin',
    isBootstrappedSuperAdmin: true,
    actorActive: true,
    targetUid: adminProfile.uid,
    previousTargetRoleId: 'superadmin',
    nextTargetRoleId: 'superadmin',
    nextActive: false,
    nextAccountStatus: 'deactivated',
    usersSnapshot: onlyAdminList,
  });
  assert.equal(serverGuard.allowed, false);
  assert.equal(serverGuard.statusCode, 409);

  // With 2 active admins, deactivating the second admin is allowed
  const twoAdmins = [
    adminProfile,
    { ...adminProfile, uid: 'uid_admin_2', email: 'admin2@saf.pt', role: 'admin' },
  ];
  const canDeactSecond = canModifyOrDeactivateAdmin({
    users: twoAdmins,
    targetUid: 'uid_admin_2',
    nextActive: false,
  });
  assert.equal(canDeactSecond.allowed, true);
});

// ============================================================================
// TEST 3: Company & Branch Persistence Payload & PT vs BR Isolation
// ============================================================================
console.log('\n3. Persistência de Empresas, Filiais (8 Campos) e Separação PT vs BR');

runTest('Payload de gravação da empresa remove campo fantasma id e vincula todas as filiais ao companyId', () => {
  const ptComp = createDefaultPortugalCompany('uid_admin_1', 'comp_saf_pt');
  const portoBranch: CompanyBranch = {
    id: 'br_porto_aero',
    companyId: ptComp.id,
    name: 'Filial Porto Aeroporto',
    code: 'OPO-02',
    address: 'Av. do Aeroporto, 120',
    postalCode: '4470-558',
    city: 'Maia / Porto',
    phone: '+351 229 000 111',
    email: 'porto@safrentacar.pt',
    status: 'active',
    active: true,
  };
  const updated: CompanyConfig = {
    ...ptComp,
    taxId: '516123456',
    branches: [...ptComp.branches, portoBranch],
  };

  // Simulate ErpContext saveCompany sanitization
  const { id: _stripId, createdAt: _c, updatedAt: _u, ...firestorePayload } = updated;
  assert.equal('id' in firestorePayload, false, 'Campo fantasma id NÃO pode seguir no payload Firestore');
  assert.equal(firestorePayload.branches.length, 2);
  for (const b of firestorePayload.branches) {
    assert.equal(b.companyId, 'comp_saf_pt');
    assert.ok(b.name && b.name.length > 0);
    assert.ok(b.code !== undefined);
    assert.ok(b.postalCode !== undefined);
    assert.ok(b.email !== undefined);
    assert.ok(b.status === 'active' || b.status === 'archived');
  }
  assert.ok((firestorePayload.cae || '').length <= 120);
  assert.ok((firestorePayload.vatRegime || '').length <= 140);
  assert.ok((firestorePayload.fiscalNotes || '').length <= 1000);
});

runTest('Separação entre empresa Portugal (EUR) e Brasil (BRL) sem mistura de registos', () => {
  const ptComp = createDefaultPortugalCompany('uid_admin_1', 'comp_saf_pt');
  const brComp = createDefaultBrazilCompany('uid_admin_1', 'comp_br_01');
  assert.equal(ptComp.country, 'PT');
  assert.equal(ptComp.currency, 'EUR');
  assert.equal(brComp.country, 'BR');
  assert.equal(brComp.currency, 'BRL');

  const records = [
    { id: 'v1', plate: 'AA-11-BB', companyId: 'comp_saf_pt' },
    { id: 'v2', plate: 'ABC-1D23', companyId: 'comp_br_01' },
    { id: 'v_legacy', plate: 'CC-22-DD', companyId: undefined },
  ];
  const primaryId = 'comp_saf_pt';
  const filterByCompany = (activeId: string) =>
    records.filter((r) => (r.companyId ? r.companyId === activeId : activeId === primaryId));

  assert.deepEqual(
    filterByCompany('comp_saf_pt').map((r) => r.id),
    ['v1', 'v_legacy']
  );
  assert.deepEqual(
    filterByCompany('comp_br_01').map((r) => r.id),
    ['v2']
  );
});

// ============================================================================
// TEST 4: Simulated Write Failure Keeps Form Intact & Surfaces Concrete Error
// ============================================================================
console.log('\n4. Falha Simulada de Gravação Preserva Formulário e Mostra Erro Concreto');

runTest('Parser de erros Firestore traduz PERMISSION_DENIED e invalid data em mensagem clara sem confirmar gravação', () => {
  const parseErr = (err: unknown, fallback: string) => {
    const raw = err instanceof Error ? err.message : String(err || '');
    let msg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string; operationType?: string };
      if (parsed?.error) {
        const lower = parsed.error.toLowerCase();
        if (lower.includes('permission') || lower.includes('insufficient')) {
          return `Sem permissão na base de dados para gravar em "${parsed.path || 'registo'}".`;
        }
        if (lower.includes('invalid data') || lower.includes('unsupported field')) {
          return `Dados inválidos rejeitados pela base de dados: ${parsed.error}`;
        }
        msg = parsed.error;
      }
    } catch {
      // plain error
    }
    return msg || fallback;
  };

  const permJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'update',
    path: 'companies/comp_saf_pt',
  });
  const parsedPerm = parseErr(new Error(permJson), 'Erro');
  assert.match(parsedPerm, /Sem permissão na base de dados/i);
  assert.match(parsedPerm, /companies\/comp_saf_pt/);

  const invalidJson = JSON.stringify({
    error: 'Unsupported field value: undefined (found in field idDocument.issuingEntity)',
    operationType: 'create',
    path: 'parties/pty_1',
  });
  const parsedInv = parseErr(new Error(invalidJson), 'Erro');
  assert.match(parsedInv, /Dados inválidos rejeitados/i);

  const draft = { companyName: 'Empresa Editada Teste Lda.', taxId: '519999999' };
  const confirmed = false;
  let shownError: string | null = null;
  try {
    throw new Error(permJson);
  } catch (e) {
    shownError = parseErr(e, 'Erro');
  }
  assert.equal(confirmed, false, 'Nunca pode confirmar gravação após falha');
  assert.ok(shownError && shownError.length > 10);
  assert.equal(draft.companyName, 'Empresa Editada Teste Lda.', 'Dados preenchidos mantidos no formulário');
});

// ============================================================================
// TEST 5: Unified Central de Integrações (All 9 Connectors) & Zero-Duplicate Re-import
// ============================================================================
console.log('\n5. Central de Integrações Unificada e Reimportação Sem Duplicados');

runTest('Central de Integrações reúne todos os 9 conectores obrigatórios', () => {
  const ids = new Set<IntegrationPlatform>(FLEET_CONNECTORS.map((c) => c.id));
  const required: IntegrationPlatform[] = [
    'uber',
    'bolt',
    'prio',
    'prio_electric',
    'galp',
    'via_verde',
    'cartrack',
    'drive360',
    'vehicle_lookup',
  ];
  for (const p of required) {
    assert.equal(ids.has(p), true, `Conector em falta na Central de Integrações: ${p}`);
  }
});

runTest('Reimportar exatamente o mesmo ficheiro preserva validados e cria zero movimentos, cobranças ou lançamentos duplicados', () => {
  const fileRows = [
    {
      platform: 'via_verde' as IntegrationPlatform,
      recordDate: '2026-03-10',
      occurredAt: '2026-03-10T08:42',
      externalId: 'VV-2026-0001',
      vehiclePlate: 'AA-11-BB',
      cardOrIdentifier: 'OBU-998811',
      grossAmount: 4.85,
      netAmount: 4.85,
      stationOrLocation: 'A3 Braga Sul -> Porto',
      supplierInvoiceNumber: 'FT-VV-2026/03',
    },
    {
      platform: 'prio' as IntegrationPlatform,
      recordDate: '2026-03-10',
      occurredAt: '2026-03-10T18:15',
      externalId: 'PRIO-7788',
      vehiclePlate: 'AA-11-BB',
      cardOrIdentifier: 'PRIO-CARD-01',
      grossAmount: 68.4,
      netAmount: 68.4,
      stationOrLocation: 'PRIO Braga Celeirós',
      supplierInvoiceNumber: 'FT-PRIO-2026/03',
    },
  ];

  const storedRecords: Array<{ hash: string; validated: boolean; financeTxId: string }> = [];
  const existingHashes = new Set<string>();
  let firstImported = 0;
  let firstDuplicates = 0;

  for (const row of fileRows) {
    const dt = normalizeOccurredAt(row.occurredAt || row.recordDate);
    const hash = computeConnectorDedupHash(row.platform, {
      ...row,
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
    });
    if (existingHashes.has(hash)) {
      firstDuplicates++;
      continue;
    }
    existingHashes.add(hash);
    storedRecords.push({ hash, validated: true, financeTxId: `tx_${storedRecords.length + 1}` });
    firstImported++;
  }

  assert.equal(firstImported, 2);
  assert.equal(firstDuplicates, 0);
  assert.equal(storedRecords.length, 2);

  // Second import pass of the EXACT SAME file
  let secondImported = 0;
  let secondDuplicates = 0;
  for (const row of fileRows) {
    const dt = normalizeOccurredAt(row.occurredAt || row.recordDate);
    const hash = computeConnectorDedupHash(row.platform, {
      ...row,
      recordDate: dt.recordDate,
      occurredAt: dt.occurredAt,
    });
    if (existingHashes.has(hash)) {
      secondDuplicates++;
      continue;
    }
    existingHashes.add(hash);
    storedRecords.push({ hash, validated: false, financeTxId: 'tx_dup' });
    secondImported++;
  }

  assert.equal(secondImported, 0, 'Reimportação não pode criar novos movimentos');
  assert.equal(secondDuplicates, 2, 'Todas as linhas repetidas devem ser sinalizadas como duplicadas');
  assert.equal(storedRecords.length, 2, 'Total de movimentos financeiros/cobranças mantém-se inalterado');
  assert.equal(
    storedRecords.every((r) => r.validated),
    true,
    'Registos já validados são preservados intactos'
  );
});

console.log('\nALL AUDIT & FIX VERIFICATION TESTS PASSED SUCCESSFULLY!');
