import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Edit3,
  ExternalLink,
  FileText,
  Gavel,
  History,
  Plus,
  Receipt,
  Scale,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { DriverIdentificationMatch, useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { isSafeImageSrc } from '../lib/rbac';
import { PORTAL_LINKS, resolveLegalCompanyIdentity } from '../lib/rgpdConsent';
import { compressImageToDataUrl } from '../lib/validators';
import {
  InsuranceAttachment,
  PaymentMethod,
  TrafficFineStatus,
  TrafficFineToll,
  TrafficRecordType,
} from '../types/erp';

interface FinesTollsModuleProps {
  highlightId?: string;
}

const AUTHORITY_PRESETS = [
  'ANSR (Autoridade Nacional de Segurança Rodoviária)',
  'PSP — Polícia de Segurança Pública',
  'GNR — Guarda Nacional Republicana',
  'Via Verde Portugal',
  'Brisa — Concessão Rodoviária',
  'Ascendi',
  'EMEL / Estacionamento Municipal',
  'Câmara Municipal',
  'Autoridade Tributária (Portagens SCUT)',
];

const STATUS_META: Record<TrafficFineStatus, { label: string; cls: string }> = {
  received: { label: 'Recebida', cls: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200' },
  driver_identified: { label: 'Condutor Identificado', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300' },
  contested: { label: 'Em Contestação', cls: 'bg-purple-500/15 text-purple-700 dark:text-purple-300' },
  paid_by_company: { label: 'Paga pela Empresa', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  charge_approved: { label: 'Cobrança Aprovada', cls: 'bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37]' },
  charged_to_driver: { label: 'Cobrada ao Responsável', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  archived: { label: 'Arquivada / Assumida', cls: 'bg-zinc-200 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400' },
  cancelled: { label: 'Anulada', cls: 'bg-red-500/10 text-red-600 dark:text-red-400' },
};

const SOURCE_LABELS: Record<NonNullable<TrafficFineToll['identificationSource']>, string> = {
  tvde_assignment: 'Associação TVDE Exata',
  contract: 'Contrato Ativo',
  movement: 'Última Entrega',
  manual: 'Seleção Manual',
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (base: string, days: number) => {
  const d = new Date(`${base}T12:00:00`);
  if (Number.isNaN(d.getTime())) return todayIso();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysUntil = (iso?: string): number => {
  if (!iso) return 999;
  const target = new Date(`${iso.slice(0, 10)}T12:00:00`).getTime();
  const now = new Date(`${todayIso()}T12:00:00`).getTime();
  if (Number.isNaN(target)) return 999;
  return Math.round((target - now) / 86400000);
};
const nowLocalDateTime = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export const FinesTollsModule: React.FC<FinesTollsModuleProps> = ({ highlightId }) => {
  const {
    trafficFinesTolls,
    vehicles,
    clients,
    contracts,
    bankAccounts,
    activeCompany,
    language,
    hasPermission,
    identifyResponsibleDriver,
    saveTrafficFineToll,
    payTrafficFineToll,
    authorizeChargeTrafficFineToll,
    deleteTrafficFineToll,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const fmt = (v: number) => formatCurrency(v, language, cur);

  const canCreate = hasPermission('fines_tolls', 'create');
  const canEdit = hasPermission('fines_tolls', 'edit');
  const canApprove = hasPermission('fines_tolls', 'approve');
  const canDelete = hasPermission('fines_tolls', 'delete');

  const [typeFilter, setTypeFilter] = useState<'all' | TrafficRecordType>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [quickLookupPlate, setQuickLookupPlate] = useState('');
  const [plateCopied, setPlateCopied] = useState(false);

  const companyIdentity = useMemo(
    () => resolveLegalCompanyIdentity(activeCompany),
    [activeCompany]
  );

  const handleCopyLookupPlate = async (plateText?: string) => {
    const clean = (plateText ?? quickLookupPlate).trim().toUpperCase();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setPlateCopied(true);
      setTimeout(() => setPlateCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  // ==================== MODAL 1: CREATE / EDIT FINE OR TOLL ====================
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TrafficFineToll | null>(null);
  const [recordType, setRecordType] = useState<TrafficRecordType>('fine');
  const [processNumber, setProcessNumber] = useState('');
  const [authority, setAuthority] = useState(AUTHORITY_PRESETS[0]);
  const [vehicleId, setVehicleId] = useState('');
  const [infractionDateTime, setInfractionDateTime] = useState(nowLocalDateTime());
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState(60);
  const [dueDate, setDueDate] = useState(addDaysIso(todayIso(), 15));
  const [status, setStatus] = useState<TrafficFineStatus>('received');

  // Auto-identified driver & contract
  const [driverId, setDriverId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverNif, setDriverNif] = useState('');
  const [driverLicense, setDriverLicense] = useState('');
  const [contractId, setContractId] = useState('');
  const [contractNumber, setContractNumber] = useState('');
  const [identificationSource, setIdentificationSource] =
    useState<TrafficFineToll['identificationSource']>('manual');
  const [matchResult, setMatchResult] = useState<DriverIdentificationMatch | null>(null);

  // Contest
  const [contested, setContested] = useState(false);
  const [contestDate, setContestDate] = useState('');
  const [contestReason, setContestReason] = useState('');
  const [contestOutcome, setContestOutcome] = useState<'pending' | 'accepted' | 'rejected'>('pending');

  const [documents, setDocuments] = useState<InsuranceAttachment[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // ==================== MODAL 2: PAY BY COMPANY ====================
  const [payModalRecord, setPayModalRecord] = useState<TrafficFineToll | null>(null);
  const [payDate, setPayDate] = useState(todayIso());
  const [payRef, setPayRef] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('multibanco');
  const [payBankId, setPayBankId] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  // ==================== MODAL 3: AUTHORIZE CHARGE TO RESPONSIBLE ====================
  const [chargeModalRecord, setChargeModalRecord] = useState<TrafficFineToll | null>(null);
  const [chargeTarget, setChargeTarget] = useState<
    'tvde_settlement' | 'accounts_receivable' | 'deposit_deduction' | 'company_absorbed'
  >('tvde_settlement');
  const [chargeAdminFee, setChargeAdminFee] = useState(15);
  const [chargeNotes, setChargeNotes] = useState('');
  const [chargeSaving, setChargeSaving] = useState(false);

  // ==================== MODAL 4: HISTORY & DETAILS ====================
  const [detailRecord, setDetailRecord] = useState<TrafficFineToll | null>(null);

  // ==================== KPI METRICS ====================
  const kpis = useMemo(() => {
    const open = trafficFinesTolls.filter(
      (f) => f.status !== 'charged_to_driver' && f.status !== 'archived' && f.status !== 'cancelled'
    );
    const urgent = open.filter((f) => daysUntil(f.dueDate) <= 7);
    const totalPaidByCompany = trafficFinesTolls
      .filter((f) => f.paidByCompany)
      .reduce((s, f) => s + (Number(f.amount) || 0), 0);
    const totalAuthorizedCharge = trafficFinesTolls
      .filter((f) => f.chargeAuthorized)
      .reduce((s, f) => s + (Number(f.totalToCharge ?? f.amount) || 0), 0);
    const queuedForTvde = trafficFinesTolls.filter(
      (f) => f.chargeAuthorized && f.chargeTarget === 'tvde_settlement' && !f.chargedInSettlementId
    ).length;

    return {
      openCount: open.length,
      urgentCount: urgent.length,
      totalPaidByCompany,
      totalAuthorizedCharge,
      queuedForTvde,
    };
  }, [trafficFinesTolls]);

  const runAutoIdentification = (vehId: string, dt: string) => {
    const match = identifyResponsibleDriver(vehId, dt);
    setMatchResult(match);
    setIdentificationSource(match.source);
    if (match.driverId) {
      setDriverId(match.driverId);
      setDriverName(match.driverName || '');
      setDriverNif(match.driverNif || '');
      setDriverLicense(match.driverLicense || '');
      setContractId(match.contractId || '');
      setContractNumber(match.contractNumber || '');
      if (!editing && status === 'received') {
        setStatus('driver_identified');
      }
    }
  };

  const openNewRecord = (kind: TrafficRecordType) => {
    setEditing(null);
    setRecordType(kind);
    const prefix = kind === 'toll' ? 'PORT' : 'AUTO';
    setProcessNumber(`${prefix}-${new Date().getFullYear()}-${String(trafficFinesTolls.length + 1).padStart(4, '0')}`);
    setAuthority(kind === 'toll' ? 'Via Verde Portugal' : AUTHORITY_PRESETS[0]);
    const defaultVeh = vehicles[0]?.id || '';
    setVehicleId(defaultVeh);
    const nowDt = nowLocalDateTime();
    setInfractionDateTime(nowDt);
    setLocation('');
    setDescription('');
    setAmount(kind === 'toll' ? 12.5 : 60);
    setDueDate(addDaysIso(todayIso(), 15));
    setStatus('received');
    setDriverId('');
    setDriverName('');
    setDriverNif('');
    setDriverLicense('');
    setContractId('');
    setContractNumber('');
    setIdentificationSource('manual');
    setMatchResult(null);
    setContested(false);
    setContestDate('');
    setContestReason('');
    setContestOutcome('pending');
    setDocuments([]);
    setNotes('');
    setFormError(null);
    setFormOpen(true);

    if (defaultVeh) {
      const m = identifyResponsibleDriver(defaultVeh, nowDt);
      setMatchResult(m);
      setIdentificationSource(m.source);
      if (m.driverId) {
        setDriverId(m.driverId);
        setDriverName(m.driverName || '');
        setDriverNif(m.driverNif || '');
        setDriverLicense(m.driverLicense || '');
        setContractId(m.contractId || '');
        setContractNumber(m.contractNumber || '');
        setStatus('driver_identified');
      }
    }
  };

  const openEditRecord = (f: TrafficFineToll) => {
    setEditing(f);
    setRecordType(f.recordType);
    setProcessNumber(f.processNumber);
    setAuthority(f.authority);
    setVehicleId(f.vehicleId);
    setInfractionDateTime(f.infractionDateTime);
    setLocation(f.location || '');
    setDescription(f.description);
    setAmount(f.amount);
    setDueDate(f.dueDate);
    setStatus(f.status);
    setDriverId(f.identifiedDriverId || '');
    setDriverName(f.identifiedDriverName || '');
    setDriverNif(f.identifiedDriverNif || '');
    setDriverLicense(f.identifiedDriverLicense || '');
    setContractId(f.contractId || '');
    setContractNumber(f.contractNumber || '');
    setIdentificationSource(f.identificationSource || 'manual');
    setMatchResult(null);
    setContested(Boolean(f.contested));
    setContestDate(f.contestDate || '');
    setContestReason(f.contestReason || '');
    setContestOutcome(f.contestOutcome || 'pending');
    setDocuments(f.documents || []);
    setNotes(f.notes || '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let dataUrl = '';
      if (file.type.startsWith('image/')) {
        const res = await compressImageToDataUrl(file, 880, 0.72);
        dataUrl = res.dataUrl;
      } else {
        if (file.size > 400_000) {
          setFormError('Ficheiros PDF/documentos devem ter no máximo 400 KB.');
          return;
        }
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
          reader.readAsDataURL(file);
        });
      }
      setDocuments((prev) => [
        ...prev.slice(0, 9),
        {
          id: `fdoc_${Date.now()}`,
          title: file.name.slice(0, 80),
          category: 'other',
          fileType: file.type || 'application/octet-stream',
          uploadedAt: new Date().toISOString(),
          dataUrl,
        },
      ]);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao anexar documento.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!vehicleId || !processNumber.trim() || !authority.trim() || !description.trim()) {
      setFormError('Preencha o número do processo, autoridade, viatura e descrição.');
      return;
    }
    const veh = vehicles.find((v) => v.id === vehicleId);
    if (!veh) return;

    const finalStatus: TrafficFineStatus =
      contested && (status === 'received' || status === 'driver_identified') ? 'contested' : status;

    setSaving(true);
    try {
      await saveTrafficFineToll(
        {
          recordType,
          processNumber: processNumber.trim(),
          authority: authority.trim(),
          vehicleId: veh.id,
          vehiclePlate: veh.plate,
          infractionDateTime,
          location: location.trim() || undefined,
          description: description.trim(),
          identifiedDriverId: driverId || undefined,
          identifiedDriverName: driverName.trim() || undefined,
          identifiedDriverNif: driverNif.trim() || undefined,
          identifiedDriverLicense: driverLicense.trim() || undefined,
          identificationSource: driverId || driverName ? identificationSource : 'manual',
          contractId: contractId || undefined,
          contractNumber: contractNumber.trim() || undefined,
          amount: Number(amount) || 0,
          adminFee: editing?.adminFee,
          totalToCharge: editing?.totalToCharge,
          dueDate,
          contested,
          contestDate: contested ? contestDate || todayIso() : undefined,
          contestReason: contested ? contestReason.trim() || undefined : undefined,
          contestOutcome: contested ? contestOutcome : undefined,
          paidByCompany: editing?.paidByCompany,
          paidDate: editing?.paidDate,
          paymentReference: editing?.paymentReference,
          companyPaymentTxId: editing?.companyPaymentTxId,
          chargeAuthorized: editing?.chargeAuthorized,
          chargeAuthorizedBy: editing?.chargeAuthorizedBy,
          chargeAuthorizedAt: editing?.chargeAuthorizedAt,
          chargeTarget: editing?.chargeTarget,
          chargedInSettlementId: editing?.chargedInSettlementId,
          receivableTxId: editing?.receivableTxId,
          status: finalStatus,
          documents,
          history: editing?.history || [],
          notes: notes.trim() || undefined,
        },
        editing?.id
      );
      setFormOpen(false);
      setBanner({
        kind: 'ok',
        text: `${recordType === 'toll' ? 'Portagem' : 'Multa'} ${processNumber.trim()} (${veh.plate}) guardada com sucesso.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar processo.');
    } finally {
      setSaving(false);
    }
  };

  const openPayModal = (f: TrafficFineToll) => {
    setPayModalRecord(f);
    setPayDate(todayIso());
    setPayRef(f.paymentReference || '');
    setPayMethod('multibanco');
    setPayBankId(bankAccounts[0]?.id || '');
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalRecord) return;
    setPaySaving(true);
    try {
      await payTrafficFineToll(payModalRecord, {
        paidDate: payDate,
        paymentReference: payRef.trim() || undefined,
        bankAccountId: payBankId || undefined,
        method: payMethod,
      });
      setBanner({
        kind: 'ok',
        text: `Pagamento de ${fmt(payModalRecord.amount)} registado e lançado em Finanças (Processo ${payModalRecord.processNumber}).`,
      });
      setPayModalRecord(null);
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao registar pagamento.',
      });
    } finally {
      setPaySaving(false);
    }
  };

  const openChargeModal = (f: TrafficFineToll) => {
    setChargeModalRecord(f);
    const cli = clients.find((c) => c.id === f.identifiedDriverId);
    setChargeTarget(cli?.type === 'driver' ? 'tvde_settlement' : 'accounts_receivable');
    setChargeAdminFee(f.adminFee ?? (f.recordType === 'fine' ? 15 : 5));
    setChargeNotes('');
  };

  const handleConfirmCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chargeModalRecord) return;
    setChargeSaving(true);
    try {
      await authorizeChargeTrafficFineToll(chargeModalRecord, {
        target: chargeTarget,
        adminFee: chargeTarget === 'company_absorbed' ? 0 : Number(chargeAdminFee) || 0,
        notes: chargeNotes.trim() || undefined,
      });
      setBanner({
        kind: 'ok',
        text:
          chargeTarget === 'tvde_settlement'
            ? `Cobrança aprovada! O valor de ${fmt((chargeModalRecord.amount || 0) + (Number(chargeAdminFee) || 0))} entrará automaticamente no próximo Acerto Semanal TVDE.`
            : chargeTarget === 'accounts_receivable'
              ? `Cobrança autorizada e Conta a Receber gerada em Finanças para ${chargeModalRecord.identifiedDriverName || 'o responsável'}.`
              : `Decisão registada com sucesso no processo ${chargeModalRecord.processNumber}.`,
      });
      setChargeModalRecord(null);
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao autorizar cobrança.',
      });
    } finally {
      setChargeSaving(false);
    }
  };

  const filteredRecords = useMemo(() => {
    return trafficFinesTolls.filter((f) => {
      if (typeFilter !== 'all' && f.recordType !== typeFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      return true;
    });
  }, [trafficFinesTolls, typeFilter, statusFilter]);

  const columns: ColumnDef<TrafficFineToll>[] = useMemo(
    () => [
      {
        key: 'processNumber',
        label: 'Processo / Autoridade',
        sortValue: (f) => f.processNumber,
        exportValue: (f) => `${f.processNumber} (${f.authority})`,
        render: (f) => (
          <div>
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                  f.recordType === 'toll'
                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'bg-red-500/15 text-red-700 dark:text-red-300'
                }`}
              >
                {f.recordType === 'toll' ? 'Portagem' : 'Multa'}
              </span>
              <span className="font-mono font-bold text-xs text-zinc-950 dark:text-white">
                {f.processNumber}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 truncate max-w-[210px] mt-0.5">{f.authority}</p>
          </div>
        ),
      },
      {
        key: 'vehiclePlate',
        label: 'Matrícula / Infração',
        sortValue: (f) => f.infractionDateTime,
        exportValue: (f) => `${f.vehiclePlate} - ${f.infractionDateTime}`,
        render: (f) => (
          <div>
            <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              {f.vehiclePlate}
            </span>
            <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
              {f.infractionDateTime.replace('T', ' ')}
            </p>
          </div>
        ),
      },
      {
        key: 'driver',
        label: 'Condutor & Contrato',
        sortValue: (f) => f.identifiedDriverName || '',
        exportValue: (f) => `${f.identifiedDriverName || 'Não identificado'} ${f.contractNumber || ''}`,
        render: (f) => (
          <div>
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              {f.identifiedDriverName || 'Por identificar'}
            </p>
            <p className="text-[11px] text-zinc-500">
              {f.contractNumber ? `${f.contractNumber} · ` : ''}
              {f.identificationSource ? SOURCE_LABELS[f.identificationSource] : 'Manual'}
            </p>
          </div>
        ),
      },
      {
        key: 'dueDate',
        label: 'Prazo',
        sortValue: (f) => f.dueDate,
        exportValue: (f) => f.dueDate,
        render: (f) => {
          const rem = daysUntil(f.dueDate);
          const closed =
            f.status === 'charged_to_driver' || f.status === 'archived' || f.status === 'cancelled';
          return (
            <div className="font-mono text-xs">
              <p>{f.dueDate}</p>
              {!closed && (
                <p
                  className={`text-[10px] ${
                    rem < 0
                      ? 'text-red-600 font-semibold'
                      : rem <= 7
                        ? 'text-amber-600 font-semibold'
                        : 'text-zinc-500'
                  }`}
                >
                  {rem < 0 ? `Vencido há ${Math.abs(rem)}d` : `${rem} dias`}
                </p>
              )}
            </div>
          );
        },
      },
      {
        key: 'amount',
        label: 'Valor / Cobrança',
        align: 'right',
        sortValue: (f) => f.amount,
        exportValue: (f) => f.totalToCharge ?? f.amount,
        render: (f) => (
          <div className="text-right font-mono text-xs">
            <p className="font-bold text-zinc-950 dark:text-white">{fmt(f.amount)}</p>
            {f.chargeAuthorized && (
              <p className="text-[10px] text-[#9A7732] dark:text-[#D4AF37]">
                Cobrar: {fmt(f.totalToCharge ?? f.amount)}
                {f.chargeTarget === 'tvde_settlement' ? ' (TVDE)' : ''}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        label: 'Estado',
        sortValue: (f) => f.status,
        exportValue: (f) => STATUS_META[f.status]?.label || f.status,
        render: (f) => {
          const meta = STATUS_META[f.status];
          return (
            <div className="space-y-0.5">
              <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${meta.cls}`}>
                {meta.label}
              </span>
              {f.paidByCompany && (
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400">
                  Pago em {f.paidDate}
                </p>
              )}
            </div>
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
            Multas, Contraordenações & Portagens
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Identificação automática do condutor e contrato por matrícula + data/hora, contestação, pagamento à autoridade e cobrança autorizada (Acerto TVDE ou Conta a Receber).
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewRecord('fine')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Registar Multa
            </button>
            <button
              type="button"
              onClick={() => openNewRecord('toll')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
            >
              <Receipt className="w-4 h-4" />
              Registar Portagem
            </button>
          </div>
        )}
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
            Processos Abertos
          </p>
          <p className="text-2xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {kpis.openCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {kpis.queuedForTvde} pendente(s) de abate no Acerto TVDE
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Prazos Críticos (≤ 7 dias)
          </p>
          <p
            className={`text-2xl font-mono font-bold tabular-nums mt-1 ${
              kpis.urgentCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600'
            }`}
          >
            {kpis.urgentCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Atenção a prazos de identificação/coima</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Pago pela Empresa
          </p>
          <p className="text-2xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {fmt(kpis.totalPaidByCompany)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Integrado em Contas a Pagar / Bancos</p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Autorizado p/ Cobrança
          </p>
          <p className="text-2xl font-mono font-bold tabular-nums text-[#9A7732] dark:text-[#D4AF37] mt-1">
            {fmt(kpis.totalAuthorizedCharge)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Inclui taxa administrativa aplicável</p>
        </div>
      </div>

      {/* Quick External Lookup Bar — CheckViatura & Toll Portals */}
      <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Search className="w-4 h-4 text-[#C6A15B] shrink-0" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-900 dark:text-white">
              Consulta Rápida de Viatura, Multas &amp; Portagens
            </h3>
            <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
              {companyIdentity.legalName} · NIF {companyIdentity.nif}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            Selecione ou digite a matrícula, copie com 1 clique e pesquise diretamente no CheckViatura ou nos portais de portagens.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={vehicles.some((v) => v.plate === quickLookupPlate) ? quickLookupPlate : ''}
            onChange={(e) => {
              if (e.target.value) setQuickLookupPlate(e.target.value);
            }}
            className="px-2.5 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
          >
            <option value="">Escolher viatura da frota...</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.plate}>
                {v.plate} — {v.brand} {v.model}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={quickLookupPlate}
            onChange={(e) => setQuickLookupPlate(e.target.value.toUpperCase())}
            placeholder="Ex.: AA-00-BB"
            className="w-32 px-2.5 py-2 text-xs font-mono uppercase rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white"
          />

          <button
            type="button"
            disabled={!quickLookupPlate.trim()}
            onClick={() => handleCopyLookupPlate()}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] disabled:opacity-40 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {plateCopied ? 'Copiada!' : 'Copiar'}
          </button>

          <a
            href={PORTAL_LINKS.checkViatura}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (quickLookupPlate.trim()) void handleCopyLookupPlate();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#C6A15B] text-black hover:bg-[#b5914d] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Buscar no CheckViatura
          </a>

          <a
            href={PORTAL_LINKS.ascendi}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              if (quickLookupPlate.trim()) void handleCopyLookupPlate();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-sky-300/70 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40"
          >
            Ascendi
            <ExternalLink className="w-3 h-3" />
          </a>

          <a
            href="https://www.viaverde.pt/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-emerald-300/70 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
          >
            Via Verde
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Main DataTable */}
      <DataTable
        tableId="traffic_fines_tolls_v10"
        title="Registo de Multas & Portagens"
        data={filteredRecords}
        columns={columns}
        highlightId={highlightId}
        searchKeys={(f) =>
          `${f.processNumber} ${f.authority} ${f.vehiclePlate} ${f.identifiedDriverName || ''} ${f.contractNumber || ''} ${f.description} ${f.location || ''}`
        }
        filterBar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | TrafficRecordType)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="all">Multas & Portagens</option>
              <option value="fine">Apenas Multas</option>
              <option value="toll">Apenas Portagens</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="all">Todos os Estados</option>
              {(Object.entries(STATUS_META) as [TrafficFineStatus, { label: string }][]).map(([k, meta]) => (
                <option key={k} value={k}>
                  {meta.label}
                </option>
              ))}
            </select>
          </div>
        }
        rowActions={(rec) => (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => setDetailRecord(rec)}
              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-zinc-700 dark:text-zinc-300 cursor-pointer"
              title="Histórico Completo & Documentos"
            >
              <History className="w-3.5 h-3.5" />
            </button>
            {canEdit && !rec.paidByCompany && rec.status !== 'cancelled' && (
              <button
                type="button"
                onClick={() => openPayModal(rec)}
                className="px-2 py-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 text-[11px] font-semibold cursor-pointer"
                title="Registar Pagamento pela Empresa"
              >
                Pagar
              </button>
            )}
            {(canApprove || canEdit) && !rec.chargeAuthorized && rec.status !== 'cancelled' && rec.status !== 'archived' && (
              <button
                type="button"
                onClick={() => openChargeModal(rec)}
                className="px-2 py-1 rounded-lg bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/30 text-[11px] font-semibold cursor-pointer"
                title="Autorizar Cobrança ao Responsável"
              >
                Cobrar
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => openEditRecord(rec)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-[#C6A15B] cursor-pointer"
                title="Editar Processo"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => deleteTrafficFineToll(rec.id)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 cursor-pointer"
                title="Eliminar"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      />

      {/* ==================== MODAL 1: CREATE / EDIT PROCESS ==================== */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editing
            ? `Editar Processo ${editing.processNumber}`
            : recordType === 'toll'
              ? 'Registar Portagem / Passagem em Dívida'
              : 'Registar Multa / Auto de Contraordenação'
        }
        size="xl"
      >
        <form onSubmit={handleSaveRecord} className="space-y-5">
          {formError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Core Infraction Data */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Tipo *</label>
              <select
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as TrafficRecordType)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="fine">Multa / Contraordenação</option>
                <option value="toll">Portagem / SCUT / Estacionamento</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">N.º do Processo *</label>
              <input
                type="text"
                required
                value={processNumber}
                onChange={(e) => setProcessNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Autoridade / Entidade Emissora *</label>
              <input
                type="text"
                required
                list="authority-presets-list"
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
              <datalist id="authority-presets-list">
                {AUTHORITY_PRESETS.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium">Matrícula / Viatura *</label>
                <a
                  href={PORTAL_LINKS.checkViatura}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    const selectedVeh = vehicles.find((v) => v.id === vehicleId);
                    if (selectedVeh?.plate) void handleCopyLookupPlate(selectedVeh.plate);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline"
                >
                  CheckViatura
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <select
                required
                value={vehicleId}
                onChange={(e) => {
                  const nextV = e.target.value;
                  setVehicleId(nextV);
                  if (!editing && nextV && infractionDateTime) {
                    runAutoIdentification(nextV, infractionDateTime);
                  }
                }}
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
              <label className="block text-xs font-medium mb-1">Data e Hora da Infração *</label>
              <input
                type="datetime-local"
                required
                value={infractionDateTime}
                onChange={(e) => {
                  const nextDt = e.target.value;
                  setInfractionDateTime(nextDt);
                  if (!editing && vehicleId && nextDt) {
                    runAutoIdentification(vehicleId, nextDt);
                  }
                }}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Valor ({cur}) *</label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Prazo Limite *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Local / Pórtico / Estrada</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex.: A1 Km 284 · Pórtico Braga Sul"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Estado do Processo</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TrafficFineStatus)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {(Object.entries(STATUS_META) as [TrafficFineStatus, { label: string }][]).map(([k, meta]) => (
                  <option key={k} value={k}>
                    {meta.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium mb-1">Descrição da Infração / Passagem *</label>
              <textarea
                rows={2}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Excesso de velocidade em zona 80 km/h / Passagem sem identificador válido"
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* Automatic Driver & Contract Identification Block */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#C6A15B]" />
                <span className="text-xs font-semibold text-zinc-950 dark:text-white">
                  Identificação Automática do Condutor & Contrato Correspondente
                </span>
              </div>
              <button
                type="button"
                onClick={() => runAutoIdentification(vehicleId, infractionDateTime)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Identificar Automaticamente
              </button>
            </div>

            {matchResult && (
              <div
                className={`p-2.5 rounded-lg text-[11px] border flex items-center gap-2 ${
                  matchResult.confidence !== 'none'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                }`}
              >
                {matchResult.confidence !== 'none' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{matchResult.explanation}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Condutor / Cliente (Base ERP)</label>
                <select
                  value={driverId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDriverId(id);
                    setIdentificationSource('manual');
                    const cli = clients.find((c) => c.id === id);
                    if (cli) {
                      setDriverName(cli.name);
                      setDriverNif(cli.nif || cli.cpfCnpj || '');
                      setDriverLicense(cli.drivingLicense?.number || cli.licenseNumber || '');
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Selecionar manualmente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === 'driver' ? 'Motorista TVDE' : 'Cliente'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Nome do Condutor Identificado</label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Contrato Associado</label>
                <select
                  value={contractId}
                  onChange={(e) => {
                    setContractId(e.target.value);
                    const ct = contracts.find((c) => c.id === e.target.value);
                    setContractNumber(ct?.contractNumber || '');
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Nenhum contrato associado</option>
                  {contracts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.contractNumber} · {ct.vehiclePlate} ({ct.clientName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">NIF / CPF Condutor</label>
                <input
                  type="text"
                  value={driverNif}
                  onChange={(e) => setDriverNif(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">N.º Carta de Condução</label>
                <input
                  type="text"
                  value={driverLicense}
                  onChange={(e) => setDriverLicense(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Origem da Identificação</label>
                <input
                  type="text"
                  readOnly
                  value={identificationSource ? SOURCE_LABELS[identificationSource] : 'Manual'}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-500"
                />
              </div>
            </div>
          </div>

          {/* Contestation */}
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={contested}
                onChange={(e) => setContested(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              <Gavel className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Processo em Contestação / Defesa Escrita</span>
            </label>
            {contested && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Data Contestação</label>
                  <input
                    type="date"
                    value={contestDate}
                    onChange={(e) => setContestDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Decisão da Autoridade</label>
                  <select
                    value={contestOutcome}
                    onChange={(e) =>
                      setContestOutcome(e.target.value as 'pending' | 'accepted' | 'rejected')
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="pending">A aguardar decisão</option>
                    <option value="accepted">Deferida (Anulada)</option>
                    <option value="rejected">Indeferida</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium mb-1">Fundamentação da Contestação</label>
                  <textarea
                    rows={2}
                    value={contestReason}
                    onChange={(e) => setContestReason(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Documents */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold">
                Notificação / Comprovativos / Documentos ({documents.length})
              </label>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-[11px] font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#C6A15B]" />
                Anexar Ficheiro
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleUploadDoc}
                  className="hidden"
                />
              </label>
            </div>
            {documents.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {documents.map((docItem) => (
                  <div
                    key={docItem.id}
                    className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#C6A15B] shrink-0" />
                      <span className="text-[11px] truncate">{docItem.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDocuments((prev) => prev.filter((d) => d.id !== docItem.id))}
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
            <label className="block text-xs font-medium mb-1">Observações Internas</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'A guardar...' : 'Guardar Processo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 2: PAY BY COMPANY ==================== */}
      <Modal
        open={Boolean(payModalRecord)}
        onClose={() => setPayModalRecord(null)}
        title={`Registar Pagamento — ${payModalRecord?.processNumber || ''}`}
        size="md"
      >
        {payModalRecord && (
          <form onSubmit={handleConfirmPayment} className="space-y-4">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <p>
                <strong>Entidade:</strong> {payModalRecord.authority}
              </p>
              <p>
                <strong>Matrícula:</strong>{' '}
                <span className="font-mono font-bold">{payModalRecord.vehiclePlate}</span>
              </p>
              <p>
                <strong>Valor a Pagar:</strong>{' '}
                <span className="font-mono font-bold text-[#9A7732] dark:text-[#D4AF37]">
                  {fmt(payModalRecord.amount)}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Data de Pagamento *</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Método</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="multibanco">Multibanco / DUC</option>
                  <option value="bank_transfer">Transferência Bancária</option>
                  <option value="direct_debit">Débito Direto</option>
                  <option value="card">Cartão Empresarial</option>
                  <option value="cash">Numerário / Caixa</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Conta Bancária (Atualiza Saldo)</label>
                <select
                  value={payBankId}
                  onChange={(e) => setPayBankId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem movimento bancário automático</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.bankName} ({fmt(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Referência Multibanco / DUC / Comprovativo</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Ex.: Ent. 20182 · Ref. 901 234 567"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setPayModalRecord(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={paySaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5" />
                {paySaving ? 'A registar...' : 'Confirmar Pagamento'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL 3: AUTHORIZE CHARGE TO RESPONSIBLE ==================== */}
      <Modal
        open={Boolean(chargeModalRecord)}
        onClose={() => setChargeModalRecord(null)}
        title={`Autorizar Cobrança — ${chargeModalRecord?.processNumber || ''}`}
        size="md"
      >
        {chargeModalRecord && (
          <form onSubmit={handleConfirmCharge} className="space-y-4">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
              <p>
                <strong>Responsável:</strong> {chargeModalRecord.identifiedDriverName || 'Não identificado'}
              </p>
              <p>
                <strong>Valor Base:</strong>{' '}
                <span className="font-mono font-bold">{fmt(chargeModalRecord.amount)}</span>
              </p>
              <p>
                <strong>Total a Cobrar:</strong>{' '}
                <span className="font-mono font-bold text-[#9A7732] dark:text-[#D4AF37]">
                  {fmt(
                    chargeTarget === 'company_absorbed'
                      ? 0
                      : (chargeModalRecord.amount || 0) + (Number(chargeAdminFee) || 0)
                  )}
                </span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1.5">Destino da Cobrança Autorizada</label>
              <div className="space-y-2">
                {[
                  {
                    id: 'tvde_settlement' as const,
                    title: 'Descontar no Acerto Semanal TVDE (Automático)',
                    desc: 'Entra automaticamente no campo "Multas Aprovadas" do próximo fecho semanal do motorista.',
                  },
                  {
                    id: 'accounts_receivable' as const,
                    title: 'Gerar Conta a Receber em Finanças',
                    desc: 'Cria título de reembolso pendente no módulo Financeiro em nome do cliente/condutor.',
                  },
                  {
                    id: 'deposit_deduction' as const,
                    title: 'Descontar em Caução Retida',
                    desc: 'Marca o processo como aprovado para retenção na devolução da caução do contrato.',
                  },
                  {
                    id: 'company_absorbed' as const,
                    title: 'Assumir pela Empresa (Sem Cobrança)',
                    desc: 'Arquiva o processo sem imputar custos ao condutor/cliente.',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`block p-3 rounded-lg border cursor-pointer transition-colors ${
                      chargeTarget === opt.id
                        ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="radio"
                        name="chargeTarget"
                        checked={chargeTarget === opt.id}
                        onChange={() => setChargeTarget(opt.id)}
                        className="mt-0.5 accent-[#C6A15B]"
                      />
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">{opt.title}</p>
                        <p className="text-[11px] text-zinc-500 mt-0.5">{opt.desc}</p>
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {chargeTarget !== 'company_absorbed' && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Taxa Administrativa de Gestão ({cur})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={chargeAdminFee}
                  onChange={(e) => setChargeAdminFee(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">Justificação / Notas de Autorização</label>
              <textarea
                rows={2}
                value={chargeNotes}
                onChange={(e) => setChargeNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setChargeModalRecord(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={chargeSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                {chargeSaving ? 'A autorizar...' : 'Autorizar Decisão'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ==================== MODAL 4: FULL HISTORY & ATTACHMENTS ==================== */}
      <Modal
        open={Boolean(detailRecord)}
        onClose={() => setDetailRecord(null)}
        title={`Histórico Completo — ${detailRecord?.processNumber || ''}`}
        size="lg"
      >
        {detailRecord && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
              <div>
                <p className="text-zinc-500 text-[11px]">Entidade & Processo</p>
                <p className="font-semibold text-zinc-950 dark:text-white">
                  {detailRecord.authority} · {detailRecord.processNumber}
                </p>
              </div>
              <div>
                <p className="text-zinc-500 text-[11px]">Matrícula & Data/Hora</p>
                <p className="font-mono font-semibold text-zinc-950 dark:text-white">
                  {detailRecord.vehiclePlate} · {detailRecord.infractionDateTime.replace('T', ' ')}
                </p>
              </div>
              <div>
                <p className="text-zinc-500 text-[11px]">Condutor Identificado</p>
                <p className="font-semibold text-zinc-950 dark:text-white">
                  {detailRecord.identifiedDriverName || '—'}{' '}
                  {detailRecord.identifiedDriverNif ? `(NIF ${detailRecord.identifiedDriverNif})` : ''}
                </p>
              </div>
              <div>
                <p className="text-zinc-500 text-[11px]">Contrato & Valores</p>
                <p className="font-mono font-semibold text-zinc-950 dark:text-white">
                  {detailRecord.contractNumber || 'Sem contrato'} · Base {fmt(detailRecord.amount)}
                  {detailRecord.totalToCharge ? ` / Cobrar ${fmt(detailRecord.totalToCharge)}` : ''}
                </p>
              </div>
            </div>

            {detailRecord.documents && detailRecord.documents.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Documentos Anexados ({detailRecord.documents.length})
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {detailRecord.documents.map((d) => (
                    <a
                      key={d.id}
                      href={isSafeImageSrc(d.dataUrl) || d.dataUrl.startsWith('data:application/pdf') ? d.dataUrl : '#'}
                      download={d.title}
                      className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] flex items-center gap-2 text-xs"
                    >
                      <FileText className="w-4 h-4 text-[#C6A15B] shrink-0" />
                      <span className="truncate">{d.title}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Cronologia do Processo ({detailRecord.history?.length || 0} eventos)
              </p>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {[...(detailRecord.history || [])].reverse().map((h) => (
                  <div
                    key={h.id}
                    className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-950 dark:text-white">{h.action}</span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {new Date(h.date).toLocaleString('pt-PT')}
                      </span>
                    </div>
                    {h.details && <p className="text-zinc-600 dark:text-zinc-400 mt-1">{h.details}</p>}
                    <p className="text-[10px] text-[#9A7732] dark:text-[#D4AF37] mt-1">
                      Utilizador: {h.actorName}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
