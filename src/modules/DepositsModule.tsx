import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileDown,
  History,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { exportDepositReceiptPDF } from '../lib/exportUtils';
import { formatSaveError } from '../lib/firebase';
import { compressImageToDataUrl } from '../lib/validators';
import {
  DepositAttachment,
  DepositDeduction,
  DepositDeductionReason,
  DepositMode,
  DepositRecord,
  DepositRecordStatus,
  PaymentMethod,
} from '../types/erp';

interface DepositsModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
}

const STATUS_LABELS: Record<DepositRecordStatus, string> = {
  pre_authorized: 'Pré-autorizada',
  held: 'Retida (Em Garantia)',
  partial_refund: 'Devolução Parcial',
  refunded: 'Devolução Total',
  retained: 'Retenção Definitiva',
};

const MODE_LABELS: Record<DepositMode, string> = {
  receipt: 'Recebimento',
  pre_authorization: 'Pré-autorização',
};

const METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Transferência',
  multibanco: 'Multibanco',
  mbway: 'MB WAY',
  pix: 'PIX',
  boleto: 'Boleto',
  cash: 'Numerário',
  card: 'Cartão',
  direct_debit: 'Débito Direto',
};

const DEDUCTION_REASON_LABELS: Record<DepositDeductionReason, string> = {
  damage: 'Dano / Vistoria',
  fine: 'Multa de Trânsito',
  toll: 'Portagens / Via Verde',
  fuel: 'Combustível em Falta',
  cleaning: 'Limpeza Especial',
  late_return: 'Atraso na Devolução',
  other: 'Outro Desconto Justificado',
};

function addDaysToIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso || new Date().toISOString().slice(0, 10)}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return baseIso;
  dt.setDate(dt.getDate() + Math.max(0, Math.round(days)));
  return dt.toISOString().slice(0, 10);
}

