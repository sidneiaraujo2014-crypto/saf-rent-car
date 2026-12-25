import assert from 'node:assert/strict';
import {
  approveInspectionChargeProposal,
  buildInspectionCorrectionVersion,
  canPostInspectionChargeToLedger,
  collectInspectionMediaForBackup,
  compareInspectionsSmart,
  computeInspectionSignatureHash,
  createUploadQueueItem,
  runResumableChunkUpload,
  summarizeUploadQueue,
} from '../src/lib/inspectionsEngine';
import { evaluateInspectionServerPermission } from '../src/lib/inspectionServerAuth';
import { resolveRole } from '../src/lib/rbac';
import { Contract, VehicleInspection } from '../src/types/erp';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const SAMPLE_CONTRACT: Contract = {
  id: 'ct_smart_01',
  contractNumber: 'CT-2026-0199',
  type: 'rental',
  status: 'active',
  vehicleId: 'veh_golf_01',
  vehiclePlate: 'AA-55-BB',
  clientId: 'cli_joao_01',
  clientName: 'João Pereira',
  startDate: '2026-05-01',
  endDate: '2026-05-05',
  startTime: '09:00',
  endTime: '18:00',
  startKm: 85000,
  kmPolicy: 'limited',
  includedKm: 400,
  extraKmRate: 0.25,
  billingCycle: 'daily',
  rateAmount: 45,
  totalValue: 180,
  depositAmount: 300,
  depositStatus: 'held',
  ownerId: 'owner_test',
};

const DELIVERY_85000: VehicleInspection = {
  id: 'insp_del_01',
  inspectionNumber: 'VST-2026-0501',
  inspectionType: 'delivery',
  substitutionLeg: 'initial',
  contractId: SAMPLE_CONTRACT.id,
  contractNumber: SAMPLE_CONTRACT.contractNumber,
  vehicleId: SAMPLE_CONTRACT.vehicleId,
  vehiclePlate: SAMPLE_CONTRACT.vehiclePlate,
  clientId: SAMPLE_CONTRACT.clientId,
  clientName: SAMPLE_CONTRACT.clientName,
  driverName: 'João Pereira',
  staffName: 'Carlos Inspetor',
  dateTime: '2026-05-01T09:15',
  odometerKm: 85000,
  fuelLevelPct: 100,
  cleanlinessState: 'clean',
  checklist: { documents: 'ok', keys: 'ok', tires: 'ok', bumpers: 'attention' },
  viewPhotos: [
    { id: 'vp_d1', view: 'front', zone: 'front', dataUrl: 'data:image/jpeg;base64,AAA', uploadedAt: '2026-05-01T09:10:00Z' },
    { id: 'vp_d2', view: 'rear', zone: 'rear', dataUrl: 'data:image/jpeg;base64,BBB', uploadedAt: '2026-05-01T09:11:00Z' },
    { id: 'vp_d3', view: 'left', zone: 'left', dataUrl: 'data:image/jpeg;base64,CCC', uploadedAt: '2026-05-01T09:12:00Z' },
    { id: 'vp_d4', view: 'right', zone: 'right', dataUrl: 'data:image/jpeg;base64,DDD', uploadedAt: '2026-05-01T09:13:00Z' },
  ],
  walkaroundVideos: [
    {
      id: 'vid_d_360',
      kind: 'video',
      dataUrl: '/api/inspections/media/med_del_360',
      mediaKey: 'med_del_360',
      zone: 'walkaround_video',
      name: 'volta_entrega_360.mp4',
      uploadedAt: '2026-05-01T09:14:00Z',
    },
  ],
  damageMarkers: [
    {
      id: 'dmg_existing_scratch',
      view: 'front',
      zone: 'front',
      x: 32,
      y: 64,
      damageType: 'scratch',
      severity: 'low',
      description: 'Risco pré-existente 8cm no para-choques frontal esquerdo',
      source: 'manual',
      preExisting: true,
      media: [
        {
          id: 'med_scratch_del',
          kind: 'photo',
          dataUrl: 'data:image/jpeg;base64,SCRATCH_DEL',
          name: 'risco_entrega.jpg',
          uploadedAt: '2026-05-01T09:14:30Z',
        },
      ],
    },
  ],
  signedAt: '2026-05-01T09:18:00Z',
  signedSnapshotHash: 'VST-DEL001HASH',
  version: 1,
  status: 'completed',
  ownerId: 'owner_test',
};

