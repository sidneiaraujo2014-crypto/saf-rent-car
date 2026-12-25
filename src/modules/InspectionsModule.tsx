import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Columns2,
  Edit3,
  FileDown,
  Fuel,
  GitBranch,
  HardDriveDownload,
  History,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { SignaturePad } from '../components/SignaturePad';
import {
  DAMAGE_TYPE_META,
  VEHICLE_VIEWS,
  VehicleDamageMap,
} from '../components/VehicleDamageMap';
import { useErp } from '../context/ErpContext';
import { exportInspectionPDF } from '../lib/exportUtils';
import {
  GUIDED_CAPTURE_ZONES,
  UPLOAD_CHUNK_BYTES,
  UploadQueueItem,
  ZONE_LABEL_MAP,
  approveInspectionChargeProposal,
  compareInspectionsSmart,
  createUploadQueueItem,
  markUploadChunkProgress,
  markUploadItemFailed,
  markUploadItemSaved,
  prepareUploadItemRetry,
  resolvePhotoZone,
  summarizeUploadQueue,
} from '../lib/inspectionsEngine';
import { compressImageToDataUrl } from '../lib/validators';
import { formatVehicleFuelDisplay } from '../lib/vehicles';
import {
  DamageType,
  InspectionAiQualityWarning,
  InspectionAiSuggestion,
  InspectionChargeProposal,
  InspectionDamageMarker,
  InspectionGuidedZone,
  InspectionItemCondition,
  InspectionMediaAttachment,
  InspectionType,
  InspectionViewPhoto,
  ModuleId,
  VehicleInspection,
  VehicleViewKey,
} from '../types/erp';

interface InspectionsModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const CHECKLIST_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'documents', label: 'Documentos (DUA / Seguro / IPO)' },
  { key: 'keys', label: 'Chaves / Comando' },
  { key: 'tires', label: 'Pneus' },
  { key: 'rims', label: 'Jantes' },
  { key: 'glass', label: 'Vidros / Para-brisas' },
  { key: 'mirrors', label: 'Espelhos Retrovisores' },
  { key: 'lights', label: 'Faróis / Iluminação' },
  { key: 'bumpers', label: 'Para-choques' },
  { key: 'doors', label: 'Portas e Fechaduras' },
  { key: 'seats', label: 'Bancos / Estofos' },
  { key: 'interior', label: 'Interior / Tablier' },
  { key: 'engine', label: 'Motor / Níveis Fluidos' },
  { key: 'accessories', label: 'Acessórios / Rádio / AC' },
  { key: 'triangle', label: 'Triângulo de Sinalização' },
  { key: 'vest', label: 'Colete Refletor' },
  { key: 'repair_kit', label: 'Kit de Reparação / Pneu Suplente' },
  { key: 'odors_clean', label: 'Limpeza Geral / Sem Odores' },
];

const CONDITION_META: Record<
  InspectionItemCondition,
  { label: string; score: number; btnActive: string }
> = {
  ok: { label: 'OK', score: 0, btnActive: 'bg-emerald-600 text-white border-emerald-600' },
  attention: { label: 'Atenção', score: 1, btnActive: 'bg-amber-500 text-zinc-950 border-amber-500' },
  damaged: { label: 'Danificado', score: 2, btnActive: 'bg-red-600 text-white border-red-600' },
  missing: {
    label: 'Em Falta',
    score: 3,
    btnActive: 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-200 dark:text-zinc-950',
  },
};

const CLEANLINESS_LABELS: Record<VehicleInspection['cleanlinessState'], string> = {
  clean: 'Limpa',
  normal: 'Normal',
  dirty: 'Suja',
  very_dirty: 'Muito Suja (Limpeza Extra)',
};

const SUBSTITUTION_LABELS: Record<NonNullable<VehicleInspection['substitutionLeg']>, string> = {
  initial: 'Viatura Principal do Contrato',
  return_original: 'Troca — Devolução da Viatura Original',
  delivery_replacement: 'Troca — Entrega da Viatura Substituta',
};

const defaultChecklist = (): Record<string, InspectionItemCondition> => {
  const out: Record<string, InspectionItemCondition> = {};
  for (const it of CHECKLIST_ITEMS) out[it.key] = 'ok';
  return out;
};

const nowLocalDateTime = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

async function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Falha ao ler bloco do ficheiro.'));
    reader.readAsDataURL(blob);
  });
}

