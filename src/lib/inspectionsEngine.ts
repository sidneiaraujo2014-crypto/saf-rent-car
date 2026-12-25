import {
  Contract,
  InspectionAiQualityWarning,
  InspectionChargeProposal,
  InspectionDamageMarker,
  InspectionGuidedZone,
  InspectionItemCondition,
  InspectionMediaAttachment,
  InspectionViewPhoto,
  RoleDefinition,
  VehicleInspection,
  VehicleViewKey,
} from '../types/erp';
import { hasModulePermission } from './rbac';

export interface GuidedZoneDefinition {
  zone: InspectionGuidedZone;
  view: VehicleViewKey;
  label: string;
  shortLabel: string;
  guidance: string;
  requiredForReliableAi: boolean;
}

export const GUIDED_CAPTURE_ZONES: GuidedZoneDefinition[] = [
  {
    zone: 'front',
    view: 'front',
    label: 'Frente da Viatura',
    shortLabel: 'Frente',
    guidance: 'Capô, para-choques frontal, grelha, faróis e matrícula.',
    requiredForReliableAi: true,
  },
  {
    zone: 'rear',
    view: 'rear',
    label: 'Traseira da Viatura',
    shortLabel: 'Traseira',
    guidance: 'Mala, para-choques traseiro, farolins e matrícula traseira.',
    requiredForReliableAi: true,
  },
  {
    zone: 'left',
    view: 'left',
    label: 'Lateral Esquerda',
    shortLabel: 'Lado Esq.',
    guidance: 'Guarda-lamas, portas esquerdas, espelho e embaladeira.',
    requiredForReliableAi: true,
  },
  {
    zone: 'right',
    view: 'right',
    label: 'Lateral Direita',
    shortLabel: 'Lado Dir.',
    guidance: 'Guarda-lamas, portas direitas, espelho e tampa combustível.',
    requiredForReliableAi: true,
  },
  {
    zone: 'interior',
    view: 'interior',
    label: 'Interior e Estofos',
    shortLabel: 'Interior',
    guidance: 'Bancos dianteiros/traseiros, tapetes, consola e limpeza geral.',
    requiredForReliableAi: false,
  },
  {
    zone: 'dashboard',
    view: 'interior',
    label: 'Painel / Odómetro',
    shortLabel: 'Painel',
    guidance: 'Foto legível do conta-quilómetros, nível combustível/carga e luzes de aviso.',
    requiredForReliableAi: false,
  },
  {
    zone: 'tires_rims',
    view: 'right',
    label: 'Pneus e Jantes',
    shortLabel: 'Pneus/Jantes',
    guidance: 'Estado dos 4 pneus, pisos e eventuais riscos nas jantes.',
    requiredForReliableAi: false,
  },
];

export const ZONE_LABEL_MAP: Record<string, string> = {
  front: 'Frente',
  rear: 'Traseira',
  left: 'Lado Esquerdo',
  right: 'Lado Direito',
  interior: 'Interior',
  dashboard: 'Painel / Odómetro',
  tires_rims: 'Pneus e Jantes',
  top: 'Tejadilho',
  damage_detail: 'Detalhe de Dano',
  walkaround_video: 'Vídeo 360° da Viatura',
};

export function resolvePhotoZone(photo: InspectionViewPhoto): InspectionGuidedZone {
  if (photo.zone) return photo.zone;
  if (photo.view === 'top') return 'front';
  return photo.view;
}

// =============================================================================
// RESUMABLE UPLOAD QUEUE & INTERRUPTED VIDEO RECOVERY
// =============================================================================

export interface UploadQueueItem {
  id: string;
  name: string;
  kind: 'photo' | 'video';
  zone: InspectionGuidedZone;
  targetMarkerId?: string;
  mimeType: string;
  sizeBytes: number;
  totalChunks: number;
  uploadedChunks: number;
  progress: number; // 0-100
  status: 'queued' | 'uploading' | 'saved' | 'failed';
  errorMessage?: string;
  retryCount: number;
  mediaKey?: string;
  dataUrl?: string;
  savedAt?: string;
}

export const UPLOAD_CHUNK_BYTES = 256 * 1024; // 256 KB per chunk for reliable mobile recovery