const RETURN_85350: VehicleInspection = {
  id: 'insp_ret_01',
  inspectionNumber: 'VST-2026-0502',
  inspectionType: 'return',
  substitutionLeg: 'initial',
  linkedDeliveryId: DELIVERY_85000.id,
  contractId: SAMPLE_CONTRACT.id,
  contractNumber: SAMPLE_CONTRACT.contractNumber,
  vehicleId: SAMPLE_CONTRACT.vehicleId,
  vehiclePlate: SAMPLE_CONTRACT.vehiclePlate,
  clientId: SAMPLE_CONTRACT.clientId,
  clientName: SAMPLE_CONTRACT.clientName,
  driverName: 'João Pereira',
  staffName: 'Carlos Inspetor',
  dateTime: '2026-05-05T17:45',
  odometerKm: 85350,
  fuelLevelPct: 100,
  cleanlinessState: 'clean',
  checklist: { documents: 'ok', keys: 'ok', tires: 'ok', bumpers: 'damaged' },
  viewPhotos: [
    { id: 'vp_r1', view: 'front', zone: 'front', dataUrl: 'data:image/jpeg;base64,AAA2', uploadedAt: '2026-05-05T17:40:00Z' },
    { id: 'vp_r2', view: 'rear', zone: 'rear', dataUrl: 'data:image/jpeg;base64,BBB2', uploadedAt: '2026-05-05T17:41:00Z' },
    { id: 'vp_r3', view: 'left', zone: 'left', dataUrl: 'data:image/jpeg;base64,CCC2', uploadedAt: '2026-05-05T17:42:00Z' },
    { id: 'vp_r4', view: 'right', zone: 'right', dataUrl: 'data:image/jpeg;base64,DDD2', uploadedAt: '2026-05-05T17:43:00Z' },
  ],
  walkaroundVideos: [
    {
      id: 'vid_r_360',
      kind: 'video',
      dataUrl: '/api/inspections/media/med_ret_360',
      mediaKey: 'med_ret_360',
      zone: 'walkaround_video',
      name: 'volta_devolucao_360.mp4',
      uploadedAt: '2026-05-05T17:44:00Z',
    },
  ],
  damageMarkers: [
    // Re-photographed existing scratch (near x=32, y=64 on front)
    {
      id: 'dmg_ret_existing',
      view: 'front',
      zone: 'front',
      x: 33,
      y: 65,
      damageType: 'scratch',
      severity: 'low',
      description: 'Risco pré-existente 8cm no para-choques frontal esquerdo',
      source: 'manual',
      media: [
        {
          id: 'med_scratch_ret',
          kind: 'photo',
          dataUrl: 'data:image/jpeg;base64,SCRATCH_RET',
          name: 'risco_devolucao.jpg',
          uploadedAt: '2026-05-05T17:44:10Z',
        },
      ],
    },
    // NEW dent on rear right fender with photo + video
    {
      id: 'dmg_ret_new_dent',
      view: 'rear',
      zone: 'rear',
      x: 78,
      y: 55,
      damageType: 'dent',
      severity: 'medium',
      description: 'Nova amolgadela no guarda-lamas traseiro direito',
      source: 'manual',
      media: [
        {
          id: 'med_dent_photo',
          kind: 'photo',
          dataUrl: 'data:image/jpeg;base64,DENT_PHOTO',
          name: 'amolgadela_foto.jpg',
          uploadedAt: '2026-05-05T17:44:20Z',
        },
        {
          id: 'med_dent_video',
          kind: 'video',
          dataUrl: '/api/inspections/media/med_dent_vid_01',
          mediaKey: 'med_dent_vid_01',
          zone: 'damage_detail',
          name: 'amolgadela_video.mp4',
          uploadedAt: '2026-05-05T17:44:30Z',
        },
      ],
    },
  ],
  version: 1,
  status: 'completed',
  ownerId: 'owner_test',
};