export const InspectionsModule: React.FC<InspectionsModuleProps> = ({
  initialFilter,
  highlightId,
  onNavigateModule,
}) => {
  const {
    inspections,
    vehicles,
    clients,
    contracts,
    activeCompany,
    userProfile,
    currentRole,
    customRoles,
    hasPermission,
    getIdToken,
    checkVehicleInsuranceCoverage,
    saveInspection,
    authorizeInspectionServerAction,
    createInspectionCorrectionVersion,
    postApprovedInspectionCharge,
    deleteInspection,
  } = useErp();

  const canCreate = hasPermission('inspections', 'create');
  const canEdit = hasPermission('inspections', 'edit');
  const canDelete = hasPermission('inspections', 'delete');
  const canApproveCharges =
    hasPermission('inspections', 'approve') ||
    hasPermission('finance', 'approve') ||
    hasPermission('deposits', 'authorize_deposit_refund');

  const [mode, setMode] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showComparePanel, setShowComparePanel] = useState<boolean>(true);

  // Core inspection state
  const [inspectionNumber, setInspectionNumber] = useState('');
  const [inspectionType, setInspectionType] = useState<InspectionType>('delivery');
  const [substitutionLeg, setSubstitutionLeg] =
    useState<NonNullable<VehicleInspection['substitutionLeg']>>('initial');
  const [linkedDeliveryId, setLinkedDeliveryId] = useState('');
  const [contractId, setContractId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [clientId, setClientId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [staffName, setStaffName] = useState(userProfile?.displayName || '');
  const [dateTime, setDateTime] = useState(nowLocalDateTime());
  const [locationAuthorized, setLocationAuthorized] = useState(false);
  const [locationAddress, setLocationAddress] = useState(activeCompany.city || 'Braga, Portugal');
  const [locationLat, setLocationLat] = useState<number | undefined>(undefined);
  const [locationLng, setLocationLng] = useState<number | undefined>(undefined);
  const [odometerKm, setOdometerKm] = useState(0);
  const [fuelLevelPct, setFuelLevelPct] = useState(100);
  const [showBattery, setShowBattery] = useState(false);
  const [batteryLevelPct, setBatteryLevelPct] = useState(100);
  const [cleanlinessState, setCleanlinessState] =
    useState<VehicleInspection['cleanlinessState']>('clean');
  const [checklist, setChecklist] =
    useState<Record<string, InspectionItemCondition>>(defaultChecklist);
  const [activeView, setActiveView] = useState<VehicleViewKey>('front');
  const [activeGuidedZone, setActiveGuidedZone] = useState<InspectionGuidedZone>('front');
  const [damageMarkers, setDamageMarkers] = useState<InspectionDamageMarker[]>([]);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [viewPhotos, setViewPhotos] = useState<InspectionViewPhoto[]>([]);
  const [walkaroundVideos, setWalkaroundVideos] = useState<InspectionMediaAttachment[]>([]);
  const [aiSuggestions, setAiSuggestions] = useState<InspectionAiSuggestion[]>([]);
  const [aiQualityWarnings, setAiQualityWarnings] = useState<InspectionAiQualityWarning[]>([]);
  const [aiSummary, setAiSummary] = useState<string>('');
  const [chargeProposals, setChargeProposals] = useState<InspectionChargeProposal[]>([]);
  const [observations, setObservations] = useState('');
  const [clientSignatureUrl, setClientSignatureUrl] = useState('');
  const [staffSignatureUrl, setStaffSignatureUrl] = useState('');
  const [backupExportedAt, setBackupExportedAt] = useState<string | undefined>(undefined);
  const [sendAuthorized, setSendAuthorized] = useState(false);
  const [status, setStatus] = useState<'draft' | 'completed'>('draft');
  const [attachmentsConfirmed, setAttachmentsConfirmed] = useState(false);

  // Resumable upload queue + file store for retry
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const uploadFileStoreRef = useRef<Map<string, File>>(new Map());

  // AI inline editing state
  const [editingAiId, setEditingAiId] = useState<string | null>(null);
  const [editingAiDraft, setEditingAiDraft] = useState<{
    description: string;
    damageType: DamageType;
    severity: 'low' | 'medium' | 'high';
  } | null>(null);

  // Correction modal state for immutable signed inspections
  const [showCorrectionModal, setShowCorrectionModal] = useState(false);
  const [correctionReasonInput, setCorrectionReasonInput] = useState('');
  const [creatingCorrection, setCreatingCorrection] = useState(false);

  // Authorized Video Player modal state
  const [activeVideoModal, setActiveVideoModal] = useState<{
    name: string;
    objectUrl: string;
    revokeOnClose: boolean;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [postingChargeId, setPostingChargeId] = useState<string | null>(null);
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [inspectionSheetTab, setInspectionSheetTab] = useState<'form' | 'audit'>('form');

  const appliedFilterRef = useRef<string>('');

  const editingInspection = useMemo(
    () => (editingId ? inspections.find((i) => i.id === editingId) || null : null),
    [editingId, inspections]
  );

  const isSignedImmutable = Boolean(
    editingInspection?.signedAt && editingInspection?.status === 'completed'
  );

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId),
    [vehicles, vehicleId]
  );
  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId),
    [clients, clientId]
  );
  const selectedContract = useMemo(
    () => contracts.find((c) => c.id === contractId),
    [contracts, contractId]
  );

  // Eligible delivery inspections for comparison when doing a Return
  const candidateDeliveries = useMemo(() => {
    return inspections.filter(
      (i) =>
        i.inspectionType === 'delivery' &&
        !i.supersededById &&
        (!vehicleId || i.vehicleId === vehicleId) &&
        i.id !== editingId
    );
  }, [inspections, vehicleId, editingId]);

  const linkedDelivery = useMemo(
    () => inspections.find((i) => i.id === linkedDeliveryId),
    [inspections, linkedDeliveryId]
  );

  // Smart Side-by-Side Comparison Engine
  const smartComparison = useMemo(() => {
    if (inspectionType !== 'return' || !linkedDelivery) return null;
    return compareInspectionsSmart({
      delivery: linkedDelivery,
      returnInspection: {
        odometerKm: Number(odometerKm) || 0,
        fuelLevelPct: Number(fuelLevelPct) || 0,
        batteryLevelPct: showBattery ? Number(batteryLevelPct) || 0 : undefined,
        cleanlinessState,
        checklist,
        damageMarkers,
        viewPhotos,
      },
      contract: selectedContract || null,
    });
  }, [
    inspectionType,
    linkedDelivery,
    odometerKm,
    fuelLevelPct,
    showBattery,
    batteryLevelPct,
    cleanlinessState,
    checklist,
    damageMarkers,
    viewPhotos,
    selectedContract,
  ]);

  // Synchronize newly detected charge proposals while preserving existing approved/posted proposals
  useEffect(() => {
    if (!smartComparison) return;
    setChargeProposals((prev) => {
      const byCode = new Map(prev.map((p) => [p.code, p]));
      const merged: InspectionChargeProposal[] = [...prev];
      for (const proposed of smartComparison.proposedCharges) {
        if (!byCode.has(proposed.code)) {
          merged.push(proposed);
        } else {
          const existing = byCode.get(proposed.code)!;
          if (existing.approvalStatus === 'pending_approval' && !existing.postedTransactionId && !existing.postedDepositDeductionId) {
            const idx = merged.findIndex((x) => x.id === existing.id);
            if (idx >= 0) {
              merged[idx] = {
                ...existing,
                label: proposed.label,
                description: proposed.description,
                amount: proposed.amount,
              };
            }
          }
        }
      }
      return merged;
    });
  }, [smartComparison]);

  const uploadSummary = useMemo(() => summarizeUploadQueue(uploadQueue), [uploadQueue]);

  const generateNextInspectionNumber = () => {
    const year = new Date().getFullYear();
    const seq = inspections.length + 1;
    return `VST-${year}-${String(seq).padStart(4, '0')}`;
  };

  const openNewInspection = (
    prefillType: InspectionType = 'delivery',
    preset?: {
      contractId?: string;
      vehicleId?: string;
      substitutionLeg?: VehicleInspection['substitutionLeg'];
    }
  ) => {
    const ct = preset?.contractId ? contracts.find((c) => c.id === preset.contractId) : undefined;
    const targetVehId = preset?.vehicleId || ct?.vehicleId || vehicles[0]?.id || '';
    const veh = vehicles.find((v) => v.id === targetVehId);

    setEditingId(null);
    setInspectionNumber(generateNextInspectionNumber());
    setInspectionType(prefillType);
    setSubstitutionLeg(preset?.substitutionLeg || 'initial');
    setContractId(ct?.id || '');
    setVehicleId(targetVehId);
    setClientId(ct?.clientId || '');
    setDriverName(ct?.extraDriver?.name || ct?.clientName || '');
    setStaffName(userProfile?.displayName || '');
    setDateTime(nowLocalDateTime());
    setLocationAuthorized(false);
    setLocationAddress(activeCompany.city || 'Braga, Portugal');
    setLocationLat(undefined);
    setLocationLng(undefined);
    setOdometerKm(veh?.currentKm || 0);
    setFuelLevelPct(100);
    setShowBattery(
      veh?.fuelType === 'electric' ||
        veh?.fuelType === 'hybrid' ||
        veh?.fuelType === 'plugin_hybrid'
    );
    setBatteryLevelPct(100);
    setCleanlinessState('clean');
    setChecklist(defaultChecklist());
    setActiveView('front');
    setActiveGuidedZone('front');
    setDamageMarkers([]);
    setSelectedMarkerId(null);
    setViewPhotos([]);
    setWalkaroundVideos([]);
    setAiSuggestions([]);
    setAiQualityWarnings([]);
    setAiSummary('');
    setChargeProposals([]);
    setObservations('');
    setClientSignatureUrl('');
    setStaffSignatureUrl('');
    setBackupExportedAt(undefined);
    setSendAuthorized(false);
    setStatus('draft');
    setAttachmentsConfirmed(false);
    setUploadQueue([]);
    uploadFileStoreRef.current.clear();

    if (prefillType === 'return') {
      const matchingDelivery =
        inspections.find(
          (i) =>
            i.inspectionType === 'delivery' &&
            !i.supersededById &&
            ct &&
            i.contractId === ct.id &&
            i.vehicleId === targetVehId
        ) ||
        inspections.find(
          (i) => i.inspectionType === 'delivery' && !i.supersededById && i.vehicleId === targetVehId
        );
      setLinkedDeliveryId(matchingDelivery?.id || '');
      // Pre-load pre-existing delivery damages marked as preExisting so staff immediately see them!
      if (matchingDelivery && matchingDelivery.damageMarkers.length > 0) {
        setDamageMarkers(
          matchingDelivery.damageMarkers.map((dm) => ({
            ...dm,
            id: `pre_${dm.id}`,
            preExisting: true,
          }))
        );
      }
      setShowComparePanel(true);
    } else {
      setLinkedDeliveryId('');
    }

    setNotice(null);
    setMode('form');
  };

  const openEditInspection = (ins: VehicleInspection, focusCompare = false) => {
    setEditingId(ins.id);
    setInspectionNumber(ins.inspectionNumber);
    setInspectionType(ins.inspectionType);
    setSubstitutionLeg(ins.substitutionLeg || 'initial');
    setLinkedDeliveryId(ins.linkedDeliveryId || '');
    setContractId(ins.contractId || '');
    setVehicleId(ins.vehicleId);
    setClientId(ins.clientId || '');
    setDriverName(ins.driverName || '');
    setStaffName(ins.staffName);
    setDateTime(ins.dateTime || nowLocalDateTime());
    setLocationAuthorized(Boolean(ins.locationAuthorized));
    setLocationAddress(ins.locationAddress || '');
    setLocationLat(ins.locationLat);
    setLocationLng(ins.locationLng);
    setOdometerKm(ins.odometerKm || 0);
    setFuelLevelPct(ins.fuelLevelPct ?? 100);
    setShowBattery(ins.batteryLevelPct !== undefined);
    setBatteryLevelPct(ins.batteryLevelPct ?? 100);
    setCleanlinessState(ins.cleanlinessState || 'clean');
    setChecklist({ ...defaultChecklist(), ...(ins.checklist || {}) });
    setActiveView('front');
    setActiveGuidedZone('front');
    setDamageMarkers(ins.damageMarkers || []);
    setSelectedMarkerId(ins.damageMarkers?.[0]?.id || null);
    setViewPhotos(ins.viewPhotos || []);
    setWalkaroundVideos(ins.walkaroundVideos || []);
    setAiSuggestions(ins.aiSuggestions || []);
    setAiQualityWarnings(ins.aiQualityWarnings || []);
    setAiSummary(ins.aiSummary || '');
    setChargeProposals(ins.chargeProposals || []);
    setObservations(ins.observations || '');
    setClientSignatureUrl(ins.clientSignatureUrl || '');
    setStaffSignatureUrl(ins.staffSignatureUrl || '');
    setBackupExportedAt(ins.backupExportedAt);
    setSendAuthorized(Boolean(ins.whatsappAuthorized || ins.emailAuthorized));
    setStatus(ins.status);
    setAttachmentsConfirmed(ins.status === 'completed');
    setUploadQueue([]);
    uploadFileStoreRef.current.clear();
    setShowComparePanel(focusCompare || ins.inspectionType === 'return');
    setNotice(null);
    setMode('form');
  };

  // Consume deep-link navigation from Contracts ("Vistorias e Anexos") and Fleet Dossier
  useEffect(() => {
    if (!initialFilter) return;
    const key = JSON.stringify(initialFilter);
    if (appliedFilterRef.current === key) return;
    appliedFilterRef.current = key;

    const action = initialFilter.action;
    if (action === 'open_id' && initialFilter.inspectionId) {
      const target = inspections.find((i) => i.id === initialFilter.inspectionId);
      if (target) openEditInspection(target, initialFilter.focusCompare === '1');
      return;
    }
    if (action === 'new_delivery') {
      openNewInspection('delivery', {
        contractId: initialFilter.contractId,
        vehicleId: initialFilter.vehicleId,
        substitutionLeg:
          (initialFilter.substitutionLeg as VehicleInspection['substitutionLeg']) || 'initial',
      });
      return;
    }
    if (action === 'new_return') {
      openNewInspection('return', {
        contractId: initialFilter.contractId,
        vehicleId: initialFilter.vehicleId,
        substitutionLeg:
          (initialFilter.substitutionLeg as VehicleInspection['substitutionLeg']) || 'initial',
      });
      return;
    }
    if (action === 'compare' && initialFilter.contractId) {
      const ret = inspections.find(
        (i) =>
          i.contractId === initialFilter.contractId &&
          i.inspectionType === 'return' &&
          !i.supersededById
      );
      if (ret) {
        openEditInspection(ret, true);
      } else {
        openNewInspection('return', {
          contractId: initialFilter.contractId,
          vehicleId: initialFilter.vehicleId,
        });
      }
    }
  }, [initialFilter, inspections]);

  const handleContractChange = (newContractId: string) => {
    setContractId(newContractId);
    const ct = contracts.find((c) => c.id === newContractId);
    if (!ct) return;
    setVehicleId(ct.vehicleId);
    setClientId(ct.clientId);
    setDriverName(ct.extraDriver?.name || ct.clientName);
    const veh = vehicles.find((v) => v.id === ct.vehicleId);
    if (veh) {
      setOdometerKm(veh.currentKm || 0);
      setShowBattery(
        veh.fuelType === 'electric' ||
          veh.fuelType === 'hybrid' ||
          veh.fuelType === 'plugin_hybrid'
      );
    }
    if (inspectionType === 'return') {
      const matchingDelivery = inspections.find(
        (i) =>
          i.inspectionType === 'delivery' &&
          !i.supersededById &&
          i.contractId === ct.id &&
          i.vehicleId === ct.vehicleId
      );
      if (matchingDelivery) setLinkedDeliveryId(matchingDelivery.id);
    }
  };

  const handleVehicleSelect = (newVehId: string) => {
    setVehicleId(newVehId);
    const veh = vehicles.find((v) => v.id === newVehId);
    if (veh) {
      setOdometerKm(veh.currentKm || 0);
      setShowBattery(
        veh.fuelType === 'electric' ||
          veh.fuelType === 'hybrid' ||
          veh.fuelType === 'plugin_hybrid'
      );
    }
    if (inspectionType === 'return') {
      const latestDelivery = inspections.find(
        (i) =>
          i.inspectionType === 'delivery' &&
          !i.supersededById &&
          i.vehicleId === newVehId &&
          (!contractId || i.contractId === contractId)
      );
      if (latestDelivery) setLinkedDeliveryId(latestDelivery.id);
    }
  };

  const handleCaptureAuthorizedGps = () => {
    if (!navigator.geolocation) {
      setNotice({ kind: 'err', text: 'Geolocalização não suportada neste dispositivo.' });
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationLat(Math.round(pos.coords.latitude * 100000) / 100000);
        setLocationLng(Math.round(pos.coords.longitude * 100000) / 100000);
        setLocationAuthorized(true);
        setGeoLoading(false);
        setNotice({
          kind: 'ok',
          text: `Localização GPS capturada com autorização (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}).`,
        });
      },
      (err) => {
        setGeoLoading(false);
        setNotice({ kind: 'err', text: `Não foi possível obter GPS: ${err.message}` });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // =========================================================================
  // RESUMABLE CHUNKED VIDEO / ATTACHMENT UPLOADER
  // =========================================================================

  const executeChunkedUpload = async (item: UploadQueueItem, file: File) => {
    const token = await getIdToken();
    if (!token) {
      setUploadQueue((prev) =>
        markUploadItemFailed(prev, item.id, 'Sessão expirada. Volte a autenticar-se.')
      );
      return;
    }

    // Check server status to resume from the exact chunk already received
    let startChunk = item.uploadedChunks;
    try {
      const statusResp = await fetch(`/api/inspections/media/upload-status/${item.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (statusResp.ok) {
        const statusJson = (await statusResp.json()) as { receivedChunks?: number[] };
        if (Array.isArray(statusJson.receivedChunks)) {
          let contiguous = 0;
          const set = new Set(statusJson.receivedChunks);
          while (set.has(contiguous)) contiguous += 1;
          startChunk = Math.max(startChunk, contiguous);
        }
      }
    } catch {
      // Proceed from local chunk index
    }

    try {
      let assembledMediaKey: string | undefined;
      for (let idx = startChunk; idx < item.totalChunks; idx += 1) {
        const startByte = idx * UPLOAD_CHUNK_BYTES;
        const endByte = Math.min(file.size, startByte + UPLOAD_CHUNK_BYTES);
        const sliceBlob = file.slice(startByte, endByte);
        const dataBase64 = await readBlobAsBase64(sliceBlob);

        const resp = await fetch('/api/inspections/media/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            uploadId: item.id,
            chunkIndex: idx,
            totalChunks: item.totalChunks,
            fileName: file.name,
            mimeType: file.type || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
            zone: item.zone,
            inspectionId: editingId || inspectionNumber,
            dataBase64,
            roleId: userProfile?.role || 'employee',
            customRoles,
            active: userProfile?.active ?? true,
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as {
          completed?: boolean;
          mediaKey?: string;
          error?: string;
          reason?: string;
        };
        if (!resp.ok) {
          throw new Error(body.reason || body.error || `Erro HTTP ${resp.status} no envio.`);
        }
        setUploadQueue((prev) => markUploadChunkProgress(prev, item.id, idx + 1));
        if (body.completed && body.mediaKey) {
          assembledMediaKey = body.mediaKey;
        }
      }

      const savedAt = new Date().toISOString();
      setUploadQueue((prev) =>
        markUploadItemSaved(prev, item.id, { mediaKey: assembledMediaKey, savedAt })
      );

      if (item.kind === 'video') {
        const attachment: InspectionMediaAttachment = {
          id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          kind: 'video',
          dataUrl: assembledMediaKey ? `/api/inspections/media/${assembledMediaKey}` : '',
          mediaKey: assembledMediaKey,
          mimeType: file.type || 'video/mp4',
          sizeBytes: file.size,
          zone: item.zone,
          uploadStatus: 'saved',
          name: file.name,
          uploadedAt: savedAt,
        };
        if (item.targetMarkerId) {
          setDamageMarkers((prev) =>
            prev.map((m) =>
              m.id === item.targetMarkerId ? { ...m, media: [...(m.media || []), attachment] } : m
            )
          );
        } else {
          setWalkaroundVideos((prev) => [...prev, attachment]);
        }
      }

      uploadFileStoreRef.current.delete(item.id);
      setNotice({
        kind: 'ok',
        text: `Ficheiro "${file.name}" guardado com segurança no cofre de vistorias.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Envio interrompido. Pode repetir sem perder progresso.';
      setUploadQueue((prev) => markUploadItemFailed(prev, item.id, msg));
      setNotice({
        kind: 'err',
        text: `Envio de "${file.name}" interrompido (${msg}). Guarde como rascunho ou clique em "Repetir Envio" para retomar.`,
      });
    }
  };

  const handleQueueVideoUpload = async (
    file: File,
    zone: InspectionGuidedZone,
    targetMarkerId?: string
  ) => {
    if (isSignedImmutable) {
      setNotice({
        kind: 'err',
        text: 'Esta vistoria já foi assinada. Crie uma nova versão corrigida para anexar novos ficheiros.',
      });
      return;
    }
    const gate = await authorizeInspectionServerAction('add', editingId || undefined);
    if (!gate.allowed) {
      setNotice({ kind: 'err', text: gate.reason || 'Sem permissão para adicionar anexos.' });
      return;
    }
    const queueItem = createUploadQueueItem({
      name: file.name,
      kind: 'video',
      zone,
      targetMarkerId,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
    });
    uploadFileStoreRef.current.set(queueItem.id, file);
    setUploadQueue((prev) => [...prev, { ...queueItem, status: 'uploading' }]);
    setStatus('draft');
    setAttachmentsConfirmed(false);
    await executeChunkedUpload(queueItem, file);
  };

  const handleRetryQueueItem = async (itemId: string) => {
    const item = uploadQueue.find((q) => q.id === itemId);
    const file = uploadFileStoreRef.current.get(itemId);
    if (!item || !file) {
      setNotice({
        kind: 'err',
        text: 'Ficheiro local indisponível após recarregamento da página. Selecione-o novamente para concluir.',
      });
      return;
    }
    setUploadQueue((prev) => prepareUploadItemRetry(prev, itemId));
    await executeChunkedUpload({ ...item, retryCount: item.retryCount + 1 }, file);
  };

  const handleGuidedZonePhotoUpload = async (
    zone: InspectionGuidedZone,
    view: VehicleViewKey,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (isSignedImmutable) {
      setNotice({
        kind: 'err',
        text: 'Vistoria assinada é imutável. Crie uma nova versão corrigida para alterar fotos.',
      });
      e.target.value = '';
      return;
    }
    const gate = await authorizeInspectionServerAction('add', editingId || undefined);
    if (!gate.allowed) {
      setNotice({ kind: 'err', text: gate.reason || 'Sem permissão para adicionar fotos.' });
      e.target.value = '';
      return;
    }

    for (const file of files) {
      const qItem = createUploadQueueItem({
        name: file.name,
        kind: 'photo',
        zone,
        mimeType: file.type || 'image/jpeg',
        sizeBytes: file.size,
      });
      setUploadQueue((prev) => [...prev, { ...qItem, status: 'uploading', progress: 35 }]);
      try {
        const { dataUrl } = await compressImageToDataUrl(file, 900, 0.76);
        const nowIso = new Date().toISOString();
        const photo: InspectionViewPhoto = {
          id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          view,
          zone,
          name: file.name,
          sizeBytes: dataUrl.length,
          selectedForPdf: true,
          uploadStatus: 'saved',
          dataUrl,
          uploadedAt: nowIso,
        };
        setViewPhotos((prev) => [...prev, photo]);
        setUploadQueue((prev) => markUploadItemSaved(prev, qItem.id, { dataUrl, savedAt: nowIso }));
      } catch {
        setUploadQueue((prev) =>
          markUploadItemFailed(prev, qItem.id, 'Falha ao processar imagem.')
        );
      }
    }
    e.target.value = '';
  };

  const handlePlaceDamageMarker = (view: VehicleViewKey, xPct: number, yPct: number) => {
    if (isSignedImmutable) {
      setNotice({
        kind: 'err',
        text: 'Vistoria assinada é imutável. Crie uma nova versão corrigida para adicionar danos.',
      });
      return;
    }
    const newMarker: InspectionDamageMarker = {
      id: `dmg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      view,
      zone: view === 'top' ? 'front' : view,
      x: xPct,
      y: yPct,
      damageType: 'scratch',
      severity: 'low',
      description: '',
      source: 'manual',
      preExisting: false,
      media: [],
    };
    setDamageMarkers((prev) => [...prev, newMarker]);
    setSelectedMarkerId(newMarker.id);
  };

  const updateSelectedMarker = (patch: Partial<InspectionDamageMarker>) => {
    if (!selectedMarkerId || isSignedImmutable) return;
    setDamageMarkers((prev) =>
      prev.map((m) => (m.id === selectedMarkerId ? { ...m, ...patch } : m))
    );
  };

  const removeMarker = (id: string) => {
    if (isSignedImmutable) return;
    setDamageMarkers((prev) => prev.filter((m) => m.id !== id));
    if (selectedMarkerId === id) setSelectedMarkerId(null);
  };

  const handleUploadDamagePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedMarkerId || isSignedImmutable) return;
    const gate = await authorizeInspectionServerAction('add', editingId || undefined);
    if (!gate.allowed) {
      setNotice({ kind: 'err', text: gate.reason || 'Sem permissão para adicionar anexos.' });
      e.target.value = '';
      return;
    }
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 820, 0.75);
      const attachment: InspectionMediaAttachment = {
        id: `med_${Date.now()}`,
        kind: 'photo',
        dataUrl,
        mimeType: 'image/jpeg',
        sizeBytes: dataUrl.length,
        uploadStatus: 'saved',
        name: file.name,
        uploadedAt: new Date().toISOString(),
      };
      setDamageMarkers((prev) =>
        prev.map((m) =>
          m.id === selectedMarkerId ? { ...m, media: [...(m.media || []), attachment] } : m
        )
      );
    } catch {
      setNotice({ kind: 'err', text: 'Erro ao comprimir fotografia do dano.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadDamageVideoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedMarkerId) return;
    await handleQueueVideoUpload(file, 'damage_detail', selectedMarkerId);
    e.target.value = '';
  };

  const handleAddDamageVideoLink = () => {
    if (!selectedMarkerId || !videoUrlInput.trim() || isSignedImmutable) return;
    const url = videoUrlInput.trim();
    if (!/^https?:\/\//i.test(url)) {
      setNotice({
        kind: 'err',
        text: 'Introduza um link HTTPS/HTTP válido para o vídeo do dano.',
      });
      return;
    }
    const attachment: InspectionMediaAttachment = {
      id: `vid_${Date.now()}`,
      kind: 'video',
      dataUrl: url,
      zone: 'damage_detail',
      uploadStatus: 'saved',
      name: 'Vídeo do Dano (Link)',
      uploadedAt: new Date().toISOString(),
    };
    setDamageMarkers((prev) =>
      prev.map((m) =>
        m.id === selectedMarkerId ? { ...m, media: [...(m.media || []), attachment] } : m
      )
    );
    setVideoUrlInput('');
  };

  // =========================================================================
  // AUTHORIZED VIDEO PLAYBACK (SERVER RBAC + BEARER STREAM)
  // =========================================================================

  const handleOpenAuthorizedVideo = async (video: InspectionMediaAttachment) => {
    const gate = await authorizeInspectionServerAction('view', editingId || undefined);
    if (!gate.allowed) {
      setNotice({
        kind: 'err',
        text: gate.reason || 'Acesso negado para consultar vídeos desta vistoria.',
      });
      return;
    }

    if (video.mediaKey) {
      try {
        const token = await getIdToken();
        const resp = await fetch(
          `/api/inspections/media/${encodeURIComponent(video.mediaKey)}?roleId=${encodeURIComponent(userProfile?.role || 'employee')}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (!resp.ok) {
          const errBody = (await resp.json().catch(() => ({}))) as { reason?: string; error?: string };
          setNotice({
            kind: 'err',
            text: errBody.reason || errBody.error || `Acesso negado (${resp.status}) ao vídeo.`,
          });
          return;
        }
        const blob = await resp.blob();
        const objectUrl = URL.createObjectURL(blob);
        setActiveVideoModal({ name: video.name, objectUrl, revokeOnClose: true });
      } catch (err) {
        setNotice({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Erro ao abrir vídeo autorizado.',
        });
      }
      return;
    }

    if (video.dataUrl) {
      setActiveVideoModal({ name: video.name, objectUrl: video.dataUrl, revokeOnClose: false });
    }
  };

  // =========================================================================
  // AI VISION COMPARISON (WITH LIGHTING/ANGLE/MISSING-PHOTO WARNINGS)
  // =========================================================================

  const handleRunAiComparison = async () => {
    if (!linkedDelivery) {
      setNotice({
        kind: 'err',
        text: 'Selecione uma Vistoria de Entrega associada para comparar com a devolução.',
      });
      return;
    }

    const collectPhotos = (
      vpList?: InspectionViewPhoto[],
      markersList?: InspectionDamageMarker[]
    ) => {
      const out: Array<{ view: string; dataUrl: string }> = [];
      for (const vp of vpList || []) {
        if (vp.dataUrl?.startsWith('data:image/')) {
          out.push({ view: resolvePhotoZone(vp), dataUrl: vp.dataUrl });
        }
      }
      for (const m of markersList || []) {
        for (const med of m.media || []) {
          if (med.kind === 'photo' && med.dataUrl?.startsWith('data:image/')) {
            out.push({ view: m.zone || m.view, dataUrl: med.dataUrl });
          }
        }
      }
      return out.slice(0, 8);
    };

    const deliveryPhotos = collectPhotos(linkedDelivery.viewPhotos, linkedDelivery.damageMarkers);
    const returnPhotos = collectPhotos(viewPhotos, damageMarkers);

    if (deliveryPhotos.length === 0 || returnPhotos.length === 0) {
      setNotice({
        kind: 'err',
        text: 'Para análise por IA, carregue fotografias na mesma zona tanto na Entrega como nesta Devolução.',
      });
      return;
    }

    setAiLoading(true);
    setNotice(null);
    try {
      const token = await getIdToken();
      const resp = await fetch('/api/inspections/compare-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          vehicleLabel: selectedVehicle
            ? `${selectedVehicle.plate} ${selectedVehicle.brand} ${selectedVehicle.model}`
            : 'Viatura',
          deliveryPhotos,
          returnPhotos,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setNotice({
          kind: 'err',
          text: json.error || 'Falha na comparação fotográfica com IA.',
        });
        return;
      }

      const suggestions: InspectionAiSuggestion[] = (json.suggestions || []).map(
        (s: Partial<InspectionAiSuggestion>, idx: number) => ({
          id: `ai_${Date.now()}_${idx}`,
          view: (s.view as VehicleViewKey) || 'front',
          zone: s.zone,
          damageType: (s.damageType as DamageType) || 'scratch',
          severity: (s.severity as 'low' | 'medium' | 'high') || 'medium',
          description: s.description || 'Possível anomalia visual detetada pela IA',
          confidence: Number(s.confidence) || 60,
          x: Number(s.x) || 50,
          y: Number(s.y) || 50,
          reviewStatus: 'pending_review',
        })
      );
      const serverWarnings: InspectionAiQualityWarning[] = (json.qualityWarnings || []).map(
        (w: Partial<InspectionAiQualityWarning>, idx: number) => ({
          id: `aiw_${Date.now()}_${idx}`,
          zone: w.zone,
          issue: w.issue || 'unreliable_comparison',
          severity: w.severity || 'warning',
          message: w.message || 'Condições fotográficas limitam a precisão da comparação.',
        })
      );

      setAiSuggestions(suggestions);
      setAiQualityWarnings(serverWarnings);
      setAiSummary(json.summary || '');
      setNotice({
        kind: 'ok',
        text:
          suggestions.length > 0
            ? `IA sugeriu ${suggestions.length} possível(eis) dano(s) novo(s) e ${serverWarnings.length} aviso(s) de qualidade. Confirme, edite ou descarte cada sugestão.`
            : json.summary || 'A IA não identificou novos danos evidentes nas fotos comparadas.',
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao contactar serviço de IA.',
      });
    } finally {
      setAiLoading(false);
    }
  };

  const handleReviewAiSuggestion = (
    suggestion: InspectionAiSuggestion,
    decision: 'confirmed' | 'rejected',
    editedFields?: { description: string; damageType: DamageType; severity: 'low' | 'medium' | 'high' }
  ) => {
    const nowIso = new Date().toISOString();
    const reviewer = userProfile?.displayName || 'Funcionário';
    const finalDesc = editedFields?.description?.trim() || suggestion.description;
    const finalType = editedFields?.damageType || suggestion.damageType;
    const finalSeverity = editedFields?.severity || suggestion.severity;

    setAiSuggestions((prev) =>
      prev.map((s) =>
        s.id === suggestion.id
          ? {
              ...s,
              description: finalDesc,
              damageType: finalType,
              severity: finalSeverity,
              reviewStatus: decision,
              reviewedBy: reviewer,
              reviewedAt: nowIso,
            }
          : s
      )
    );
    setEditingAiId(null);
    setEditingAiDraft(null);

    if (decision === 'confirmed') {
      const promoted: InspectionDamageMarker = {
        id: `dmg_ai_${Date.now()}`,
        view: suggestion.view,
        zone: suggestion.zone || (suggestion.view === 'top' ? 'front' : suggestion.view),
        x: suggestion.x,
        y: suggestion.y,
        damageType: finalType,
        severity: finalSeverity,
        description: `${finalDesc} (Confirmado por ${reviewer})`,
        source: 'ai_confirmed',
        preExisting: false,
        media: [],
      };
      setDamageMarkers((prev) => [...prev, promoted]);
      setSelectedMarkerId(promoted.id);
      setActiveView(promoted.view);
    }
  };

  // =========================================================================
  // APPROVAL-GATED EXTRA CHARGES (APPROVE -> POST TO FINANCE OR DEPOSIT)
  // =========================================================================

  const handleApproveOrRejectCharge = async (
    proposalId: string,
    decision: 'approved' | 'rejected',
    adjustedAmount?: number,
    target?: 'finance' | 'deposit'
  ) => {
    const serverGate = await authorizeInspectionServerAction(
      'approve_charges',
      editingId || undefined
    );
    if (!serverGate.allowed) {
      setNotice({
        kind: 'err',
        text: serverGate.reason || 'Acesso negado para aprovar cobranças de vistoria.',
      });
      return;
    }

    const res = approveInspectionChargeProposal({
      proposals: chargeProposals,
      proposalId,
      decision,
      approverName: userProfile?.displayName || 'Administrador',
      approverRole: currentRole,
      adjustedAmount,
      target,
    });

    if (!res.allowed) {
      setNotice({ kind: 'err', text: res.reason || 'Sem permissão de aprovação.' });
      return;
    }

    setChargeProposals(res.proposals);
    if (editingId && selectedVehicle) {
      try {
        await saveInspection(
          buildInspectionPayload(status, res.proposals),
          editingId
        );
      } catch {
        // Keep local state updated so user can save
      }
    }
    setNotice({
      kind: 'ok',
      text:
        decision === 'approved'
          ? 'Cobrança aprovada. Já pode lançar no Financeiro ou descontar na Caução.'
          : 'Cobrança rejeitada e descartada.',
    });
  };

  const handlePostCharge = async (proposal: InspectionChargeProposal) => {
    if (!editingId) {
      setNotice({
        kind: 'err',
        text: 'Guarde primeiro a vistoria antes de lançar a cobrança aprovada.',
      });
      return;
    }
    setPostingChargeId(proposal.id);
    setNotice(null);
    try {
      // Ensure latest chargeProposals are persisted before posting
      await saveInspection(buildInspectionPayload(status, chargeProposals), editingId);
      const res = await postApprovedInspectionCharge(editingId, proposal.id);
      if (!res.ok) {
        setNotice({ kind: 'err', text: res.reason || 'Não foi possível lançar a cobrança.' });
        return;
      }
      setChargeProposals((prev) =>
        prev.map((p) =>
          p.id === proposal.id
            ? res.target === 'deposit'
              ? { ...p, postedDepositDeductionId: res.recordId }
              : { ...p, postedTransactionId: res.recordId }
            : p
        )
      );
      setNotice({
        kind: 'ok',
        text:
          res.target === 'deposit'
            ? `Cobrança aprovada (${proposal.amount.toFixed(2)} €) descontada automaticamente na Caução do contrato.`
            : `Cobrança aprovada (${proposal.amount.toFixed(2)} €) lançada no Financeiro (Contas a Receber).`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao lançar cobrança aprovada.',
      });
    } finally {
      setPostingChargeId(null);
    }
  };

  // =========================================================================
  // SAVE DRAFT / FINALIZE + IMMUTABLE CORRECTION VERSION
  // =========================================================================

  const buildInspectionPayload = (
    targetStatus: 'draft' | 'completed',
    overrideProposals?: InspectionChargeProposal[]
  ): Omit<VehicleInspection, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => {
    const veh = vehicles.find((v) => v.id === vehicleId);
    return {
      inspectionNumber: inspectionNumber.trim() || generateNextInspectionNumber(),
      inspectionType,
      substitutionLeg,
      linkedDeliveryId: inspectionType === 'return' && linkedDeliveryId ? linkedDeliveryId : undefined,
      contractId: contractId || undefined,
      contractNumber: selectedContract?.contractNumber,
      vehicleId: veh?.id || vehicleId,
      vehiclePlate: veh?.plate || editingInspection?.vehiclePlate || '',
      clientId: clientId || undefined,
      clientName: selectedClient?.name,
      driverName: driverName.trim() || undefined,
      staffName: staffName.trim() || userProfile?.displayName || 'Funcionário',
      dateTime,
      locationAddress: locationAddress.trim() || undefined,
      locationLat,
      locationLng,
      locationAuthorized,
      odometerKm: Number(odometerKm) || 0,
      fuelLevelPct: Number(fuelLevelPct) || 0,
      batteryLevelPct: showBattery ? Number(batteryLevelPct) || 0 : undefined,
      cleanlinessState,
      checklist,
      damageMarkers,
      viewPhotos,
      walkaroundVideos,
      aiSuggestions,
      aiQualityWarnings,
      aiSummary: aiSummary || undefined,
      chargeProposals: overrideProposals || chargeProposals,
      observations: observations.trim() || undefined,
      clientSignatureUrl: clientSignatureUrl || undefined,
      staffSignatureUrl: staffSignatureUrl || undefined,
      signedAt:
        editingInspection?.signedAt ||
        (targetStatus === 'completed' && (clientSignatureUrl || staffSignatureUrl)
          ? new Date().toISOString()
          : undefined),
      backupExportedAt,
      whatsappAuthorized: sendAuthorized,
      emailAuthorized: sendAuthorized,
      kmDriven: smartComparison ? smartComparison.kmDriven : editingInspection?.kmDriven,
      extrasReviewed: (overrideProposals || chargeProposals).some(
        (p) => p.approvalStatus !== 'pending_approval'
      ),
      version: editingInspection?.version || 1,
      previousVersionId: editingInspection?.previousVersionId,
      correctionReason: editingInspection?.correctionReason,
      correctedBy: editingInspection?.correctedBy,
      correctedAt: editingInspection?.correctedAt,
      status: targetStatus,
    };
  };

  const handleSaveInspection = async (
    e: React.FormEvent,
    forcedStatus?: 'draft' | 'completed'
  ) => {
    e.preventDefault();
    setNotice(null);
    const targetStatus = forcedStatus || status;

    if (!vehicleId) {
      setNotice({ kind: 'err', text: 'Selecione a viatura para guardar a vistoria.' });
      return;
    }

    if (targetStatus === 'completed' && !isSignedImmutable) {
      if (!uploadSummary.canFinalize) {
        setNotice({
          kind: 'err',
          text:
            uploadSummary.blockingMessage ||
            'Existem envios em progresso ou falhados. Conclua os anexos ou guarde como rascunho.',
        });
        return;
      }
      const totalSavedAttachments =
        viewPhotos.length +
        walkaroundVideos.length +
        damageMarkers.reduce((s, d) => s + (d.media?.length || 0), 0);
      if (totalSavedAttachments > 0 && !attachmentsConfirmed) {
        setNotice({
          kind: 'err',
          text: 'Confirme abaixo que todos os anexos (fotos e vídeos) foram guardados antes de concluir a vistoria.',
        });
        return;
      }
    }

    setSaving(true);
    try {
      const savedId = await saveInspection(
        buildInspectionPayload(targetStatus),
        editingId || undefined
      );
      setEditingId(savedId);
      setStatus(targetStatus);
      setNotice({
        kind: 'ok',
        text:
          targetStatus === 'draft'
            ? `Rascunho ${inspectionNumber} guardado. Pode continuar a enviar fotos/vídeos sem perder o progresso.`
            : `Vistoria ${inspectionNumber} concluída e guardada com sucesso.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar vistoria.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCorrectionVersion = async () => {
    if (!editingId) return;
    if (!correctionReasonInput.trim()) {
      setNotice({
        kind: 'err',
        text: 'Indique o motivo da correção para criar uma nova versão da vistoria.',
      });
      return;
    }
    setCreatingCorrection(true);
    try {
      const newId = await createInspectionCorrectionVersion(
        editingId,
        correctionReasonInput.trim()
      );
      setShowCorrectionModal(false);
      setCorrectionReasonInput('');
      setEditingId(newId);
      setStatus('draft');
      setClientSignatureUrl('');
      setStaffSignatureUrl('');
      setNotice({
        kind: 'ok',
        text: `Nova versão corrigida criada (v${(editingInspection?.version || 1) + 1}). A versão assinada anterior foi preservada integralmente.`,
      });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao criar versão corrigida.',
      });
    } finally {
      setCreatingCorrection(false);
    }
  };

  // =========================================================================
  // AUTHORIZED PDF EXPORT (SELECTED PHOTOS + VECTOR DAMAGE MAP + VIDEO REFS)
  // =========================================================================

  const handleGeneratePdf = async () => {
    const gate = await authorizeInspectionServerAction('export', editingId || undefined);
    if (!gate.allowed) {
      setNotice({
        kind: 'err',
        text: gate.reason || 'Acesso negado para exportar relatórios PDF de vistorias.',
      });
      return;
    }

    const veh = selectedVehicle;
    const selectedPhotos: Array<{ label: string; dataUrl: string }> = [
      ...viewPhotos
        .filter((vp) => vp.selectedForPdf !== false && vp.dataUrl?.startsWith('data:image/'))
        .map((vp) => ({
          label: ZONE_LABEL_MAP[resolvePhotoZone(vp)] || vp.view,
          dataUrl: vp.dataUrl,
        })),
      ...damageMarkers.flatMap((dm, idx) =>
        (dm.media || [])
          .filter((m) => m.kind === 'photo' && m.dataUrl?.startsWith('data:image/'))
          .map((m) => ({
            label: `Dano #${idx + 1} (${DAMAGE_TYPE_META[dm.damageType]?.label}) — ${dm.description || m.name}`,
            dataUrl: m.dataUrl,
          }))
      ),
    ];

    const videoRefs = [
      ...walkaroundVideos.map((v) => ({
        name: v.name,
        zone: ZONE_LABEL_MAP[v.zone || 'walkaround_video'] || 'Volta 360°',
        uploadedAt: v.uploadedAt,
      })),
      ...damageMarkers.flatMap((dm, idx) =>
        (dm.media || [])
          .filter((m) => m.kind === 'video')
          .map((v) => ({
            name: `${v.name} (Dano #${idx + 1})`,
            zone: ZONE_LABEL_MAP[dm.zone || dm.view] || dm.view,
            uploadedAt: v.uploadedAt,
          }))
      ),
    ];

    exportInspectionPDF(`vistoria_${inspectionNumber}_v${editingInspection?.version || 1}_${veh?.plate || 'viatura'}`, {
      companyName: activeCompany.companyName,
      companyTradeName: activeCompany.tradeName,
      companyTaxId: activeCompany.taxId,
      companyAddress: [activeCompany.address, activeCompany.postalCode, activeCompany.city]
        .filter(Boolean)
        .join(', '),
      inspectionNumber,
      inspectionType,
      version: editingInspection?.version || 1,
      correctionReason: editingInspection?.correctionReason,
      correctedBy: editingInspection?.correctedBy,
      signedSnapshotHash: editingInspection?.signedSnapshotHash,
      dateTime: dateTime.replace('T', ' '),
      vehiclePlate: veh?.plate || editingInspection?.vehiclePlate || '—',
      vehicleLabel: veh ? `${veh.brand} ${veh.model} (${veh.year})` : '—',
      contractNumber: selectedContract?.contractNumber,
      clientName: selectedClient?.name,
      driverName: driverName || undefined,
      staffName: staffName || userProfile?.displayName || '—',
      locationAddress: locationAuthorized
        ? `${locationAddress}${locationLat ? ` (${locationLat}, ${locationLng})` : ''}`
        : locationAddress || 'Não autorizada',
      odometerKm: Number(odometerKm) || 0,
      fuelLevelPct: Number(fuelLevelPct) || 0,
      batteryLevelPct: showBattery ? Number(batteryLevelPct) || 0 : undefined,
      cleanlinessState: CLEANLINESS_LABELS[cleanlinessState],
      observations: observations || undefined,
      checklistRows: CHECKLIST_ITEMS.map((it) => ({
        item: it.label,
        status: CONDITION_META[checklist[it.key] || 'ok'].label,
      })),
      damageRows: damageMarkers.map((dm, idx) => ({
        index: idx + 1,
        view: ZONE_LABEL_MAP[dm.zone || dm.view] || dm.view,
        type: DAMAGE_TYPE_META[dm.damageType]?.label || dm.damageType,
        severity: dm.severity === 'high' ? 'Grave' : dm.severity === 'medium' ? 'Média' : 'Leve',
        description: dm.description || '—',
        source: dm.source === 'ai_confirmed' ? 'IA Confirmada' : 'Manual',
        preExisting: dm.preExisting,
        x: dm.x,
        y: dm.y,
      })),
      comparisonSummary: smartComparison
        ? {
            kmDriven: smartComparison.kmDriven,
            fuelDelta: smartComparison.fuelDeltaPct,
            newDamagesCount: smartComparison.newDamages.length,
            preExistingDamagesCount: smartComparison.preExistingDamages.length,
            regressedItems: smartComparison.regressedChecklistItems.map(
              (r) => `${r.key}: ${CONDITION_META[r.before].label} → ${CONDITION_META[r.after].label}`
            ),
          }
        : undefined,
      photos: selectedPhotos,
      videoRefs,
      clientSignatureUrl: clientSignatureUrl || undefined,
      staffSignatureUrl: staffSignatureUrl || undefined,
    });
  };

  const handleDownloadBackup = async () => {
    const gate = await authorizeInspectionServerAction('export', editingId || undefined);
    if (!gate.allowed) {
      setNotice({ kind: 'err', text: gate.reason || 'Acesso negado para exportar cópia de segurança.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const payload = {
      exportedAt: nowIso,
      system: 'SAF RENT A CAR ERP 10.0',
      company: activeCompany.tradeName,
      inspectionNumber,
      version: editingInspection?.version || 1,
      inspectionType,
      substitutionLeg,
      linkedDeliveryId,
      vehiclePlate: selectedVehicle?.plate,
      clientName: selectedClient?.name,
      driverName,
      staffName,
      dateTime,
      odometerKm,
      fuelLevelPct,
      batteryLevelPct: showBattery ? batteryLevelPct : undefined,
      cleanlinessState,
      checklist,
      damageMarkers,
      viewPhotos,
      walkaroundVideos,
      aiSuggestions,
      aiQualityWarnings,
      chargeProposals,
      observations,
      signedSnapshotHash: editingInspection?.signedSnapshotHash,
      hasClientSignature: Boolean(clientSignatureUrl),
      hasStaffSignature: Boolean(staffSignatureUrl),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_vistoria_${inspectionNumber}_v${editingInspection?.version || 1}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setBackupExportedAt(nowIso);
    setNotice({
      kind: 'ok',
      text: 'Cópia de segurança completa (JSON com fotos, referências de vídeos e dados) transferida.',
    });
  };

  const shareUrls = useMemo(() => {
    const vehPlate = selectedVehicle?.plate || 'Viatura';
    const typeText = inspectionType === 'delivery' ? 'Entrega (Check-Out)' : 'Devolução (Check-In)';
    const msg = [
      `${activeCompany.tradeName} — Relatório de Vistoria ${inspectionNumber} (v${editingInspection?.version || 1})`,
      `Tipo: ${typeText} | Viatura: ${vehPlate}`,
      `Data/Hora: ${dateTime.replace('T', ' ')} | KM: ${odometerKm} km | Combustível: ${fuelLevelPct}%`,
      `Danos registados: ${damageMarkers.length}`,
      smartComparison
        ? `Comparação vs. Entrega: +${smartComparison.kmDriven} km | Novos danos: ${smartComparison.newDamages.length}`
        : '',
      `O relatório completo em PDF segue em anexo após emissão oficial.`,
    ]
      .filter(Boolean)
      .join('\n');

    const rawPhone = (selectedClient?.whatsapp || selectedClient?.phone || '').replace(/\D+/g, '');
    const waHref = rawPhone
      ? `https://wa.me/${rawPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    const mailHref = `mailto:${encodeURIComponent(selectedClient?.email || '')}?subject=${encodeURIComponent(
      `Vistoria ${inspectionNumber} — ${vehPlate} (${activeCompany.tradeName})`
    )}&body=${encodeURIComponent(msg)}`;
    return { waHref, mailHref };
  }, [
    selectedVehicle?.plate,
    selectedClient?.whatsapp,
    selectedClient?.phone,
    selectedClient?.email,
    activeCompany.tradeName,
    inspectionNumber,
    editingInspection?.version,
    inspectionType,
    dateTime,
    odometerKm,
    fuelLevelPct,
    damageMarkers.length,
    smartComparison,
  ]);

  const selectedMarker = useMemo(
    () => damageMarkers.find((m) => m.id === selectedMarkerId) || null,
    [damageMarkers, selectedMarkerId]
  );

  const filteredInspections = useMemo(
    () => inspections.filter((i) => typeFilter === 'all' || i.inspectionType === typeFilter),
    [inspections, typeFilter]
  );

  const allCombinedQualityWarnings = useMemo(() => {
    const local = smartComparison?.localQualityWarnings || [];
    return [...local, ...aiQualityWarnings];
  }, [smartComparison?.localQualityWarnings, aiQualityWarnings]);

  const columns: ColumnDef<VehicleInspection>[] = useMemo(
    () => [
      {
        key: 'inspectionNumber',
        label: 'N.º Vistoria',
        sortValue: (i) => i.inspectionNumber,
        exportValue: (i) => `${i.inspectionNumber} v${i.version || 1}`,
        render: (i) => (
          <div>
            <p className="font-mono font-semibold text-zinc-950 dark:text-white">
              {i.inspectionNumber}{' '}
              <span className="text-[10px] text-[#9A7732] dark:text-[#D4AF37]">
                v{i.version || 1}
              </span>
              {i.supersededById && (
                <span className="ml-1 text-[10px] text-zinc-400">(Substituída)</span>
              )}
            </p>
            <p className="text-[11px] text-zinc-500">{i.dateTime?.replace('T', ' ')}</p>
          </div>
        ),
      },
      {
        key: 'inspectionType',
        label: 'Tipo / Estado',
        sortValue: (i) => i.inspectionType,
        exportValue: (i) => (i.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'),
        render: (i) => (
          <div>
            <span
              className={`text-xs font-semibold ${
                i.inspectionType === 'delivery'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-[#9A7732] dark:text-[#D4AF37]'
              }`}
            >
              {i.inspectionType === 'delivery' ? 'Entrega (Check-Out)' : 'Devolução (Check-In)'}
            </span>
            <p className="text-[10px] text-zinc-500">
              {i.status === 'draft' ? 'Rascunho' : i.signedAt ? 'Assinada (Imutável)' : 'Concluída'}
            </p>
          </div>
        ),
      },
      {
        key: 'vehiclePlate',
        label: 'Viatura / Contrato',
        sortValue: (i) => i.vehiclePlate,
        exportValue: (i) => `${i.vehiclePlate} ${i.contractNumber || ''}`,
        render: (i) => (
          <div>
            <p className="font-mono font-bold text-zinc-950 dark:text-white">{i.vehiclePlate}</p>
            <p className="text-[11px] text-zinc-500">{i.contractNumber || 'Sem contrato'}</p>
          </div>
        ),
      },
      {
        key: 'clientName',
        label: 'Cliente / Condutor',
        sortValue: (i) => i.clientName || '',
        exportValue: (i) => i.clientName || '—',
        render: (i) => (
          <div>
            <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {i.clientName || i.driverName || '—'}
            </p>
            <p className="text-[11px] text-zinc-500">Inspetor: {i.staffName}</p>
          </div>
        ),
      },
      {
        key: 'telemetry',
        label: 'KM & Combustível',
        sortValue: (i) => i.odometerKm,
        exportValue: (i) => `${i.odometerKm} km / ${i.fuelLevelPct}%`,
        render: (i) => (
          <div className="font-mono text-xs">
            <p>
              {i.odometerKm.toLocaleString('pt-PT')} km
              {i.kmDriven !== undefined ? ` (+${i.kmDriven})` : ''}
            </p>
            <p className="text-[11px] text-zinc-500">
              Comb.: {i.fuelLevelPct}%
              {i.batteryLevelPct !== undefined ? ` · EV ${i.batteryLevelPct}%` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'media',
        label: 'Fotos / Vídeos / Danos',
        align: 'right',
        sortValue: (i) => i.damageMarkers?.length || 0,
        exportValue: (i) =>
          `${i.viewPhotos?.length || 0}F / ${i.walkaroundVideos?.length || 0}V / ${i.damageMarkers?.length || 0}D`,
        render: (i) => {
          const vidCount =
            (i.walkaroundVideos?.length || 0) +
            (i.damageMarkers || []).reduce(
              (s, d) => s + (d.media || []).filter((m) => m.kind === 'video').length,
              0
            );
          return (
            <div className="font-mono text-xs">
              <span className="text-zinc-600 dark:text-zinc-300">
                {i.viewPhotos?.length || 0}F · {vidCount}V ·{' '}
              </span>
              <span
                className={`font-semibold ${
                  (i.damageMarkers?.length || 0) > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600'
                }`}
              >
                {i.damageMarkers?.length || 0}D
              </span>
            </div>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-zinc-950 dark:text-white">
            Checklist Inteligente da Viatura
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Captura guiada por zonas, vídeo 360° retomável, comparação lado a lado com IA, cobranças sujeitas a aprovação e PDFs assinados imutáveis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'form' ? (
            <button
              type="button"
              onClick={() => setMode('list')}
              className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold hover:border-[#C6A15B] cursor-pointer"
            >
              Voltar ao Histórico ({inspections.length})
            </button>
          ) : (
            canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => openNewInspection('delivery')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Iniciar Entrega
                </button>
                <button
                  type="button"
                  onClick={() => openNewInspection('return')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  Iniciar Devolução
                </button>
              </>
            )
          )}
        </div>
      </div>

      {/* LIST MODE */}
      {mode === 'list' && (
        <DataTable
          tableId="inspections_smart_v10"
          title="Registo de Vistorias Inteligentes"
          data={filteredInspections}
          columns={columns}
          highlightId={highlightId}
          searchKeys={(i) =>
            `${i.inspectionNumber} ${i.vehiclePlate} ${i.clientName || ''} ${i.contractNumber || ''} ${i.staffName}`
          }
          filterBar={
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="all">Todas (Entrega & Devolução)</option>
              <option value="delivery">Apenas Entregas</option>
              <option value="return">Apenas Devoluções</option>
            </select>
          }
          rowActions={(ins) => (
            <div className="flex items-center justify-end gap-1">
              {ins.inspectionType === 'return' &&
                onNavigateModule &&
                hasPermission('maintenance', 'create') && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateModule('maintenance', {
                        vehicleId: ins.vehicleId,
                        plate: ins.vehiclePlate,
                        inspectionId: ins.id,
                        sourceOrigin: 'inspection',
                        openNew: '1',
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-300 text-xs font-medium cursor-pointer"
                    title="Abrir Ordem de Oficina a partir desta devolução"
                  >
                    <Wrench className="w-3 h-3" />
                    Oficina
                  </button>
                )}
              <button
                type="button"
                onClick={() => openEditInspection(ins)}
                className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-xs font-medium cursor-pointer"
              >
                Abrir / PDF
              </button>
              {canDelete && !ins.signedAt && (
                <button
                  type="button"
                  onClick={() => deleteInspection(ins.id)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                  title="Eliminar rascunho"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* FORM MODE */}
      {mode === 'form' && (
        <div className="space-y-4">
          {editingInspection && (
            <div className="flex items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2">
              <button
                type="button"
                onClick={() => setInspectionSheetTab('form')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  inspectionSheetTab === 'form'
                    ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Checklist & Evidências
              </button>
              <button
                type="button"
                onClick={() => setInspectionSheetTab('audit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  inspectionSheetTab === 'audit'
                    ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Histórico de alterações
              </button>
              {onNavigateModule && hasPermission('maintenance', 'create') && (
                <button
                  type="button"
                  onClick={() =>
                    onNavigateModule('maintenance', {
                      vehicleId: editingInspection.vehicleId,
                      plate: editingInspection.vehiclePlate,
                      inspectionId: editingInspection.id,
                      sourceOrigin: 'inspection',
                      openNew: '1',
                    })
                  }
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 text-xs font-semibold cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Abrir Ordem de Oficina
                </button>
              )}
            </div>
          )}

          {inspectionSheetTab === 'audit' && editingInspection ? (
            <RecordAuditHistoryTab
              module="inspections"
              recordId={editingInspection.id}
              recordLabel={`${editingInspection.inspectionNumber} — ${editingInspection.vehiclePlate}`}
              vehiclePlate={editingInspection.vehiclePlate}
              contractNumber={editingInspection.contractNumber}
              legacyMeta={{
                updatedByName: editingInspection.updatedByName || editingInspection.staffName,
                updatedBy: editingInspection.updatedBy,
                updatedAt: editingInspection.updatedAt,
                createdAt: editingInspection.createdAt,
              }}
            />
          ) : (
        <form onSubmit={handleSaveInspection} className="space-y-5">
          {notice && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
                notice.kind === 'ok'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
              }`}
            >
              {notice.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          {/* IMMUTABLE SIGNED RECORD BANNER + CORRECTION VERSIONING */}
          {isSignedImmutable && editingInspection && (
            <div className="p-4 rounded-xl bg-zinc-950 text-zinc-100 border border-[#C6A15B]/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-[#D4AF37]">
                    Vistoria Assinada e Preservada (v{editingInspection.version || 1})
                    {editingInspection.signedSnapshotHash
                      ? ` · Selo ${editingInspection.signedSnapshotHash}`
                      : ''}
                  </p>
                  <p className="text-zinc-300">
                    Os dados, fotos, vídeos e assinaturas desta versão são imutáveis. Para corrigir, crie uma nova versão mantendo o histórico intacto.
                  </p>
                </div>
              </div>
              {canCreate && !editingInspection.supersededById && (
                <button
                  type="button"
                  onClick={() => setShowCorrectionModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  Criar Nova Versão Corrigida
                </button>
              )}
            </div>
          )}

          {/* 1. IDENTIFICATION, CONTRACT, SUBSTITUTION & TELEMETRY */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                1. Identificação, Contrato, Odómetro & Localização
              </h2>
              <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5">
                {(['delivery', 'return'] as const).map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    disabled={isSignedImmutable}
                    onClick={() => setInspectionType(tp)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-60 ${
                      inspectionType === tp
                        ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                        : 'text-zinc-500'
                    }`}
                  >
                    {tp === 'delivery' ? 'Entrega (Check-Out)' : 'Devolução (Check-In)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">N.º Vistoria</label>
                <input
                  type="text"
                  required
                  disabled={isSignedImmutable}
                  value={inspectionNumber}
                  onChange={(e) => setInspectionNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Contrato Associado</label>
                <select
                  disabled={isSignedImmutable}
                  value={contractId}
                  onChange={(e) => handleContractChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar contrato (Particular / TVDE / SLOT)...</option>
                  {contracts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.contractNumber} · {ct.vehiclePlate} ({ct.clientName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Matrícula / Viatura *</label>
                <select
                  required
                  disabled={isSignedImmutable}
                  value={vehicleId}
                  onChange={(e) => handleVehicleSelect(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar viatura...</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model}
                    </option>
                  ))}
                </select>
                {selectedVehicle && (
                  <p className="text-[11px] text-zinc-500 mt-1">
                    <strong className="font-mono">{selectedVehicle.plate}</strong> ·{' '}
                    {formatVehicleFuelDisplay(
                      selectedVehicle.fuelType,
                      selectedVehicle.hybridCombustionFuel
                    )}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Data e Hora *</label>
                <input
                  type="datetime-local"
                  required
                  disabled={isSignedImmutable}
                  value={dateTime}
                  onChange={(e) => setDateTime(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Contexto / Troca de Viatura</label>
                <select
                  disabled={isSignedImmutable}
                  value={substitutionLeg}
                  onChange={(e) =>
                    setSubstitutionLeg(
                      e.target.value as NonNullable<VehicleInspection['substitutionLeg']>
                    )
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  {(
                    Object.entries(SUBSTITUTION_LABELS) as [
                      NonNullable<VehicleInspection['substitutionLeg']>,
                      string,
                    ][]
                  ).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Cliente</label>
                <select
                  disabled={isSignedImmutable}
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Condutor / Motorista</label>
                <input
                  type="text"
                  disabled={isSignedImmutable}
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Nome do condutor"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Funcionário Responsável *</label>
                <input
                  type="text"
                  required
                  disabled={isSignedImmutable}
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              {inspectionType === 'delivery' && vehicleId && (() => {
                const reqUsage =
                  selectedContract?.type === 'tvde' || selectedContract?.type === 'slot'
                    ? 'tvde'
                    : selectedContract?.type === 'uber_eats'
                      ? 'uber_eats'
                      : 'rent_a_car';
                const cov = checkVehicleInsuranceCoverage(vehicleId, reqUsage, dateTime.slice(0, 10));
                return (
                  <div
                    className={`sm:col-span-2 lg:col-span-4 p-3 rounded-lg border text-xs flex items-start gap-2 ${
                      cov.valid
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {cov.valid ? (
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold">
                        {cov.valid
                          ? `Seguro Válido — Apólice ${cov.policy?.policyNumber} · Carta Verde até ${cov.policy?.greenCardExpiryDate}`
                          : 'ENTREGA BLOQUEADA — Viatura sem Seguro Válido para esta modalidade'}
                      </p>
                      {!cov.valid && <p className="mt-0.5">{cov.reason}</p>}
                    </div>
                  </div>
                );
              })()}

              {inspectionType === 'return' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] mb-1">
                    Vistoria de Entrega de Referência (Comparação Automática)
                  </label>
                  <select
                    disabled={isSignedImmutable}
                    value={linkedDeliveryId}
                    onChange={(e) => setLinkedDeliveryId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-amber-500/10 border border-amber-500/40"
                  >
                    <option value="">Selecionar entrega correspondente...</option>
                    {candidateDeliveries.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.inspectionNumber} · {d.vehiclePlate} · {d.dateTime.replace('T', ' ')} (
                        {d.odometerKm.toLocaleString('pt-PT')} km)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Estado de Limpeza</label>
                <select
                  disabled={isSignedImmutable}
                  value={cleanlinessState}
                  onChange={(e) =>
                    setCleanlinessState(e.target.value as VehicleInspection['cleanlinessState'])
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="clean">Limpa</option>
                  <option value="normal">Normal</option>
                  <option value="dirty">Suja</option>
                  <option value="very_dirty">Muito Suja (Limpeza Extra)</option>
                </select>
              </div>

              <div className={inspectionType === 'return' ? '' : 'sm:col-span-2'}>
                <label className="block text-xs font-medium mb-1">Localização (GPS opcional)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={isSignedImmutable}
                    value={locationAddress}
                    onChange={(e) => setLocationAddress(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={handleCaptureAuthorizedGps}
                    disabled={geoLoading || isSignedImmutable}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-xs font-medium shrink-0 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#C6A15B]" />
                    {geoLoading ? 'GPS...' : 'GPS'}
                  </button>
                </div>
              </div>
            </div>

            {/* Odometer + Fuel + EV Battery */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div>
                <label className="block text-xs font-medium mb-1">Quilometragem Atual (km) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  disabled={isSignedImmutable}
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono font-bold rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium flex items-center gap-1">
                    <Fuel className="w-3.5 h-3.5 text-[#C6A15B]" /> Combustível
                  </span>
                  <span className="font-mono font-bold">{fuelLevelPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={isSignedImmutable}
                  value={fuelLevelPct}
                  onChange={(e) => setFuelLevelPct(Number(e.target.value))}
                  className="w-full accent-[#C6A15B] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                  <span>0%</span>
                  <span>1/4</span>
                  <span>1/2</span>
                  <span>3/4</span>
                  <span>Cheio</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label className="font-medium flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={isSignedImmutable}
                      checked={showBattery}
                      onChange={(e) => setShowBattery(e.target.checked)}
                      className="accent-[#C6A15B]"
                    />
                    <BatteryCharging className="w-3.5 h-3.5 text-emerald-500" /> Carga Elétrica (EV)
                  </label>
                  {showBattery && <span className="font-mono font-bold">{batteryLevelPct}%</span>}
                </div>
                {showBattery ? (
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={isSignedImmutable}
                    value={batteryLevelPct}
                    onChange={(e) => setBatteryLevelPct(Number(e.target.value))}
                    className="w-full accent-emerald-600 cursor-pointer"
                  />
                ) : (
                  <p className="text-[11px] text-zinc-400 pt-1">
                    Ative para viaturas elétricas ou híbridas plug-in.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 2. GUIDED 7-ZONE PHOTO CAPTURE + 360° WALKAROUND VIDEO + RESUMABLE UPLOAD QUEUE */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  2. Sequência Guiada de Fotos (7 Zonas) & Vídeo 360° da Viatura
                </h2>
                <p className="text-xs text-zinc-500">
                  Use a câmara do telemóvel ou anexe ficheiros existentes. Marque quais fotografias devem constar no relatório PDF.
                </p>
              </div>
              <span className="text-xs font-mono text-[#9A7732] dark:text-[#D4AF37]">
                {GUIDED_CAPTURE_ZONES.filter((z) =>
                  viewPhotos.some((p) => resolvePhotoZone(p) === z.zone)
                ).length}
                /7 zonas fotografadas · {walkaroundVideos.length} vídeo(s) 360°
              </span>
            </div>

            {/* 7 Guided Zone Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {GUIDED_CAPTURE_ZONES.map((z) => {
                const zonePhotos = viewPhotos.filter((p) => resolvePhotoZone(p) === z.zone);
                const isSelected = activeGuidedZone === z.zone;
                return (
                  <div
                    key={z.zone}
                    onClick={() => {
                      setActiveGuidedZone(z.zone);
                      setActiveView(z.view);
                    }}
                    className={`p-3 rounded-xl border space-y-2 transition-colors cursor-pointer ${
                      zonePhotos.length > 0
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : isSelected
                          ? 'border-[#C6A15B] bg-[#C6A15B]/5'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-zinc-950 dark:text-white">
                        {z.label}
                      </span>
                      {zonePhotos.length > 0 ? (
                        <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          ✓ {zonePhotos.length}
                        </span>
                      ) : (
                        <span className="text-[10px] text-zinc-400">Pendente</span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-snug">{z.guidance}</p>

                    {!isSignedImmutable && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <label
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] text-[11px] font-semibold cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" /> Câmara
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={(e) => handleGuidedZonePhotoUpload(z.zone, z.view, e)}
                            className="hidden"
                          />
                        </label>
                        <label
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium hover:border-[#C6A15B] cursor-pointer"
                        >
                          <Upload className="w-3 h-3" /> Ficheiro
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) => handleGuidedZonePhotoUpload(z.zone, z.view, e)}
                            className="hidden"
                          />
                        </label>
                      </div>
                    )}

                    {zonePhotos.length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {zonePhotos.map((vp) => (
                          <div
                            key={vp.id}
                            className="relative rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700"
                          >
                            <img
                              src={vp.dataUrl}
                              alt={z.label}
                              className="w-full h-16 object-cover"
                            />
                            <label
                              onClick={(e) => e.stopPropagation()}
                              title="Incluir no PDF"
                              className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/75 text-white text-[9px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                disabled={isSignedImmutable}
                                checked={vp.selectedForPdf !== false}
                                onChange={(e) =>
                                  setViewPhotos((prev) =>
                                    prev.map((x) =>
                                      x.id === vp.id
                                        ? { ...x, selectedForPdf: e.target.checked }
                                        : x
                                    )
                                  )
                                }
                              />
                              PDF
                            </label>
                            {!isSignedImmutable && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViewPhotos((prev) => prev.filter((x) => x.id !== vp.id));
                                }}
                                className="absolute top-1 right-1 p-0.5 rounded bg-black/75 text-white hover:bg-red-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* 8th Card: 360° Walkaround Video */}
              <div className="p-3 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1">
                    <Video className="w-3.5 h-3.5 text-[#C6A15B]" /> Vídeo 360° Volta Completa
                  </span>
                  <span className="text-[10px] font-mono text-[#9A7732] dark:text-[#D4AF37]">
                    {walkaroundVideos.length} gravado(s)
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 leading-snug">
                  Envio em blocos retomáveis com barra de progresso. Acesso restrito a utilizadores autorizados.
                </p>
                {!isSignedImmutable && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <label className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-[11px] font-semibold cursor-pointer">
                      <Video className="w-3.5 h-3.5" /> Gravar
                      <input
                        type="file"
                        accept="video/*"
                        capture="environment"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleQueueVideoUpload(f, 'walkaround_video');
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <label className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium hover:border-[#C6A15B] cursor-pointer">
                      <Upload className="w-3 h-3" /> Anexar
                      <input
                        type="file"
                        accept="video/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleQueueVideoUpload(f, 'walkaround_video');
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                )}

                {walkaroundVideos.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {walkaroundVideos.map((vid) => (
                      <div
                        key={vid.id}
                        className="flex items-center justify-between gap-1.5 p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenAuthorizedVideo(vid)}
                          className="inline-flex items-center gap-1 text-left font-medium text-[#9A7732] dark:text-[#D4AF37] hover:underline truncate cursor-pointer"
                        >
                          <Play className="w-3 h-3 shrink-0" />
                          <span className="truncate">{vid.name}</span>
                        </button>
                        {!isSignedImmutable && (
                          <button
                            type="button"
                            onClick={() =>
                              setWalkaroundVideos((prev) => prev.filter((x) => x.id !== vid.id))
                            }
                            className="text-zinc-400 hover:text-red-500 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RESUMABLE UPLOAD QUEUE PROGRESS & RETRY BAR */}
            {uploadQueue.length > 0 && (
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Progresso de Envio de Anexos ({uploadSummary.saved}/{uploadSummary.total} guardados)
                  </span>
                  {uploadSummary.failed > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      {uploadSummary.failed} envio(s) interrompido(s) — pode guardar rascunho e repetir
                    </span>
                  )}
                </div>
                <div className="space-y-2">
                  {uploadQueue.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          {item.kind === 'video' ? '🎬' : '📷'} {item.name} (
                          {ZONE_LABEL_MAP[item.zone] || item.zone})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-zinc-500">
                            {item.uploadedChunks}/{item.totalChunks} blocos · {item.progress}%
                          </span>
                          {item.status === 'saved' && (
                            <span className="text-emerald-600 font-semibold">Guardado</span>
                          )}
                          {item.status === 'failed' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleRetryQueueItem(item.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500 text-zinc-950 text-[11px] font-semibold cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" /> Repetir Envio (Retomar)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setUploadQueue((prev) => prev.filter((q) => q.id !== item.id))
                                }
                                className="text-zinc-400 hover:text-red-500 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            item.status === 'failed'
                              ? 'bg-red-500'
                              : item.status === 'saved'
                                ? 'bg-emerald-500'
                                : 'bg-[#C6A15B]'
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                      {item.errorMessage && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">
                          {item.errorMessage}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. SMART COMPARISON (SIDE-BY-SIDE ZONES + AI + QUALITY WARNINGS + APPROVAL-GATED CHARGES) */}
          {smartComparison && linkedDelivery && (
            <div className="p-4 sm:p-5 rounded-xl bg-amber-500/10 border border-amber-500/35 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Columns2 className="w-4 h-4" />
                    3. Comparação Inteligente: Entrega ({linkedDelivery.inspectionNumber}) vs. Devolução
                  </h3>
                  <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                    Distingue danos pré-existentes de novos danos e compara fotos lado a lado da mesma zona da viatura.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowComparePanel((v) => !v)}
                    className="px-3 py-1.5 rounded-lg border border-amber-500/40 text-xs font-semibold cursor-pointer"
                  >
                    {showComparePanel ? 'Ocultar Fotos Lado a Lado' : 'Mostrar Fotos Lado a Lado'}
                  </button>
                  <button
                    type="button"
                    onClick={handleRunAiComparison}
                    disabled={aiLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] text-xs font-semibold hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? 'A analisar com IA...' : 'Analisar Novos Danos com IA'}
                  </button>
                </div>
              </div>

              {/* Telemetry & Damage KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-white/85 dark:bg-zinc-950/85 border border-amber-500/20">
                  <p className="text-[10px] uppercase text-zinc-500">KM Percorridos</p>
                  <p className="font-mono font-bold text-base mt-0.5">
                    +{smartComparison.kmDriven.toLocaleString('pt-PT')} km
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white/85 dark:bg-zinc-950/85 border border-amber-500/20">
                  <p className="text-[10px] uppercase text-zinc-500">Combustível / Carga</p>
                  <p
                    className={`font-mono font-bold text-base mt-0.5 ${
                      smartComparison.fuelDeltaPct < 0 ? 'text-red-600' : 'text-emerald-600'
                    }`}
                  >
                    {smartComparison.fuelDeltaPct >= 0 ? '+' : ''}
                    {smartComparison.fuelDeltaPct}%
                    {smartComparison.batteryDeltaPct !== undefined
                      ? ` / EV ${smartComparison.batteryDeltaPct >= 0 ? '+' : ''}${smartComparison.batteryDeltaPct}%`
                      : ''}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white/85 dark:bg-zinc-950/85 border border-amber-500/20">
                  <p className="text-[10px] uppercase text-zinc-500">Danos Pré-Existentes</p>
                  <p className="font-mono font-bold text-base mt-0.5 text-zinc-700 dark:text-zinc-200">
                    {smartComparison.preExistingDamages.length}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white/85 dark:bg-zinc-950/85 border border-amber-500/20">
                  <p className="text-[10px] uppercase text-zinc-500">Novos Danos</p>
                  <p
                    className={`font-mono font-bold text-base mt-0.5 ${
                      smartComparison.newDamages.length > 0 ? 'text-red-600' : 'text-emerald-600'
                    }`}
                  >
                    {smartComparison.newDamages.length}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-white/85 dark:bg-zinc-950/85 border border-amber-500/20">
                  <p className="text-[10px] uppercase text-zinc-500">Itens Agravados</p>
                  <p className="font-mono font-bold text-base mt-0.5">
                    {smartComparison.regressedChecklistItems.length}
                  </p>
                </div>
              </div>

              {/* Lighting / Angle / Missing Photo Quality Warnings */}
              {allCombinedQualityWarnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-600/35 space-y-1 text-xs">
                  <p className="font-semibold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Avisos de Qualidade / Fiabilidade da Comparação Fotográfica ({allCombinedQualityWarnings.length})
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5 text-amber-900 dark:text-amber-300">
                    {allCombinedQualityWarnings.map((w) => (
                      <li key={w.id}>{w.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Side-by-Side Zone Photos Comparison */}
              {showComparePanel && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Comparação Fotográfica Lado a Lado (Mesma Zona da Viatura)
                  </p>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {smartComparison.zonePairs
                      .filter((p) => p.deliveryPhotos.length > 0 || p.returnPhotos.length > 0)
                      .map((pair) => (
                        <div
                          key={pair.zone}
                          className="p-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-zinc-950 dark:text-white">
                              {pair.label}
                            </span>
                            <span
                              className={`text-[10px] font-semibold ${
                                pair.status === 'comparable'
                                  ? 'text-emerald-600'
                                  : 'text-amber-600'
                              }`}
                            >
                              {pair.status === 'comparable'
                                ? 'Comparável'
                                : pair.status === 'missing_delivery'
                                  ? 'Sem foto na Entrega'
                                  : 'Sem foto na Devolução'}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="block text-[10px] font-semibold uppercase text-emerald-600">
                                Entrega ({pair.deliveryPhotos.length})
                              </span>
                              {pair.deliveryPhotos[0] ? (
                                <img
                                  src={pair.deliveryPhotos[0].dataUrl}
                                  alt={`Entrega ${pair.label}`}
                                  className="w-full h-28 object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                                />
                              ) : (
                                <div className="h-28 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 flex items-center justify-center text-[11px] text-zinc-400">
                                  Sem foto
                                </div>
                              )}
                            </div>
                            <div className="space-y-1">
                              <span className="block text-[10px] font-semibold uppercase text-[#9A7732] dark:text-[#D4AF37]">
                                Devolução ({pair.returnPhotos.length})
                              </span>
                              {pair.returnPhotos[0] ? (
                                <img
                                  src={pair.returnPhotos[0].dataUrl}
                                  alt={`Devolução ${pair.label}`}
                                  className="w-full h-28 object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                                />
                              ) : (
                                <div className="h-28 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 flex items-center justify-center text-[11px] text-zinc-400">
                                  Sem foto
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* HUMAN-IN-THE-LOOP AI SUGGESTIONS (CONFIRM, EDIT OR DISCARD) */}
              {(aiSuggestions.length > 0 || aiSummary) && (
                <div className="pt-3 border-t border-amber-500/30 space-y-2.5">
                  <p className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#C6A15B]" />
                    Sugestões de IA (Confirmar, Editar ou Descartar antes de oficializar)
                  </p>
                  {aiSummary && (
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 italic">{aiSummary}</p>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {aiSuggestions.map((s) => {
                      const isEditingThis = editingAiId === s.id && editingAiDraft;
                      return (
                        <div
                          key={s.id}
                          className="p-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-950 dark:text-white">
                              {ZONE_LABEL_MAP[s.zone || s.view] || s.view} ·{' '}
                              {DAMAGE_TYPE_META[s.damageType]?.label}
                            </span>
                            <span className="font-mono text-[11px] text-[#9A7732] dark:text-[#D4AF37]">
                              Confiança: {s.confidence}%
                            </span>
                          </div>

                          {isEditingThis ? (
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={editingAiDraft.description}
                                onChange={(e) =>
                                  setEditingAiDraft({
                                    ...editingAiDraft,
                                    description: e.target.value,
                                  })
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <select
                                  value={editingAiDraft.damageType}
                                  onChange={(e) =>
                                    setEditingAiDraft({
                                      ...editingAiDraft,
                                      damageType: e.target.value as DamageType,
                                    })
                                  }
                                  className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900"
                                >
                                  {(Object.entries(DAMAGE_TYPE_META) as [DamageType, { label: string }][]).map(
                                    ([k, m]) => (
                                      <option key={k} value={k}>
                                        {m.label}
                                      </option>
                                    )
                                  )}
                                </select>
                                <select
                                  value={editingAiDraft.severity}
                                  onChange={(e) =>
                                    setEditingAiDraft({
                                      ...editingAiDraft,
                                      severity: e.target.value as 'low' | 'medium' | 'high',
                                    })
                                  }
                                  className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900"
                                >
                                  <option value="low">Leve</option>
                                  <option value="medium">Média</option>
                                  <option value="high">Grave</option>
                                </select>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleReviewAiSuggestion(s, 'confirmed', editingAiDraft)
                                  }
                                  className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Guardar & Confirmar Dano
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAiId(null);
                                    setEditingAiDraft(null);
                                  }}
                                  className="px-2 py-1 rounded border border-zinc-300 text-[11px] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p className="text-zinc-600 dark:text-zinc-400">{s.description}</p>
                              {s.reviewStatus === 'pending_review' ? (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => handleReviewAiSuggestion(s, 'confirmed')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" /> Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAiId(s.id);
                                      setEditingAiDraft({
                                        description: s.description,
                                        damageType: s.damageType,
                                        severity: s.severity,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] text-[11px] font-semibold cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" /> Editar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReviewAiSuggestion(s, 'rejected')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] cursor-pointer"
                                  >
                                    <X className="w-3 h-3" /> Descartar
                                  </button>
                                </div>
                              ) : (
                                <p
                                  className={`text-[11px] font-semibold ${
                                    s.reviewStatus === 'confirmed'
                                      ? 'text-emerald-600'
                                      : 'text-zinc-400'
                                  }`}
                                >
                                  {s.reviewStatus === 'confirmed'
                                    ? `Confirmado por ${s.reviewedBy}`
                                    : `Descartado por ${s.reviewedBy}`}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* APPROVAL-GATED CHARGES FOR DAMAGES, CLEANING, FUEL OR EXTRA KM */}
              {chargeProposals.length > 0 && (
                <div className="pt-3 border-t border-amber-500/30 space-y-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-zinc-950 dark:text-white">
                      Cobranças de Danos, Limpeza, Combustível ou KM Extra (Requer Aprovação)
                    </p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                      Nenhuma cobrança entra no Financeiro ou na Caução sem aprovação prévia configurada no ERP.
                    </p>
                  </div>
                  <div className="space-y-2">
                    {chargeProposals.map((p) => {
                      const isPosted = Boolean(
                        p.postedTransactionId || p.postedDepositDeductionId
                      );
                      return (
                        <div
                          key={p.id}
                          className="p-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-zinc-950 dark:text-white">
                                {p.label}
                              </span>
                              <span
                                className={`text-[10px] font-semibold ${
                                  isPosted
                                    ? 'text-emerald-600'
                                    : p.approvalStatus === 'approved'
                                      ? 'text-blue-600'
                                      : p.approvalStatus === 'rejected'
                                        ? 'text-zinc-400'
                                        : 'text-amber-600'
                                }`}
                              >
                                {isPosted
                                  ? p.postedDepositDeductionId
                                    ? '✓ Descontada na Caução'
                                    : '✓ Lançada no Financeiro'
                                  : p.approvalStatus === 'approved'
                                    ? `Aprovada por ${p.approvedBy}`
                                    : p.approvalStatus === 'rejected'
                                      ? `Rejeitada por ${p.approvedBy}`
                                      : 'Aguarda Aprovação'}
                              </span>
                            </div>
                            <p className="text-[11px] text-zinc-500">{p.description}</p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              disabled={isPosted || p.approvalStatus === 'rejected'}
                              value={p.amount}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value) || 0);
                                setChargeProposals((prev) =>
                                  prev.map((x) => (x.id === p.id ? { ...x, amount: val } : x))
                                );
                              }}
                              className="w-24 px-2 py-1 text-xs font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900"
                            />
                            <select
                              disabled={isPosted || p.approvalStatus === 'rejected'}
                              value={p.target}
                              onChange={(e) => {
                                const tgt = e.target.value as 'finance' | 'deposit';
                                setChargeProposals((prev) =>
                                  prev.map((x) => (x.id === p.id ? { ...x, target: tgt } : x))
                                );
                              }}
                              className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900"
                            >
                              <option value="deposit">Descontar Caução</option>
                              <option value="finance">Conta Financeiro</option>
                            </select>

                            {!isPosted && p.approvalStatus === 'pending_approval' && canApproveCharges && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleApproveOrRejectCharge(p.id, 'approved', p.amount, p.target)
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Aprovar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApproveOrRejectCharge(p.id, 'rejected')}
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] cursor-pointer"
                                >
                                  Rejeitar
                                </button>
                              </>
                            )}

                            {!isPosted && p.approvalStatus === 'approved' && (
                              <button
                                type="button"
                                disabled={postingChargeId === p.id}
                                onClick={() => handlePostCharge(p)}
                                className="px-3 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {postingChargeId === p.id
                                  ? 'A lançar...'
                                  : p.target === 'deposit'
                                    ? 'Lançar na Caução'
                                    : 'Lançar no Financeiro'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. STRUCTURED CHECKLIST (17 ITEMS) */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                4. Checklist de Componentes, Chaves, Documentos & Acessórios
              </h2>
              {!isSignedImmutable && (
                <button
                  type="button"
                  onClick={() => setChecklist(defaultChecklist())}
                  className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                >
                  Marcar Todos OK
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {CHECKLIST_ITEMS.map((item) => {
                const currentVal = checklist[item.key] || 'ok';
                return (
                  <div
                    key={item.key}
                    className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-col gap-2"
                  >
                    <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {item.label}
                    </span>
                    <div className="grid grid-cols-4 gap-1">
                      {(Object.keys(CONDITION_META) as InspectionItemCondition[]).map((cond) => (
                        <button
                          key={cond}
                          type="button"
                          disabled={isSignedImmutable}
                          onClick={() =>
                            setChecklist((prev) => ({ ...prev, [item.key]: cond }))
                          }
                          className={`py-1 px-1 rounded text-[10px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                            currentVal === cond
                              ? CONDITION_META[cond].btnActive
                              : 'bg-white dark:bg-zinc-950 text-zinc-500 border-zinc-200 dark:border-zinc-800'
                          }`}
                        >
                          {CONDITION_META[cond].label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 5. INTERACTIVE DAMAGE MAP + PER-DAMAGE PHOTO & VIDEO */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                5. Mapa Visual de Danos & Provas Individuais (Foto + Vídeo)
              </h2>
              <p className="text-xs text-zinc-500">
                Toque na viatura para assinalar riscos, amolgadelas, peças partidas ou outros danos e anexe fotos e vídeos específicos de cada dano.
              </p>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <div className="xl:col-span-7">
                <VehicleDamageMap
                  activeView={activeView}
                  onChangeView={setActiveView}
                  markers={damageMarkers}
                  comparisonMarkers={
                    inspectionType === 'return' ? linkedDelivery?.damageMarkers || [] : []
                  }
                  selectedMarkerId={selectedMarkerId}
                  onSelectMarker={setSelectedMarkerId}
                  onPlaceMarker={handlePlaceDamageMarker}
                />
              </div>

              <div className="xl:col-span-5 space-y-3">
                {selectedMarker ? (
                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-[#C6A15B]/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-950 dark:text-white">
                        Dano #{damageMarkers.findIndex((m) => m.id === selectedMarker.id) + 1} (
                        {VEHICLE_VIEWS.find((v) => v.key === selectedMarker.view)?.label})
                        {selectedMarker.preExisting ? ' · Pré-Existente' : ' · Novo'}
                      </span>
                      {!isSignedImmutable && (
                        <button
                          type="button"
                          onClick={() => removeMarker(selectedMarker.id)}
                          className="text-xs text-red-600 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Remover
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">Tipo</label>
                        <select
                          disabled={isSignedImmutable}
                          value={selectedMarker.damageType}
                          onChange={(e) =>
                            updateSelectedMarker({ damageType: e.target.value as DamageType })
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        >
                          {(
                            Object.entries(DAMAGE_TYPE_META) as [
                              DamageType,
                              (typeof DAMAGE_TYPE_META)[DamageType],
                            ][]
                          ).map(([k, meta]) => (
                            <option key={k} value={k}>
                              {meta.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">Gravidade</label>
                        <select
                          disabled={isSignedImmutable}
                          value={selectedMarker.severity}
                          onChange={(e) =>
                            updateSelectedMarker({
                              severity: e.target.value as 'low' | 'medium' | 'high',
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        >
                          <option value="low">Leve</option>
                          <option value="medium">Média</option>
                          <option value="high">Grave</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Descrição</label>
                      <input
                        type="text"
                        disabled={isSignedImmutable}
                        value={selectedMarker.description}
                        onChange={(e) => updateSelectedMarker({ description: e.target.value })}
                        placeholder="Ex.: Amolgadela 8cm no guarda-lamas traseiro direito"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>

                    {!isSignedImmutable && (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] text-[11px] font-semibold cursor-pointer">
                            <Camera className="w-3.5 h-3.5" /> Foto Dano
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={handleUploadDamagePhoto}
                              className="hidden"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-[11px] font-semibold cursor-pointer">
                            <Video className="w-3.5 h-3.5" /> Vídeo Dano (Câmara)
                            <input
                              type="file"
                              accept="video/*"
                              capture="environment"
                              onChange={handleUploadDamageVideoFile}
                              className="hidden"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium cursor-pointer">
                            <Upload className="w-3 h-3" /> Anexar Vídeo
                            <input
                              type="file"
                              accept="video/*"
                              onChange={handleUploadDamageVideoFile}
                              className="hidden"
                            />
                          </label>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="url"
                            value={videoUrlInput}
                            onChange={(e) => setVideoUrlInput(e.target.value)}
                            placeholder="Ou link externo do vídeo (https://...)"
                            className="flex-1 px-2.5 py-1.5 text-[11px] rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                          />
                          <button
                            type="button"
                            onClick={handleAddDamageVideoLink}
                            className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-[11px] font-medium hover:border-[#C6A15B] cursor-pointer"
                          >
                            Link
                          </button>
                        </div>
                      </div>
                    )}

                    {(selectedMarker.media || []).length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {selectedMarker.media?.map((med) => (
                          <div
                            key={med.id}
                            className="relative rounded border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-950"
                          >
                            {med.kind === 'photo' ? (
                              <img
                                src={med.dataUrl}
                                alt={med.name}
                                className="w-full h-16 object-cover"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenAuthorizedVideo(med)}
                                className="w-full h-16 flex flex-col items-center justify-center text-[10px] text-[#9A7732] dark:text-[#D4AF37] p-1 text-center cursor-pointer"
                              >
                                <Play className="w-4 h-4 mb-0.5" />
                                Ver Vídeo
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-dashed border-zinc-300 dark:border-zinc-700 text-xs text-zinc-500 text-center">
                    Clique em qualquer zona da viatura no mapa para marcar um dano e anexar fotos ou vídeos.
                  </div>
                )}

                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Danos Registados ({damageMarkers.length})
                  </p>
                  {damageMarkers.map((dm, idx) => (
                    <button
                      key={dm.id}
                      type="button"
                      onClick={() => {
                        setActiveView(dm.view);
                        setSelectedMarkerId(dm.id);
                      }}
                      className={`w-full p-2 rounded-lg border text-left text-xs flex items-center justify-between gap-2 cursor-pointer ${
                        selectedMarkerId === dm.id
                          ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950'
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold mr-1.5">#{idx + 1}</span>
                        <span className="font-semibold">
                          {DAMAGE_TYPE_META[dm.damageType]?.label}
                        </span>
                        <span
                          className={`ml-1.5 text-[10px] font-semibold ${
                            dm.preExisting ? 'text-zinc-500' : 'text-red-600'
                          }`}
                        >
                          {dm.preExisting ? '(Pré-existente)' : '(Novo)'}
                        </span>
                        {dm.description && (
                          <p className="text-[11px] text-zinc-500 truncate">{dm.description}</p>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                        {dm.media?.length || 0} média
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Observações Gerais</label>
              <textarea
                rows={3}
                disabled={isSignedImmutable}
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Notas adicionais sobre estado da viatura, chaves, acessórios ou acordo com o cliente..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* 6. SIGNATURES */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              6. Assinaturas no Ecrã (Cliente / Condutor + Funcionário)
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <SignaturePad
                label="Assinatura do Cliente / Condutor"
                subtitle={selectedClient?.name || driverName || 'Condutor responsável'}
                value={clientSignatureUrl}
                onChange={isSignedImmutable ? () => {} : setClientSignatureUrl}
                height={145}
              />
              <SignaturePad
                label="Assinatura do Funcionário Responsável"
                subtitle={staffName || userProfile?.displayName || 'Inspetor SAF Rent a Car'}
                value={staffSignatureUrl}
                onChange={isSignedImmutable ? () => {} : setStaffSignatureUrl}
                height={145}
              />
            </div>
          </div>

          {/* 7. SAVE DRAFT / FINALIZE, PDF, BACKUP & AUTHORIZED SHARE */}
          <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
            {!isSignedImmutable && (
              <label className="flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachmentsConfirmed}
                  onChange={(e) => setAttachmentsConfirmed(e.target.checked)}
                  className="accent-[#C6A15B]"
                />
                Confirmo que todas as fotografias ({viewPhotos.length}) e vídeos (
                {walkaroundVideos.length +
                  damageMarkers.reduce(
                    (s, d) => s + (d.media || []).filter((m) => m.kind === 'video').length,
                    0
                  )}
                ) foram guardados antes de finalizar a vistoria.
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(canCreate || canEdit) && !isSignedImmutable && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={(e) => handleSaveInspection(e, 'draft')}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold hover:border-[#C6A15B] cursor-pointer disabled:opacity-50"
                    >
                      Guardar Rascunho
                    </button>
                    <button
                      type="button"
                      disabled={saving || !uploadSummary.canFinalize}
                      onClick={(e) => handleSaveInspection(e, 'completed')}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {saving ? 'A finalizar...' : 'Concluir & Assinar Vistoria'}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleGeneratePdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  <FileDown className="w-4 h-4" />
                  Gerar Relatório PDF
                </button>

                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-xs font-medium cursor-pointer"
                >
                  <HardDriveDownload className="w-4 h-4 text-[#C6A15B]" />
                  Backup JSON
                </button>
              </div>
            </div>

            {/* Authorized Sharing */}
            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendAuthorized}
                  onChange={(e) => setSendAuthorized(e.target.checked)}
                  className="accent-[#C6A15B]"
                />
                Autorizo o envio desta vistoria ao cliente por WhatsApp ou E-mail
              </label>

              {sendAuthorized && (
                <div className="flex items-center gap-2">
                  <a
                    href={shareUrls.waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </a>
                  <a
                    href={shareUrls.mailHref}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-900 text-white text-xs font-semibold"
                  >
                    <Mail className="w-3.5 h-3.5" /> E-mail
                  </a>
                </div>
              )}
            </div>
          </div>
        </form>
          )}
        </div>
      )}

      {/* CORRECTION VERSION MODAL */}
      {showCorrectionModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <GitBranch className="w-4 h-4 text-[#C6A15B]" />
                Criar Nova Versão Corrigida
              </h3>
              <button
                type="button"
                onClick={() => setShowCorrectionModal(false)}
                className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              A versão assinada atual ({inspectionNumber} v{editingInspection?.version || 1}) será preservada integralmente para auditoria. A nova versão registará automaticamente a data, o responsável ({userProfile?.displayName}) e o motivo abaixo.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Motivo da Correção *</label>
              <textarea
                rows={3}
                value={correctionReasonInput}
                onChange={(e) => setCorrectionReasonInput(e.target.value)}
                placeholder="Ex.: Retificação da leitura do odómetro ou inclusão de dano identificado após lavagem..."
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCorrectionModal(false)}
                className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={creatingCorrection || !correctionReasonInput.trim()}
                onClick={handleCreateCorrectionVersion}
                className="px-4 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingCorrection ? 'A criar versão...' : 'Confirmar Nova Versão'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUTHORIZED VIDEO VIEWER MODAL */}
      {activeVideoModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between text-white">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <Video className="w-4 h-4 text-[#D4AF37]" />
                {activeVideoModal.name} (Acesso Autorizado)
              </span>
              <button
                type="button"
                onClick={() => {
                  if (activeVideoModal.revokeOnClose) {
                    URL.revokeObjectURL(activeVideoModal.objectUrl);
                  }
                  setActiveVideoModal(null);
                }}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <video
              src={activeVideoModal.objectUrl}
              controls
              className="w-full max-h-[70vh] rounded-lg bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
};