export const DepositsModule: React.FC<DepositsModuleProps> = ({ initialFilter, highlightId }) => {
  const {
    deposits,
    clients,
    vehicles,
    contracts,
    bankAccounts,
    inspections,
    clientEvents,
    activeCompany,
    userProfile,
    user,
    isAdmin,
    hasPermission,
    language,
    saveDeposit,
    deleteDeposit,
    saveCompanySettings,
  } = useErp();

  const canCreate = hasPermission('deposits', 'create');
  const canEdit = hasPermission('deposits', 'edit');
  const canDelete = hasPermission('deposits', 'delete');
  const canAuthorizeRefund = isAdmin || hasPermission('deposits', 'authorize_deposit_refund');

  const today = new Date().toISOString().slice(0, 10);
  const defaultRefundDays = activeCompany.depositConfig?.refundBusinessDays ?? 10;

  const [statusFilter, setStatusFilter] = useState(initialFilter?.status || 'all');
  const [modeFilter, setModeFilter] = useState<'all' | DepositMode>('all');
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [defaultDaysInput, setDefaultDaysInput] = useState<number>(defaultRefundDays);
  const [savingDefaultDays, setSavingDefaultDays] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepositRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [form, setForm] = useState({
    depositNumber: '',
    contractId: '',
    clientId: '',
    clientName: '',
    vehicleId: '',
    vehiclePlate: '',
    bankAccountId: '',
    mode: 'receipt' as DepositMode,
    status: 'held' as DepositRecordStatus,
    amount: 500,
    receivedDate: today,
    returnAfterDays: defaultRefundDays,
    expectedRefundDate: addDaysToIso(today, defaultRefundDays),
    paymentMethod: (activeCompany.country === 'BR' ? 'pix' : 'bank_transfer') as PaymentMethod,
    preAuthReference: '',
    notes: '',
  });
  const [initialReceipt, setInitialReceipt] = useState<DepositAttachment | null>(null);

  // Manage / Deductions / Approval / Refund modal state
  const [managingId, setManagingId] = useState<string | null>(null);
  const managedDeposit = useMemo(
    () => (managingId ? deposits.find((d) => d.id === managingId) || null : null),
    [deposits, managingId]
  );

  const [deductionForm, setDeductionForm] = useState({
    reason: 'damage' as DepositDeductionReason,
    description: '',
    justification: '',
    amount: 0,
    date: today,
    linkedInspectionId: '',
    linkedEventId: '',
    proofUrl: '',
  });
  const [approvalNotes, setApprovalNotes] = useState('');
  const [partialRefundInput, setPartialRefundInput] = useState<number>(0);
  const [manageBusy, setManageBusy] = useState(false);
  const [manageFeedback, setManageFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const actorName = userProfile?.displayName || user?.displayName || user?.email || 'Utilizador';
  const fmtMoney = (v: number) => formatCurrency(v, language, activeCompany.currency || 'EUR');

  const filteredDeposits = useMemo(() => {
    return deposits
      .filter((d) => {
        if (statusFilter !== 'all' && d.status !== statusFilter) return false;
        if (modeFilter !== 'all' && d.mode !== modeFilter) return false;
        if (approvalFilter !== 'all' && d.adminApprovalStatus !== approvalFilter) return false;
        return true;
      })
      .sort((a, b) => (b.receivedDate || '').localeCompare(a.receivedDate || ''));
  }, [deposits, statusFilter, modeFilter, approvalFilter]);

  const kpis = useMemo(() => {
    const preAuth = deposits
      .filter((d) => d.status === 'pre_authorized')
      .reduce((acc, d) => acc + d.remainingAmount, 0);
    const held = deposits
      .filter((d) => d.status === 'held' || d.status === 'partial_refund')
      .reduce((acc, d) => acc + d.remainingAmount, 0);
    const pendingApprovalCount = deposits.filter(
      (d) =>
        d.adminApprovalStatus === 'pending' &&
        (d.status === 'held' || d.status === 'pre_authorized' || d.status === 'partial_refund')
    ).length;
    const dueNowCount = deposits.filter(
      (d) =>
        (d.status === 'held' || d.status === 'pre_authorized' || d.status === 'partial_refund') &&
        d.expectedRefundDate <= today
    ).length;
    const totalDeducted = deposits.reduce((acc, d) => acc + (d.deductedAmount || 0), 0);
    const totalRefunded = deposits.reduce((acc, d) => acc + (d.refundedAmount || 0), 0);
    return { preAuth, held, pendingApprovalCount, dueNowCount, totalDeducted, totalRefunded };
  }, [deposits, today]);

  const handleSaveDefaultDays = async () => {
    const clamped = Math.max(0, Math.min(365, Math.round(Number(defaultDaysInput) || 10)));
    setSavingDefaultDays(true);
    try {
      await saveCompanySettings({
        depositConfig: {
          ...activeCompany.depositConfig,
          refundBusinessDays: clamped,
        },
      });
      setBannerMessage(`Prazo padrão de devolução de cauções atualizado para ${clamped} dias.`);
      setTimeout(() => setBannerMessage(null), 4000);
    } catch (err) {
      setFormError(formatSaveError(err, 'Não foi possível guardar o prazo padrão de cauções.'));
    } finally {
      setSavingDefaultDays(false);
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setFormError(null);
    setInitialReceipt(null);
    const nextNum = `CAU-${new Date().getFullYear()}-${String(deposits.length + 1).padStart(4, '0')}`;
    setForm({
      depositNumber: nextNum,
      contractId: '',
      clientId: '',
      clientName: '',
      vehicleId: '',
      vehiclePlate: '',
      bankAccountId: bankAccounts[0]?.id || '',
      mode: 'receipt',
      status: 'held',
      amount: activeCompany.depositConfig?.defaultRentalDeposit || 500,
      receivedDate: today,
      returnAfterDays: defaultRefundDays,
      expectedRefundDate: addDaysToIso(today, defaultRefundDays),
      paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
      preAuthReference: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (dep: DepositRecord) => {
    setEditing(dep);
    setFormError(null);
    setInitialReceipt(null);
    setForm({
      depositNumber: dep.depositNumber,
      contractId: dep.contractId || '',
      clientId: dep.clientId || '',
      clientName: dep.clientName,
      vehicleId: dep.vehicleId || '',
      vehiclePlate: dep.vehiclePlate || '',
      bankAccountId: dep.bankAccountId || '',
      mode: dep.mode,
      status: dep.status,
      amount: dep.amount,
      receivedDate: dep.receivedDate,
      returnAfterDays: dep.returnAfterDays,
      expectedRefundDate: dep.expectedRefundDate,
      paymentMethod: dep.paymentMethod,
      preAuthReference: dep.preAuthReference || '',
      notes: dep.notes || '',
    });
    setModalOpen(true);
  };

  const handleContractSelect = (contractId: string) => {
    const ct = contracts.find((c) => c.id === contractId);
    if (!ct) {
      setForm((prev) => ({ ...prev, contractId: '' }));
      return;
    }
    const baseDate = ct.endDate || form.receivedDate;
    setForm((prev) => ({
      ...prev,
      contractId: ct.id,
      clientId: ct.clientId,
      clientName: ct.clientName,
      vehicleId: ct.vehicleId,
      vehiclePlate: ct.vehiclePlate,
      amount: ct.depositAmount > 0 ? ct.depositAmount : prev.amount,
      expectedRefundDate: addDaysToIso(baseDate, prev.returnAfterDays),
    }));
  };

  const handleInitialProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 1000, 0.72);
      setInitialReceipt({
        id: `att_${Date.now().toString(36)}`,
        title: file.name.slice(0, 80),
        url: dataUrl,
        uploadedAt: new Date().toISOString().slice(0, 16),
      });
    } catch {
      setFormError('Não foi possível processar o ficheiro de comprovativo.');
    }
  };

  const handleSaveDepositForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientName.trim()) {
      setFormError('Indique o nome do cliente.');
      return;
    }
    if (Number(form.amount) <= 0) {
      setFormError('O montante da caução deve ser superior a zero.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const linkedContract = contracts.find((c) => c.id === form.contractId);
      const amount = Math.round(Number(form.amount) * 100) / 100;
      const deductedAmount = editing?.deductedAmount || 0;
      const refundedAmount = editing?.refundedAmount || 0;
      const remainingAmount = Math.max(0, Math.round((amount - deductedAmount - refundedAmount) * 100) / 100);
      const status: DepositRecordStatus =
        editing
          ? form.status
          : form.mode === 'pre_authorization'
            ? 'pre_authorized'
            : 'held';

      const existingReceipts = editing?.receipts || [];
      const receipts = initialReceipt ? [...existingReceipts, initialReceipt] : existingReceipts;
      const existingHistory = editing?.history || [];
      const nextHistory = [
        ...existingHistory,
        {
          id: `dh_${Date.now().toString(36)}`,
          date: new Date().toISOString().slice(0, 16),
          actor: actorName,
          action: editing ? 'Atualização da caução' : form.mode === 'pre_authorization' ? 'Pré-autorização registada' : 'Caução recebida',
          details: `${MODE_LABELS[form.mode]} de ${fmtMoney(amount)} · Prevista devolução em ${form.expectedRefundDate} (${form.returnAfterDays} dias).`,
        },
      ];

      await saveDeposit(
        {
          depositNumber: form.depositNumber.trim(),
          contractId: form.contractId || undefined,
          contractNumber: linkedContract?.contractNumber || editing?.contractNumber,
          vehicleId: form.vehicleId || undefined,
          vehiclePlate: form.vehiclePlate || undefined,
          clientId: form.clientId || undefined,
          clientName: form.clientName.trim(),
          bankAccountId: form.bankAccountId || undefined,
          mode: form.mode,
          status,
          amount,
          deductedAmount,
          refundedAmount,
          remainingAmount,
          receivedDate: form.receivedDate,
          returnAfterDays: Number(form.returnAfterDays) || 10,
          expectedRefundDate: form.expectedRefundDate,
          refundedDate: editing?.refundedDate,
          paymentMethod: form.paymentMethod,
          preAuthReference: form.preAuthReference.trim() || undefined,
          deductions: editing?.deductions || [],
          receipts,
          adminApprovalStatus: editing?.adminApprovalStatus || 'pending',
          adminApprovedBy: editing?.adminApprovedBy,
          adminApprovedAt: editing?.adminApprovedAt,
          adminApprovalNotes: editing?.adminApprovalNotes,
          history: nextHistory,
          isRefundable: true,
          notes: form.notes.trim() || undefined,
        },
        editing?.id
      );
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar caução.');
    } finally {
      setSaving(false);
    }
  };

  // ==================== MANAGE MODAL HANDLERS ====================
  const openManageModal = (dep: DepositRecord) => {
    setManagingId(dep.id);
    setManageFeedback(null);
    setApprovalNotes(dep.adminApprovalNotes || '');
    setPartialRefundInput(dep.remainingAmount);
    setDeductionForm({
      reason: 'damage',
      description: '',
      justification: '',
      amount: 0,
      date: today,
      linkedInspectionId: '',
      linkedEventId: '',
      proofUrl: '',
    });
  };

  const relatedInspections = useMemo(() => {
    if (!managedDeposit) return [];
    return inspections.filter(
      (i) =>
        (managedDeposit.contractId && i.contractId === managedDeposit.contractId) ||
        (managedDeposit.vehicleId && i.vehicleId === managedDeposit.vehicleId) ||
        (managedDeposit.clientId && i.clientId === managedDeposit.clientId)
    );
  }, [inspections, managedDeposit]);

  const relatedClientEvents = useMemo(() => {
    if (!managedDeposit) return [];
    return clientEvents.filter(
      (e) =>
        (managedDeposit.clientId && e.clientId === managedDeposit.clientId) ||
        (managedDeposit.vehiclePlate && e.vehiclePlate === managedDeposit.vehiclePlate)
    );
  }, [clientEvents, managedDeposit]);

  const persistManagedUpdate = async (
    dep: DepositRecord,
    updates: Partial<DepositRecord>,
    actionTitle: string,
    actionDetails: string
  ) => {
    setManageBusy(true);
    setManageFeedback(null);
    try {
      const nextHistory = [
        ...(dep.history || []),
        {
          id: `dh_${Date.now().toString(36)}`,
          date: new Date().toISOString().slice(0, 16),
          actor: actorName,
          action: actionTitle,
          details: actionDetails,
        },
      ];
      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = dep;
      await saveDeposit(
        {
          ...rest,
          ...updates,
          history: nextHistory,
          isRefundable: true,
        },
        id
      );
      setManageFeedback({ type: 'ok', text: `${actionTitle} registado com sucesso.` });
    } catch (err) {
      setManageFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível atualizar a caução.',
      });
    } finally {
      setManageBusy(false);
    }
  };

  const handleAddDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!managedDeposit) return;
    const amt = Math.round((Number(deductionForm.amount) || 0) * 100) / 100;
    if (amt <= 0) {
      setManageFeedback({ type: 'err', text: 'Indique um valor de desconto superior a zero.' });
      return;
    }
    if (amt > managedDeposit.remainingAmount + 0.001) {
      setManageFeedback({ type: 'err', text: 'O desconto excede o saldo disponível da caução.' });
      return;
    }
    if (!deductionForm.justification.trim()) {
      setManageFeedback({ type: 'err', text: 'A justificação do desconto é obrigatória.' });
      return;
    }

    const newItem: DepositDeduction = {
      id: `ded_${Date.now().toString(36)}`,
      reason: deductionForm.reason,
      description: (deductionForm.description.trim() || DEDUCTION_REASON_LABELS[deductionForm.reason]).slice(0, 160),
      amount: amt,
      date: deductionForm.date || today,
      justification: deductionForm.justification.trim().slice(0, 300),
      ...(deductionForm.linkedInspectionId ? { linkedInspectionId: deductionForm.linkedInspectionId } : {}),
      ...(deductionForm.linkedEventId ? { linkedEventId: deductionForm.linkedEventId } : {}),
      ...(deductionForm.proofUrl ? { proofUrl: deductionForm.proofUrl } : {}),
    };

    const nextDeductions = [...(managedDeposit.deductions || []), newItem];
    const nextDeducted = Math.round(nextDeductions.reduce((s, d) => s + d.amount, 0) * 100) / 100;
    const nextRemaining = Math.max(
      0,
      Math.round((managedDeposit.amount - nextDeducted - managedDeposit.refundedAmount) * 100) / 100
    );
    const nextStatus: DepositRecordStatus =
      nextRemaining <= 0.01 && managedDeposit.refundedAmount === 0
        ? 'retained'
        : managedDeposit.status;

    await persistManagedUpdate(
      managedDeposit,
      {
        deductions: nextDeductions,
        deductedAmount: nextDeducted,
        remainingAmount: nextRemaining,
        status: nextStatus,
      },
      'Desconto justificado aplicado',
      `${DEDUCTION_REASON_LABELS[newItem.reason]}: ${fmtMoney(amt)} — ${newItem.justification}`
    );

    setPartialRefundInput(nextRemaining);
    setDeductionForm({
      reason: 'damage',
      description: '',
      justification: '',
      amount: 0,
      date: today,
      linkedInspectionId: '',
      linkedEventId: '',
      proofUrl: '',
    });
  };

  const handleRemoveDeduction = async (dedId: string) => {
    if (!managedDeposit) return;
    const target = (managedDeposit.deductions || []).find((d) => d.id === dedId);
    const nextDeductions = (managedDeposit.deductions || []).filter((d) => d.id !== dedId);
    const nextDeducted = Math.round(nextDeductions.reduce((s, d) => s + d.amount, 0) * 100) / 100;
    const nextRemaining = Math.max(
      0,
      Math.round((managedDeposit.amount - nextDeducted - managedDeposit.refundedAmount) * 100) / 100
    );
    await persistManagedUpdate(
      managedDeposit,
      {
        deductions: nextDeductions,
        deductedAmount: nextDeducted,
        remainingAmount: nextRemaining,
        status: managedDeposit.status === 'retained' && nextRemaining > 0 ? 'held' : managedDeposit.status,
      },
      'Desconto removido',
      `Removido desconto "${target?.description || dedId}" (${fmtMoney(target?.amount || 0)}).`
    );
    setPartialRefundInput(nextRemaining);
  };

  const handleUploadReceiptInManage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !managedDeposit) return;
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 1000, 0.72);
      const att: DepositAttachment = {
        id: `att_${Date.now().toString(36)}`,
        title: file.name.slice(0, 80),
        url: dataUrl,
        uploadedAt: new Date().toISOString().slice(0, 16),
      };
      await persistManagedUpdate(
        managedDeposit,
        { receipts: [...(managedDeposit.receipts || []), att] },
        'Comprovativo anexado',
        `Ficheiro "${att.title}" anexado à caução.`
      );
    } catch {
      setManageFeedback({ type: 'err', text: 'Erro ao comprimir comprovativo.' });
    }
  };

  const handleAdminDecision = async (decision: 'approved' | 'rejected') => {
    if (!managedDeposit || !canAuthorizeRefund) return;
    await persistManagedUpdate(
      managedDeposit,
      {
        adminApprovalStatus: decision,
        adminApprovedBy: actorName,
        adminApprovedAt: new Date().toISOString().slice(0, 16),
        adminApprovalNotes: approvalNotes.trim() || undefined,
      },
      decision === 'approved' ? 'Aprovação do Administrador' : 'Rejeição do Administrador',
      `${decision === 'approved' ? 'Devolução autorizada' : 'Devolução rejeitada'} por ${actorName}.${
        approvalNotes.trim() ? ` Nota: ${approvalNotes.trim()}` : ''
      }`
    );
  };

  const handleRefundAction = async (kind: 'partial' | 'full' | 'retain') => {
    if (!managedDeposit) return;
    if ((kind === 'partial' || kind === 'full') && managedDeposit.adminApprovalStatus !== 'approved') {
      setManageFeedback({
        type: 'err',
        text: 'A devolução da caução requer aprovação prévia do administrador.',
      });
      return;
    }

    if (kind === 'retain') {
      await persistManagedUpdate(
        managedDeposit,
        {
          status: 'retained',
          remainingAmount: 0,
        },
        'Retenção definitiva da caução',
        `Saldo remanescente de ${fmtMoney(managedDeposit.remainingAmount)} retido definitivamente.`
      );
      return;
    }

    const refundNow =
      kind === 'full'
        ? managedDeposit.remainingAmount
        : Math.round((Number(partialRefundInput) || 0) * 100) / 100;

    if (refundNow <= 0 || refundNow > managedDeposit.remainingAmount + 0.001) {
      setManageFeedback({
        type: 'err',
        text: `Indique um montante de devolução entre ${fmtMoney(0.01)} e ${fmtMoney(managedDeposit.remainingAmount)}.`,
      });
      return;
    }

    const nextRefunded = Math.round((managedDeposit.refundedAmount + refundNow) * 100) / 100;
    const nextRemaining = Math.max(
      0,
      Math.round((managedDeposit.amount - managedDeposit.deductedAmount - nextRefunded) * 100) / 100
    );
    const nextStatus: DepositRecordStatus = nextRemaining <= 0.01 ? 'refunded' : 'partial_refund';

    await persistManagedUpdate(
      managedDeposit,
      {
        refundedAmount: nextRefunded,
        remainingAmount: nextRemaining,
        refundedDate: today,
        status: nextStatus,
      },
      nextStatus === 'refunded' ? 'Devolução total efetuada' : 'Devolução parcial efetuada',
      `Devolvidos ${fmtMoney(refundNow)} ao cliente (sem impacto na faturação). Saldo em garantia: ${fmtMoney(nextRemaining)}.`
    );
    setPartialRefundInput(nextRemaining);
  };

  const handleExportPdf = (dep: DepositRecord) => {
    exportDepositReceiptPDF(`caucao-${dep.depositNumber}`, {
      companyName: activeCompany.companyName,
      companyTradeName: activeCompany.tradeName,
      companyTaxId: activeCompany.taxId,
      companyAddress: `${activeCompany.address || ''} · ${activeCompany.city || 'Braga'}`,
      depositNumber: dep.depositNumber,
      clientName: dep.clientName,
      vehiclePlate: dep.vehiclePlate,
      contractNumber: dep.contractNumber,
      modeLabel: MODE_LABELS[dep.mode],
      statusLabel: STATUS_LABELS[dep.status],
      paymentMethodLabel: METHOD_LABELS[dep.paymentMethod],
      receivedDate: dep.receivedDate,
      returnAfterDays: dep.returnAfterDays,
      expectedRefundDate: dep.expectedRefundDate,
      refundedDate: dep.refundedDate,
      amount: dep.amount,
      deductedAmount: dep.deductedAmount,
      refundedAmount: dep.refundedAmount,
      remainingAmount: dep.remainingAmount,
      adminApprovalStatus:
        dep.adminApprovalStatus === 'approved'
          ? 'Aprovada'
          : dep.adminApprovalStatus === 'rejected'
            ? 'Rejeitada'
            : 'Pendente',
      adminApprovedBy: dep.adminApprovedBy,
      adminApprovedAt: dep.adminApprovedAt,
      deductions: (dep.deductions || []).map((d) => ({
        date: d.date,
        reason: DEDUCTION_REASON_LABELS[d.reason],
        description: d.description,
        justification: d.justification,
        amount: d.amount,
      })),
      formatMoney: fmtMoney,
    });
  };

  const columns: ColumnDef<DepositRecord>[] = [
    {
      key: 'depositNumber',
      label: 'N.º Caução',
      exportValue: (r) => r.depositNumber,
      sortValue: (r) => r.depositNumber,
      render: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {r.depositNumber}
          </span>
          <p className="text-[11px] text-zinc-500">
            {MODE_LABELS[r.mode]} · {METHOD_LABELS[r.paymentMethod]}
          </p>
        </div>
      ),
    },
    {
      key: 'clientName',
      label: 'Cliente / Contrato',
      exportValue: (r) => `${r.clientName}${r.contractNumber ? ` (${r.contractNumber})` : ''}`,
      sortValue: (r) => r.clientName,
      render: (r) => (
        <div>
          <p className="font-medium text-zinc-900 dark:text-zinc-100">{r.clientName}</p>
          <p className="text-[11px] text-zinc-500">
            {r.contractNumber || 'Sem contrato'} {r.vehiclePlate ? `· ${r.vehiclePlate}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'amount',
      label: 'Caução Inicial',
      align: 'right',
      exportValue: (r) => r.amount,
      sortValue: (r) => r.amount,
      render: (r) => <span className="font-mono text-xs font-semibold">{fmtMoney(r.amount)}</span>,
    },
    {
      key: 'deductedAmount',
      label: 'Descontos',
      align: 'right',
      exportValue: (r) => r.deductedAmount,
      sortValue: (r) => r.deductedAmount,
      render: (r) => (
        <span className={`font-mono text-xs ${r.deductedAmount > 0 ? 'font-semibold text-red-500' : 'text-zinc-400'}`}>
          {fmtMoney(r.deductedAmount)}
        </span>
      ),
    },
    {
      key: 'refundedAmount',
      label: 'Devolvido',
      align: 'right',
      exportValue: (r) => r.refundedAmount,
      sortValue: (r) => r.refundedAmount,
      render: (r) => (
        <span className={`font-mono text-xs ${r.refundedAmount > 0 ? 'font-semibold text-emerald-500' : 'text-zinc-400'}`}>
          {fmtMoney(r.refundedAmount)}
        </span>
      ),
    },
    {
      key: 'remainingAmount',
      label: 'Em Garantia',
      align: 'right',
      exportValue: (r) => r.remainingAmount,
      sortValue: (r) => r.remainingAmount,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#C6A15B]">{fmtMoney(r.remainingAmount)}</span>
      ),
    },
    {
      key: 'expectedRefundDate',
      label: 'Prev. Devolução',
      exportValue: (r) => `${r.expectedRefundDate} (${r.returnAfterDays}d)`,
      sortValue: (r) => r.expectedRefundDate,
      render: (r) => {
        const isDue =
          (r.status === 'held' || r.status === 'pre_authorized' || r.status === 'partial_refund') &&
          r.expectedRefundDate <= today;
        return (
          <div className="text-xs">
            <span className={`font-mono ${isDue ? 'font-semibold text-amber-500' : 'text-zinc-700 dark:text-zinc-300'}`}>
              {r.expectedRefundDate}
            </span>
            <p className="text-[10px] text-zinc-500">Prazo {r.returnAfterDays}d</p>
          </div>
        );
      },
    },
    {
      key: 'adminApprovalStatus',
      label: 'Aprovação Admin',
      exportValue: (r) => r.adminApprovalStatus,
      sortValue: (r) => r.adminApprovalStatus,
      render: (r) => {
        const cls =
          r.adminApprovalStatus === 'approved'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : r.adminApprovalStatus === 'rejected'
              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
        const label =
          r.adminApprovalStatus === 'approved'
            ? 'Aprovada'
            : r.adminApprovalStatus === 'rejected'
              ? 'Rejeitada'
              : 'Pendente';
        return <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>;
      },
    },
    {
      key: 'status',
      label: 'Estado',
      exportValue: (r) => STATUS_LABELS[r.status],
      sortValue: (r) => r.status,
      render: (r) => {
        const cls =
          r.status === 'refunded'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : r.status === 'retained'
              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
              : r.status === 'partial_refund'
                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                : r.status === 'pre_authorized'
                  ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                  : 'bg-[#C6A15B]/15 text-[#9A7732] dark:text-[#C6A15B]';
        return (
          <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${cls}`}>
            {STATUS_LABELS[r.status]}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Accounting Separation Notice & Default 10-Day Rule Configuration */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/10 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#9A7732] dark:text-[#C6A15B]" />
          <div>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Regra Contabilística Ativa: Cauções Reembolsáveis Separadas da Faturação
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Os valores recebidos ou pré-autorizados neste módulo são mantidos em conta de garantia e não entram nas
              receitas, faturação ou relatórios de rentabilidade da frota.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#C6A15B]/20 pt-2.5 lg:border-t-0 lg:pt-0">
          <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
            <CalendarClock className="h-3.5 w-3.5 text-[#C6A15B]" />
            Devolver após:
          </span>
          <input
            type="number"
            min={0}
            max={365}
            value={defaultDaysInput}
            onChange={(e) => setDefaultDaysInput(Number(e.target.value))}
            className="w-16 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-center font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
          />
          <span className="text-xs text-zinc-600 dark:text-zinc-400">dias</span>
          {canEdit && (
            <button
              type="button"
              disabled={savingDefaultDays}
              onClick={handleSaveDefaultDays}
              className="rounded-lg bg-zinc-900 px-3 py-1 text-xs font-semibold text-[#C6A15B] transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-[#C6A15B] dark:text-zinc-950"
            >
              {savingDefaultDays ? 'A guardar...' : 'Guardar Prazo'}
            </button>
          )}
        </div>
      </div>

      {bannerMessage && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {bannerMessage}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Em Garantia (Retidas)</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#C6A15B]">{fmtMoney(kpis.held)}</p>
          <p className="mt-1 text-[11px] text-zinc-500">Excluído da faturação</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Pré-autorizações</p>
          <p className="mt-1 font-mono text-xl font-bold text-purple-600 dark:text-purple-400">
            {fmtMoney(kpis.preAuth)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Bloqueio temporário em cartão</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Aprovação & Vencimento</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-400">
            {kpis.pendingApprovalCount} pend. · {kpis.dueNowCount} venc.
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Prontas ou a aguardar admin</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Descontos Justificados</p>
          <p className="mt-1 font-mono text-xl font-bold text-red-600 dark:text-red-400">
            {fmtMoney(kpis.totalDeducted)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Danos, multas e portagens</p>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Total Devolvido</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {fmtMoney(kpis.totalRefunded)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Devoluções parciais e totais</p>
        </div>
      </div>

      {/* Main Table */}
      <DataTable
        tableId="deposits_table"
        title={`Gestão de Cauções (${filteredDeposits.length} · Prazo ${defaultRefundDays}d)`}
        data={filteredDeposits}
        columns={columns}
        searchKeys={(r) =>
          [r.depositNumber, r.clientName, r.contractNumber, r.vehiclePlate, r.preAuthReference]
            .filter(Boolean)
            .join(' ')
        }
        highlightId={highlightId}
        filterBar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value="all">Todos os estados</option>
              <option value="pre_authorized">Pré-autorizada</option>
              <option value="held">Retida (Em Garantia)</option>
              <option value="partial_refund">Devolução Parcial</option>
              <option value="refunded">Devolução Total</option>
              <option value="retained">Retenção Definitiva</option>
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | DepositMode)}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value="all">Todas as modalidades</option>
              <option value="receipt">Recebimento</option>
              <option value="pre_authorization">Pré-autorização</option>
            </select>
            <select
              value={approvalFilter}
              onChange={(e) => setApprovalFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected')}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value="all">Aprovação: Todas</option>
              <option value="pending">Pendente Admin</option>
              <option value="approved">Aprovada Admin</option>
              <option value="rejected">Rejeitada</option>
            </select>
          </div>
        }
        primaryAction={
          canCreate ? (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-[#b5914b]"
            >
              <Plus className="h-3.5 w-3.5" />
              Registar Caução
            </button>
          ) : undefined
        }
        rowActions={(row) => (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => openManageModal(row)}
              title="Descontos, Aprovação e Devolução"
              className="inline-flex items-center gap-1 rounded-md border border-[#C6A15B]/40 bg-[#C6A15B]/10 px-2 py-1 text-[11px] font-semibold text-[#9A7732] transition hover:bg-[#C6A15B]/20 dark:text-[#C6A15B]"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Gerir
            </button>
            <button
              type="button"
              onClick={() => handleExportPdf(row)}
              title="Comprovativo PDF"
              className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <FileDown className="h-3.5 w-3.5" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => openEditModal(row)}
                title="Editar"
                className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => deleteDeposit(row.id)}
                title="Mover para Reciclagem"
                className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      />

      {/* Create / Edit Deposit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar Caução ${editing.depositNumber}` : 'Registar Nova Caução'}
        size="lg"
      >
        <form onSubmit={handleSaveDepositForm} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">N.º Caução</label>
              <input
                type="text"
                value={form.depositNumber}
                onChange={(e) => setForm({ ...form, depositNumber: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Modalidade</label>
              <select
                value={form.mode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    mode: e.target.value as DepositMode,
                    status: e.target.value === 'pre_authorization' ? 'pre_authorized' : 'held',
                  })
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="receipt">Recebimento Efetivo</option>
                <option value="pre_authorization">Pré-autorização (Cartão)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Valor ({activeCompany.currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Associar a Contrato (Opcional)
              </label>
              <select
                value={form.contractId}
                onChange={(e) => handleContractSelect(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Sem contrato associado</option>
                {contracts.map((ct) => (
                  <option key={ct.id} value={ct.id}>
                    {ct.contractNumber} — {ct.clientName} ({ct.vehiclePlate})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Cliente</label>
              <select
                value={form.clientId}
                onChange={(e) => {
                  const cli = clients.find((c) => c.id === e.target.value);
                  setForm({
                    ...form,
                    clientId: e.target.value,
                    clientName: cli?.name || form.clientName,
                  });
                }}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Selecionar cliente ou preencher abaixo</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.nif ? `(${c.nif})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Nome do Cliente *</label>
              <input
                type="text"
                value={form.clientName}
                onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Viatura</label>
              <select
                value={form.vehicleId}
                onChange={(e) => {
                  const v = vehicles.find((vh) => vh.id === e.target.value);
                  setForm({ ...form, vehicleId: e.target.value, vehiclePlate: v?.plate || '' });
                }}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Opcional</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Conta Bancária / Caixa (Garantia)
              </label>
              <select
                value={form.bankAccountId}
                onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Sem movimento de conta</option>
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.bankName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Recebimento</label>
              <input
                type="date"
                value={form.receivedDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    receivedDate: e.target.value,
                    expectedRefundDate: addDaysToIso(e.target.value, form.returnAfterDays),
                  })
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Prazo Devolução (dias)</label>
              <input
                type="number"
                min={0}
                max={365}
                value={form.returnAfterDays}
                onChange={(e) => {
                  const days = Math.max(0, Number(e.target.value) || 0);
                  setForm({
                    ...form,
                    returnAfterDays: days,
                    expectedRefundDate: addDaysToIso(form.receivedDate, days),
                  });
                }}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Prevista Devolução</label>
              <input
                type="date"
                value={form.expectedRefundDate}
                onChange={(e) => setForm({ ...form, expectedRefundDate: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Método</label>
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                {Object.entries(METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {form.mode === 'pre_authorization' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Referência de Pré-autorização (Terminal / Cartão)
              </label>
              <input
                type="text"
                value={form.preAuthReference}
                onChange={(e) => setForm({ ...form, preAuthReference: e.target.value })}
                placeholder="Ex.: AUTH-TPA-884920"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Comprovativo (Imagem / Talão)
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-xs text-zinc-600 hover:border-[#C6A15B] dark:border-zinc-700 dark:text-zinc-300">
                <Upload className="h-3.5 w-3.5 text-[#C6A15B]" />
                {initialReceipt ? initialReceipt.title : 'Anexar comprovativo'}
                <input type="file" accept="image/*" onChange={handleInitialProofUpload} className="hidden" />
              </label>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Observações</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Notas sobre a caução ou condições de devolução"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#C6A15B] px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b] disabled:opacity-50"
            >
              {saving ? 'A guardar...' : editing ? 'Guardar Alterações' : 'Registar Caução'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Manage Deposit Modal: Deductions, Admin Approval, Partial/Full Refund, Proof & History */}
      <Modal
        open={Boolean(managedDeposit)}
        onClose={() => setManagingId(null)}
        title={managedDeposit ? `Gestão de Caução · ${managedDeposit.depositNumber}` : 'Gestão de Caução'}
        size="xl"
      >
        {managedDeposit && (
          <div className="space-y-5">
            {manageFeedback && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  manageFeedback.type === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
                }`}
              >
                {manageFeedback.text}
              </div>
            )}

            {/* Financial Summary Bar */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60 sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase text-zinc-500">Caução Inicial</p>
                <p className="font-mono text-base font-bold text-zinc-900 dark:text-zinc-100">
                  {fmtMoney(managedDeposit.amount)}
                </p>
                <p className="text-[10px] text-zinc-500">
                  {MODE_LABELS[managedDeposit.mode]} · {managedDeposit.clientName}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-zinc-500">Descontos Justificados</p>
                <p className="font-mono text-base font-bold text-red-500">
                  -{fmtMoney(managedDeposit.deductedAmount)}
                </p>
                <p className="text-[10px] text-zinc-500">{(managedDeposit.deductions || []).length} registo(s)</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-zinc-500">Já Devolvido</p>
                <p className="font-mono text-base font-bold text-emerald-500">
                  {fmtMoney(managedDeposit.refundedAmount)}
                </p>
                <p className="text-[10px] text-zinc-500">Previsto: {managedDeposit.expectedRefundDate}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-zinc-500">Saldo em Garantia</p>
                <p className="font-mono text-base font-bold text-[#C6A15B]">
                  {fmtMoney(managedDeposit.remainingAmount)}
                </p>
                <p className="text-[10px] text-zinc-500">{STATUS_LABELS[managedDeposit.status]}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left Column: Justified Deductions (Damages, Fines, Tolls) */}
              <div className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                    <AlertTriangle className="h-4 w-4 text-red-500" />
                    Descontos Justificados (Danos, Multas, Portagens)
                  </h4>
                </div>

                {/* Quick import from inspections / fines */}
                {(relatedInspections.length > 0 || relatedClientEvents.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 rounded-lg bg-zinc-50 p-2.5 dark:bg-zinc-900 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-500">
                        Importar de Vistoria (Danos)
                      </label>
                      <select
                        value={deductionForm.linkedInspectionId}
                        onChange={(e) => {
                          const insp = relatedInspections.find((i) => i.id === e.target.value);
                          setDeductionForm((prev) => ({
                            ...prev,
                            linkedInspectionId: e.target.value,
                            reason: insp ? 'damage' : prev.reason,
                            description: insp
                              ? `Danos Vistoria ${insp.inspectionNumber} (${insp.damageMarkers.length} dano(s))`
                              : prev.description,
                            justification: insp
                              ? `Apurado na vistoria ${insp.inspectionNumber} de ${insp.dateTime.slice(0, 10)}.`
                              : prev.justification,
                          }));
                        }}
                        className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        <option value="">Selecionar vistoria...</option>
                        {relatedInspections.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.inspectionNumber} ({i.vehiclePlate}) · {i.damageMarkers.length} dano(s)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-500">
                        Importar Multa / Sinistro
                      </label>
                      <select
                        value={deductionForm.linkedEventId}
                        onChange={(e) => {
                          const ev = relatedClientEvents.find((x) => x.id === e.target.value);
                          setDeductionForm((prev) => ({
                            ...prev,
                            linkedEventId: e.target.value,
                            reason: ev ? (ev.eventType === 'fine' ? 'fine' : 'damage') : prev.reason,
                            description: ev ? ev.title : prev.description,
                            amount: ev ? ev.amount : prev.amount,
                            justification: ev
                              ? `${ev.eventType === 'fine' ? 'Multa' : 'Sinistro'} registado em ${ev.date}${ev.reference ? ` (${ev.reference})` : ''}.`
                              : prev.justification,
                          }));
                        }}
                        className="w-full rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        <option value="">Selecionar multa/sinistro...</option>
                        {relatedClientEvents.map((ev) => (
                          <option key={ev.id} value={ev.id}>
                            {ev.title} · {fmtMoney(ev.amount)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {canEdit && managedDeposit.remainingAmount > 0 && (
                  <form onSubmit={handleAddDeduction} className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={deductionForm.reason}
                        onChange={(e) =>
                          setDeductionForm({ ...deductionForm, reason: e.target.value as DepositDeductionReason })
                        }
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        {Object.entries(DEDUCTION_REASON_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={managedDeposit.remainingAmount}
                        placeholder="Valor a descontar"
                        value={deductionForm.amount || ''}
                        onChange={(e) => setDeductionForm({ ...deductionForm, amount: Number(e.target.value) })}
                        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Descrição curta (ex.: Portagem A3 / Risco para-choques)"
                      value={deductionForm.description}
                      onChange={(e) => setDeductionForm({ ...deductionForm, description: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    <textarea
                      rows={2}
                      placeholder="Justificação obrigatória do desconto (artigo/cláusula, n.º auto, referência)..."
                      value={deductionForm.justification}
                      onChange={(e) => setDeductionForm({ ...deductionForm, justification: e.target.value })}
                      className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    <button
                      type="submit"
                      disabled={manageBusy}
                      className="w-full rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
                    >
                      Aplicar Desconto Justificado
                    </button>
                  </form>
                )}

                <div className="max-h-44 space-y-2 overflow-y-auto pt-1">
                  {(managedDeposit.deductions || []).length === 0 ? (
                    <p className="text-xs text-zinc-500">Sem descontos aplicados a esta caução.</p>
                  ) : (
                    (managedDeposit.deductions || []).map((d) => (
                      <div
                        key={d.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                      >
                        <div>
                          <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {DEDUCTION_REASON_LABELS[d.reason]} — {d.description}
                          </p>
                          <p className="text-[11px] text-zinc-500">{d.justification}</p>
                          <p className="text-[10px] text-zinc-400">{d.date}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-red-500">-{fmtMoney(d.amount)}</span>
                          {canEdit && managedDeposit.status !== 'refunded' && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDeduction(d.id)}
                              className="text-zinc-400 hover:text-red-500"
                              title="Remover desconto"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Right Column: Admin Approval & Partial/Full Refund + Attachments */}
              <div className="space-y-4">
                {/* Admin Approval Box */}
                <div className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      <ShieldCheck className="h-4 w-4 text-[#C6A15B]" />
                      Aprovação do Administrador
                    </h4>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        managedDeposit.adminApprovalStatus === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : managedDeposit.adminApprovalStatus === 'rejected'
                            ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {managedDeposit.adminApprovalStatus === 'approved'
                        ? 'Aprovada'
                        : managedDeposit.adminApprovalStatus === 'rejected'
                          ? 'Rejeitada'
                          : 'Pendente'}
                    </span>
                  </div>

                  {managedDeposit.adminApprovedBy && (
                    <p className="text-[11px] text-zinc-500">
                      Última decisão por <strong>{managedDeposit.adminApprovedBy}</strong> em{' '}
                      {managedDeposit.adminApprovedAt}.
                    </p>
                  )}

                  <input
                    type="text"
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="Parecer do administrador (opcional)"
                    disabled={!canAuthorizeRefund}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900"
                  />

                  {canAuthorizeRefund ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={manageBusy}
                        onClick={() => handleAdminDecision('approved')}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprovar Devolução
                      </button>
                      <button
                        type="button"
                        disabled={manageBusy}
                        onClick={() => handleAdminDecision('rejected')}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Rejeitar
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Apenas utilizadores com permissão de Administrador ou Autorizar Devolução de Caução podem aprovar.
                    </p>
                  )}
                </div>

                {/* Refund Execution Box */}
                <div className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                    <CreditCard className="h-4 w-4 text-[#C6A15B]" />
                    Executar Devolução ou Retenção
                  </h4>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={managedDeposit.remainingAmount}
                      value={partialRefundInput}
                      onChange={(e) => setPartialRefundInput(Number(e.target.value))}
                      className="w-36 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    <button
                      type="button"
                      disabled={manageBusy || managedDeposit.remainingAmount <= 0}
                      onClick={() => handleRefundAction('partial')}
                      className="flex-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-500/20 disabled:opacity-40 dark:text-blue-400"
                    >
                      Devolução Parcial
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={manageBusy || managedDeposit.remainingAmount <= 0}
                      onClick={() => handleRefundAction('full')}
                      className="rounded-lg bg-[#C6A15B] px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b] disabled:opacity-40"
                    >
                      Devolução Total ({fmtMoney(managedDeposit.remainingAmount)})
                    </button>
                    <button
                      type="button"
                      disabled={manageBusy || managedDeposit.remainingAmount <= 0}
                      onClick={() => handleRefundAction('retain')}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-500/20 disabled:opacity-40 dark:text-red-400"
                    >
                      Retenção Definitiva
                    </button>
                  </div>
                </div>

                {/* Receipts / Proof Attachments */}
                <div className="space-y-2 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      <Paperclip className="h-4 w-4 text-[#C6A15B]" />
                      Comprovativos ({(managedDeposit.receipts || []).length})
                    </h4>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium hover:border-[#C6A15B] dark:border-zinc-700">
                      <Upload className="h-3 w-3 text-[#C6A15B]" />
                      Anexar
                      <input type="file" accept="image/*" onChange={handleUploadReceiptInManage} className="hidden" />
                    </label>
                  </div>
                  {(managedDeposit.receipts || []).length === 0 ? (
                    <p className="text-xs text-zinc-500">Sem comprovativos anexados.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {(managedDeposit.receipts || []).map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => setPreviewUrl(att.url)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] text-zinc-700 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                        >
                          <Receipt className="h-3 w-3 text-[#C6A15B]" />
                          {att.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Complete Chronological History */}
            <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="mb-2.5 flex items-center justify-between">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  <History className="h-4 w-4 text-[#C6A15B]" />
                  Histórico Completo da Caução ({(managedDeposit.history || []).length})
                </h4>
                <button
                  type="button"
                  onClick={() => handleExportPdf(managedDeposit)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-[#C6A15B] hover:bg-zinc-800 dark:bg-[#C6A15B] dark:text-zinc-950"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Exportar Comprovativo PDF
                </button>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {[...(managedDeposit.history || [])].reverse().map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-col justify-between gap-1 rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-900 sm:flex-row sm:items-center"
                  >
                    <div>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{h.action}</span>
                      <span className="mx-1.5 text-zinc-400">·</span>
                      <span className="text-zinc-600 dark:text-zinc-400">{h.details}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-zinc-400">
                      {h.date} · {h.actor}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Proof Preview Modal */}
      <Modal open={Boolean(previewUrl)} onClose={() => setPreviewUrl(null)} title="Pré-visualização do Comprovativo" size="lg">
        {previewUrl && (
          <div className="flex justify-center">
            <img src={previewUrl} alt="Comprovativo" className="max-h-[70vh] rounded-lg border border-zinc-200 object-contain dark:border-zinc-800" />
          </div>
        )}
      </Modal>
    </div>
  );
};