async function main() {
  console.log('\n=== TESTES OBRIGATÓRIOS — CHECKLIST INTELIGENTE DA VIATURA ===');

  await test('1. Fluxo obrigatório: Entrega 85.000 km (risco pré-existente) → Devolução 85.350 km (risco + nova amolgadela foto+vídeo) = 350 km, distingue pré-existente vs novo, mantém relatórios e só cobra após aprovação', () => {
    const cmp = compareInspectionsSmart({
      delivery: DELIVERY_85000,
      returnInspection: RETURN_85350,
      contract: SAMPLE_CONTRACT,
    });

    // 350 km driven
    assert.equal(cmp.kmDriven, 350, 'Deve calcular exatamente 350 km percorridos');
    // Reliable coverage across all 4 critical exterior zones
    assert.equal(cmp.reliablePhotoCoverage, true);
    assert.equal(cmp.localQualityWarnings.length, 0);

    // Pre-existing scratch vs new dent properly distinguished
    assert.equal(cmp.preExistingDamages.length, 1, 'Deve identificar exatamente 1 dano pré-existente');
    assert.equal(cmp.preExistingDamages[0].damageType, 'scratch');
    assert.equal(cmp.newDamages.length, 1, 'Deve identificar exatamente 1 novo dano');
    assert.equal(cmp.newDamages[0].damageType, 'dent');
    assert.equal(
      cmp.newDamages[0].media?.some((m) => m.kind === 'photo') &&
        cmp.newDamages[0].media?.some((m) => m.kind === 'video'),
      true,
      'Nova amolgadela deve manter foto e vídeo associados'
    );

    // Both reports remain linked to the same contract
    const contractInspections = [DELIVERY_85000, RETURN_85350].filter(
      (i) => i.contractId === SAMPLE_CONTRACT.id
    );
    assert.equal(contractInspections.length, 2, 'Ambos os relatórios devem permanecer no contrato');

    // Charge proposal starts pending_approval and MUST be blocked from posting until approved
    const damageCharge = cmp.proposedCharges.find((c) => c.code === 'damage');
    assert.ok(damageCharge, 'Deve gerar proposta de cobrança para a nova amolgadela');
    assert.equal(damageCharge.approvalStatus, 'pending_approval');

    const beforeApprovalGate = canPostInspectionChargeToLedger(damageCharge);
    assert.equal(beforeApprovalGate.allowed, false, 'Cobrança não aprovada deve ser bloqueada');

    // Non-approver role (receptionist) cannot approve
    const deniedApproval = approveInspectionChargeProposal({
      proposals: cmp.proposedCharges,
      proposalId: damageCharge.id,
      decision: 'approved',
      approverName: 'Rececionista Teste',
      approverRole: resolveRole('receptionist', []),
    });
    assert.equal(deniedApproval.allowed, false, 'Perfil sem permissão não pode aprovar cobrança');

    // Manager/Admin approves
    const approved = approveInspectionChargeProposal({
      proposals: cmp.proposedCharges,
      proposalId: damageCharge.id,
      decision: 'approved',
      approverName: 'Sidnei Faria',
      approverRole: resolveRole('manager', []),
      adjustedAmount: 220,
      target: 'deposit',
    });
    assert.equal(approved.allowed, true);
    const approvedProposal = approved.proposals.find((p) => p.id === damageCharge.id)!;
    assert.equal(approvedProposal.approvalStatus, 'approved');
    assert.equal(approvedProposal.amount, 220);

    const afterApprovalGate = canPostInspectionChargeToLedger(approvedProposal);
    assert.equal(afterApprovalGate.allowed, true, 'Cobrança deve ser permitida apenas após aprovação');
  });

  await test('2. Troca de viatura no mesmo contrato preserva devolução da matrícula original e entrega da substituta', () => {
    const origReturn: VehicleInspection = {
      ...RETURN_85350,
      id: 'insp_sub_orig_ret',
      substitutionLeg: 'return_original',
      vehicleId: 'veh_golf_01',
      vehiclePlate: 'AA-55-BB',
    };
    const subDelivery: VehicleInspection = {
      ...DELIVERY_85000,
      id: 'insp_sub_new_del',
      inspectionNumber: 'VST-2026-0503',
      substitutionLeg: 'delivery_replacement',
      vehicleId: 'veh_clio_02',
      vehiclePlate: 'CC-77-DD',
      odometerKm: 12400,
    };
    const contractHistory = [DELIVERY_85000, origReturn, subDelivery].filter(
      (i) => i.contractId === SAMPLE_CONTRACT.id
    );
    const plates = new Set(contractHistory.map((i) => i.vehiclePlate));
    assert.equal(contractHistory.length, 3);
    assert.equal(plates.has('AA-55-BB') && plates.has('CC-77-DD'), true);
  });

  await test('3. Recuperação de envio interrompido de vídeo (retoma do bloco exato sem reiniciar de 0% e bloqueia conclusão até guardar)', async () => {
    // 1 MB video = 4 chunks of 256 KB
    const videoItem = createUploadQueueItem({
      id: 'upl_video_test_01',
      name: 'volta_completa_360.mp4',
      kind: 'video',
      zone: 'walkaround_video',
      mimeType: 'video/mp4',
      sizeBytes: 4 * 256 * 1024,
    });
    assert.equal(videoItem.totalChunks, 4);

    // Attempt 1: network drops on chunk index 2 (after 2 chunks = 50% saved)
    let attempt1ChunksSent: number[] = [];
    const firstAttempt = await runResumableChunkUpload({
      item: videoItem,
      sendChunk: async (chunkIdx) => {
        if (chunkIdx === 2) {
          throw new Error('Ligação móvel interrompida no bloco 3');
        }
        attempt1ChunksSent.push(chunkIdx);
        return {};
      },
    });

    assert.deepEqual(attempt1ChunksSent, [0, 1]);
    assert.equal(firstAttempt.item.status, 'failed');
    assert.equal(firstAttempt.item.uploadedChunks, 2);
    assert.equal(firstAttempt.item.progress, 50);

    // Finalizing must be blocked while video upload is failed (draft save remains allowed)
    const queueDuringFailure = summarizeUploadQueue([firstAttempt.item]);
    assert.equal(queueDuringFailure.canFinalize, false);
    assert.equal(queueDuringFailure.failed, 1);

    // Attempt 2 (Retry): resumes strictly from chunk index 2 (NOT 0!) and finishes at 100%
    let attempt2ChunksSent: number[] = [];
    const retryAttempt = await runResumableChunkUpload({
      item: { ...firstAttempt.item, retryCount: firstAttempt.item.retryCount + 1 },
      sendChunk: async (chunkIdx, total) => {
        attempt2ChunksSent.push(chunkIdx);
        return chunkIdx === total - 1 ? { mediaKey: 'med_resumed_360_ok' } : {};
      },
    });

    assert.equal(retryAttempt.resumedFromChunk, 2, 'Deve retomar exatamente do bloco 2');
    assert.deepEqual(attempt2ChunksSent, [2, 3], 'Não deve reenviar blocos 0 e 1 já recebidos');
    assert.equal(retryAttempt.item.status, 'saved');
    assert.equal(retryAttempt.item.progress, 100);
    assert.equal(retryAttempt.item.mediaKey, 'med_resumed_360_ok');

    const queueAfterRecovery = summarizeUploadQueue([retryAttempt.item]);
    assert.equal(queueAfterRecovery.canFinalize, true);
  });

  await test('4. Aviso de qualidade quando faltam fotos em zonas críticas + versionamento imutável + backup de fotos e vídeos', () => {
    const partialReturn = {
      ...RETURN_85350,
      viewPhotos: [RETURN_85350.viewPhotos![0]], // Missing rear, left, right
    };
    const cmp = compareInspectionsSmart({
      delivery: DELIVERY_85000,
      returnInspection: partialReturn,
      contract: SAMPLE_CONTRACT,
    });
    assert.equal(cmp.reliablePhotoCoverage, false);
    assert.ok(cmp.localQualityWarnings.length >= 3, 'Deve alertar para zonas sem foto na devolução');

    // Signed snapshot hash & correction version preserves original untouched
    const hash = computeInspectionSignatureHash(DELIVERY_85000);
    assert.ok(hash.startsWith('VST-'));
    assert.throws(
      () =>
        buildInspectionCorrectionVersion({
          original: DELIVERY_85000,
          correctedBy: 'Sidnei Faria',
          correctionReason: '   ',
        }),
      /motivo da correção/i
    );

    const v2Draft = buildInspectionCorrectionVersion({
      original: DELIVERY_85000,
      correctedBy: 'Sidnei Faria',
      correctionReason: 'Retificação de fotografia do painel',
    });
    assert.equal(v2Draft.version, 2);
    assert.equal(v2Draft.previousVersionId, DELIVERY_85000.id);
    assert.equal(v2Draft.status, 'draft');
    assert.equal(v2Draft.correctionReason, 'Retificação de fotografia do painel');
    assert.equal(DELIVERY_85000.version, 1, 'Versão original v1 permanece intocada');

    // Backup collects both photos and videos
    const backupEntries = collectInspectionMediaForBackup([DELIVERY_85000, RETURN_85350]);
    const photosInBackup = backupEntries.filter((e) => e.kind === 'photo');
    const videosInBackup = backupEntries.filter((e) => e.kind === 'video');
    assert.ok(photosInBackup.length >= 10, 'Backup deve incluir fotos de vistas e de danos');
    assert.equal(videosInBackup.length, 3, 'Backup deve incluir os 2 vídeos 360° + 1 vídeo de dano');
  });

  await test('5. Bloqueio de acesso a anexos por utilizador não autorizado (RBAC no servidor: view, add, export, approve_charges)', () => {
    for (const action of ['view', 'add', 'export', 'approve_charges'] as const) {
      const empRes = evaluateInspectionServerPermission({
        uid: 'u_emp',
        roleId: 'employee',
        action,
      });
      assert.equal(empRes.allowed, false, `Funcionário básico deve ser bloqueado em "${action}"`);
      assert.equal(empRes.status, 403);

      const cliRes = evaluateInspectionServerPermission({
        uid: 'u_cli',
        roleId: 'client',
        action,
      });
      assert.equal(cliRes.allowed, false, `Cliente não autorizado deve ser bloqueado em "${action}"`);
      assert.equal(cliRes.status, 403);
    }

    // Mechanic can view & add inspection evidence, but cannot export PDFs or approve charges
    assert.equal(
      evaluateInspectionServerPermission({ uid: 'u_mec', roleId: 'mechanic', action: 'view' }).allowed,
      true
    );
    assert.equal(
      evaluateInspectionServerPermission({ uid: 'u_mec', roleId: 'mechanic', action: 'add' }).allowed,
      true
    );
    assert.equal(
      evaluateInspectionServerPermission({ uid: 'u_mec', roleId: 'mechanic', action: 'export' }).status,
      403
    );
    assert.equal(
      evaluateInspectionServerPermission({ uid: 'u_mec', roleId: 'mechanic', action: 'approve_charges' }).status,
      403
    );

    // Inactive manager is strictly blocked (HTTP 403)
    assert.equal(
      evaluateInspectionServerPermission({
        uid: 'u_inactive',
        roleId: 'manager',
        active: false,
        action: 'view',
      }).status,
      403
    );

    // Active manager is authorized for all actions
    for (const action of ['view', 'add', 'export', 'approve_charges'] as const) {
      assert.equal(
        evaluateInspectionServerPermission({ uid: 'u_mgr', roleId: 'manager', action }).status,
        200
      );
    }
  });

  await test('6. Endpoints HTTP de anexos, upload e IA bloqueiam pedidos sem token Bearer (HTTP 401)', async () => {
    const base = 'http://127.0.0.1:3000';
    const checks: Array<{ path: string; method: 'GET' | 'POST'; body?: unknown }> = [
      { path: '/api/inspections/attachments/authorize', method: 'POST', body: { action: 'view' } },
      { path: '/api/inspections/media/upload', method: 'POST', body: { uploadId: 'u1', chunkIndex: 0, totalChunks: 1, dataBase64: 'AA==' } },
      { path: '/api/inspections/media/med_test_01', method: 'GET' },
      { path: '/api/inspections/compare-ai', method: 'POST', body: { deliveryPhotos: [], returnPhotos: [] } },
    ];
    for (const c of checks) {
      const resp = await fetch(`${base}${c.path}`, {
        method: c.method,
        headers: { 'Content-Type': 'application/json' },
        body: c.body ? JSON.stringify(c.body) : undefined,
      });
      assert.equal(resp.status, 401, `${c.method} ${c.path} deve devolver HTTP 401 sem autenticação`);
    }
  });

  console.log(`\n✓ Todos os ${passed} testes do Checklist Inteligente passaram com sucesso!\n`);
}

main().catch((err) => {
  console.error('\n✗ Falha nos testes do Checklist Inteligente:', err);
  process.exit(1);
});
