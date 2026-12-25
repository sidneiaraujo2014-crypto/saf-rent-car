import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  Car,
  CheckCircle2,
  Edit3,
  FileText,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { isSafeImageSrc } from '../lib/rbac';
import { compressImageToDataUrl } from '../lib/validators';
import {
  InsuranceAttachment,
  InsuranceClaim,
  InsuranceClaimFault,
  InsuranceClaimStatus,
  InsurancePaymentFrequency,
  InsurancePolicy,
  InsurancePolicyStatus,
  InsuranceUsageType,
} from '../types/erp';

interface InsuranceModuleProps {
  highlightId?: string;
}

const USAGE_META: Record<InsuranceUsageType, { label: string; short: string; badge: string }> = {
  particular: {
    label: 'Seguro Particular',
    short: 'Particular',
    badge: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  },
  rent_a_car: {
    label: 'Seguro Rent-a-Car',
    short: 'Rent-a-Car',
    badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  },
  tvde: {
    label: 'Seguro TVDE',
    short: 'TVDE',
    badge: 'bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37]',
  },
  uber_eats: {
    label: 'Seguro Uber Eats / Estafeta',
    short: 'Uber Eats',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

const ALL_USAGES: InsuranceUsageType[] = ['particular', 'rent_a_car', 'tvde', 'uber_eats'];

const DEFAULT_COVERAGES: string[] = [
  'Responsabilidade Civil Obrigatória (50M€)',
  'Danos Próprios (Choque, Colisão e Capotamento)',
  'Quebra Isolada de Vidros (QIV)',
  'Assistência em Viagem 24h',
  'Ocupantes / Acidentes Pessoais Condutor',
  'Furto ou Roubo',
  'Incêndio, Raio e Explosão',
  'Fenómenos da Natureza / Atos Maliciosos',
  'Proteção Jurídica',
  'Viatura de Substituição',
  'Transporte Remunerado de Passageiros (TVDE)',
  'Aluguer sem Condutor (Rent-a-Car)',
];

const POLICY_STATUS_META: Record<InsurancePolicyStatus, { label: string; cls: string }> = {
  active: { label: 'Ativa', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  expiring: { label: 'A Vencer', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  expired: { label: 'Expirada', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
  suspended: { label: 'Suspensa', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  cancelled: { label: 'Cancelada', cls: 'bg-zinc-200 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-500' },
};

const FREQ_LABELS: Record<InsurancePaymentFrequency, string> = {
  annual: 'Anual',
  semiannual: 'Semestral',
  quarterly: 'Trimestral',
  monthly: 'Mensal',
};

const CLAIM_STATUS_META: Record<InsuranceClaimStatus, { label: string; cls: string }> = {
  reported: { label: 'Participado', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  under_appraisal: { label: 'Em Peritagem', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  approved: { label: 'Aprovado', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300' },
  in_repair: { label: 'Em Reparação', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  indemnified: { label: 'Indemnizado', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  closed: { label: 'Encerrado', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  rejected: { label: 'Rejeitado', cls: 'bg-red-500/15 text-red-700 dark:text-red-300' },
};

const FAULT_LABELS: Record<InsuranceClaimFault, string> = {
  pending: 'Em Apuramento',
  driver_client: 'Culpa Condutor / Cliente',
  third_party: 'Culpa de Terceiro',
  shared: 'Culpa Partilhada (50/50)',
  no_fault: 'Sem Culpa / Caso Fortuito',
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (base: string, days: number) => {
  const d = new Date(`${base}T12:00:00`);
  if (Number.isNaN(d.getTime())) return todayIso();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysUntil = (iso?: string): number => {
  if (!iso) return -999;
  const target = new Date(`${iso.slice(0, 10)}T12:00:00`).getTime();
  const now = new Date(`${todayIso()}T12:00:00`).getTime();
  if (Number.isNaN(target)) return -999;
  return Math.round((target - now) / 86400000);
};
const nowLocalDateTime = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export const InsuranceModule: React.FC<InsuranceModuleProps> = ({ highlightId }) => {
  const {
    insurancePolicies,
    insuranceClaims,
    vehicles,
    contracts,
    clients,
    maintenances,
    activeCompany,
    language,
    hasPermission,
    checkVehicleInsuranceCoverage,
    identifyResponsibleDriver,
    saveInsurancePolicy,
    deleteInsurancePolicy,
    saveInsuranceClaim,
    deleteInsuranceClaim,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const fmt = (v: number) => formatCurrency(v, language, cur);

  const canCreate = hasPermission('insurance', 'create');
  const canEdit = hasPermission('insurance', 'edit');
  const canDelete = hasPermission('insurance', 'delete');

  const [activeTab, setActiveTab] = useState<'policies' | 'matrix' | 'claims'>('policies');
  const [policyUsageFilter, setPolicyUsageFilter] = useState<string>('all');
  const [policyStatusFilter, setPolicyStatusFilter] = useState<string>('all');
  const [claimStatusFilter, setClaimStatusFilter] = useState<string>('all');
  const [matrixSearch, setMatrixSearch] = useState('');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // ==================== POLICY MODAL STATE ====================
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<InsurancePolicy | null>(null);
  const [polNumber, setPolNumber] = useState('');
  const [polInsurer, setPolInsurer] = useState('');
  const [polInsurerPhone, setPolInsurerPhone] = useState('');
  const [polInsurerEmail, setPolInsurerEmail] = useState('');
  const [polBroker, setPolBroker] = useState('');
  const [polVehicleId, setPolVehicleId] = useState('');
  const [polPrimaryUsage, setPolPrimaryUsage] = useState<InsuranceUsageType>('rent_a_car');
  const [polAuthorizedUsages, setPolAuthorizedUsages] = useState<InsuranceUsageType[]>(['rent_a_car']);
  const [polGreenCardNumber, setPolGreenCardNumber] = useState('');
  const [polGreenCardIssue, setPolGreenCardIssue] = useState(todayIso());
  const [polGreenCardExpiry, setPolGreenCardExpiry] = useState(addDaysIso(todayIso(), 365));
  const [polStartDate, setPolStartDate] = useState(todayIso());
  const [polExpiryDate, setPolExpiryDate] = useState(addDaysIso(todayIso(), 365));
  const [polFrequency, setPolFrequency] = useState<InsurancePaymentFrequency>('annual');
  const [polPremium, setPolPremium] = useState(850);
  const [polDeductible, setPolDeductible] = useState(500);
  const [polCoverages, setPolCoverages] = useState<string[]>([
    'Responsabilidade Civil Obrigatória (50M€)',
    'Assistência em Viagem 24h',
    'Quebra Isolada de Vidros (QIV)',
  ]);
  const [polCustomCoverage, setPolCustomCoverage] = useState('');
  const [polStatus, setPolStatus] = useState<InsurancePolicyStatus>('active');
  const [polAttachments, setPolAttachments] = useState<InsuranceAttachment[]>([]);
  const [polAutoPostFinance, setPolAutoPostFinance] = useState(true);
  const [polNotes, setPolNotes] = useState('');
  const [polSaving, setPolSaving] = useState(false);
  const [polError, setPolError] = useState<string | null>(null);

  // ==================== CLAIM MODAL STATE ====================
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [editingClaim, setEditingClaim] = useState<InsuranceClaim | null>(null);
  const [clmNumber, setClmNumber] = useState('');
  const [clmPolicyId, setClmPolicyId] = useState('');
  const [clmInsurer, setClmInsurer] = useState('');
  const [clmInsurerRef, setClmInsurerRef] = useState('');
  const [clmVehicleId, setClmVehicleId] = useState('');
  const [clmContractId, setClmContractId] = useState('');
  const [clmDriverClientId, setClmDriverClientId] = useState('');
  const [clmDriverClientName, setClmDriverClientName] = useState('');
  const [clmAccidentDateTime, setClmAccidentDateTime] = useState(nowLocalDateTime());
  const [clmLocation, setClmLocation] = useState('');
  const [clmDescription, setClmDescription] = useState('');
  const [clmDaaSigned, setClmDaaSigned] = useState(false);
  const [clmPoliceReport, setClmPoliceReport] = useState('');
  const [clmThirdName, setClmThirdName] = useState('');
  const [clmThirdPlate, setClmThirdPlate] = useState('');
  const [clmThirdInsurer, setClmThirdInsurer] = useState('');
  const [clmFaultStatus, setClmFaultStatus] = useState<InsuranceClaimFault>('pending');
  const [clmAppraisalDate, setClmAppraisalDate] = useState('');
  const [clmAppraiserName, setClmAppraiserName] = useState('');
  const [clmAppraisalSummary, setClmAppraisalSummary] = useState('');
  const [clmEstRepair, setClmEstRepair] = useState(0);
  const [clmIndemnity, setClmIndemnity] = useState(0);
  const [clmDeductibleCharged, setClmDeductibleCharged] = useState(0);
  const [clmReplVehicleId, setClmReplVehicleId] = useState('');
  const [clmReplStart, setClmReplStart] = useState('');
  const [clmReplEnd, setClmReplEnd] = useState('');
  const [clmLinkedMaintId, setClmLinkedMaintId] = useState('');
  const [clmWorkshop, setClmWorkshop] = useState('');
  const [clmRepairStatus, setClmRepairStatus] = useState<'not_started' | 'scheduled' | 'in_progress' | 'completed'>('not_started');
  const [clmStatus, setClmStatus] = useState<InsuranceClaimStatus>('reported');
  const [clmPhotos, setClmPhotos] = useState<InsuranceAttachment[]>([]);
  const [clmDocs, setClmDocs] = useState<InsuranceAttachment[]>([]);
  const [clmNotes, setClmNotes] = useState('');
  const [clmAutoDetectMsg, setClmAutoDetectMsg] = useState<string | null>(null);
  const [clmSaving, setClmSaving] = useState(false);
  const [clmError, setClmError] = useState<string | null>(null);

  // ==================== KPI METRICS ====================
  const kpis = useMemo(() => {
    const today = todayIso();
    let activePolicies = 0;
    let expiringOrExpired = 0;
    let annualPremiumTotal = 0;

    for (const p of insurancePolicies) {
      const remPolicy = daysUntil(p.expiryDate);
      const remGc = daysUntil(p.greenCardExpiryDate);
      const effectiveExpired = p.status === 'expired' || p.expiryDate < today || p.greenCardExpiryDate < today;
      const effectiveExpiring = !effectiveExpired && (remPolicy <= 30 || remGc <= 30);

      if (p.status === 'active' || p.status === 'expiring') {
        if (!effectiveExpired) activePolicies += 1;
        annualPremiumTotal += p.annualizedPremium ?? p.premiumAmount ?? 0;
      }
      if (effectiveExpired || effectiveExpiring) {
        expiringOrExpired += 1;
      }
    }

    // Count operational vehicles blocked for their primary fleet role
    let blockedVehicles = 0;
    for (const v of vehicles) {
      if (v.status === 'sold' || v.status === 'inactive') continue;
      const requiredUsage: InsuranceUsageType =
        v.status === 'tvde' || v.status === 'slot'
          ? 'tvde'
          : v.status === 'uber_eats'
            ? 'uber_eats'
            : 'rent_a_car';
      const check = checkVehicleInsuranceCoverage(v.id, requiredUsage);
      if (!check.valid) blockedVehicles += 1;
    }

    const openClaims = insuranceClaims.filter(
      (c) => c.status !== 'closed' && c.status !== 'rejected' && c.status !== 'indemnified'
    ).length;
    const totalIndemnity = insuranceClaims.reduce((s, c) => s + (Number(c.approvedIndemnity) || 0), 0);
    const totalEstimatedRepair = insuranceClaims.reduce((s, c) => s + (Number(c.estimatedRepairCost) || 0), 0);

    return {
      activePolicies,
      expiringOrExpired,
      annualPremiumTotal,
      blockedVehicles,
      openClaims,
      totalIndemnity,
      totalEstimatedRepair,
    };
  }, [insurancePolicies, insuranceClaims, vehicles, checkVehicleInsuranceCoverage]);

  // ==================== POLICY HANDLERS ====================
  const openNewPolicy = (prefillVehicleId?: string, prefillUsage?: InsuranceUsageType) => {
    setEditingPolicy(null);
    setPolNumber('');
    setPolInsurer('');
    setPolInsurerPhone('');
    setPolInsurerEmail('');
    setPolBroker('');
    const chosenVeh = prefillVehicleId || vehicles[0]?.id || '';
    setPolVehicleId(chosenVeh);
    const usage = prefillUsage || 'rent_a_car';
    setPolPrimaryUsage(usage);
    setPolAuthorizedUsages([usage]);
    setPolGreenCardNumber('');
    const start = todayIso();
    setPolStartDate(start);
    setPolExpiryDate(addDaysIso(start, 365));
    setPolGreenCardIssue(start);
    setPolGreenCardExpiry(addDaysIso(start, 365));
    setPolFrequency('annual');
    setPolPremium(850);
    setPolDeductible(500);
    setPolCoverages([
      'Responsabilidade Civil Obrigatória (50M€)',
      'Assistência em Viagem 24h',
      'Quebra Isolada de Vidros (QIV)',
    ]);
    setPolCustomCoverage('');
    setPolStatus('active');
    setPolAttachments([]);
    setPolAutoPostFinance(true);
    setPolNotes('');
    setPolError(null);
    setPolicyModalOpen(true);
  };

  const openEditPolicy = (p: InsurancePolicy) => {
    setEditingPolicy(p);
    setPolNumber(p.policyNumber);
    setPolInsurer(p.insurerName);
    setPolInsurerPhone(p.insurerPhone || '');
    setPolInsurerEmail(p.insurerEmail || '');
    setPolBroker(p.brokerName || '');
    setPolVehicleId(p.vehicleId);
    setPolPrimaryUsage(p.primaryUsage);
    setPolAuthorizedUsages(p.authorizedUsages?.length ? p.authorizedUsages : [p.primaryUsage]);
    setPolGreenCardNumber(p.greenCardNumber);
    setPolGreenCardIssue(p.greenCardIssueDate || p.startDate);
    setPolGreenCardExpiry(p.greenCardExpiryDate);
    setPolStartDate(p.startDate);
    setPolExpiryDate(p.expiryDate);
    setPolFrequency(p.paymentFrequency);
    setPolPremium(p.premiumAmount);
    setPolDeductible(p.deductibleAmount);
    setPolCoverages(p.coverages || []);
    setPolCustomCoverage('');
    setPolStatus(p.status);
    setPolAttachments(p.attachments || []);
    setPolAutoPostFinance(false);
    setPolNotes(p.notes || '');
    setPolError(null);
    setPolicyModalOpen(true);
  };

  const toggleAuthorizedUsage = (u: InsuranceUsageType) => {
    setPolAuthorizedUsages((prev) => {
      if (prev.includes(u)) {
        const next = prev.filter((item) => item !== u);
        return next.length > 0 ? next : [polPrimaryUsage];
      }
      return [...prev, u];
    });
  };

  const toggleCoverage = (cov: string) => {
    setPolCoverages((prev) =>
      prev.includes(cov) ? prev.filter((c) => c !== cov) : [...prev, cov]
    );
  };

  const handlePolicyFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    category: InsuranceAttachment['category']
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let dataUrl = '';
      if (file.type.startsWith('image/')) {
        const res = await compressImageToDataUrl(file, 900, 0.72);
        dataUrl = res.dataUrl;
      } else {
        if (file.size > 400_000) {
          setPolError('Ficheiros não-imagem devem ter no máximo 400 KB para armazenamento direto.');
          return;
        }
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
          reader.readAsDataURL(file);
        });
      }
      setPolAttachments((prev) => [
        ...prev.slice(0, 11),
        {
          id: `att_${Date.now()}`,
          title: file.name.slice(0, 80),
          category,
          fileType: file.type || 'application/octet-stream',
          uploadedAt: new Date().toISOString(),
          dataUrl,
        },
      ]);
      setPolError(null);
    } catch (err) {
      setPolError(err instanceof Error ? err.message : 'Erro ao anexar documento.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolError(null);
    if (!polVehicleId || !polInsurer.trim() || !polNumber.trim() || !polGreenCardNumber.trim()) {
      setPolError('Preencha a viatura, seguradora, número de apólice e número da Carta Verde.');
      return;
    }
    const veh = vehicles.find((v) => v.id === polVehicleId);
    if (!veh) {
      setPolError('Viatura selecionada não encontrada.');
      return;
    }
    const finalUsages = Array.from(new Set([polPrimaryUsage, ...polAuthorizedUsages]));
    setPolSaving(true);
    try {
      await saveInsurancePolicy(
        {
          policyNumber: polNumber.trim(),
          insurerName: polInsurer.trim(),
          insurerPhone: polInsurerPhone.trim() || undefined,
          insurerEmail: polInsurerEmail.trim() || undefined,
          brokerName: polBroker.trim() || undefined,
          vehicleId: veh.id,
          vehiclePlate: veh.plate,
          vehicleModel: `${veh.brand} ${veh.model}`,
          primaryUsage: polPrimaryUsage,
          authorizedUsages: finalUsages,
          greenCardNumber: polGreenCardNumber.trim(),
          greenCardIssueDate: polGreenCardIssue || undefined,
          greenCardExpiryDate: polGreenCardExpiry,
          startDate: polStartDate,
          expiryDate: polExpiryDate,
          paymentFrequency: polFrequency,
          premiumAmount: Number(polPremium) || 0,
          deductibleAmount: Number(polDeductible) || 0,
          coverages: polCoverages,
          status: polStatus,
          attachments: polAttachments,
          notes: polNotes.trim() || undefined,
        },
        editingPolicy?.id,
        !editingPolicy && polAutoPostFinance
      );
      setPolicyModalOpen(false);
      setBanner({
        kind: 'ok',
        text: `Apólice ${polNumber.trim()} (${veh.plate}) guardada e sincronizada com a ficha da viatura.`,
      });
    } catch (err) {
      setPolError(err instanceof Error ? err.message : 'Erro ao guardar apólice.');
    } finally {
      setPolSaving(false);
    }
  };

  // ==================== CLAIM HANDLERS ====================
  const openNewClaim = (prefillVehicleId?: string) => {
    setEditingClaim(null);
    setClmNumber(`SIN-${new Date().getFullYear()}-${String(insuranceClaims.length + 1).padStart(4, '0')}`);
    const vId = prefillVehicleId || vehicles[0]?.id || '';
    setClmVehicleId(vId);
    const activePol = insurancePolicies.find(
      (p) => p.vehicleId === vId && (p.status === 'active' || p.status === 'expiring')
    );
    setClmPolicyId(activePol?.id || '');
    setClmInsurer(activePol?.insurerName || '');
    setClmInsurerRef('');
    setClmContractId('');
    setClmDriverClientId('');
    setClmDriverClientName('');
    setClmAccidentDateTime(nowLocalDateTime());
    setClmLocation('');
    setClmDescription('');
    setClmDaaSigned(false);
    setClmPoliceReport('');
    setClmThirdName('');
    setClmThirdPlate('');
    setClmThirdInsurer('');
    setClmFaultStatus('pending');
    setClmAppraisalDate('');
    setClmAppraiserName('');
    setClmAppraisalSummary('');
    setClmEstRepair(0);
    setClmIndemnity(0);
    setClmDeductibleCharged(activePol?.deductibleAmount || 0);
    setClmReplVehicleId('');
    setClmReplStart('');
    setClmReplEnd('');
    setClmLinkedMaintId('');
    setClmWorkshop('');
    setClmRepairStatus('not_started');
    setClmStatus('reported');
    setClmPhotos([]);
    setClmDocs([]);
    setClmNotes('');
    setClmAutoDetectMsg(null);
    setClmError(null);
    setClaimModalOpen(true);
  };

  const openEditClaim = (c: InsuranceClaim) => {
    setEditingClaim(c);
    setClmNumber(c.claimNumber);
    setClmPolicyId(c.policyId || '');
    setClmInsurer(c.insurerName);
    setClmInsurerRef(c.insurerProcessRef || '');
    setClmVehicleId(c.vehicleId);
    setClmContractId(c.contractId || '');
    setClmDriverClientId(c.driverOrClientId || '');
    setClmDriverClientName(c.driverOrClientName || '');
    setClmAccidentDateTime(c.accidentDateTime);
    setClmLocation(c.location);
    setClmDescription(c.description);
    setClmDaaSigned(Boolean(c.daaSigned));
    setClmPoliceReport(c.policeReportNumber || '');
    setClmThirdName(c.thirdPartyName || '');
    setClmThirdPlate(c.thirdPartyPlate || '');
    setClmThirdInsurer(c.thirdPartyInsurer || '');
    setClmFaultStatus(c.faultStatus);
    setClmAppraisalDate(c.appraisalDate || '');
    setClmAppraiserName(c.appraiserName || '');
    setClmAppraisalSummary(c.appraisalSummary || '');
    setClmEstRepair(c.estimatedRepairCost || 0);
    setClmIndemnity(c.approvedIndemnity || 0);
    setClmDeductibleCharged(c.deductibleCharged || 0);
    setClmReplVehicleId(c.replacementVehicleId || '');
    setClmReplStart(c.replacementStartDate || '');
    setClmReplEnd(c.replacementEndDate || '');
    setClmLinkedMaintId(c.linkedMaintenanceId || '');
    setClmWorkshop(c.repairWorkshop || '');
    setClmRepairStatus(c.repairStatus || 'not_started');
    setClmStatus(c.status);
    setClmPhotos(c.photos || []);
    setClmDocs(c.documents || []);
    setClmNotes(c.notes || '');
    setClmAutoDetectMsg(null);
    setClmError(null);
    setClaimModalOpen(true);
  };

  const handleClaimVehicleChange = (newVehId: string) => {
    setClmVehicleId(newVehId);
    const activePol = insurancePolicies.find(
      (p) => p.vehicleId === newVehId && (p.status === 'active' || p.status === 'expiring')
    );
    if (activePol) {
      setClmPolicyId(activePol.id);
      setClmInsurer(activePol.insurerName);
      setClmDeductibleCharged(activePol.deductibleAmount);
    }
  };

  const handleClaimPolicyChange = (newPolId: string) => {
    setClmPolicyId(newPolId);
    const pol = insurancePolicies.find((p) => p.id === newPolId);
    if (pol) {
      setClmInsurer(pol.insurerName);
      if (!clmVehicleId) setClmVehicleId(pol.vehicleId);
      setClmDeductibleCharged(pol.deductibleAmount);
    }
  };

  const handleAutoDetectClaimDriver = () => {
    if (!clmVehicleId || !clmAccidentDateTime) {
      setClmAutoDetectMsg('Selecione primeiro a viatura e a data/hora do acidente.');
      return;
    }
    const match = identifyResponsibleDriver(clmVehicleId, clmAccidentDateTime);
    setClmAutoDetectMsg(match.explanation);
    if (match.driverId) setClmDriverClientId(match.driverId);
    if (match.driverName) setClmDriverClientName(match.driverName);
    if (match.contractId) setClmContractId(match.contractId);
  };

  const handleClaimUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'photos' | 'documents',
    category: InsuranceAttachment['category']
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let dataUrl = '';
      if (file.type.startsWith('image/')) {
        const res = await compressImageToDataUrl(file, 860, 0.72);
        dataUrl = res.dataUrl;
      } else {
        if (file.size > 400_000) {
          setClmError('Documentos PDF/outros devem ter no máximo 400 KB.');
          return;
        }
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
          reader.readAsDataURL(file);
        });
      }
      const att: InsuranceAttachment = {
        id: `catt_${Date.now()}`,
        title: file.name.slice(0, 80),
        category,
        fileType: file.type || 'application/octet-stream',
        uploadedAt: new Date().toISOString(),
        dataUrl,
      };
      if (target === 'photos') {
        setClmPhotos((prev) => [...prev.slice(0, 11), att]);
      } else {
        setClmDocs((prev) => [...prev.slice(0, 11), att]);
      }
      setClmError(null);
    } catch (err) {
      setClmError(err instanceof Error ? err.message : 'Erro ao carregar anexo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setClmError(null);
    if (!clmVehicleId || !clmInsurer.trim() || !clmLocation.trim() || !clmDescription.trim()) {
      setClmError('Preencha viatura, seguradora, local e descrição do sinistro.');
      return;
    }
    const veh = vehicles.find((v) => v.id === clmVehicleId);
    if (!veh) return;
    const pol = insurancePolicies.find((p) => p.id === clmPolicyId);
    const ct = contracts.find((c) => c.id === clmContractId);
    const replVeh = vehicles.find((v) => v.id === clmReplVehicleId);
    const matchedClient = clients.find((c) => c.id === clmDriverClientId);

    setClmSaving(true);
    try {
      await saveInsuranceClaim(
        {
          claimNumber: clmNumber.trim(),
          policyId: pol?.id || undefined,
          policyNumber: pol?.policyNumber || undefined,
          insurerName: clmInsurer.trim(),
          insurerProcessRef: clmInsurerRef.trim() || undefined,
          vehicleId: veh.id,
          vehiclePlate: veh.plate,
          contractId: ct?.id || undefined,
          contractNumber: ct?.contractNumber || undefined,
          driverOrClientId: clmDriverClientId || undefined,
          driverOrClientName: (clmDriverClientName || matchedClient?.name || '').trim() || undefined,
          accidentDateTime: clmAccidentDateTime,
          location: clmLocation.trim(),
          description: clmDescription.trim(),
          daaSigned: clmDaaSigned,
          policeReportNumber: clmPoliceReport.trim() || undefined,
          thirdPartyName: clmThirdName.trim() || undefined,
          thirdPartyPlate: clmThirdPlate.trim().toUpperCase() || undefined,
          thirdPartyInsurer: clmThirdInsurer.trim() || undefined,
          faultStatus: clmFaultStatus,
          appraisalDate: clmAppraisalDate || undefined,
          appraiserName: clmAppraiserName.trim() || undefined,
          appraisalSummary: clmAppraisalSummary.trim() || undefined,
          estimatedRepairCost: Number(clmEstRepair) || 0,
          approvedIndemnity: Number(clmIndemnity) || 0,
          deductibleCharged: Number(clmDeductibleCharged) || 0,
          replacementVehicleId: replVeh?.id || undefined,
          replacementVehiclePlate: replVeh?.plate || undefined,
          replacementStartDate: clmReplStart || undefined,
          replacementEndDate: clmReplEnd || undefined,
          linkedMaintenanceId: clmLinkedMaintId || undefined,
          repairWorkshop: clmWorkshop.trim() || undefined,
          repairStatus: clmRepairStatus,
          status: clmStatus,
          photos: clmPhotos,
          documents: clmDocs,
          notes: clmNotes.trim() || undefined,
        },
        editingClaim?.id
      );
      setClaimModalOpen(false);
      setBanner({
        kind: 'ok',
        text: `Sinistro ${clmNumber.trim()} (${veh.plate}) registado com sucesso.`,
      });
    } catch (err) {
      setClmError(err instanceof Error ? err.message : 'Erro ao guardar sinistro.');
    } finally {
      setClmSaving(false);
    }
  };

  // ==================== FILTERED LISTS & TABLE COLUMNS ====================
  const filteredPolicies = useMemo(() => {
    return insurancePolicies.filter((p) => {
      if (policyUsageFilter !== 'all') {
        const usages = p.authorizedUsages?.length ? p.authorizedUsages : [p.primaryUsage];
        if (!usages.includes(policyUsageFilter as InsuranceUsageType)) return false;
      }
      if (policyStatusFilter !== 'all' && p.status !== policyStatusFilter) return false;
      return true;
    });
  }, [insurancePolicies, policyUsageFilter, policyStatusFilter]);

  const filteredClaims = useMemo(() => {
    return insuranceClaims.filter((c) => {
      if (claimStatusFilter !== 'all' && c.status !== claimStatusFilter) return false;
      return true;
    });
  }, [insuranceClaims, claimStatusFilter]);

  const matrixVehicles = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (v.status === 'sold' || v.status === 'inactive') return false;
      if (!q) return true;
      return `${v.plate} ${v.brand} ${v.model} ${v.status}`.toLowerCase().includes(q);
    });
  }, [vehicles, matrixSearch]);

  const policyColumns: ColumnDef<InsurancePolicy>[] = useMemo(
    () => [
      {
        key: 'policyNumber',
        label: 'Apólice / Seguradora',
        sortValue: (p) => p.policyNumber,
        exportValue: (p) => `${p.policyNumber} - ${p.insurerName}`,
        render: (p) => (
          <div>
            <p className="font-mono font-bold text-xs text-zinc-950 dark:text-white">{p.policyNumber}</p>
            <p className="text-[11px] text-zinc-500">{p.insurerName}</p>
          </div>
        ),
      },
      {
        key: 'vehiclePlate',
        label: 'Viatura',
        sortValue: (p) => p.vehiclePlate,
        exportValue: (p) => `${p.vehiclePlate} ${p.vehicleModel || ''}`,
        render: (p) => (
          <div>
            <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              {p.vehiclePlate}
            </span>
            {p.vehicleModel && <p className="text-[11px] text-zinc-500 mt-0.5">{p.vehicleModel}</p>}
          </div>
        ),
      },
      {
        key: 'usages',
        label: 'Utilizações Cobertas',
        sortValue: (p) => p.primaryUsage,
        exportValue: (p) => (p.authorizedUsages || [p.primaryUsage]).map((u) => USAGE_META[u]?.short || u).join(', '),
        render: (p) => (
          <div className="flex flex-wrap gap-1">
            {(p.authorizedUsages?.length ? p.authorizedUsages : [p.primaryUsage]).map((u) => (
              <span
                key={u}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${USAGE_META[u]?.badge || ''}`}
              >
                {USAGE_META[u]?.short || u}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'greenCard',
        label: 'Carta Verde',
        sortValue: (p) => p.greenCardExpiryDate,
        exportValue: (p) => `${p.greenCardNumber} (val. ${p.greenCardExpiryDate})`,
        render: (p) => {
          const rem = daysUntil(p.greenCardExpiryDate);
          return (
            <div className="text-xs">
              <p className="font-mono text-zinc-900 dark:text-zinc-100">{p.greenCardNumber}</p>
              <p
                className={`text-[11px] font-mono ${
                  rem < 0 ? 'text-red-600 font-semibold' : rem <= 30 ? 'text-amber-600' : 'text-emerald-600'
                }`}
              >
                Val. {p.greenCardExpiryDate} ({rem < 0 ? 'Expirada' : `${rem}d`})
              </p>
            </div>
          );
        },
      },
      {
        key: 'expiryDate',
        label: 'Vencimento Apólice',
        sortValue: (p) => p.expiryDate,
        exportValue: (p) => p.expiryDate,
        render: (p) => {
          const rem = daysUntil(p.expiryDate);
          return (
            <div className="font-mono text-xs">
              <p>{p.expiryDate}</p>
              <p className={`text-[10px] ${rem < 0 ? 'text-red-600 font-semibold' : rem <= 30 ? 'text-amber-600' : 'text-zinc-500'}`}>
                {rem < 0 ? `Vencida há ${Math.abs(rem)}d` : `${rem} dias`}
              </p>
            </div>
          );
        },
      },
      {
        key: 'premiumAmount',
        label: 'Prémio / Franquia',
        align: 'right',
        sortValue: (p) => p.premiumAmount,
        exportValue: (p) => `${p.premiumAmount} (${FREQ_LABELS[p.paymentFrequency]}) / Franq. ${p.deductibleAmount}`,
        render: (p) => (
          <div className="text-right font-mono text-xs">
            <p className="font-semibold text-zinc-950 dark:text-white">
              {fmt(p.premiumAmount)} <span className="text-[10px] text-zinc-500">/{FREQ_LABELS[p.paymentFrequency]}</span>
            </p>
            <p className="text-[11px] text-zinc-500">Franquia: {fmt(p.deductibleAmount)}</p>
          </div>
        ),
      },
      {
        key: 'status',
        label: 'Estado',
        sortValue: (p) => p.status,
        exportValue: (p) => POLICY_STATUS_META[p.status]?.label || p.status,
        render: (p) => {
          const expired = p.expiryDate < todayIso() || p.greenCardExpiryDate < todayIso();
          const meta = expired && p.status === 'active' ? POLICY_STATUS_META.expired : POLICY_STATUS_META[p.status];
          return (
            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${meta.cls}`}>
              {meta.label}
            </span>
          );
        },
      },
    ],
    [language, cur]
  );

  const claimColumns: ColumnDef<InsuranceClaim>[] = useMemo(
    () => [
      {
        key: 'claimNumber',
        label: 'Sinistro / Processo',
        sortValue: (c) => c.claimNumber,
        exportValue: (c) => `${c.claimNumber} (${c.insurerName})`,
        render: (c) => (
          <div>
            <p className="font-mono font-bold text-xs text-zinc-950 dark:text-white">{c.claimNumber}</p>
            <p className="text-[11px] text-zinc-500">
              {c.insurerName} {c.insurerProcessRef ? `· Ref. ${c.insurerProcessRef}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'vehiclePlate',
        label: 'Viatura & Condutor',
        sortValue: (c) => c.vehiclePlate,
        exportValue: (c) => `${c.vehiclePlate} - ${c.driverOrClientName || '—'}`,
        render: (c) => (
          <div>
            <span className="font-mono font-bold text-xs">{c.vehiclePlate}</span>
            <p className="text-[11px] text-zinc-500">
              {c.driverOrClientName || 'Sem condutor'} {c.contractNumber ? `· ${c.contractNumber}` : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'accidentDateTime',
        label: 'Data / Local',
        sortValue: (c) => c.accidentDateTime,
        exportValue: (c) => `${c.accidentDateTime} - ${c.location}`,
        render: (c) => (
          <div className="text-xs">
            <p className="font-mono">{c.accidentDateTime.replace('T', ' ')}</p>
            <p className="text-[11px] text-zinc-500 truncate max-w-[180px]">{c.location}</p>
          </div>
        ),
      },
      {
        key: 'faultStatus',
        label: 'Responsabilidade',
        sortValue: (c) => c.faultStatus,
        exportValue: (c) => FAULT_LABELS[c.faultStatus],
        render: (c) => (
          <div className="text-xs">
            <p className="font-medium text-zinc-800 dark:text-zinc-200">{FAULT_LABELS[c.faultStatus]}</p>
            {c.replacementVehiclePlate && (
              <p className="text-[10px] text-[#9A7732] dark:text-[#D4AF37]">
                Substituição: {c.replacementVehiclePlate}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'financials',
        label: 'Reparação / Indemnização',
        align: 'right',
        sortValue: (c) => c.estimatedRepairCost,
        exportValue: (c) => `Est. ${c.estimatedRepairCost} / Indem. ${c.approvedIndemnity}`,
        render: (c) => (
          <div className="text-right font-mono text-xs">
            <p className="text-zinc-900 dark:text-zinc-100">Est.: {fmt(c.estimatedRepairCost)}</p>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              Indem.: {fmt(c.approvedIndemnity)}
            </p>
          </div>
        ),
      },
      {
        key: 'status',
        label: 'Estado',
        sortValue: (c) => c.status,
        exportValue: (c) => CLAIM_STATUS_META[c.status]?.label || c.status,
        render: (c) => {
          const meta = CLAIM_STATUS_META[c.status];
          return (
            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${meta.cls}`}>
              {meta.label}
            </span>
          );
        },
      },
    ],
    [language, cur]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-zinc-950 dark:text-white">
            Seguros, Carta Verde & Sinistros
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Gestão de apólices por utilização (Particular, Rent-a-Car, TVDE, Uber Eats), peritagens, indemnizações e bloqueio automático de entrega sem cobertura válida.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => openNewPolicy()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nova Apólice
              </button>
              <button
                type="button"
                onClick={() => openNewClaim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" />
                Participar Sinistro
              </button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            banner.kind === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Apólices Ativas
          </p>
          <p className="text-2xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {kpis.activePolicies}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            Prémio anualizado: <span className="font-mono text-zinc-700 dark:text-zinc-300">{fmt(kpis.annualPremiumTotal)}</span>
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Vencimentos ≤ 30d / Expiradas
          </p>
          <p
            className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
              kpis.expiringOrExpired > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600'
            }`}
          >
            {kpis.expiringOrExpired}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Controlo de apólice e Carta Verde</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Viaturas Bloqueadas à Entrega
          </p>
          <p
            className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
              kpis.blockedVehicles > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600'
            }`}
          >
            {kpis.blockedVehicles}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            Sem cobertura válida para a utilização ativa
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Sinistros Abertos & Indemnizações
          </p>
          <p className="text-2xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {kpis.openClaims}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono mt-1">
            Indem. aprovada: {fmt(kpis.totalIndemnity)}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
        {[
          { id: 'policies' as const, label: `Apólices & Carta Verde (${insurancePolicies.length})`, icon: ShieldCheck },
          { id: 'matrix' as const, label: `Matriz de Bloqueio de Entrega (${vehicles.filter((v) => v.status !== 'sold' && v.status !== 'inactive').length})`, icon: Ban },
          { id: 'claims' as const, label: `Sinistros & Peritagens (${insuranceClaims.length})`, icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: APÓLICES & CARTA VERDE */}
      {activeTab === 'policies' && (
        <DataTable
          tableId="insurance_policies_v10"
          title="Registo de Apólices de Seguro & Cartas Verdes"
          data={filteredPolicies}
          columns={policyColumns}
          highlightId={highlightId}
          searchKeys={(p) =>
            `${p.policyNumber} ${p.insurerName} ${p.vehiclePlate} ${p.vehicleModel || ''} ${p.greenCardNumber} ${p.brokerName || ''}`
          }
          filterBar={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={policyUsageFilter}
                onChange={(e) => setPolicyUsageFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">Todas as Utilizações</option>
                {ALL_USAGES.map((u) => (
                  <option key={u} value={u}>
                    {USAGE_META[u].label}
                  </option>
                ))}
              </select>
              <select
                value={policyStatusFilter}
                onChange={(e) => setPolicyStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">Todos os Estados</option>
                {(Object.entries(POLICY_STATUS_META) as [InsurancePolicyStatus, { label: string }][]).map(
                  ([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label}
                    </option>
                  )
                )}
              </select>
            </div>
          }
          rowActions={(pol) => (
            <div className="flex items-center justify-end gap-1">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditPolicy(pol)}
                  className="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-xs font-medium cursor-pointer"
                  title="Editar Apólice"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => openNewClaim(pol.vehicleId)}
                  className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 text-[11px] font-semibold cursor-pointer"
                  title="Participar Sinistro nesta viatura"
                >
                  Sinistro
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deleteInsurancePolicy(pol.id)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                  title="Eliminar"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 2: MATRIZ DE COBERTURA & BLOQUEIO OBRIGATÓRIO */}
      {activeTab === 'matrix' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-zinc-800 dark:text-zinc-200 space-y-1">
              <p className="font-semibold text-zinc-950 dark:text-white">
                Bloqueio Automático de Entrega Ativo no Motor ERP
              </p>
              <p>
                Nenhuma viatura pode ser entregue em <strong>Contratos Ativos</strong>, <strong>Vistorias de Entrega</strong> ou <strong>Associações TVDE</strong> sem possuir uma apólice ativa e <strong>Carta Verde válida</strong> para a utilização pretendida (Particular, Rent-a-Car, TVDE ou Uber Eats).
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Estado de Cobertura por Viatura e Finalidade
              </h2>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  placeholder="Filtrar matrícula ou modelo..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            {matrixVehicles.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                Nenhuma viatura operacional encontrada.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
                      <th className="py-2.5 pr-3">Viatura</th>
                      <th className="py-2.5 px-2">Particular</th>
                      <th className="py-2.5 px-2">Rent-a-Car</th>
                      <th className="py-2.5 px-2">TVDE</th>
                      <th className="py-2.5 px-2">Uber Eats</th>
                      <th className="py-2.5 pl-3 text-right">Ação Rápida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {matrixVehicles.map((v) => {
                      const checks = ALL_USAGES.map((u) => checkVehicleInsuranceCoverage(v.id, u));
                      const existingActive = insurancePolicies.find(
                        (p) => p.vehicleId === v.id && (p.status === 'active' || p.status === 'expiring')
                      );
                      return (
                        <tr key={v.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2">
                              <Car className="w-4 h-4 text-[#C6A15B] shrink-0" />
                              <div>
                                <p className="font-mono font-bold text-zinc-950 dark:text-white">{v.plate}</p>
                                <p className="text-[11px] text-zinc-500">
                                  {v.brand} {v.model} · <span className="uppercase">{v.status}</span>
                                </p>
                              </div>
                            </div>
                          </td>
                          {checks.map((chk) => (
                            <td key={chk.requiredUsage} className="py-3 px-2">
                              {chk.valid && chk.policy ? (
                                <div className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>Autorizada</span>
                                </div>
                              ) : (
                                <div
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-500/10 text-red-700 dark:text-red-300 font-semibold text-[11px]"
                                  title={chk.reason}
                                >
                                  <Ban className="w-3.5 h-3.5 shrink-0" />
                                  <span>Bloqueada</span>
                                </div>
                              )}
                            </td>
                          ))}
                          <td className="py-3 pl-3 text-right">
                            {existingActive && canEdit ? (
                              <button
                                type="button"
                                onClick={() => openEditPolicy(existingActive)}
                                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer"
                              >
                                Gerir Apólice
                              </button>
                            ) : (
                              canCreate && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openNewPolicy(
                                      v.id,
                                      v.status === 'tvde' || v.status === 'slot'
                                        ? 'tvde'
                                        : v.status === 'uber_eats'
                                          ? 'uber_eats'
                                          : 'rent_a_car'
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-[11px] font-semibold cursor-pointer"
                                >
                                  Criar Apólice
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SINISTROS, PERITAGENS & REPARAÇÕES */}
      {activeTab === 'claims' && (
        <DataTable
          tableId="insurance_claims_v10"
          title="Histórico de Sinistros, Peritagens & Indemnizações"
          data={filteredClaims}
          columns={claimColumns}
          highlightId={highlightId}
          searchKeys={(c) =>
            `${c.claimNumber} ${c.vehiclePlate} ${c.insurerName} ${c.driverOrClientName || ''} ${c.contractNumber || ''} ${c.location} ${c.insurerProcessRef || ''}`
          }
          filterBar={
            <select
              value={claimStatusFilter}
              onChange={(e) => setClaimStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="all">Todos os Estados</option>
              {(Object.entries(CLAIM_STATUS_META) as [InsuranceClaimStatus, { label: string }][]).map(
                ([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                )
              )}
            </select>
          }
          rowActions={(clm) => (
            <div className="flex items-center justify-end gap-1">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditClaim(clm)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-xs font-medium cursor-pointer"
                >
                  Abrir / Peritagem
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deleteInsuranceClaim(clm.id)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                  title="Eliminar"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* ==================== MODAL 1: APÓLICE & CARTA VERDE ==================== */}
      <Modal
        open={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title={editingPolicy ? `Editar Apólice ${editingPolicy.policyNumber}` : 'Nova Apólice de Seguro & Carta Verde'}
        size="xl"
      >
        <form onSubmit={handleSavePolicy} className="space-y-5">
          {polError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{polError}</span>
            </div>
          )}

          {/* Core Policy & Insurer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Viatura *</label>
              <select
                required
                value={polVehicleId}
                onChange={(e) => setPolVehicleId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar viatura...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model} ({v.status})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Seguradora *</label>
              <input
                type="text"
                required
                value={polInsurer}
                onChange={(e) => setPolInsurer(e.target.value)}
                placeholder="Ex.: Fidelidade, Allianz, Tranquilidade, Ageas"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">N.º da Apólice *</label>
              <input
                type="text"
                required
                value={polNumber}
                onChange={(e) => setPolNumber(e.target.value)}
                placeholder="Ex.: AUTO-2026-0098412"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Mediador / Corretor</label>
              <input
                type="text"
                value={polBroker}
                onChange={(e) => setPolBroker(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Telefone Assistência</label>
              <input
                type="text"
                value={polInsurerPhone}
                onChange={(e) => setPolInsurerPhone(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">E-mail Seguradora / Sinistros</label>
              <input
                type="email"
                value={polInsurerEmail}
                onChange={(e) => setPolInsurerEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* Usage Authorization (Controls Delivery Block!) */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo de Seguro Principal *</label>
                <select
                  value={polPrimaryUsage}
                  onChange={(e) => {
                    const u = e.target.value as InsuranceUsageType;
                    setPolPrimaryUsage(u);
                    setPolAuthorizedUsages((prev) => Array.from(new Set([...prev, u])));
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  {ALL_USAGES.map((u) => (
                    <option key={u} value={u}>
                      {USAGE_META[u].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Estado da Apólice</label>
                <select
                  value={polStatus}
                  onChange={(e) => setPolStatus(e.target.value as InsurancePolicyStatus)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  {(Object.entries(POLICY_STATUS_META) as [InsurancePolicyStatus, { label: string }][]).map(
                    ([k, meta]) => (
                      <option key={k} value={k}>
                        {meta.label}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5">
                Utilizações Expressamente Autorizadas (Desbloqueiam Entrega na Operação)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ALL_USAGES.map((u) => {
                  const checked = polAuthorizedUsages.includes(u);
                  return (
                    <label
                      key={u}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#C6A15B] bg-[#C6A15B]/10 font-semibold text-zinc-950 dark:text-white'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAuthorizedUsage(u)}
                        className="accent-[#C6A15B]"
                      />
                      <span>{USAGE_META[u].short}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Carta Verde & Dates & Financials */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">N.º Carta Verde *</label>
              <input
                type="text"
                required
                value={polGreenCardNumber}
                onChange={(e) => setPolGreenCardNumber(e.target.value)}
                placeholder="Ex.: PT/0012/20269981"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Emissão Carta Verde</label>
              <input
                type="date"
                value={polGreenCardIssue}
                onChange={(e) => setPolGreenCardIssue(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Validade Carta Verde *</label>
              <input
                type="date"
                required
                value={polGreenCardExpiry}
                onChange={(e) => setPolGreenCardExpiry(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Periodicidade Prémio</label>
              <select
                value={polFrequency}
                onChange={(e) => setPolFrequency(e.target.value as InsurancePaymentFrequency)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {(Object.entries(FREQ_LABELS) as [InsurancePaymentFrequency, string][]).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Início da Apólice *</label>
              <input
                type="date"
                required
                value={polStartDate}
                onChange={(e) => setPolStartDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Vencimento da Apólice *</label>
              <input
                type="date"
                required
                value={polExpiryDate}
                onChange={(e) => setPolExpiryDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Prémio ({cur}) *</label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={polPremium}
                onChange={(e) => setPolPremium(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Franquia ({cur})</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={polDeductible}
                onChange={(e) => setPolDeductible(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* Coverages */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold">Coberturas Contratadas</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {Array.from(new Set([...DEFAULT_COVERAGES, ...polCoverages])).map((cov) => (
                <label
                  key={cov}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={polCoverages.includes(cov)}
                    onChange={() => toggleCoverage(cov)}
                    className="accent-[#C6A15B]"
                  />
                  <span className="truncate">{cov}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={polCustomCoverage}
                onChange={(e) => setPolCustomCoverage(e.target.value)}
                placeholder="Adicionar cobertura personalizada..."
                className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
              <button
                type="button"
                onClick={() => {
                  if (!polCustomCoverage.trim()) return;
                  setPolCoverages((prev) => Array.from(new Set([...prev, polCustomCoverage.trim()])));
                  setPolCustomCoverage('');
                }}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
              >
                Adicionar
              </button>
            </div>
          </div>

          {/* Attachments */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold">
                Documentos da Apólice & Carta Verde ({polAttachments.length})
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#C6A15B]" />
                  Anexar Carta Verde
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => handlePolicyFileUpload(e, 'green_card')}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer">
                  <FileText className="w-3.5 h-3.5 text-[#C6A15B]" />
                  Anexar Apólice
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => handlePolicyFileUpload(e, 'policy')}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
            {polAttachments.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {polAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {att.fileType.startsWith('image/') && isSafeImageSrc(att.dataUrl) ? (
                        <img src={att.dataUrl} alt={att.title} className="w-8 h-8 rounded object-cover shrink-0" />
                      ) : (
                        <FileText className="w-5 h-5 text-[#C6A15B] shrink-0" />
                      )}
                      <span className="text-[11px] truncate">{att.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPolAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Observações / Condições Especiais</label>
            <textarea
              rows={2}
              value={polNotes}
              onChange={(e) => setPolNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          {!editingPolicy && (
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={polAutoPostFinance}
                onChange={(e) => setPolAutoPostFinance(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              <span>Lançar automaticamente o prémio como Conta a Pagar (Seguros) em Finanças</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setPolicyModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={polSaving}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {polSaving ? 'A guardar...' : 'Guardar Apólice'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 2: SINISTRO, PERITAGEM & REPARAÇÃO ==================== */}
      <Modal
        open={claimModalOpen}
        onClose={() => setClaimModalOpen(false)}
        title={editingClaim ? `Sinistro ${editingClaim.claimNumber}` : 'Participação de Sinistro / Acidente'}
        size="xl"
      >
        <form onSubmit={handleSaveClaim} className="space-y-5">
          {clmError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{clmError}</span>
            </div>
          )}

          {/* Identification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">N.º Sinistro *</label>
              <input
                type="text"
                required
                value={clmNumber}
                onChange={(e) => setClmNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Viatura Sinistrada *</label>
              <select
                required
                value={clmVehicleId}
                onChange={(e) => handleClaimVehicleChange(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar viatura...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Data e Hora do Acidente *</label>
              <input
                type="datetime-local"
                required
                value={clmAccidentDateTime}
                onChange={(e) => setClmAccidentDateTime(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Estado do Sinistro</label>
              <select
                value={clmStatus}
                onChange={(e) => setClmStatus(e.target.value as InsuranceClaimStatus)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {(Object.entries(CLAIM_STATUS_META) as [InsuranceClaimStatus, { label: string }][]).map(
                  ([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          {/* Policy & Auto Driver Detection */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Apólice, Contrato & Identificação do Condutor
              </span>
              <button
                type="button"
                onClick={handleAutoDetectClaimDriver}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Auto-Identificar Condutor & Contrato
              </button>
            </div>
            {clmAutoDetectMsg && (
              <p className="text-[11px] text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-950 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800">
                {clmAutoDetectMsg}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Apólice Associada</label>
                <select
                  value={clmPolicyId}
                  onChange={(e) => handleClaimPolicyChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar apólice...</option>
                  {insurancePolicies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.policyNumber} · {p.vehiclePlate} ({p.insurerName})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Seguradora *</label>
                <input
                  type="text"
                  required
                  value={clmInsurer}
                  onChange={(e) => setClmInsurer(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ref. Processo Seguradora</label>
                <input
                  type="text"
                  value={clmInsurerRef}
                  onChange={(e) => setClmInsurerRef(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Contrato</label>
                <select
                  value={clmContractId}
                  onChange={(e) => setClmContractId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Nenhum / Manual</option>
                  {contracts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.contractNumber} · {ct.vehiclePlate} ({ct.clientName})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Cliente / Motorista Registado</label>
                <select
                  value={clmDriverClientId}
                  onChange={(e) => {
                    setClmDriverClientId(e.target.value);
                    const c = clients.find((it) => it.id === e.target.value);
                    if (c) setClmDriverClientName(c.name);
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === 'driver' ? 'Motorista' : 'Cliente'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Nome Condutor (Participação)</label>
                <input
                  type="text"
                  value={clmDriverClientName}
                  onChange={(e) => setClmDriverClientName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>
          </div>

          {/* Accident Details & Third Party */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Local do Acidente *</label>
              <input
                type="text"
                required
                value={clmLocation}
                onChange={(e) => setClmLocation(e.target.value)}
                placeholder="Morada, estrada, cruzamento ou coordenadas"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Auto de Polícia (PSP/GNR)</label>
              <input
                type="text"
                value={clmPoliceReport}
                onChange={(e) => setClmPoliceReport(e.target.value)}
                placeholder="N.º participação policial"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium mb-1">Descrição / Circunstâncias do Acidente *</label>
              <textarea
                rows={3}
                required
                value={clmDescription}
                onChange={(e) => setClmDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Terceiro Envolvido (Nome)</label>
              <input
                type="text"
                value={clmThirdName}
                onChange={(e) => setClmThirdName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Matrícula Terceiro</label>
              <input
                type="text"
                value={clmThirdPlate}
                onChange={(e) => setClmThirdPlate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono uppercase rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Seguradora Terceiro</label>
              <input
                type="text"
                value={clmThirdInsurer}
                onChange={(e) => setClmThirdInsurer(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={clmDaaSigned}
                onChange={(e) => setClmDaaSigned(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              <span>Declaração Amigável de Acidente Automóvel (DAA) Assinada</span>
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium">Responsabilidade:</span>
              <select
                value={clmFaultStatus}
                onChange={(e) => setClmFaultStatus(e.target.value as InsuranceClaimFault)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {(Object.entries(FAULT_LABELS) as [InsuranceClaimFault, string][]).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Appraisal, Indemnity & Replacement Vehicle */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#C6A15B]" />
              Peritagem, Indemnização, Viatura de Substituição & Reparação
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Data Peritagem</label>
                <input
                  type="date"
                  value={clmAppraisalDate}
                  onChange={(e) => setClmAppraisalDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Perito / Entidade</label>
                <input
                  type="text"
                  value={clmAppraiserName}
                  onChange={(e) => setClmAppraiserName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Custo Est. Reparação ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={clmEstRepair}
                  onChange={(e) => setClmEstRepair(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Indemnização Aprovada ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={clmIndemnity}
                  onChange={(e) => setClmIndemnity(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Franquia Cobrada ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={clmDeductibleCharged}
                  onChange={(e) => setClmDeductibleCharged(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Viatura de Substituição</label>
                <select
                  value={clmReplVehicleId}
                  onChange={(e) => setClmReplVehicleId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem viatura de substituição</option>
                  {vehicles
                    .filter((v) => v.id !== clmVehicleId)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} — {v.brand} {v.model}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Início Substituição</label>
                <input
                  type="date"
                  value={clmReplStart}
                  onChange={(e) => setClmReplStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Fim Substituição</label>
                <input
                  type="date"
                  value={clmReplEnd}
                  onChange={(e) => setClmReplEnd(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Oficina / Reparador</label>
                <input
                  type="text"
                  value={clmWorkshop}
                  onChange={(e) => setClmWorkshop(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ordem de Serviço (Oficina)</label>
                <select
                  value={clmLinkedMaintId}
                  onChange={(e) => setClmLinkedMaintId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Opcional — ligar a OS...</option>
                  {maintenances.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.orderNumber || m.id.slice(-6)} · {m.vehiclePlate} — {m.description.slice(0, 32)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Estado da Reparação</label>
                <select
                  value={clmRepairStatus}
                  onChange={(e) =>
                    setClmRepairStatus(
                      e.target.value as 'not_started' | 'scheduled' | 'in_progress' | 'completed'
                    )
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="not_started">Por Iniciar</option>
                  <option value="scheduled">Agendada</option>
                  <option value="in_progress">Em Curso</option>
                  <option value="completed">Concluída</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Resumo da Peritagem / Parecer Técnico</label>
              <textarea
                rows={2}
                value={clmAppraisalSummary}
                onChange={(e) => setClmAppraisalSummary(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* Photos & Documents */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold">Fotografias do Sinistro ({clmPhotos.length})</label>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-[#C6A15B]" />
                  Adicionar Foto
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleClaimUpload(e, 'photos', 'photo')}
                    className="hidden"
                  />
                </label>
              </div>
              {clmPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {clmPhotos.map((ph) => (
                    <div key={ph.id} className="relative group rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-800">
                      {isSafeImageSrc(ph.dataUrl) && (
                        <img src={ph.dataUrl} alt={ph.title} className="w-full h-20 object-cover" />
                      )}
                      <button
                        type="button"
                        onClick={() => setClmPhotos((prev) => prev.filter((p) => p.id !== ph.id))}
                        className="absolute top-1 right-1 p-1 rounded bg-black/70 text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold">Documentação (DAA, Auto, Peritagem) ({clmDocs.length})</label>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#C6A15B]" />
                  Anexar Doc.
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => handleClaimUpload(e, 'documents', 'daa')}
                    className="hidden"
                  />
                </label>
              </div>
              {clmDocs.length > 0 && (
                <div className="space-y-1.5">
                  {clmDocs.map((docItem) => (
                    <div
                      key={docItem.id}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-[11px]"
                    >
                      <span className="truncate">{docItem.title}</span>
                      <button
                        type="button"
                        onClick={() => setClmDocs((prev) => prev.filter((d) => d.id !== docItem.id))}
                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Notas Internas</label>
            <textarea
              rows={2}
              value={clmNotes}
              onChange={(e) => setClmNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setClaimModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={clmSaving}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {clmSaving ? 'A guardar...' : 'Guardar Sinistro'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