export function createUploadQueueItem(params: {
  id?: string;
  name: string;
  kind: 'photo' | 'video';
  zone: InspectionGuidedZone;
  targetMarkerId?: string;
  mimeType: string;
  sizeBytes: number;
  chunkBytes?: number;
}): UploadQueueItem {
  const chunkSize = params.chunkBytes || UPLOAD_CHUNK_BYTES;
  const totalChunks = Math.max(1, Math.ceil(Math.max(1, params.sizeBytes) / chunkSize));
  return {
    id: params.id || `upl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: params.name,
    kind: params.kind,
    zone: params.zone,
    targetMarkerId: params.targetMarkerId,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    totalChunks,
    uploadedChunks: 0,
    progress: 0,
    status: 'queued',
    retryCount: 0,
  };
}

export function markUploadChunkProgress(
  queue: UploadQueueItem[],
  itemId: string,
  uploadedChunks: number
): UploadQueueItem[] {
  return queue.map((item) => {
    if (item.id !== itemId) return item;
    const bounded = Math.min(item.totalChunks, Math.max(0, uploadedChunks));
    const pct = Math.min(99, Math.round((bounded / item.totalChunks) * 100));
    return {
      ...item,
      uploadedChunks: bounded,
      progress: pct,
      status: 'uploading',
      errorMessage: undefined,
    };
  });
}

export function markUploadItemFailed(
  queue: UploadQueueItem[],
  itemId: string,
  errorMessage: string
): UploadQueueItem[] {
  return queue.map((item) =>
    item.id === itemId
      ? {
          ...item,
          status: 'failed',
          errorMessage: errorMessage || 'Ligação interrompida durante o envio.',
        }
      : item
  );
}

export function prepareUploadItemRetry(
  queue: UploadQueueItem[],
  itemId: string
): UploadQueueItem[] {
  return queue.map((item) =>
    item.id === itemId
      ? {
          ...item,
          status: 'uploading',
          errorMessage: undefined,
          retryCount: item.retryCount + 1,
        }
      : item
  );
}

export function markUploadItemSaved(
  queue: UploadQueueItem[],
  itemId: string,
  savedPayload: { mediaKey?: string; dataUrl?: string; savedAt?: string }
): UploadQueueItem[] {
  return queue.map((item) =>
    item.id === itemId
      ? {
          ...item,
          uploadedChunks: item.totalChunks,
          progress: 100,
          status: 'saved',
          errorMessage: undefined,
          mediaKey: savedPayload.mediaKey || item.mediaKey,
          dataUrl: savedPayload.dataUrl || item.dataUrl,
          savedAt: savedPayload.savedAt || new Date().toISOString(),
        }
      : item
  );
}

export function summarizeUploadQueue(queue: UploadQueueItem[]): {
  total: number;
  saved: number;
  uploading: number;
  failed: number;
  canFinalize: boolean;
  blockingMessage?: string;
} {
  const total = queue.length;
  const saved = queue.filter((i) => i.status === 'saved').length;
  const uploading = queue.filter((i) => i.status === 'uploading' || i.status === 'queued').length;
  const failed = queue.filter((i) => i.status === 'failed').length;
  const canFinalize = uploading === 0 && failed === 0;
  let blockingMessage: string | undefined;
  if (failed > 0) {
    blockingMessage = `Existem ${failed} anexo(s) com envio interrompido/falhado. Repita o envio ou remova-os antes de finalizar a vistoria.`;
  } else if (uploading > 0) {
    blockingMessage = `Aguarde a conclusão de ${uploading} envio(s) em progresso antes de finalizar.`;
  }
  return { total, saved, uploading, failed, canFinalize, blockingMessage };
}

/**
 * Executes a resumable chunked upload for a photo/video buffer (works in browser & Node tests).
 * Resumes from `item.uploadedChunks` so an interrupted video upload never restarts from 0%.
 */
export async function runResumableChunkUpload(params: {
  item: UploadQueueItem;
  sendChunk: (chunkIndex: number, totalChunks: number) => Promise<{ mediaKey?: string; dataUrl?: string }>;
  onProgress?: (uploadedChunks: number, progressPct: number) => void;
}): Promise<{
  item: UploadQueueItem;
  resumedFromChunk: number;
}> {
  const resumedFromChunk = params.item.uploadedChunks;
  let current: UploadQueueItem = {
    ...params.item,
    status: 'uploading',
    errorMessage: undefined,
  };

  try {
    let lastResult: { mediaKey?: string; dataUrl?: string } = {};
    for (let idx = current.uploadedChunks; idx < current.totalChunks; idx += 1) {
      lastResult = await params.sendChunk(idx, current.totalChunks);
      current = {
        ...current,
        uploadedChunks: idx + 1,
        progress: Math.min(99, Math.round(((idx + 1) / current.totalChunks) * 100)),
      };
      params.onProgress?.(current.uploadedChunks, current.progress);
    }
    return {
      resumedFromChunk,
      item: {
        ...current,
        progress: 100,
        status: 'saved',
        mediaKey: lastResult.mediaKey || current.mediaKey,
        dataUrl: lastResult.dataUrl || current.dataUrl,
        savedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      resumedFromChunk,
      item: {
        ...current,
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Envio interrompido.',
      },
    };
  }
}

// =============================================================================
// SIDE-BY-SIDE ZONE COMPARISON & PRE-EXISTING VS NEW DAMAGE CLASSIFICATION
// =============================================================================

export interface ZoneComparisonPair {
  zone: InspectionGuidedZone;
  label: string;
  view: VehicleViewKey;
  deliveryPhotos: InspectionViewPhoto[];
  returnPhotos: InspectionViewPhoto[];
  status: 'comparable' | 'missing_delivery' | 'missing_return' | 'missing_both';
}

export function buildZoneComparisonPairs(
  delivery?: Pick<VehicleInspection, 'viewPhotos'>,
  returnInspection?: Pick<VehicleInspection, 'viewPhotos'>
): ZoneComparisonPair[] {
  return GUIDED_CAPTURE_ZONES.map((def) => {
    const dPhotos = (delivery?.viewPhotos || []).filter(
      (p) => resolvePhotoZone(p) === def.zone
    );
    const rPhotos = (returnInspection?.viewPhotos || []).filter(
      (p) => resolvePhotoZone(p) === def.zone
    );
    const status: ZoneComparisonPair['status'] =
      dPhotos.length > 0 && rPhotos.length > 0
        ? 'comparable'
        : dPhotos.length === 0 && rPhotos.length === 0
          ? 'missing_both'
          : dPhotos.length === 0
            ? 'missing_delivery'
            : 'missing_return';

    return {
      zone: def.zone,
      label: def.label,
      view: def.view,
      deliveryPhotos: dPhotos,
      returnPhotos: rPhotos,
      status,
    };
  });
}

export function isMatchingPreviousDamage(
  prev: InspectionDamageMarker,
  curr: InspectionDamageMarker
): boolean {
  if (prev.view !== curr.view) return false;
  if (prev.damageType !== curr.damageType) return false;
  const dist = Math.hypot((prev.x || 0) - (curr.x || 0), (prev.y || 0) - (curr.y || 0));
  if (dist <= 12) return true;
  // Also match if same zone & near-identical normalized description
  const a = (prev.description || '').trim().toLowerCase();
  const b = (curr.description || '').trim().toLowerCase();
  return Boolean(a && b && a.length >= 6 && (a === b || a.includes(b) || b.includes(a)));
}

export interface SmartInspectionComparisonResult {
  kmDriven: number;
  fuelDeltaPct: number;
  batteryDeltaPct?: number;
  cleanlinessRegressed: boolean;
  regressedChecklistItems: Array<{ key: string; before: InspectionItemCondition; after: InspectionItemCondition }>;
  zonePairs: ZoneComparisonPair[];
  preExistingDamages: InspectionDamageMarker[];
  newDamages: InspectionDamageMarker[];
  localQualityWarnings: InspectionAiQualityWarning[];
  reliablePhotoCoverage: boolean;
  proposedCharges: InspectionChargeProposal[];
}

const CLEAN_RANK: Record<VehicleInspection['cleanlinessState'], number> = {
  clean: 0,
  normal: 1,
  dirty: 2,
  very_dirty: 3,
};

const COND_RANK: Record<InspectionItemCondition, number> = {
  ok: 0,
  attention: 1,
  damaged: 2,
  missing: 3,
};

export function compareInspectionsSmart(params: {
  delivery: VehicleInspection;
  returnInspection: Pick<
    VehicleInspection,
    | 'odometerKm'
    | 'fuelLevelPct'
    | 'batteryLevelPct'
    | 'cleanlinessState'
    | 'checklist'
    | 'damageMarkers'
    | 'viewPhotos'
  >;
  contract?: Contract | null;
}): SmartInspectionComparisonResult {
  const { delivery, returnInspection, contract } = params;
  const kmDriven = Math.max(0, (Number(returnInspection.odometerKm) || 0) - (Number(delivery.odometerKm) || 0));
  const fuelDeltaPct = (Number(returnInspection.fuelLevelPct) || 0) - (Number(delivery.fuelLevelPct) || 0);
  const batteryDeltaPct =
    returnInspection.batteryLevelPct !== undefined && delivery.batteryLevelPct !== undefined
      ? Number(returnInspection.batteryLevelPct) - Number(delivery.batteryLevelPct)
      : undefined;
  const cleanlinessRegressed =
    CLEAN_RANK[returnInspection.cleanlinessState || 'clean'] > CLEAN_RANK[delivery.cleanlinessState || 'clean'];

  const regressedChecklistItems: SmartInspectionComparisonResult['regressedChecklistItems'] = [];
  const allKeys = new Set([
    ...Object.keys(delivery.checklist || {}),
    ...Object.keys(returnInspection.checklist || {}),
  ]);
  for (const key of allKeys) {
    const before = delivery.checklist?.[key] || 'ok';
    const after = returnInspection.checklist?.[key] || 'ok';
    if (COND_RANK[after] > COND_RANK[before]) {
      regressedChecklistItems.push({ key, before, after });
    }
  }

  const preExistingDamages: InspectionDamageMarker[] = [];
  const newDamages: InspectionDamageMarker[] = [];

  for (const dm of returnInspection.damageMarkers || []) {
    const matched =
      dm.preExisting === true ||
      (delivery.damageMarkers || []).some((prev) => isMatchingPreviousDamage(prev, dm));
    if (matched) {
      preExistingDamages.push({ ...dm, preExisting: true });
    } else {
      newDamages.push({ ...dm, preExisting: false });
    }
  }

  const zonePairs = buildZoneComparisonPairs(delivery, returnInspection);
  const localQualityWarnings: InspectionAiQualityWarning[] = [];
  let comparableCriticalZones = 0;

  for (const def of GUIDED_CAPTURE_ZONES) {
    const pair = zonePairs.find((p) => p.zone === def.zone);
    if (!pair) continue;
    if (pair.status === 'comparable') {
      if (def.requiredForReliableAi) comparableCriticalZones += 1;
    } else if (def.requiredForReliableAi) {
      localQualityWarnings.push({
        id: `warn_missing_${def.zone}`,
        zone: def.zone,
        issue: 'missing_photos',
        severity: 'warning',
        message:
          pair.status === 'missing_delivery'
            ? `Falta foto de entrega na zona "${def.label}" — comparação visual limitada nesta zona.`
            : pair.status === 'missing_return'
              ? `Falta foto de devolução na zona "${def.label}" — adicione foto para comparação fiável.`
              : `Sem fotos de entrega e devolução na zona "${def.label}" — comparação IA impossível nesta zona.`,
      });
    }
  }

  const reliablePhotoCoverage = comparableCriticalZones >= 2 && localQualityWarnings.length === 0;

  // Build approval-gated charge proposals (ALWAYS start as pending_approval!)
  const proposedCharges: InspectionChargeProposal[] = [];

  if (contract && contract.kmPolicy === 'limited' && (contract.includedKm || 0) > 0 && kmDriven > (contract.includedKm || 0)) {
    const extraKm = kmDriven - (contract.includedKm || 0);
    const rate = contract.extraKmRate || 0.25;
    proposedCharges.push({
      id: 'chg_extra_km',
      code: 'extra_km',
      label: `Quilómetros Extra (${extraKm} km)`,
      description: `${kmDriven} km percorridos vs limite de ${contract.includedKm} km (${rate.toFixed(2)} €/km).`,
      amount: Math.round(extraKm * rate * 100) / 100,
      target: 'finance',
      approvalStatus: 'pending_approval',
    });
  }

  if (fuelDeltaPct <= -10) {
    const missingPct = Math.abs(fuelDeltaPct);
    const estCost = Math.round(missingPct * 1.1 * 100) / 100;
    proposedCharges.push({
      id: 'chg_fuel',
      code: 'fuel',
      label: `Diferença de Combustível (-${missingPct}%)`,
      description: `Entrega ${delivery.fuelLevelPct}% → Devolução ${returnInspection.fuelLevelPct}%.`,
      amount: estCost,
      target: 'deposit',
      approvalStatus: 'pending_approval',
    });
  }

  if (cleanlinessRegressed && (returnInspection.cleanlinessState === 'dirty' || returnInspection.cleanlinessState === 'very_dirty')) {
    proposedCharges.push({
      id: 'chg_cleaning',
      code: 'cleaning',
      label:
        returnInspection.cleanlinessState === 'very_dirty'
          ? 'Limpeza Profunda / Higienização'
          : 'Limpeza Extra da Viatura',
      description: `Estado de limpeza agravou de "${delivery.cleanlinessState}" para "${returnInspection.cleanlinessState}".`,
      amount: returnInspection.cleanlinessState === 'very_dirty' ? 75 : 35,
      target: 'deposit',
      approvalStatus: 'pending_approval',
    });
  }

  if (newDamages.length > 0) {
    const estimatedDamageCost = newDamages.reduce(
      (sum, d) => sum + (d.severity === 'high' ? 350 : d.severity === 'medium' ? 180 : 90),
      0
    );
    proposedCharges.push({
      id: 'chg_damage',
      code: 'damage',
      label: `Novos Danos Detetados (${newDamages.length})`,
      description: newDamages
        .map((d) => `${ZONE_LABEL_MAP[d.zone || d.view] || d.view}: ${d.description || d.damageType}`)
        .join(' · ')
        .slice(0, 240),
      amount: estimatedDamageCost,
      target: 'deposit',
      approvalStatus: 'pending_approval',
    });
  }

  return {
    kmDriven,
    fuelDeltaPct,
    batteryDeltaPct,
    cleanlinessRegressed,
    regressedChecklistItems,
    zonePairs,
    preExistingDamages,
    newDamages,
    localQualityWarnings,
    reliablePhotoCoverage,
    proposedCharges,
  };
}

// =============================================================================
// APPROVAL GATE FOR POSTING EXTRA CHARGES TO FINANCE / DEPOSIT
// =============================================================================

export function approveInspectionChargeProposal(params: {
  proposals: InspectionChargeProposal[];
  proposalId: string;
  decision: 'approved' | 'rejected';
  approverName: string;
  approverRole: RoleDefinition;
  adjustedAmount?: number;
  target?: 'finance' | 'deposit';
  note?: string;
}): { allowed: boolean; reason?: string; proposals: InspectionChargeProposal[] } {
  const canApprove =
    hasModulePermission(params.approverRole, 'inspections', 'approve') ||
    hasModulePermission(params.approverRole, 'finance', 'approve') ||
    hasModulePermission(params.approverRole, 'deposits', 'authorize_deposit_refund');

  if (!canApprove) {
    return {
      allowed: false,
      reason: 'Acesso negado: o perfil não tem permissão para aprovar cobranças de vistoria.',
      proposals: params.proposals,
    };
  }

  const nowIso = new Date().toISOString();
  const next = params.proposals.map((p) => {
    if (p.id !== params.proposalId) return p;
    return {
      ...p,
      amount:
        params.adjustedAmount !== undefined
          ? Math.max(0, Math.round(params.adjustedAmount * 100) / 100)
          : p.amount,
      target: params.target || p.target,
      approvalStatus: params.decision,
      approvedBy: params.approverName,
      approvedAt: nowIso,
      approvalNote: params.note?.trim() || undefined,
    };
  });

  return { allowed: true, proposals: next };
}

export function canPostInspectionChargeToLedger(proposal: InspectionChargeProposal): {
  allowed: boolean;
  reason?: string;
} {
  if (proposal.approvalStatus !== 'approved') {
    return {
      allowed: false,
      reason: `A cobrança "${proposal.label}" só pode entrar no Financeiro ou na Caução após aprovação autorizada.`,
    };
  }
  if (proposal.postedTransactionId || proposal.postedDepositDeductionId) {
    return {
      allowed: false,
      reason: `A cobrança "${proposal.label}" já foi lançada (idempotência garantida).`,
    };
  }
  if (proposal.amount <= 0) {
    return {
      allowed: false,
      reason: `O valor da cobrança "${proposal.label}" deve ser superior a zero.`,
    };
  }
  return { allowed: true };
}

// =============================================================================
// IMMUTABLE SIGNED VERSIONING (CORRECTION CREATES NEW VERSION)
// =============================================================================

export function computeInspectionSignatureHash(ins: Pick<
  VehicleInspection,
  'inspectionNumber' | 'vehiclePlate' | 'odometerKm' | 'fuelLevelPct' | 'damageMarkers' | 'signedAt'
>): string {
  const raw = JSON.stringify({
    n: ins.inspectionNumber,
    p: ins.vehiclePlate,
    km: ins.odometerKm,
    f: ins.fuelLevelPct,
    d: (ins.damageMarkers || []).map((m) => `${m.view}:${m.damageType}:${m.x}:${m.y}:${m.description}`),
    s: ins.signedAt || '',
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `VST-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.toUpperCase();
}

export function buildInspectionCorrectionVersion(params: {
  original: VehicleInspection;
  correctedBy: string;
  correctionReason: string;
  overrides?: Partial<VehicleInspection>;
}): Omit<VehicleInspection, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> {
  const reason = params.correctionReason.trim();
  if (!reason) {
    throw new Error('O motivo da correção é obrigatório para criar uma nova versão da vistoria.');
  }
  const {
    id: _oldId,
    ownerId: _o,
    createdAt: _c,
    updatedAt: _u,
    supersededById: _sup,
    signedAt: _signed,
    signedSnapshotHash: _hash,
    clientSignatureUrl: _csig,
    staffSignatureUrl: _ssig,
    ...rest
  } = params.original;

  const nextVersion = (params.original.version || 1) + 1;
  return {
    ...rest,
    ...(params.overrides || {}),
    version: nextVersion,
    previousVersionId: params.original.id,
    correctionReason: reason,
    correctedBy: params.correctedBy,
    correctedAt: new Date().toISOString(),
    status: 'draft',
  };
}

// =============================================================================
// BACKUP MANIFEST FOR INSPECTION PHOTOS & VIDEOS
// =============================================================================

export interface InspectionBackupMediaEntry {
  inspectionId: string;
  inspectionNumber: string;
  contractNumber?: string;
  vehiclePlate: string;
  kind: 'photo' | 'video';
  zone: string;
  name: string;
  mediaKey?: string;
  hasInlineData: boolean;
  sizeBytes?: number;
  uploadedAt: string;
}

export function collectInspectionMediaForBackup(
  inspections: VehicleInspection[]
): InspectionBackupMediaEntry[] {
  const entries: InspectionBackupMediaEntry[] = [];
  for (const ins of inspections) {
    for (const vp of ins.viewPhotos || []) {
      entries.push({
        inspectionId: ins.id,
        inspectionNumber: ins.inspectionNumber,
        contractNumber: ins.contractNumber,
        vehiclePlate: ins.vehiclePlate,
        kind: 'photo',
        zone: resolvePhotoZone(vp),
        name: vp.name || `${resolvePhotoZone(vp)}.jpg`,
        mediaKey: vp.mediaKey,
        hasInlineData: Boolean(vp.dataUrl),
        sizeBytes: vp.sizeBytes,
        uploadedAt: vp.uploadedAt,
      });
    }
    for (const vid of ins.walkaroundVideos || []) {
      entries.push({
        inspectionId: ins.id,
        inspectionNumber: ins.inspectionNumber,
        contractNumber: ins.contractNumber,
        vehiclePlate: ins.vehiclePlate,
        kind: 'video',
        zone: vid.zone || 'walkaround_video',
        name: vid.name,
        mediaKey: vid.mediaKey,
        hasInlineData: Boolean(vid.dataUrl),
        sizeBytes: vid.sizeBytes,
        uploadedAt: vid.uploadedAt,
      });
    }
    for (const dm of ins.damageMarkers || []) {
      for (const m of dm.media || []) {
        entries.push({
          inspectionId: ins.id,
          inspectionNumber: ins.inspectionNumber,
          contractNumber: ins.contractNumber,
          vehiclePlate: ins.vehiclePlate,
          kind: m.kind,
          zone: dm.zone || dm.view,
          name: m.name,
          mediaKey: m.mediaKey,
          hasInlineData: Boolean(m.dataUrl),
          sizeBytes: m.sizeBytes,
          uploadedAt: m.uploadedAt,
        });
      }
    }
  }
  return entries;
}
