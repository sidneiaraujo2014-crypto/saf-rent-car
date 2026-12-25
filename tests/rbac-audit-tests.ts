import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_MODULES,
  ALL_PERMISSIONS,
  BUILT_IN_ROLES,
  checkRolePermissionEscalation,
  checkUserRoleAssignment,
  hasModulePermission,
  resolveRole,
} from '../src/lib/rbac.ts';
import {
  buildAuditEventRecord,
  computeAuditFieldDiffs,
  evaluateAuditMutationGuard,
  filterAuditLogs,
  formatAuditDateTime,
  getLegacyAuditSummary,
  resolveCompanyTimezone,
  sanitizeAndMaskAuditData,
} from '../src/lib/auditEngine.ts';
import {
  evaluateServerAuditAccess,
  evaluateServerRbacAccess,
  evaluateServerRoleMutation,
  evaluateServerUserAccessMutation,
} from '../src/lib/rbacServerAuth.ts';
import type { AuditLog } from '../src/types/erp.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(err);
  }
}

async function main() {
  console.log('\n=== SAF RENT A CAR ERP 10.0 — Utilizadores, RBAC & Auditoria (Acceptance Tests) ===\n');

  // ---------------------------------------------------------------------------
  // BASELINE: 8 Initial Profiles + Full Module/Action Matrix
  // ---------------------------------------------------------------------------
  await test('0. Perfis iniciais obrigatórios e grelha de módulos/ações disponíveis', () => {
    const requiredIds = [
      'admin',
      'manager',
      'finance',
      'accountant',
      'commercial',
      'fleet_manager',
      'mechanic', // Oficina
      'consulta', // Consulta
    ];
    for (const id of requiredIds) {
      const role = BUILT_IN_ROLES.find((r) => r.id === id);
      assert.ok(role, `Perfil inicial obrigatório em falta: ${id}`);
    }
    const oficina = BUILT_IN_ROLES.find((r) => r.id === 'mechanic');
    assert.equal(oficina?.name, 'Oficina');
    const consulta = BUILT_IN_ROLES.find((r) => r.id === 'consulta');
    assert.equal(consulta?.name, 'Consulta');

    // Modules include users, roles, audit
    const modIds = ALL_MODULES.map((m) => m.id);
    assert.ok(modIds.includes('users'));
    assert.ok(modIds.includes('roles'));
    assert.ok(modIds.includes('audit'));

    // Required actions & specific permissions present
    const permKeys = ALL_PERMISSIONS.map((p) => p.key);
    for (const req of [
      'view',
      'create',
      'edit',
      'archive',
      'restore',
      'approve',
      'cancel',
      'print',
      'export',
      'import',
      'view_attachments',
      'view_financials',
      'edit_prices',
      'apply_discounts',
      'settle',
      'authorize_deposit_refund',
      'manage_permissions',
      'view_audit',
      'export_audit',
    ]) {
      assert.ok(permKeys.includes(req as (typeof permKeys)[number]), `Permissão em falta: ${req}`);
    }
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 1: Change client address -> verify who changed, date, time, masked before/after
  // ---------------------------------------------------------------------------
  await test('1. Alterar morada de cliente regista autor, data/hora no fuso da empresa e Antes/Depois mascarados', () => {
    const utcNow = '2026-07-15T14:32:10.000Z';
    const beforeClient = {
      name: 'João Manuel Costa',
      taxId: '245678901',
      address: 'Rua do Raio 120, 3º Esq, 4710-923 Braga',
      postalCode: '4710-923',
      city: 'Braga',
      phone: '+351912345678',
    };
    const afterClient = {
      ...beforeClient,
      address: 'Avenida da Liberdade 455, 4710-251 Braga',
      postalCode: '4710-251',
    };

    const event = buildAuditEventRecord({
      id: 'aud_client_addr_1',
      actorUid: 'uid_ana_comercial',
      actorName: 'Ana Sofia Mendes',
      actorEmail: 'ana.mendes@safrentacar.pt',
      companyId: 'comp_saf_pt',
      companyName: 'SAF Rent a Car Portugal',
      branchId: 'br_braga',
      branchName: 'Braga Sede',
      module: 'parties',
      recordId: 'party_joao_01',
      recordLabel: 'João Manuel Costa',
      action: 'update',
      origin: 'user',
      before: beforeClient,
      after: afterClient,
      utcNowIso: utcNow,
    });

    assert.equal(event.actorUid, 'uid_ana_comercial');
    assert.equal(event.actorName, 'Ana Sofia Mendes');
    assert.equal(event.action, 'update');
    assert.equal(event.origin, 'user');
    assert.ok(event.changedFields?.includes('address'));
    assert.ok(event.changedFields?.includes('postalCode'));

    // UTC -> Europe/Lisbon summer time (WEST = UTC+1 -> 15:32:10)
    const tz = resolveCompanyTimezone({ country: 'PT' });
    assert.equal(tz, 'Europe/Lisbon');
    const formattedLocal = formatAuditDateTime(event.utcTimestamp, tz, 'pt-PT');
    assert.ok(formattedLocal.includes('15/07/2026'), `Data esperada 15/07/2026, obtido: ${formattedLocal}`);
    assert.ok(formattedLocal.includes('15:32:10'), `Hora WEST esperada 15:32:10, obtido: ${formattedLocal}`);

    // Masked sensitive before/after values (no full raw street leaked, yet distinguishable)
    const { diffs } = computeAuditFieldDiffs(event.beforeData, event.afterData);
    const addrDiff = diffs.find((d) => d.field === 'address');
    assert.ok(addrDiff, 'Diff da morada deve estar presente');
    assert.notEqual(addrDiff.before, addrDiff.after);
    assert.ok(String(addrDiff.before).includes('*'), 'Morada anterior deve ser mascarada');
    assert.ok(String(addrDiff.after).includes('*'), 'Morada nova deve ser mascarada');
    assert.ok(!String(addrDiff.after).includes('455, 4710-251'), 'Morada completa não pode ser exposta em claro');
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 2: Read-only Consulta user reads authorized record & is blocked from editing in UI & Server
  // ---------------------------------------------------------------------------
  await test('2. Utilizador apenas de Consulta lê registo autorizado mas é bloqueado na edição (UI e Servidor 403)', () => {
    const consultaRole = resolveRole('consulta', []);
    assert.equal(consultaRole.id, 'consulta');

    // UI check
    assert.equal(hasModulePermission(consultaRole, 'vehicles', 'view'), true);
    assert.equal(hasModulePermission(consultaRole, 'parties', 'view'), true);
    assert.equal(hasModulePermission(consultaRole, 'vehicles', 'edit'), false);
    assert.equal(hasModulePermission(consultaRole, 'parties', 'edit'), false);
    assert.equal(hasModulePermission(consultaRole, 'contracts', 'create'), false);
    assert.equal(hasModulePermission(consultaRole, 'finance', 'settle'), false);

    // Server RBAC engine check: authorized read allowed (200)
    const serverRead = evaluateServerRbacAccess({
      actorUid: 'uid_consulta_1',
      actorEmail: 'auditor@safrentacar.pt',
      roleId: 'consulta',
      active: true,
      moduleId: 'vehicles',
      permission: 'view',
      companyId: 'comp_saf_pt',
      allowedCompanyIds: ['comp_saf_pt'],
      branchId: 'br_braga',
      allowedBranchIds: ['br_braga'],
    });
    assert.equal(serverRead.allowed, true);
    assert.equal(serverRead.statusCode, 200);

    // Server RBAC engine check: edit blocked (403)
    const serverEdit = evaluateServerRbacAccess({
      actorUid: 'uid_consulta_1',
      actorEmail: 'auditor@safrentacar.pt',
      roleId: 'consulta',
      active: true,
      moduleId: 'vehicles',
      permission: 'edit',
      companyId: 'comp_saf_pt',
      allowedCompanyIds: ['comp_saf_pt'],
      branchId: 'br_braga',
      allowedBranchIds: ['br_braga'],
    });
    assert.equal(serverEdit.allowed, false);
    assert.equal(serverEdit.statusCode, 403);

    // Server RBAC check: out-of-scope company or branch blocked (403)
    const wrongBranch = evaluateServerRbacAccess({
      actorUid: 'uid_consulta_1',
      actorEmail: 'auditor@safrentacar.pt',
      roleId: 'consulta',
      active: true,
      moduleId: 'vehicles',
      permission: 'view',
      companyId: 'comp_saf_pt',
      allowedCompanyIds: ['comp_saf_pt'],
      branchId: 'br_porto',
      allowedBranchIds: ['br_braga'],
    });
    assert.equal(wrongBranch.allowed, false);
    assert.equal(wrongBranch.statusCode, 403);
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 3: Update mileage via Cartrack -> vehicle history records Cartrack integration origin
  // ---------------------------------------------------------------------------
  await test('3. Atualização de quilometragem via Cartrack grava origem de integração Cartrack na ficha da viatura', () => {
    const cartrackAudit = buildAuditEventRecord({
      id: 'aud_cartrack_km_1',
      actorUid: 'uid_gestor_frota',
      actorName: 'Carlos Ferreira',
      actorEmail: 'carlos.frota@safrentacar.pt',
      companyId: 'comp_saf_pt',
      companyName: 'SAF Rent a Car Portugal',
      module: 'vehicles',
      recordId: 'veh_aa00aa',
      recordLabel: 'AA-00-AA (Peugeot 208)',
      action: 'import',
      origin: 'integration',
      integrationName: 'Cartrack',
      triggeredByUid: 'uid_gestor_frota',
      triggeredByName: 'Carlos Ferreira',
      vehiclePlate: 'AA-00-AA',
      before: { currentKm: 42150 },
      after: { currentKm: 42890, source: 'cartrack' },
      reason: 'Sincronização automática de odómetro Cartrack',
    });

    assert.equal(cartrackAudit.origin, 'integration');
    assert.equal(cartrackAudit.integrationName, 'Cartrack');
    assert.equal(cartrackAudit.triggeredByName, 'Carlos Ferreira');
    assert.equal(cartrackAudit.vehiclePlate, 'AA-00-AA');
    assert.equal(cartrackAudit.beforeData?.currentKm, 42150);
    assert.equal(cartrackAudit.afterData?.currentKm, 42890);

    // Filter audit logs by vehicle plate and integration origin
    const filtered = filterAuditLogs([cartrackAudit], {
      vehiclePlate: 'AA00AA',
      origin: 'integration',
    });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].integrationName, 'Cartrack');
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 4: Change employee permissions -> records author + exact added/removed + blocks escalation
  // ---------------------------------------------------------------------------
  await test('4. Alterar permissões regista autor, permissões adicionadas/retiradas e bloqueia elevação de privilégios', () => {
    const commercialRole = resolveRole('commercial', []);
    // Ensure we add a permission commercial doesn't yet have ('edit_prices' on contracts) and remove one it has ('create' on clients)
    const prevContractPerms = (commercialRole.permissions.contracts || []).filter((p) => p !== 'edit_prices');
    const prevClientPerms = Array.from(new Set([...(commercialRole.permissions.clients || []), 'create' as const]));
    const basePermissions = {
      ...commercialRole.permissions,
      contracts: prevContractPerms,
      clients: prevClientPerms,
    };
    const nextPermissions = {
      ...basePermissions,
      contracts: [...prevContractPerms, 'edit_prices' as const],
      clients: prevClientPerms.filter((p) => p !== 'create'),
    };

    // Admin (authorized) changing Commercial role -> allowed + exact diff
    const adminMutation = evaluateServerRoleMutation({
      actorUid: 'uid_admin_1',
      actorRoleId: 'admin',
      active: true,
      targetRoleId: 'commercial',
      previousPermissions: basePermissions,
      targetPermissions: nextPermissions,
    });
    assert.equal(adminMutation.allowed, true);
    assert.ok(adminMutation.addedPermissions.includes('contracts:edit_prices'));
    assert.ok(adminMutation.removedPermissions.includes('clients:create'));

    // Audit event records who authorized and exact added/removed permissions
    const permAudit = buildAuditEventRecord({
      id: 'aud_perm_chg_1',
      actorUid: 'uid_admin_1',
      actorName: 'Sidnei Faria',
      actorEmail: 'sidneiaraujo2014@gmail.com',
      module: 'roles',
      recordId: 'commercial',
      recordLabel: 'Perfil Comercial',
      action: 'permission_change',
      addedPermissions: adminMutation.addedPermissions,
      removedPermissions: adminMutation.removedPermissions,
      reason: 'Autorização de ajuste de tarifa comercial e restrição de criação direta',
    });
    assert.equal(permAudit.actorName, 'Sidnei Faria');
    assert.deepEqual(permAudit.addedPermissions, ['contracts:edit_prices']);
    assert.deepEqual(permAudit.removedPermissions, ['clients:create']);

    // Anti-privilege-escalation: Manager cannot grant manage_permissions / settle they don't hold
    const managerRole = resolveRole('manager', []);
    const escalationCheck = checkRolePermissionEscalation({
      actorRole: managerRole,
      isActorSuperAdmin: false,
      targetRoleId: 'commercial',
      targetPermissions: {
        ...commercialRole.permissions,
        users: ['view', 'manage_permissions'],
        finance: ['view', 'settle'],
      },
    });
    assert.equal(escalationCheck.allowed, false);

    // Anti-self-escalation: Non-superadmin user cannot change own role
    const selfEsc = evaluateServerUserAccessMutation({
      actorUid: 'uid_admin_2',
      actorRoleId: 'admin',
      actorActive: true,
      targetUid: 'uid_admin_2',
      previousTargetRoleId: 'admin',
      nextTargetRoleId: 'superadmin',
    });
    assert.equal(selfEsc.allowed, false);
    assert.equal(selfEsc.statusCode, 403);

    // Non-superadmin admin cannot promote another user to superadmin
    const promoToSuper = checkUserRoleAssignment({
      actorUid: 'uid_admin_2',
      actorRole: resolveRole('admin', []),
      isActorSuperAdmin: false,
      targetUid: 'uid_other',
      previousTargetRole: resolveRole('manager', []),
      nextTargetRole: resolveRole('superadmin', []),
    });
    assert.equal(promoToSuper.allowed, false);
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 5: Deactivate user -> immediate loss of access while identity stays in audit history
  // ---------------------------------------------------------------------------
  await test('5. Desativar utilizador revoga acesso imediatamente mantendo identidade preservada no histórico', () => {
    // Prior action recorded when user was active
    const priorLog: AuditLog = buildAuditEventRecord({
      id: 'aud_prior_1',
      actorUid: 'uid_former_staff',
      actorName: 'Miguel Tavares',
      actorEmail: 'miguel.tavares@safrentacar.pt',
      module: 'contracts',
      recordId: 'ct_2026_099',
      recordLabel: 'CT-2026-099',
      action: 'create',
    });

    // Deactivated account is immediately blocked by server RBAC regardless of role
    const deactivatedRead = evaluateServerRbacAccess({
      actorUid: 'uid_former_staff',
      actorEmail: 'miguel.tavares@safrentacar.pt',
      roleId: 'commercial',
      active: false,
      moduleId: 'contracts',
      permission: 'view',
    });
    assert.equal(deactivatedRead.allowed, false);
    assert.equal(deactivatedRead.statusCode, 403);

    const deactivatedAuditRead = evaluateServerAuditAccess({
      actorUid: 'uid_former_staff',
      actorRoleId: 'admin',
      active: false,
      operation: 'view',
    });
    assert.equal(deactivatedAuditRead.allowed, false);
    assert.equal(deactivatedAuditRead.statusCode, 403);

    // Identity remains intact in prior audit history
    assert.equal(priorLog.actorUid, 'uid_former_staff');
    assert.equal(priorLog.actorName, 'Miguel Tavares');
    assert.equal(priorLog.actorEmail, 'miguel.tavares@safrentacar.pt');
  });

  // ---------------------------------------------------------------------------
  // ACCEPTANCE TEST 6: Attempt to edit/delete audit event -> blocked in Engine, Server API & Firestore Rules
  // ---------------------------------------------------------------------------
  await test('6. Tentativa de editar ou apagar evento de auditoria é bloqueada no motor, API e Firestore Rules (mesmo para Admin/Superadmin)', async () => {
    // 6a. Engine & server immutability guard blocks even superadmin & admin (HTTP 403)
    for (const role of ['superadmin', 'admin', 'manager', 'consulta']) {
      for (const op of ['update', 'delete'] as const) {
        const guard = evaluateAuditMutationGuard(op, role);
        assert.equal(guard.allowed, false, `${role} não deve poder fazer ${op} na auditoria`);
        assert.equal(guard.statusCode, 403);

        const srvGuard = evaluateServerAuditAccess({
          actorUid: 'uid_any',
          actorRoleId: role,
          isBootstrappedSuperAdmin: role === 'superadmin',
          active: true,
          operation: op,
        });
        assert.equal(srvGuard.allowed, false);
        assert.equal(srvGuard.statusCode, 403);
      }
    }

    // 6b. Static audit of firestore.rules: audit_logs and access_logs MUST have allow update: if false; allow delete: if false;
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const auditBlockMatch = rulesSrc.match(/match \/audit_logs\/\{logId\}\s*\{[\s\S]*?\n\s*\}/);
    assert.ok(auditBlockMatch, 'Bloco match /audit_logs/{logId} não encontrado em firestore.rules');
    assert.ok(
      auditBlockMatch[0].includes('allow update: if false;'),
      'audit_logs deve ter allow update: if false;'
    );
    assert.ok(
      auditBlockMatch[0].includes('allow delete: if false;'),
      'audit_logs deve ter allow delete: if false; (inclusive para admin/superadmin)'
    );

    const accessBlockMatch = rulesSrc.match(/match \/access_logs\/\{logId\}\s*\{[\s\S]*?\n\s*\}/);
    assert.ok(accessBlockMatch, 'Bloco match /access_logs/{logId} não encontrado em firestore.rules');
    assert.ok(accessBlockMatch[0].includes('allow update: if false;'));
    assert.ok(accessBlockMatch[0].includes('allow delete: if false;'));

    // 6c. Live HTTP Express server verification (port 3000)
    // Unauthenticated mutation attempts are blocked (401); authenticated attempts hit rejectAuditTampering (403)
    const baseUrl = 'http://127.0.0.1:3000';
    for (const method of ['PUT', 'PATCH', 'DELETE'] as const) {
      const resp = await fetch(`${baseUrl}/api/audit/aud_immutable_test`, {
        method,
        headers: { 'Content-Type': 'application/json' },
      });
      assert.ok(
        resp.status === 401 || resp.status === 403,
        `${method} /api/audit/:id deve bloquear mutação (401/403), obtido ${resp.status}`
      );
    }

    // Unauthenticated call to /api/rbac/authorize must be rejected (401)
    const unauthResp = await fetch(`${baseUrl}/api/rbac/authorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduleId: 'vehicles', permission: 'edit' }),
    });
    assert.equal(unauthResp.status, 401, 'POST /api/rbac/authorize sem token deve retornar 401');
  });

  // ---------------------------------------------------------------------------
  // BONUS SECURITY TESTS: Secret Stripping & Legacy Fallback
  // ---------------------------------------------------------------------------
  await test('7. Auditoria nunca guarda palavras-passe, chaves API, tokens ou códigos de acesso e mascara PII', () => {
    const sanitized = sanitizeAndMaskAuditData({
      displayName: 'Pedro Martins',
      password: 'SuperSecretPassword123!',
      apiKey: 'AIzaSyFakeKey99999',
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.secret',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      backupCodes: ['1234-5678'],
      iban: 'PT50000201231234567890154',
      nif: '245678901',
      email: 'pedro.martins@empresa.pt',
    });

    assert.ok(sanitized);
    assert.equal('password' in sanitized, false);
    assert.equal('apiKey' in sanitized, false);
    assert.equal('accessToken' in sanitized, false);
    assert.equal('totpSecret' in sanitized, false);
    assert.equal('backupCodes' in sanitized, false);
    assert.ok(String(sanitized.iban).includes('*'));
    assert.ok(String(sanitized.nif).includes('*'));
    assert.ok(String(sanitized.email).includes('*'));
    assert.equal(sanitized.displayName, 'Pedro Martins');
  });

  await test('8. Registos antigos sem autor ou data apresentam "Histórico indisponível"', () => {
    const legacyNoData = getLegacyAuditSummary({});
    assert.equal(legacyNoData.available, false);
    assert.equal(legacyNoData.label, 'Histórico indisponível');

    const legacyNoAuthor = getLegacyAuditSummary({ updatedAt: '2024-05-01T10:00:00Z' });
    assert.equal(legacyNoAuthor.available, false);
    assert.equal(legacyNoAuthor.label, 'Histórico indisponível');

    const legacyComplete = getLegacyAuditSummary({
      updatedByName: 'Sidnei Faria',
      updatedAt: '2025-10-10T09:00:00Z',
    });
    assert.equal(legacyComplete.available, true);
  });

  console.log(`\nResultado Utilizadores, RBAC & Auditoria: ${passed} passaram, ${failed} falharam.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
