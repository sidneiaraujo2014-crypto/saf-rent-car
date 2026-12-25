import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  FileDown,
  FileText,
  Fuel,
  Handshake,
  History,
  Layers,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Repeat,
  RotateCcw,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import {
  exportClientStatementPDF,
  exportOverdueReportPDF,
  exportReceiptPDF,
} from '../lib/exportUtils';
import { auth, formatSaveError } from '../lib/firebase';
import {
  buildInstallmentTransactions,
  computeSmartFinanceAlerts,
  integrationRecordsToFuelMovements,
  validateCostAllocations,
} from '../lib/smartFinanceEngine';
import { compressImageToDataUrl } from '../lib/validators';
import {
  ApprovalStatus,
  CostNature,
  ModuleId,
  OperationType,
  PaymentMethod,
  RecurrenceInterval,
  Transaction,
  TransactionCategory,
  TransactionCostAllocation,
  TransactionRenegotiation,
  TransactionStatus,
  TransactionType,
} from '../types/erp';

interface FinanceModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (moduleId: ModuleId, filterPreset?: Record<string, string>, highlightId?: string) => void;
}

type FinanceTab = 'receivables' | 'payables' | 'client_statement' | 'overdue_report';

const RECEIVABLE_CATEGORIES: { value: TransactionCategory; label: string }[] = [
  { value: 'rental', label: 'Aluguer de Viatura' },
  { value: 'tvde_uber', label: 'TVDE / Uber' },
  { value: 'tvde_bolt', label: 'TVDE / Bolt' },
  { value: 'tvde_eats', label: 'Uber Eats / Entregas' },
  { value: 'vehicle_sale', label: 'Venda de Viatura' },
  { value: 'workshop_income', label: 'Receita de Oficina' },
  { value: 'installment', label: 'Prestações / Parcelas' },
  { value: 'services', label: 'Serviços / Extras' },
  { value: 'other', label: 'Outras Receitas / Faturas' },
];

const PAYABLE_CATEGORIES: { value: TransactionCategory; label: string }[] = [
  { value: 'purchase', label: 'Fornecedores / Compras' },
  { value: 'direct_cost', label: 'Custos Diretos Operacionais' },
  { value: 'cost_of_sold_vehicles', label: 'Custo das Viaturas Vendidas' },
  { value: 'fuel', label: 'Combustíveis' },
  { value: 'tolls', label: 'Portagens / Via Verde' },
  { value: 'insurance', label: 'Seguros' },
  { value: 'financing', label: 'Financiamentos / Leasing (Capital + Juros)' },
  { value: 'financing_interest', label: 'Juros e Encargos Financeiros' },
  { value: 'maintenance', label: 'Oficina / Manutenção' },
  { value: 'tires', label: 'Pneus' },
  { value: 'parts', label: 'Peças e Acessórios' },
  { value: 'salary', label: 'Salários / Pessoal' },
  { value: 'commissions', label: 'Comissões' },
  { value: 'depreciation', label: 'Depreciações' },
  { value: 'income_tax', label: 'Impostos sobre Resultados (IRC)' },
  { value: 'tax', label: 'Outros Impostos / IVA / IUC' },
  { value: 'rent', label: 'Rendas / Instalações' },
  { value: 'other', label: 'Outras Despesas Administrativas' },
];

const ALL_CATEGORY_LABELS: Record<TransactionCategory, string> = {
  rental: 'Aluguer',
  tvde_uber: 'TVDE Uber',
  tvde_bolt: 'TVDE Bolt',
  tvde_eats: 'Uber Eats',
  deposit: 'Caução (Garantia)',
  vehicle_sale: 'Venda Viatura',
  workshop_income: 'Receita Oficina',
  installment: 'Prestações',
  services: 'Serviços',
  purchase: 'Compras',
  direct_cost: 'Custos Diretos',
  cost_of_sold_vehicles: 'Custo Viaturas Vendidas',
  parts: 'Peças',
  tires: 'Pneus',
  rent: 'Rendas',
  fuel: 'Combustível',
  tolls: 'Portagens',
  insurance: 'Seguros',
  financing: 'Financiamento',
  financing_interest: 'Juros Financeiros',
  maintenance: 'Oficina',
  salary: 'Salários',
  commissions: 'Comissões',
  depreciation: 'Depreciações',
  income_tax: 'Imposto s/ Resultados',
  tax: 'Impostos',
  other: 'Outros',
};

const METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Transferência Bancária',
  multibanco: 'Multibanco',
  mbway: 'MB WAY',
  pix: 'PIX',
  boleto: 'Boleto',
  cash: 'Numerário',
  card: 'Cartão',
  direct_debit: 'Débito Direto',
};

const RECURRENCE_LABELS: Record<RecurrenceInterval, string> = {
  none: 'Não recorrente',
  weekly: 'Semanal',
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  annual: 'Anual',
};

function computeNextRecurrence(dateIso: string, interval: RecurrenceInterval): string {
  const dt = new Date(`${dateIso || new Date().toISOString().slice(0, 10)}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  if (interval === 'weekly') dt.setDate(dt.getDate() + 7);
  else if (interval === 'monthly') dt.setMonth(dt.getMonth() + 1);
  else if (interval === 'quarterly') dt.setMonth(dt.getMonth() + 3);
  else if (interval === 'annual') dt.setFullYear(dt.getFullYear() + 1);
  return dt.toISOString().slice(0, 10);
}

function getNetTotal(t: Transaction): number {
  return Math.max(0, Math.round(((t.amount || 0) + (t.interestAmount || 0) - (t.discountAmount || 0)) * 100) / 100);
}

function getPaidSoFar(t: Transaction): number {
  if (t.status === 'paid') return getNetTotal(t);
  if (t.status === 'cancelled') return 0;
  return Math.min(getNetTotal(t), Math.max(0, t.paidAmount || 0));
}

function getOpenBalance(t: Transaction): number {
  if (t.status === 'paid' || t.status === 'cancelled') return 0;
  return Math.max(0, Math.round((getNetTotal(t) - getPaidSoFar(t)) * 100) / 100);
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00`).getTime();
  const b = new Date(`${toIso}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

export const FinanceModule: React.FC<FinanceModuleProps> = ({ initialFilter, highlightId, onNavigateModule }) => {
  const {
    transactions,
    vehicles,
    clients,
    contracts,
    bankAccounts,
    deposits,
    costCenters,
    integrationRecords,
    activeCompany,
    userProfile,
    user,
    isAdmin,
    isSuperAdmin,
    hasPermission,
    language,
    saveTransaction,
    recordTransactionSettlement,
    reverseOrAdjustTransaction,
    reopenSettledTransaction,
    consolidateSupplierFuelInvoice,
    deleteTransaction,
    getNextAutoNumber,
  } = useErp();

  // Granular finance permissions enforced in UI + server (configurable by Superadministrador in Perfis e Permissões)
  const canCreate = hasPermission('finance', 'create');
  const canEdit = hasPermission('finance', 'edit');
  const canDelete = hasPermission('finance', 'delete');
  const canApprove = isAdmin || hasPermission('finance', 'approve');
  const canSettle =
    isAdmin || hasPermission('finance', 'settle') || hasPermission('finance', 'authorize_payments');
  const canReverse = isAdmin || hasPermission('finance', 'reverse');
  const canEditSettled = isSuperAdmin || hasPermission('finance', 'edit_settled');
  const canReopenSettled = isSuperAdmin || hasPermission('finance', 'reopen_settled');
  const canAuthorizePayments = canApprove || canSettle;

  const today = new Date().toISOString().slice(0, 10);
  const actorName = userProfile?.displayName || user?.displayName || user?.email || 'Utilizador';
  const fmtMoney = (v: number) => formatCurrency(v, language, activeCompany.currency || 'EUR');

  const [activeTab, setActiveTab] = useState<FinanceTab>(() => {
    if (initialFilter?.type === 'expense') return 'payables';
    if (initialFilter?.status === 'overdue') return 'overdue_report';
    return 'receivables';
  });

  // Tab filters
  const [statusFilter, setStatusFilter] = useState(initialFilter?.status || 'all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [costNatureFilter, setCostNatureFilter] = useState<'all' | CostNature>('all');
  const [approvalFilter, setApprovalFilter] = useState<'all' | ApprovalStatus>('all');
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [interestAnnualPct, setInterestAnnualPct] = useState<number>(
    activeCompany.penaltiesConfig?.lateInterestAnnualPct ?? 8
  );
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [txModalTab, setTxModalTab] = useState<'details' | 'audit'>('details');
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [form, setForm] = useState({
    type: 'income' as TransactionType,
    reference: '',
    invoiceNumber: '',
    category: 'rental' as TransactionCategory,
    operationType: 'rental' as OperationType,
    description: '',
    amount: 0,
    interestAmount: 0,
    discountAmount: 0,
    date: today,
    competenceDate: today,
    serviceStartDate: '',
    serviceEndDate: '',
    dueDate: today,
    paidDate: '',
    status: 'pending' as TransactionStatus,
    paymentMethod: (activeCompany.country === 'BR' ? 'pix' : 'bank_transfer') as PaymentMethod,
    bankAccountId: '',
    vehicleId: '',
    vehiclePlate: '',
    clientId: '',
    clientName: '',
    supplierName: '',
    driverName: '',
    contractId: '',
    contractNumber: '',
    costCenterId: '',
    vatRate: activeCompany.taxRate ?? 23,
    financingPrincipal: 0,
    financingInterest: 0,
    costNature: 'variable' as CostNature,
    assetDestination: '' as '' | 'fleet_asset' | 'resale_inventory' | 'stock_inventory' | 'operating_expense',
    installmentCount: 1,
    isRecurring: false,
    recurrenceInterval: 'none' as RecurrenceInterval,
    approvalStatus: 'pending' as ApprovalStatus,
    proofUrl: '',
    proofName: '',
    kmAtTransaction: 0,
    notes: '',
  });

  // Multi-vehicle / cost-center allocations (rateio)
  const [allocations, setAllocations] = useState<TransactionCostAllocation[]>([]);

  // Gemini AI categorization suggestion (always pending user validation!)
  const [aiSuggestBusy, setAiSuggestBusy] = useState(false);
  const [aiCatSuggestion, setAiCatSuggestion] = useState<{
    suggestedCategory: TransactionCategory;
    suggestedOperationType: OperationType;
    confidence: number;
    reasoning: string;
    dataSource: string;
  } | null>(null);

  // Partial Payment / Collection modal
  const [paymentTx, setPaymentTx] = useState<Transaction | null>(null);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payDate, setPayDate] = useState<string>(today);
  const [payMethod, setPayMethod] = useState<PaymentMethod>(
    activeCompany.country === 'BR' ? 'pix' : 'bank_transfer'
  );
  const [payBankId, setPayBankId] = useState<string>('');
  const [payProofUrl, setPayProofUrl] = useState<string>('');
  const [payProofName, setPayProofName] = useState<string>('');
  const [payNotes, setPayNotes] = useState<string>('');
  const [payBusy, setPayBusy] = useState(false);

  // Auditable Reversal / Adjustment modal
  const [reverseTx, setReverseTx] = useState<Transaction | null>(null);
  const [reverseMode, setReverseMode] = useState<'reopen' | 'reversal' | 'adjustment'>('reopen');
  const [reverseReason, setReverseReason] = useState<string>('');
  const [reverseAdjAmount, setReverseAdjAmount] = useState<number>(0);
  const [reverseAdjType, setReverseAdjType] = useState<'income' | 'expense'>('expense');
  const [reverseDate, setReverseDate] = useState<string>(today);
  const [reverseBusy, setReverseBusy] = useState(false);

  // Fuel Supplier Invoice Consolidation Modal (PRIO / GALP / Via Verde)
  const [fuelModalOpen, setFuelModalOpen] = useState(false);
  const [fuelSupplier, setFuelSupplier] = useState('GALP Frota');
  const [fuelInvoiceNum, setFuelInvoiceNum] = useState('');
  const [fuelInvoiceDate, setFuelInvoiceDate] = useState(today);
  const [fuelDueDate, setFuelDueDate] = useState(today);
  const [fuelSelectedIds, setFuelSelectedIds] = useState<string[]>([]);
  const [fuelBusy, setFuelBusy] = useState(false);

  // Renegotiation modal
  const [renegTx, setRenegTx] = useState<Transaction | null>(null);
  const [renegDueDate, setRenegDueDate] = useState<string>(today);
  const [renegInterest, setRenegInterest] = useState<number>(0);
  const [renegDiscount, setRenegDiscount] = useState<number>(0);
  const [renegReason, setRenegReason] = useState<string>('');
  const [renegBusy, setRenegBusy] = useState(false);

  // Proof viewer
  const [previewProof, setPreviewProof] = useState<{ title: string; url: string } | null>(null);

  // Smart Alerts (overdue, week commitments, upcoming due, low cash risk, duplicates)
  const smartAlerts = useMemo(
    () =>
      computeSmartFinanceAlerts({
        transactions,
        bankAccounts,
        contracts,
        referenceDate: today,
        lowBalanceThreshold: activeCompany.financeAccountingRules?.lowCashAlertThreshold ?? 500,
        duplicateWindowDays: activeCompany.financeAccountingRules?.duplicateWindowDays ?? 5,
      }),
    [transactions, bankAccounts, contracts, today, activeCompany.financeAccountingRules]
  );

  // Unmatched imported PRIO/GALP/Via Verde fuel & toll movements ready for single-payable consolidation
  const pendingFuelMovements = useMemo(
    () =>
      integrationRecordsToFuelMovements(
        integrationRecords.filter(
          (r) => r.matchStatus !== 'ignored' && r.matchStatus !== 'billed' && !r.linkedTransactionId
        )
      ),
    [integrationRecords]
  );

  const allocValidation = useMemo(
    () => validateCostAllocations(Number(form.amount) || 0, allocations),
    [form.amount, allocations]
  );

  // Operational non-deposit transactions (refundable deposits never pollute revenue/billing!)
  const ledgerTransactions = useMemo(
    () => transactions.filter((t) => t.category !== 'deposit'),
    [transactions]
  );

  const receivables = useMemo(
    () =>
      ledgerTransactions
        .filter((t) => {
          if (t.type !== 'income') return false;
          if (statusFilter !== 'all') {
            if (statusFilter === 'overdue') {
              const isLate =
                t.status === 'overdue' || (t.status === 'pending' && t.dueDate < today);
              if (!isLate) return false;
            } else if (t.status !== statusFilter) {
              return false;
            }
          }
          if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
          return true;
        })
        .sort((a, b) => (b.dueDate || b.date).localeCompare(a.dueDate || a.date)),
    [ledgerTransactions, statusFilter, categoryFilter, today]
  );

  const payables = useMemo(
    () =>
      ledgerTransactions
        .filter((t) => {
          if (t.type !== 'expense') return false;
          if (statusFilter !== 'all') {
            if (statusFilter === 'overdue') {
              const isLate =
                t.status === 'overdue' || (t.status === 'pending' && t.dueDate < today);
              if (!isLate) return false;
            } else if (t.status !== statusFilter) {
              return false;
            }
          }
          if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
          if (costNatureFilter !== 'all' && (t.costNature || 'variable') !== costNatureFilter) return false;
          if (approvalFilter !== 'all' && (t.approvalStatus || 'pending') !== approvalFilter) return false;
          return true;
        })
        .sort((a, b) => (b.dueDate || b.date).localeCompare(a.dueDate || a.date)),
    [ledgerTransactions, statusFilter, categoryFilter, costNatureFilter, approvalFilter, today]
  );

  // Financial KPIs
  const summary = useMemo(() => {
    let billedPaid = 0;
    let receivablesOpen = 0;
    let receivablesOverdue = 0;
    let payablesPaid = 0;
    let payablesOpen = 0;
    let pendingApprovals = 0;

    for (const t of ledgerTransactions) {
      if (t.status === 'cancelled') continue;
      if (t.type === 'income') {
        billedPaid += getPaidSoFar(t);
        const open = getOpenBalance(t);
        receivablesOpen += open;
        if (open > 0 && (t.status === 'overdue' || t.dueDate < today)) {
          receivablesOverdue += open;
        }
      } else {
        payablesPaid += getPaidSoFar(t);
        const open = getOpenBalance(t);
        payablesOpen += open;
        if (open > 0 && (t.approvalStatus || 'pending') === 'pending') {
          pendingApprovals++;
        }
      }
    }
    return {
      billedPaid,
      receivablesOpen,
      receivablesOverdue,
      payablesPaid,
      payablesOpen,
      pendingApprovals,
      netRealized: billedPaid - payablesPaid,
    };
  }, [ledgerTransactions, today]);

  // Overdue Aging Report Data
  const overdueData = useMemo(() => {
    const items = ledgerTransactions
      .filter((t) => {
        if (t.type !== 'income' || t.status === 'paid' || t.status === 'cancelled') return false;
        return t.status === 'overdue' || t.dueDate < today;
      })
      .map((t) => {
        const open = getOpenBalance(t);
        const daysLate = Math.max(1, daysBetween(t.dueDate, today));
        const rate = interestAnnualPct / 100;
        const estimatedInterest = Math.round(open * rate * (daysLate / 365) * 100) / 100;
        return {
          tx: t,
          open,
          daysLate,
          estimatedInterest,
          totalDue: Math.round((open + estimatedInterest) * 100) / 100,
        };
      })
      .sort((a, b) => b.daysLate - a.daysLate);

    const buckets = [
      { label: '1 a 15 dias', min: 1, max: 15, count: 0, amount: 0 },
      { label: '16 a 30 dias', min: 16, max: 30, count: 0, amount: 0 },
      { label: '31 a 60 dias', min: 31, max: 60, count: 0, amount: 0 },
      { label: 'Mais de 60 dias', min: 61, max: 99999, count: 0, amount: 0 },
    ];
    for (const item of items) {
      const bucket = buckets.find((b) => item.daysLate >= b.min && item.daysLate <= b.max);
      if (bucket) {
        bucket.count++;
        bucket.amount += item.open;
      }
    }

    return {
      items,
      buckets,
      totalOpen: items.reduce((s, i) => s + i.open, 0),
      totalInterest: items.reduce((s, i) => s + i.estimatedInterest, 0),
    };
  }, [ledgerTransactions, today, interestAnnualPct]);

  // Client Statement Data
  const statementClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || clients[0] || null,
    [clients, selectedClientId]
  );

  const clientStatementData = useMemo(() => {
    if (!statementClient) {
      return { rows: [], totalBilled: 0, totalPaid: 0, totalOpen: 0, totalOverdue: 0, activeDepositsHeld: 0 };
    }
    const rows = ledgerTransactions
      .filter(
        (t) =>
          t.type === 'income' &&
          t.status !== 'cancelled' &&
          (t.clientId === statementClient.id ||
            (t.clientName && t.clientName.toLowerCase() === statementClient.name.toLowerCase()))
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    let totalBilled = 0;
    let totalPaid = 0;
    let totalOpen = 0;
    let totalOverdue = 0;
    for (const r of rows) {
      const net = getNetTotal(r);
      const paid = getPaidSoFar(r);
      const open = getOpenBalance(r);
      totalBilled += net;
      totalPaid += paid;
      totalOpen += open;
      if (open > 0 && (r.status === 'overdue' || r.dueDate < today)) {
        totalOverdue += open;
      }
    }

    const activeDepositsHeld = deposits
      .filter(
        (d) =>
          (d.clientId === statementClient.id ||
            d.clientName.toLowerCase() === statementClient.name.toLowerCase()) &&
          (d.status === 'held' || d.status === 'pre_authorized' || d.status === 'partial_refund')
      )
      .reduce((s, d) => s + d.remainingAmount, 0);

    return { rows, totalBilled, totalPaid, totalOpen, totalOverdue, activeDepositsHeld };
  }, [statementClient, ledgerTransactions, deposits, today]);

  const showToast = (msg: string) => {
    setFeedbackBanner(msg);
    setTimeout(() => setFeedbackBanner(null), 4000);
  };

  // ==================== CREATE / EDIT FORM ====================
  const openCreateModal = (type: TransactionType) => {
    setEditing(null);
    setFormError(null);
    setAiCatSuggestion(null);
    setAllocations([]);
    setForm({
      type,
      reference: getNextAutoNumber('transaction'),
      invoiceNumber: '',
      category: type === 'income' ? 'rental' : 'purchase',
      operationType: type === 'income' ? 'rental' : 'admin',
      description: '',
      amount: 0,
      interestAmount: 0,
      discountAmount: 0,
      date: today,
      competenceDate: today,
      serviceStartDate: '',
      serviceEndDate: '',
      dueDate: today,
      paidDate: '',
      status: 'pending',
      paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
      bankAccountId: bankAccounts[0]?.id || '',
      vehicleId: '',
      vehiclePlate: '',
      clientId: '',
      clientName: '',
      supplierName: '',
      driverName: '',
      contractId: '',
      contractNumber: '',
      costCenterId: '',
      vatRate: activeCompany.taxRate ?? 23,
      financingPrincipal: 0,
      financingInterest: 0,
      costNature: 'variable',
      assetDestination: '',
      installmentCount: 1,
      isRecurring: false,
      recurrenceInterval: 'none',
      approvalStatus: type === 'expense' ? 'pending' : 'approved',
      proofUrl: '',
      proofName: '',
      kmAtTransaction: 0,
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (tx: Transaction) => {
    setEditing(tx);
    setFormError(null);
    setAiCatSuggestion(null);
    setAllocations(tx.costAllocations || []);
    setForm({
      type: tx.type,
      reference: tx.reference,
      invoiceNumber: tx.invoiceNumber || '',
      category: tx.category,
      operationType: tx.operationType || (tx.type === 'income' ? 'rental' : 'admin'),
      description: tx.description,
      amount: tx.amount,
      interestAmount: tx.interestAmount || 0,
      discountAmount: tx.discountAmount || 0,
      date: tx.date,
      competenceDate: tx.competenceDate || tx.date,
      serviceStartDate: tx.serviceStartDate || '',
      serviceEndDate: tx.serviceEndDate || '',
      dueDate: tx.dueDate,
      paidDate: tx.paidDate || '',
      status: tx.status,
      paymentMethod: tx.paymentMethod,
      bankAccountId: tx.bankAccountId || '',
      vehicleId: tx.vehicleId || '',
      vehiclePlate: tx.vehiclePlate || '',
      clientId: tx.clientId || '',
      clientName: tx.clientName || '',
      supplierName: tx.supplierName || '',
      driverName: tx.driverName || '',
      contractId: tx.contractId || '',
      contractNumber: tx.contractNumber || '',
      costCenterId: tx.costCenterId || '',
      vatRate: tx.vatRate ?? (activeCompany.taxRate ?? 23),
      financingPrincipal: tx.financingPrincipal || 0,
      financingInterest: tx.financingInterest || 0,
      costNature: tx.costNature || 'variable',
      assetDestination: tx.assetDestination || '',
      installmentCount: 1,
      isRecurring: Boolean(tx.isRecurring),
      recurrenceInterval: tx.recurrenceInterval || 'none',
      approvalStatus: tx.approvalStatus || (tx.type === 'expense' ? 'pending' : 'approved'),
      proofUrl: tx.proofUrl || '',
      proofName: tx.proofName || '',
      kmAtTransaction: tx.kmAtTransaction || 0,
      notes: tx.notes || '',
    });
    setModalOpen(true);
  };

  const handleRequestAiCategory = async () => {
    if (!form.description.trim()) {
      setFormError('Indique primeiro uma descrição para pedir sugestão à IA.');
      return;
    }
    setAiSuggestBusy(true);
    setFormError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/finance/ai-suggest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mode: 'categorize',
          description: form.description,
          amount: form.amount,
          type: form.type,
          counterparty: form.type === 'income' ? form.clientName : form.supplierName,
          vehiclePlate: form.vehiclePlate,
          date: form.date,
        }),
      });
      const body = (await resp.json().catch(() => ({}))) as {
        suggestedCategory?: TransactionCategory;
        suggestedOperationType?: OperationType;
        confidence?: number;
        reasoning?: string;
        dataSource?: string;
        error?: string;
      };
      if (!resp.ok) {
        setFormError(body.error || 'IA indisponível no momento.');
        return;
      }
      setAiCatSuggestion({
        suggestedCategory: (body.suggestedCategory || 'other') as TransactionCategory,
        suggestedOperationType: (body.suggestedOperationType || 'other') as OperationType,
        confidence: body.confidence ?? 75,
        reasoning: body.reasoning || '',
        dataSource: body.dataSource || 'IA Gemini · Origem: descrição do lançamento',
      });
    } catch {
      setFormError('Não foi possível contactar o serviço de IA financeira.');
    } finally {
      setAiSuggestBusy(false);
    }
  };

  const handleProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 1000, 0.72);
      setForm((prev) => ({ ...prev, proofUrl: dataUrl, proofName: file.name.slice(0, 120) }));
    } catch {
      setFormError('Erro ao carregar imagem do comprovativo.');
    }
  };

  const handleSettlementProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 1000, 0.72);
      setPayProofUrl(dataUrl);
      setPayProofName(file.name.slice(0, 120));
    } catch {
      showToast('Erro ao carregar comprovativo de liquidação.');
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description.trim()) {
      setFormError('Indique uma descrição para o lançamento.');
      return;
    }
    if (Number(form.amount) <= 0) {
      setFormError('O valor deve ser superior a zero.');
      return;
    }
    if (!allocValidation.valid) {
      setFormError(allocValidation.error || 'A soma do rateio não corresponde ao valor lançado.');
      return;
    }
    if (
      form.type === 'expense' &&
      form.status === 'paid' &&
      form.approvalStatus !== 'approved' &&
      !canAuthorizePayments
    ) {
      setFormError('Pagamentos de Contas a Pagar requerem aprovação prévia de um administrador/financeiro.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const nextRec =
        form.isRecurring && form.recurrenceInterval !== 'none'
          ? computeNextRecurrence(form.dueDate, form.recurrenceInterval)
          : undefined;
      const approvalStatus: ApprovalStatus =
        form.type === 'expense'
          ? form.status === 'paid' && canAuthorizePayments
            ? 'approved'
            : form.approvalStatus
          : 'approved';

      const selectedCc = costCenters.find((c) => c.id === form.costCenterId);
      const grossAmt = Math.round(Number(form.amount) * 100) / 100;
      const vatPct = Math.max(0, Number(form.vatRate) || 0);
      const vatAmt =
        form.category === 'financing' || vatPct === 0
          ? 0
          : Math.round((grossAmt - grossAmt / (1 + vatPct / 100)) * 100) / 100;
      const netAmt = Math.round((grossAmt - vatAmt) * 100) / 100;

      const basePayload: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        reference: form.reference.trim(),
        invoiceNumber: form.invoiceNumber.trim() || undefined,
        type: form.type,
        category: form.category,
        operationType: form.operationType,
        description: form.description.trim(),
        amount: grossAmt,
        vatRate: form.category === 'financing' ? 0 : vatPct,
        netAmount: netAmt,
        vatAmount: vatAmt,
        financingPrincipal:
          form.category === 'financing'
            ? Math.round((Number(form.financingPrincipal) || 0) * 100) / 100
            : undefined,
        financingInterest:
          form.category === 'financing'
            ? Math.round((Number(form.financingInterest) || 0) * 100) / 100
            : undefined,
        interestAmount: Number(form.interestAmount) || 0,
        discountAmount: Number(form.discountAmount) || 0,
        paidAmount: editing?.paidAmount,
        date: form.date,
        competenceDate: form.competenceDate || form.date,
        serviceStartDate: form.serviceStartDate || undefined,
        serviceEndDate: form.serviceEndDate || undefined,
        dueDate: form.dueDate,
        paidDate: form.status === 'paid' ? form.paidDate || today : undefined,
        status: form.status,
        paymentMethod: form.paymentMethod,
        bankAccountId: form.bankAccountId || undefined,
        vehicleId: form.vehicleId || undefined,
        vehiclePlate: form.vehiclePlate || undefined,
        clientId: form.clientId || undefined,
        clientName: form.clientName.trim() || undefined,
        supplierName: form.supplierName.trim() || undefined,
        driverName: form.driverName.trim() || undefined,
        contractId: form.contractId || undefined,
        contractNumber: form.contractNumber.trim() || undefined,
        costCenterId: selectedCc?.id,
        costCenterName: selectedCc?.name,
        costNature: form.type === 'expense' ? form.costNature : undefined,
        assetDestination: form.assetDestination || undefined,
        costAllocations: allocations.length > 0 ? allocations : undefined,
        isRecurring: form.type === 'expense' ? form.isRecurring : false,
        recurrenceInterval:
          form.type === 'expense' && form.isRecurring ? form.recurrenceInterval : 'none',
        nextRecurrenceDate: nextRec,
        approvalStatus,
        approvedBy:
          approvalStatus === 'approved' ? editing?.approvedBy || actorName : editing?.approvedBy,
        approvedAt:
          approvalStatus === 'approved'
            ? editing?.approvedAt || new Date().toISOString().slice(0, 16)
            : editing?.approvedAt,
        proofUrl: form.proofUrl || undefined,
        proofName: form.proofName || undefined,
        partialPayments: editing?.partialPayments,
        renegotiations: editing?.renegotiations,
        reconciled: editing?.reconciled,
        reconciledLineId: editing?.reconciledLineId,
        kmAtTransaction: form.kmAtTransaction > 0 ? Number(form.kmAtTransaction) : undefined,
        notes: form.notes.trim() || undefined,
      };

      if (!editing && form.installmentCount > 1) {
        const parcels = buildInstallmentTransactions(basePayload, form.installmentCount, 1);
        for (const p of parcels) {
          await saveTransaction(p);
        }
        setModalOpen(false);
        showToast(`${parcels.length} parcelas geradas com sucesso.`);
      } else {
        await saveTransaction(basePayload, editing?.id);
        setModalOpen(false);
        showToast(editing ? 'Lançamento atualizado com sucesso.' : 'Lançamento financeiro registado.');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar movimento.');
    } finally {
      setSaving(false);
    }
  };

  // ==================== PARTIAL / TOTAL SETTLEMENT & RECEIPT ====================
  const openPaymentModal = (tx: Transaction) => {
    setPaymentTx(tx);
    setPayAmount(getOpenBalance(tx));
    setPayDate(today);
    setPayMethod(tx.paymentMethod);
    setPayBankId(tx.bankAccountId || bankAccounts[0]?.id || '');
    setPayProofUrl('');
    setPayProofName('');
    setPayNotes('');
  };

  const handleConfirmPayment = async (e: React.FormEvent, generateReceipt: boolean) => {
    e.preventDefault();
    if (!paymentTx) return;
    if (
      paymentTx.type === 'expense' &&
      paymentTx.approvalStatus !== 'approved' &&
      !canAuthorizePayments
    ) {
      showToast('Este pagamento aguarda aprovação antes de poder ser liquidado.');
      return;
    }

    const open = getOpenBalance(paymentTx);
    const val = Math.round((Number(payAmount) || 0) * 100) / 100;
    if (val <= 0 || val > open + 0.01) return;

    setPayBusy(true);
    try {
      const receiptNum = `REC-${new Date().getFullYear()}-${Date.now().toString().slice(-5)}`;
      const res = await recordTransactionSettlement(paymentTx.id, {
        amount: val,
        effectiveDate: payDate,
        method: payMethod,
        bankAccountId: payBankId || undefined,
        receiptNumber: receiptNum,
        proofUrl: payProofUrl || undefined,
        proofName: payProofName || undefined,
        notes: payNotes.trim() || undefined,
      });

      if (!res.ok) {
        showToast(res.error || 'Erro ao liquidar lançamento.');
        return;
      }

      if (generateReceipt && paymentTx.type === 'income') {
        const cli = clients.find((c) => c.id === paymentTx.clientId);
        const netTotal = getNetTotal(paymentTx);
        exportReceiptPDF(`recibo-${receiptNum}`, {
          companyName: activeCompany.companyName,
          companyTradeName: activeCompany.tradeName,
          companyTaxId: activeCompany.taxId,
          companyAddress: `${activeCompany.address || ''} · ${activeCompany.city || 'Braga'}`,
          receiptNumber: receiptNum,
          transactionRef: paymentTx.reference,
          invoiceNumber: paymentTx.invoiceNumber,
          contractNumber: paymentTx.contractNumber,
          clientName: paymentTx.clientName || 'Cliente',
          clientTaxId: cli?.nif || cli?.cpfCnpj,
          description: paymentTx.description,
          paymentDate: payDate,
          paymentMethodLabel: METHOD_LABELS[payMethod],
          amountPaidNow: val,
          totalDocumentAmount: netTotal,
          totalPaidToDate: res.newPaidAmount,
          remainingBalance: res.remainingBalance,
          notes: payNotes.trim() || undefined,
          formatMoney: fmtMoney,
        });
      }
      setPaymentTx(null);
      showToast(
        res.remainingBalance <= 0.01
          ? `Liquidação total registada (${receiptNum}).`
          : `Liquidação parcial de ${fmtMoney(val)} registada — Saldo em aberto: ${fmtMoney(res.remainingBalance)}.`
      );
    } catch (err) {
      showToast(formatSaveError(err, 'Erro ao guardar a liquidação na base de dados.'));
    } finally {
      setPayBusy(false);
    }
  };

  // ==================== AUDITABLE REOPEN / REVERSAL / ADJUSTMENT ====================
  const openReverseModal = (tx: Transaction) => {
    setReverseTx(tx);
    setReverseMode(canReopenSettled ? 'reopen' : 'reversal');
    setReverseReason('');
    setReverseAdjAmount(0);
    setReverseAdjType(tx.type);
    setReverseDate(today);
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTx) return;
    setReverseBusy(true);
    try {
      if (reverseMode === 'reopen') {
        const res = await reopenSettledTransaction({
          transactionId: reverseTx.id,
          reason: reverseReason,
        });
        if (!res.ok) {
          showToast(res.error || 'Erro ao voltar pagamento para pendente.');
          return;
        }
        setReverseTx(null);
        showToast(
          `Pagamento ${reverseTx.reference} voltado para ${res.newStatus === 'overdue' ? 'Em Atraso' : 'Pendente'} (saldo bancário ajustado). Já pode editar ou receber novamente.`
        );
        return;
      }

      const res = await reverseOrAdjustTransaction({
        transactionId: reverseTx.id,
        mode: reverseMode,
        reason: reverseReason,
        adjustmentAmount: reverseMode === 'adjustment' ? reverseAdjAmount : undefined,
        adjustmentType: reverseMode === 'adjustment' ? reverseAdjType : undefined,
        effectiveDate: reverseDate,
      });
      if (!res.ok) {
        showToast(res.error || 'Erro ao executar estorno/ajuste.');
        return;
      }
      setReverseTx(null);
      showToast(
        reverseMode === 'reversal'
          ? `Estorno auditável criado para ${reverseTx.reference}.`
          : `Ajuste auditável lançado sobre ${reverseTx.reference}.`
      );
    } catch (err) {
      showToast(formatSaveError(err, 'Erro ao executar operação na base de dados.'));
    } finally {
      setReverseBusy(false);
    }
  };

  // ==================== FUEL INVOICE CONSOLIDATION (PRIO/GALP/VIA VERDE) ====================
  const handleConfirmFuelConsolidation = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = pendingFuelMovements.filter((m) => fuelSelectedIds.includes(m.id));
    if (chosen.length === 0 || !fuelInvoiceNum.trim()) return;
    setFuelBusy(true);
    try {
      const res = await consolidateSupplierFuelInvoice({
        supplierName: fuelSupplier.trim() || 'Fornecedor Combustível',
        invoiceNumber: fuelInvoiceNum.trim(),
        invoiceDate: fuelInvoiceDate,
        dueDate: fuelDueDate,
        competenceDate: fuelInvoiceDate,
        vatRate: activeCompany.taxRate ?? 23,
        bankAccountId: bankAccounts[0]?.id,
        category: chosen.every((c) => c.provider === 'via_verde') ? 'tolls' : 'fuel',
        movements: chosen,
      });
      if (!res.ok) {
        showToast(res.error || 'Erro ao consolidar fatura de combustível.');
        return;
      }
      setFuelModalOpen(false);
      setFuelSelectedIds([]);
      setFuelInvoiceNum('');
      showToast(
        `Fatura ${fuelInvoiceNum} consolidada: ${res.coveredCount} movimento(s) agrupados numa única conta a pagar com rateio por matrícula.`
      );
    } catch (err) {
      showToast(formatSaveError(err, 'Erro ao consolidar fatura de combustível na base de dados.'));
    } finally {
      setFuelBusy(false);
    }
  };

  // ==================== RENEGOTIATION (INTEREST & DISCOUNTS) ====================
  const openRenegModal = (tx: Transaction) => {
    setRenegTx(tx);
    setRenegDueDate(tx.dueDate);
    setRenegInterest(0);
    setRenegDiscount(0);
    setRenegReason('');
  };

  const handleConfirmRenegotiation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renegTx || !renegReason.trim()) return;
    setRenegBusy(true);
    try {
      const addedInterest = Math.max(0, Math.round((Number(renegInterest) || 0) * 100) / 100);
      const addedDiscount = Math.max(0, Math.round((Number(renegDiscount) || 0) * 100) / 100);
      const nextInterest = Math.round(((renegTx.interestAmount || 0) + addedInterest) * 100) / 100;
      const nextDiscount = Math.round(((renegTx.discountAmount || 0) + addedDiscount) * 100) / 100;
      const prevNet = getNetTotal(renegTx);
      const nextNet = Math.max(0, Math.round((renegTx.amount + nextInterest - nextDiscount) * 100) / 100);

      const entry: TransactionRenegotiation = {
        id: `ren_${Date.now().toString(36)}`,
        date: today,
        previousDueDate: renegTx.dueDate,
        newDueDate: renegDueDate,
        previousAmount: prevNet,
        newAmount: nextNet,
        interestAdded: addedInterest,
        discountGiven: addedDiscount,
        reason: renegReason.trim().slice(0, 260),
        actor: actorName,
      };

      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = renegTx;
      await saveTransaction(
        {
          ...rest,
          dueDate: renegDueDate,
          interestAmount: nextInterest,
          discountAmount: nextDiscount,
          status: renegDueDate >= today ? 'pending' : 'overdue',
          renegotiations: [...(renegTx.renegotiations || []), entry],
        },
        id
      );
      setRenegTx(null);
      showToast(`Título ${renegTx.reference} renegociado para ${renegDueDate}.`);
    } catch (err) {
      showToast(formatSaveError(err, 'Erro ao guardar renegociação na base de dados.'));
    } finally {
      setRenegBusy(false);
    }
  };

  // ==================== PAYABLE APPROVAL & RECURRENCE ====================
  const handlePayableApproval = async (tx: Transaction, decision: 'approved' | 'rejected') => {
    if (!canAuthorizePayments) return;
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = tx;
    await saveTransaction(
      {
        ...rest,
        approvalStatus: decision,
        approvedBy: actorName,
        approvedAt: new Date().toISOString().slice(0, 16),
      },
      id
    );
    showToast(
      decision === 'approved'
        ? `Pagamento ${tx.reference} aprovado para liquidação.`
        : `Pagamento ${tx.reference} rejeitado.`
    );
  };

  const handleGenerateNextRecurrence = async (tx: Transaction) => {
    if (!tx.isRecurring || !tx.recurrenceInterval || tx.recurrenceInterval === 'none') return;
    const nextDue = tx.nextRecurrenceDate || computeNextRecurrence(tx.dueDate, tx.recurrenceInterval);
    const nextAfter = computeNextRecurrence(nextDue, tx.recurrenceInterval);
    await saveTransaction({
      reference: getNextAutoNumber('transaction'),
      type: 'expense',
      category: tx.category,
      description: `${tx.description} (Recorrência ${nextDue.slice(0, 7)})`.slice(0, 240),
      amount: tx.amount,
      date: today,
      dueDate: nextDue,
      status: 'pending',
      paymentMethod: tx.paymentMethod,
      bankAccountId: tx.bankAccountId,
      vehicleId: tx.vehicleId,
      vehiclePlate: tx.vehiclePlate,
      supplierName: tx.supplierName,
      costNature: tx.costNature || 'fixed',
      isRecurring: true,
      recurrenceInterval: tx.recurrenceInterval,
      nextRecurrenceDate: nextAfter,
      approvalStatus: 'pending',
      notes: `Gerado automaticamente a partir da recorrência de ${tx.reference}.`,
    });
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = tx;
    await saveTransaction({ ...rest, nextRecurrenceDate: nextAfter }, id);
    showToast(`Próxima despesa recorrente criada com vencimento em ${nextDue}.`);
  };

  const handlePrintExistingReceipt = (tx: Transaction) => {
    const cli = clients.find((c) => c.id === tx.clientId);
    const netTotal = getNetTotal(tx);
    const paid = getPaidSoFar(tx);
    const receiptNum = tx.receiptNumber || `REC-${tx.reference}`;
    exportReceiptPDF(`recibo-${receiptNum}`, {
      companyName: activeCompany.companyName,
      companyTradeName: activeCompany.tradeName,
      companyTaxId: activeCompany.taxId,
      companyAddress: `${activeCompany.address || ''} · ${activeCompany.city || 'Braga'}`,
      receiptNumber: receiptNum,
      transactionRef: tx.reference,
      invoiceNumber: tx.invoiceNumber,
      contractNumber: tx.contractNumber,
      clientName: tx.clientName || 'Cliente',
      clientTaxId: cli?.nif || cli?.cpfCnpj,
      description: tx.description,
      paymentDate: tx.paidDate || today,
      paymentMethodLabel: METHOD_LABELS[tx.paymentMethod],
      amountPaidNow: paid,
      totalDocumentAmount: netTotal,
      totalPaidToDate: paid,
      remainingBalance: getOpenBalance(tx),
      notes: tx.notes,
      formatMoney: fmtMoney,
    });
  };

  const receivableColumns: ColumnDef<Transaction>[] = [
    {
      key: 'reference',
      label: 'Ref. / Fatura',
      exportValue: (r) => `${r.reference}${r.invoiceNumber ? ` (${r.invoiceNumber})` : ''}`,
      sortValue: (r) => r.reference,
      render: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">{r.reference}</span>
          <p className="text-[11px] text-zinc-500">
            {ALL_CATEGORY_LABELS[r.category]} {r.invoiceNumber ? `· ${r.invoiceNumber}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'clientName',
      label: 'Cliente / Contrato',
      exportValue: (r) => r.clientName || r.description,
      sortValue: (r) => r.clientName || '',
      render: (r) => (
        <div>
          <p className="font-medium text-zinc-900 dark:text-zinc-100">{r.clientName || '—'}</p>
          <p className="max-w-[240px] truncate text-[11px] text-zinc-500">
            {r.description} {r.vehiclePlate ? `· ${r.vehiclePlate}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'dueDate',
      label: 'Vencimento',
      exportValue: (r) => r.dueDate,
      sortValue: (r) => r.dueDate,
      render: (r) => {
        const isLate = getOpenBalance(r) > 0 && r.dueDate < today;
        return (
          <div className="text-xs">
            <span className={`font-mono ${isLate ? 'font-semibold text-red-500' : 'text-zinc-700 dark:text-zinc-300'}`}>
              {r.dueDate}
            </span>
            {(r.renegotiations?.length || 0) > 0 && (
              <p className="text-[10px] text-[#C6A15B]">Renegociado ({r.renegotiations?.length}x)</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'total',
      label: 'Total Líquido',
      align: 'right',
      exportValue: (r) => getNetTotal(r),
      sortValue: (r) => getNetTotal(r),
      render: (r) => (
        <div className="text-right font-mono text-xs">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{fmtMoney(getNetTotal(r))}</span>
          {((r.interestAmount || 0) > 0 || (r.discountAmount || 0) > 0) && (
            <p className="text-[10px] text-zinc-500">
              {(r.interestAmount || 0) > 0 ? `+${fmtMoney(r.interestAmount || 0)} jur.` : ''}{' '}
              {(r.discountAmount || 0) > 0 ? `-${fmtMoney(r.discountAmount || 0)} desc.` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'paidAmount',
      label: 'Recebido / Aberto',
      align: 'right',
      exportValue: (r) => `${getPaidSoFar(r)} / ${getOpenBalance(r)}`,
      sortValue: (r) => getOpenBalance(r),
      render: (r) => {
        const paid = getPaidSoFar(r);
        const open = getOpenBalance(r);
        return (
          <div className="text-right font-mono text-xs">
            <span className="text-emerald-600 dark:text-emerald-400">{fmtMoney(paid)}</span>
            {open > 0 && <p className="text-[10px] font-semibold text-amber-500">Falta {fmtMoney(open)}</p>}
          </div>
        );
      },
    },
    {
      key: 'status',
      label: 'Estado',
      exportValue: (r) => r.status,
      sortValue: (r) => r.status,
      render: (r) => {
        const open = getOpenBalance(r);
        const paid = getPaidSoFar(r);
        const isPartial = open > 0 && paid > 0;
        const isLate = open > 0 && (r.status === 'overdue' || r.dueDate < today);
        const cls =
          r.status === 'paid'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : r.status === 'cancelled'
              ? 'bg-zinc-500/15 text-zinc-500'
              : isLate
                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                : isPartial
                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
        const label =
          r.status === 'paid'
            ? 'Recebido'
            : r.status === 'cancelled'
              ? 'Cancelado'
              : isLate
                ? 'Em Atraso'
                : isPartial
                  ? 'Parcial'
                  : 'Pendente';
        return (
          <div className="flex flex-col items-start gap-0.5">
            <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>
            {r.reconciled && <span className="text-[10px] text-emerald-500">Conciliado</span>}
          </div>
        );
      },
    },
  ];

  const payableColumns: ColumnDef<Transaction>[] = [
    {
      key: 'reference',
      label: 'Ref. / Categoria',
      exportValue: (r) => `${r.reference} — ${ALL_CATEGORY_LABELS[r.category]}`,
      sortValue: (r) => r.reference,
      render: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">{r.reference}</span>
          <p className="text-[11px] text-zinc-500">
            {ALL_CATEGORY_LABELS[r.category]} · {(r.costNature || 'variable') === 'fixed' ? 'Fixa' : 'Variável'}
          </p>
        </div>
      ),
    },
    {
      key: 'supplier',
      label: 'Fornecedor / Descrição',
      exportValue: (r) => `${r.supplierName || ''} ${r.description}`.trim(),
      sortValue: (r) => r.supplierName || r.description,
      render: (r) => (
        <div>
          <p className="font-medium text-zinc-900 dark:text-zinc-100">{r.supplierName || 'Fornecedor Diverso'}</p>
          <p className="max-w-[230px] truncate text-[11px] text-zinc-500">
            {r.description} {r.vehiclePlate ? `· ${r.vehiclePlate}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'dueDate',
      label: 'Vencimento / Recorr.',
      exportValue: (r) => r.dueDate,
      sortValue: (r) => r.dueDate,
      render: (r) => (
        <div className="text-xs">
          <span className="font-mono">{r.dueDate}</span>
          {r.isRecurring && r.recurrenceInterval && r.recurrenceInterval !== 'none' && (
            <p className="flex items-center gap-1 text-[10px] text-[#C6A15B]">
              <Repeat className="h-2.5 w-2.5" />
              {RECURRENCE_LABELS[r.recurrenceInterval]}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'amount',
      label: 'Valor',
      align: 'right',
      exportValue: (r) => getNetTotal(r),
      sortValue: (r) => getNetTotal(r),
      render: (r) => (
        <div className="text-right font-mono text-xs">
          <span className="font-semibold text-red-600 dark:text-red-400">-{fmtMoney(getNetTotal(r))}</span>
          {getOpenBalance(r) > 0 && getPaidSoFar(r) > 0 && (
            <p className="text-[10px] text-zinc-500">Falta {fmtMoney(getOpenBalance(r))}</p>
          )}
        </div>
      ),
    },
    {
      key: 'approval',
      label: 'Aprovação',
      exportValue: (r) => r.approvalStatus || 'pending',
      sortValue: (r) => r.approvalStatus || 'pending',
      render: (r) => {
        const st = r.approvalStatus || 'pending';
        const cls =
          st === 'approved'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : st === 'rejected'
              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400';
        return (
          <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${cls}`}>
            {st === 'approved' ? 'Aprovado' : st === 'rejected' ? 'Rejeitado' : 'Pendente'}
          </span>
        );
      },
    },
    {
      key: 'status',
      label: 'Pagamento',
      exportValue: (r) => r.status,
      sortValue: (r) => r.status,
      render: (r) => {
        const isLate = getOpenBalance(r) > 0 && (r.status === 'overdue' || r.dueDate < today);
        const cls =
          r.status === 'paid'
            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            : isLate
              ? 'bg-red-500/15 text-red-600 dark:text-red-400'
              : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300';
        return (
          <div className="flex items-center gap-1.5">
            <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${cls}`}>
              {r.status === 'paid' ? 'Pago' : isLate ? 'Vencido' : 'A Pagar'}
            </span>
            {r.proofUrl && (
              <button
                type="button"
                onClick={() => setPreviewProof({ title: r.proofName || r.reference, url: r.proofUrl! })}
                title="Ver comprovativo"
                className="text-[#C6A15B] hover:opacity-80"
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Financeiro Inteligente Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
        <div>
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Financeiro Inteligente · {activeCompany.tradeName}
          </h2>
          <p className="text-[11px] text-zinc-500">
            Contas a pagar e receber, liquidações parciais, rateio por viatura/centro de custo e estornos auditáveis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => openCreateModal('expense')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/20 dark:text-red-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova conta a pagar
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('income')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova conta a receber
              </button>
              <button
                type="button"
                onClick={() => {
                  setFuelSelectedIds(pendingFuelMovements.map((m) => m.id));
                  setFuelModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <Fuel className="h-3.5 w-3.5 text-[#C6A15B]" />
                Consolidar PRIO / GALP ({pendingFuelMovements.length})
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Faturação Recebida</p>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {fmtMoney(summary.billedPaid)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Cauções excluídas da faturação</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Contas a Receber</p>
            <Clock className="h-4 w-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1 font-mono text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {fmtMoney(summary.receivablesOpen)}
          </p>
          <p className="mt-1 text-[11px] text-red-500">Em atraso: {fmtMoney(summary.receivablesOverdue)}</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Despesas Pagas</p>
            <TrendingDown className="h-4 w-4 text-red-500" />
          </div>
          <p className="mt-1 font-mono text-xl font-bold text-red-600 dark:text-red-400">
            {fmtMoney(summary.payablesPaid)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Custos fixos e variáveis</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Contas a Pagar</p>
            <ShieldCheck className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1 font-mono text-xl font-bold text-zinc-900 dark:text-zinc-100">
            {fmtMoney(summary.payablesOpen)}
          </p>
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            {summary.pendingApprovals} a aguardar aprovação
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Resultado Realizado</p>
            <DollarSign className="h-4 w-4 text-[#C6A15B]" />
          </div>
          <p
            className={`mt-1 font-mono text-xl font-bold ${
              summary.netRealized >= 0 ? 'text-[#C6A15B]' : 'text-red-500'
            }`}
          >
            {fmtMoney(summary.netRealized)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">Recebimentos − Pagamentos</p>
        </div>
      </div>

      {/* Smart Highlights & Alerts Strip (Vencidos, Compromissos da Semana, Próximos Vencimentos, Risco Saldo, Duplicados) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-red-600 dark:text-red-400">
            <span>Vencidos (Receber + Pagar)</span>
            <AlertCircle className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {smartAlerts.overdueReceivables.length + smartAlerts.overduePayables.length} título(s)
          </p>
          <p className="text-[11px] text-zinc-500">
            Rec: {fmtMoney(smartAlerts.totalOverdueReceivableAmount)} · Pag:{' '}
            {fmtMoney(smartAlerts.totalOverduePayableAmount)}
          </p>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-700 dark:text-amber-400">
            <span>Compromissos da Semana (7d)</span>
            <CalendarClock className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {smartAlerts.weekCommitments.length} movimento(s)
          </p>
          <p className="text-[11px] text-zinc-500">
            A pagar 7d: {fmtMoney(smartAlerts.totalWeekPayablesAmount)} · Próx. 30d:{' '}
            {smartAlerts.upcomingDue30d.length}
          </p>
        </div>

        <div
          className={`rounded-xl border p-3 ${
            smartAlerts.shortfallAlerts.length > 0
              ? 'border-red-500/40 bg-red-500/10'
              : 'border-emerald-500/25 bg-emerald-500/5'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span
              className={
                smartAlerts.shortfallAlerts.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }
            >
              Risco de Falta de Saldo
            </span>
            <AlertTriangle className="h-3.5 w-3.5" />
          </div>
          <p className="mt-1 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {smartAlerts.shortfallAlerts.length > 0
              ? `Alerta em ${smartAlerts.shortfallAlerts.map((s) => `${s.horizonDays}d`).join(', ')}`
              : 'Tesouraria Saudável'}
          </p>
          <p className="text-[11px] text-zinc-500">
            {smartAlerts.shortfallAlerts.length > 0
              ? `Saldo mínimo projetado: ${fmtMoney(smartAlerts.shortfallAlerts[0].projectedBalance)}`
              : 'Sem rutura prevista nos próximos 90 dias'}
          </p>
        </div>

        <div
          className={`rounded-xl border p-3 ${
            smartAlerts.duplicateCandidates.length > 0
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
            <span>Possíveis Duplicados</span>
            <Layers className="h-3.5 w-3.5 text-[#C6A15B]" />
          </div>
          <p className="mt-1 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {smartAlerts.duplicateCandidates.length} alerta(s)
          </p>
          <p className="truncate text-[11px] text-zinc-500">
            {smartAlerts.duplicateCandidates[0]
              ? `${smartAlerts.duplicateCandidates[0].txA.reference} ↔ ${smartAlerts.duplicateCandidates[0].txB.reference}`
              : 'Nenhum lançamento duplicado detetado'}
          </p>
        </div>
      </div>

      {feedbackBanner && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedbackBanner}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {[
          { id: 'receivables', label: 'Contas a Receber', icon: TrendingUp },
          { id: 'payables', label: 'Contas a Pagar', icon: TrendingDown },
          { id: 'client_statement', label: 'Extrato por Cliente', icon: Users },
          { id: 'overdue_report', label: `Relatório de Atrasos (${overdueData.items.length})`, icon: AlertCircle },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id as FinanceTab);
                setCategoryFilter('all');
                setStatusFilter('all');
              }}
              className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#C6A15B] text-[#9A7732] dark:text-[#C6A15B]'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CONTAS A RECEBER */}
      {activeTab === 'receivables' && (
        <DataTable
          tableId="finance_receivables"
          title="Contas a Receber"
          data={receivables}
          columns={receivableColumns}
          searchKeys={(r) =>
            [r.reference, r.invoiceNumber, r.clientName, r.contractNumber, r.vehiclePlate, r.description]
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
                <option value="pending">Pendente</option>
                <option value="overdue">Em Atraso</option>
                <option value="paid">Recebido</option>
                <option value="cancelled">Cancelado</option>
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="all">Todas as origens</option>
                {RECEIVABLE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          }
          primaryAction={
            canCreate ? (
              <button
                type="button"
                onClick={() => openCreateModal('income')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova Conta a Receber
              </button>
            ) : undefined
          }
          rowActions={(row) => (
            <div className="flex items-center justify-end gap-1">
              {canSettle && getOpenBalance(row) > 0 && row.status !== 'cancelled' && (
                <>
                  <button
                    type="button"
                    onClick={() => openPaymentModal(row)}
                    title="Liquidar Parcial / Total e Emitir Recibo"
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400"
                  >
                    <Receipt className="h-3 w-3" />
                    Receber
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openRenegModal(row)}
                      title="Renegociar Vencimento, Juros e Descontos"
                      className="rounded-md p-1.5 text-[#C6A15B] hover:bg-[#C6A15B]/10"
                    >
                      <Handshake className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
              {getPaidSoFar(row) > 0 && (
                <button
                  type="button"
                  onClick={() => handlePrintExistingReceipt(row)}
                  title="Emitir Recibo PDF"
                  className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <FileDown className="h-3.5 w-3.5" />
                </button>
              )}
              {(canReopenSettled || canReverse) && (row.status === 'paid' || getPaidSoFar(row) > 0) && !row.isReversal && (
                <button
                  type="button"
                  onClick={() => openReverseModal(row)}
                  title={
                    canReopenSettled
                      ? 'Voltar Recebimento para Pendente / Estornar'
                      : 'Estornar ou Lançar Ajuste Auditável'
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  {canReopenSettled ? 'Voltar' : 'Estornar'}
                </button>
              )}
              {((canEdit && row.status !== 'paid' && getPaidSoFar(row) === 0) ||
                (canEditSettled && (row.status === 'paid' || getPaidSoFar(row) > 0) && !row.isReversal)) && (
                <button
                  type="button"
                  onClick={() => openEditModal(row)}
                  title={
                    row.status === 'paid' || getPaidSoFar(row) > 0
                      ? 'Editar / Alterar Recebimento já liquidado'
                      : 'Editar'
                  }
                  className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              {canDelete && row.status !== 'paid' && (
                <button
                  type="button"
                  onClick={() => deleteTransaction(row.id)}
                  title="Mover para Reciclagem"
                  className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 2: CONTAS A PAGAR */}
      {activeTab === 'payables' && (
        <DataTable
          tableId="finance_payables"
          title="Contas a Pagar"
          data={payables}
          columns={payableColumns}
          searchKeys={(r) =>
            [r.reference, r.supplierName, r.vehiclePlate, r.description].filter(Boolean).join(' ')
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
                <option value="pending">A Pagar</option>
                <option value="overdue">Vencido</option>
                <option value="paid">Pago</option>
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="all">Todas as categorias</option>
                {PAYABLE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <select
                value={costNatureFilter}
                onChange={(e) => setCostNatureFilter(e.target.value as 'all' | CostNature)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="all">Fixas & Variáveis</option>
                <option value="fixed">Despesas Fixas</option>
                <option value="variable">Despesas Variáveis</option>
              </select>
              <select
                value={approvalFilter}
                onChange={(e) => setApprovalFilter(e.target.value as 'all' | ApprovalStatus)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              >
                <option value="all">Aprovação: Todas</option>
                <option value="pending">Pendente Aprovação</option>
                <option value="approved">Aprovadas</option>
                <option value="rejected">Rejeitadas</option>
              </select>
            </div>
          }
          primaryAction={
            canCreate ? (
              <button
                type="button"
                onClick={() => openCreateModal('expense')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova Conta a Pagar
              </button>
            ) : undefined
          }
          rowActions={(row) => (
            <div className="flex items-center justify-end gap-1">
              {onNavigateModule && (row.supplierInvoiceId || (row.sourceDocType === 'supplier_invoice' && row.sourceDocId)) && (
                <button
                  type="button"
                  onClick={() => onNavigateModule('purchasing', undefined, row.supplierInvoiceId || row.sourceDocId)}
                  title="Abrir fatura de compra de origem"
                  className="rounded-md p-1.5 text-[#C6A15B] hover:bg-[#C6A15B]/15 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
              {canApprove && (row.approvalStatus || 'pending') === 'pending' && (
                <>
                  <button
                    type="button"
                    onClick={() => handlePayableApproval(row, 'approved')}
                    title="Aprovar Pagamento"
                    className="rounded-md p-1.5 text-emerald-500 hover:bg-emerald-500/10"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePayableApproval(row, 'rejected')}
                    title="Rejeitar Pagamento"
                    className="rounded-md p-1.5 text-red-500 hover:bg-red-500/10"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              {canSettle &&
                getOpenBalance(row) > 0 &&
                (row.approvalStatus === 'approved' || canApprove) && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal(row)}
                    title="Liquidar Parcial ou Total"
                    className="inline-flex items-center gap-1 rounded-md border border-[#C6A15B]/40 bg-[#C6A15B]/10 px-2 py-1 text-[11px] font-semibold text-[#9A7732] hover:bg-[#C6A15B]/20 dark:text-[#C6A15B]"
                  >
                    Pagar
                  </button>
                )}
              {canCreate && row.isRecurring && row.recurrenceInterval && row.recurrenceInterval !== 'none' && (
                <button
                  type="button"
                  onClick={() => handleGenerateNextRecurrence(row)}
                  title="Gerar Próxima Recorrência"
                  className="rounded-md p-1.5 text-[#C6A15B] hover:bg-[#C6A15B]/10"
                >
                  <Repeat className="h-3.5 w-3.5" />
                </button>
              )}
              {(canReopenSettled || canReverse) && (row.status === 'paid' || getPaidSoFar(row) > 0) && !row.isReversal && (
                <button
                  type="button"
                  onClick={() => openReverseModal(row)}
                  title={
                    canReopenSettled
                      ? 'Voltar Pagamento para Pendente / Estornar'
                      : 'Estornar ou Lançar Ajuste Auditável'
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  {canReopenSettled ? 'Voltar' : 'Estornar'}
                </button>
              )}
              {((canEdit && row.status !== 'paid' && getPaidSoFar(row) === 0) ||
                (canEditSettled && (row.status === 'paid' || getPaidSoFar(row) > 0) && !row.isReversal)) && (
                <button
                  type="button"
                  onClick={() => openEditModal(row)}
                  title={
                    row.status === 'paid' || getPaidSoFar(row) > 0
                      ? 'Editar / Alterar Pagamento já liquidado'
                      : 'Editar'
                  }
                  className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              {canDelete && row.status !== 'paid' && (
                <button
                  type="button"
                  onClick={() => deleteTransaction(row.id)}
                  title="Mover para Reciclagem"
                  className="rounded-md p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 3: EXTRATO POR CLIENTE */}
      {activeTab === 'client_statement' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">Selecionar Cliente:</label>
              <select
                value={statementClient?.id || ''}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="min-w-[260px] rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                {clients.length === 0 ? (
                  <option value="">Sem clientes registados</option>
                ) : (
                  clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.nif ? `· NIF ${c.nif}` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
            {statementClient && (
              <button
                type="button"
                onClick={() =>
                  exportClientStatementPDF(`extrato-${statementClient.name.toLowerCase().replace(/\s+/g, '-')}`, {
                    companyName: activeCompany.companyName,
                    companyTradeName: activeCompany.tradeName,
                    companyTaxId: activeCompany.taxId,
                    companyAddress: `${activeCompany.address || ''} · ${activeCompany.city || 'Braga'}`,
                    clientName: statementClient.name,
                    clientTaxId: statementClient.nif || statementClient.cpfCnpj,
                    clientEmail: statementClient.email,
                    clientPhone: statementClient.phone,
                    totalBilled: clientStatementData.totalBilled,
                    totalPaid: clientStatementData.totalPaid,
                    totalOpen: clientStatementData.totalOpen,
                    totalOverdue: clientStatementData.totalOverdue,
                    activeDepositsHeld: clientStatementData.activeDepositsHeld,
                    rows: clientStatementData.rows.map((r) => ({
                      date: r.date,
                      dueDate: r.dueDate,
                      reference: r.reference,
                      description: r.description,
                      total: getNetTotal(r),
                      paid: getPaidSoFar(r),
                      open: getOpenBalance(r),
                      status:
                        r.status === 'paid'
                          ? 'Pago'
                          : r.dueDate < today
                            ? 'Em Atraso'
                            : 'Pendente',
                    })),
                    formatMoney: fmtMoney,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                <FileDown className="h-3.5 w-3.5" />
                Exportar Extrato PDF
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-[10px] font-semibold uppercase text-zinc-500">Total Faturado</p>
              <p className="mt-1 font-mono text-lg font-bold">{fmtMoney(clientStatementData.totalBilled)}</p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-[10px] font-semibold uppercase text-zinc-500">Total Pago</p>
              <p className="mt-1 font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {fmtMoney(clientStatementData.totalPaid)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-[10px] font-semibold uppercase text-zinc-500">Saldo em Aberto</p>
              <p className="mt-1 font-mono text-lg font-bold text-amber-600 dark:text-amber-400">
                {fmtMoney(clientStatementData.totalOpen)}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-[10px] font-semibold uppercase text-zinc-500">Em Atraso</p>
              <p className="mt-1 font-mono text-lg font-bold text-red-600 dark:text-red-400">
                {fmtMoney(clientStatementData.totalOverdue)}
              </p>
            </div>
            <div className="rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/10 p-3.5">
              <p className="text-[10px] font-semibold uppercase text-[#9A7732] dark:text-[#C6A15B]">
                Cauções Retidas (Separado)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-[#9A7732] dark:text-[#C6A15B]">
                {fmtMoney(clientStatementData.activeDepositsHeld)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-3">Data</th>
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3">Referência</th>
                  <th className="px-4 py-3">Descrição</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Pago</th>
                  <th className="px-4 py-3 text-right">Em Aberto</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {clientStatementData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                      Sem movimentos financeiros registados para este cliente.
                    </td>
                  </tr>
                ) : (
                  clientStatementData.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                      <td className="px-4 py-2.5 font-mono">{r.date}</td>
                      <td className="px-4 py-2.5 font-mono">{r.dueDate}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold">{r.reference}</td>
                      <td className="px-4 py-2.5">{r.description}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{fmtMoney(getNetTotal(r))}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-600 dark:text-emerald-400">
                        {fmtMoney(getPaidSoFar(r))}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-600 dark:text-amber-400">
                        {fmtMoney(getOpenBalance(r))}
                      </td>
                      <td className="px-4 py-2.5">
                        {r.status === 'paid' ? 'Pago' : r.dueDate < today ? 'Em Atraso' : 'Pendente'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: RELATÓRIO DE ATRASOS */}
      {activeTab === 'overdue_report' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Taxa anual de juros de mora (%):
              </span>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={interestAnnualPct}
                onChange={(e) => setInterestAnnualPct(Number(e.target.value) || 0)}
                className="w-20 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-center font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
              <span className="text-xs text-zinc-500">
                Total em atraso: <strong className="font-mono text-red-500">{fmtMoney(overdueData.totalOpen)}</strong>{' '}
                · Juros estimados:{' '}
                <strong className="font-mono text-amber-500">{fmtMoney(overdueData.totalInterest)}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                exportOverdueReportPDF(`relatorio-atrasos-${today}`, {
                  companyName: activeCompany.companyName,
                  companyTradeName: activeCompany.tradeName,
                  companyTaxId: activeCompany.taxId,
                  totalOverdueAmount: overdueData.totalOpen,
                  totalEstimatedInterest: overdueData.totalInterest,
                  buckets: overdueData.buckets.map((b) => ({
                    label: b.label,
                    count: b.count,
                    amount: b.amount,
                  })),
                  rows: overdueData.items.map((item) => ({
                    clientName: item.tx.clientName || 'Cliente',
                    reference: item.tx.reference,
                    dueDate: item.tx.dueDate,
                    daysLate: item.daysLate,
                    openAmount: item.open,
                    estimatedInterest: item.estimatedInterest,
                    totalDue: item.totalDue,
                  })),
                  formatMoney: fmtMoney,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Exportar Relatório PDF
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {overdueData.buckets.map((b) => (
              <div
                key={b.label}
                className="rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950"
              >
                <p className="text-[11px] font-semibold uppercase text-zinc-500">{b.label}</p>
                <p className="mt-1 font-mono text-lg font-bold text-red-600 dark:text-red-400">
                  {fmtMoney(b.amount)}
                </p>
                <p className="text-[11px] text-zinc-500">{b.count} título(s)</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Referência</th>
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3 text-right">Atraso</th>
                  <th className="px-4 py-3 text-right">Em Aberto</th>
                  <th className="px-4 py-3 text-right">Juros Est.</th>
                  <th className="px-4 py-3 text-right">Total Dívida</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {overdueData.items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                      Sem títulos em atraso neste momento.
                    </td>
                  </tr>
                ) : (
                  overdueData.items.map((item) => (
                    <tr key={item.tx.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                      <td className="px-4 py-2.5 font-medium">{item.tx.clientName || '—'}</td>
                      <td className="px-4 py-2.5 font-mono">{item.tx.reference}</td>
                      <td className="px-4 py-2.5 font-mono text-red-500">{item.tx.dueDate}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-red-500">
                        {item.daysLate}d
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">{fmtMoney(item.open)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-amber-600 dark:text-amber-400">
                        {fmtMoney(item.estimatedInterest)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold">{fmtMoney(item.totalDue)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openPaymentModal(item.tx)}
                                className="rounded bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
                              >
                                Cobrar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenegTx(item.tx);
                                  setRenegDueDate(today);
                                  setRenegInterest(item.estimatedInterest);
                                  setRenegDiscount(0);
                                  setRenegReason(`Renegociação de atraso (${item.daysLate} dias)`);
                                }}
                                className="rounded bg-[#C6A15B]/15 px-2 py-1 text-[11px] font-semibold text-[#9A7732] hover:bg-[#C6A15B]/25 dark:text-[#C6A15B]"
                              >
                                Renegociar
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE / EDIT TRANSACTION MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setTxModalTab('details');
        }}
        title={
          editing
            ? `Lançamento Financeiro · ${editing.reference}`
            : form.type === 'income'
              ? 'Nova Conta a Receber'
              : 'Nova Conta a Pagar'
        }
        size="xl"
      >
        {editing && (
          <div className="mb-4 flex items-center gap-1.5 border-b border-zinc-200 pb-2 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setTxModalTab('details')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                txModalTab === 'details'
                  ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              Dados do Lançamento
            </button>
            <button
              type="button"
              onClick={() => setTxModalTab('audit')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                txModalTab === 'audit'
                  ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Histórico de alterações
            </button>
          </div>
        )}
        {editing && txModalTab === 'audit' ? (
          <RecordAuditHistoryTab
            module="finance"
            recordId={editing.id}
            recordLabel={`${editing.reference} — ${editing.description}`}
            vehiclePlate={editing.vehiclePlate}
            legacyMeta={{
              updatedByName: editing.updatedByName,
              updatedBy: editing.updatedBy,
              updatedAt: editing.updatedAt,
              createdAt: editing.createdAt,
            }}
          />
        ) : (
        <form onSubmit={handleSaveForm} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              {formError}
            </div>
          )}

          {editing && (editing.status === 'paid' || getPaidSoFar(editing) > 0) && (
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <Shield className="h-4 w-4 shrink-0 mt-0.5 text-[#C6A15B]" />
              <span>
                <strong>Edição de lançamento já {editing.type === 'income' ? 'recebido' : 'pago'}:</strong> pode alterar valor, descrição, datas, conta bancária ou voltar o estado para <strong>Pendente / Em Atraso</strong>. O saldo bancário é ajustado automaticamente e a alteração fica registada na auditoria.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Referência</label>
              <input
                type="text"
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">N.º Fatura / Doc.</label>
              <input
                type="text"
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                placeholder="Ex.: FT 2026/001"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as TransactionCategory })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                {(form.type === 'income' ? RECEIVABLE_CATEGORIES : PAYABLE_CATEGORIES).map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Estado</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as TransactionStatus })}
                disabled={Boolean(editing?.status === 'paid' && !canReopenSettled)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900 disabled:opacity-60"
              >
                <option value="pending">Pendente (Voltar p/ aberto)</option>
                <option value="paid">{form.type === 'income' ? 'Recebido' : 'Pago'}</option>
                <option value="overdue">Em Atraso</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </div>
          </div>

          {form.status === 'paid' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Data de {form.type === 'income' ? 'Recebimento' : 'Pagamento'}
                </label>
                <input
                  type="date"
                  value={form.paidDate || today}
                  onChange={(e) => setForm({ ...form, paidDate: e.target.value })}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Descrição *</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder={
                form.type === 'income'
                  ? 'Ex.: Fatura mensal aluguer viatura / prestação / serviço'
                  : 'Ex.: Revisão 60.000 km / Seguro anual / Combustível frota'
              }
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Valor Base ({activeCompany.currency}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.amount || ''}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Juros (+)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.interestAmount || ''}
                onChange={(e) => setForm({ ...form, interestAmount: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Desconto (-)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.discountAmount || ''}
                onChange={(e) => setForm({ ...form, discountAmount: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Método Pagamento</label>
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Emissão</label>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value, competenceDate: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Competência (DRE)</label>
              <input
                type="date"
                value={form.competenceDate}
                onChange={(e) => setForm({ ...form, competenceDate: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Vencimento</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Conta Bancária / Caixa</label>
              <select
                value={form.bankAccountId}
                onChange={(e) => setForm({ ...form, bankAccountId: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Selecionar conta</option>
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.bankName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Accounting / DRE classification row */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Centro de Custo (SNC / DRE)</label>
              <select
                value={form.costCenterId}
                onChange={(e) => setForm({ ...form, costCenterId: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="">Opcional (Geral)</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Taxa de IVA Incluída (%)</label>
              <select
                value={form.vatRate}
                onChange={(e) => setForm({ ...form, vatRate: Number(e.target.value) })}
                disabled={form.category === 'financing'}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900 disabled:opacity-50"
              >
                <option value={23}>23% (Normal PT)</option>
                <option value={13}>13% (Intermédia)</option>
                <option value={6}>6% (Reduzida)</option>
                <option value={0}>0% (Isento / Sem IVA)</option>
              </select>
            </div>
          </div>

          {/* Financing Capital vs Interest Split (Strict DRE Compliance) */}
          {form.category === 'financing' && form.type === 'expense' && (
            <div className="rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/5 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-zinc-900 dark:text-[#D4AF37]">
                Separação Obrigatória de Financiamento (Capital vs. Juros na DRE)
              </p>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Apenas os Juros entram nos encargos financeiros da DRE; a Amortização de Capital abate a dívida (conta 251) e afeta apenas o Fluxo de Caixa.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-1">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Amortização de Capital ({activeCompany.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.financingPrincipal || ''}
                    onChange={(e) => {
                      const principal = Number(e.target.value) || 0;
                      const interest = Math.max(0, Math.round((Number(form.amount) - principal) * 100) / 100);
                      setForm({ ...form, financingPrincipal: principal, financingInterest: interest });
                    }}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Juros e Encargos Financeiros ({activeCompany.currency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.financingInterest || ''}
                    onChange={(e) => {
                      const interest = Number(e.target.value) || 0;
                      const principal = Math.max(0, Math.round((Number(form.amount) - interest) * 100) / 100);
                      setForm({ ...form, financingInterest: interest, financingPrincipal: principal });
                    }}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>
            </div>
          )}

          {form.type === 'income' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Cliente</label>
                <select
                  value={form.clientId}
                  onChange={(e) => {
                    const cli = clients.find((c) => c.id === e.target.value);
                    setForm({ ...form, clientId: e.target.value, clientName: cli?.name || '' });
                  }}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="">Selecionar cliente</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Contrato</label>
                <select
                  value={form.contractId}
                  onChange={(e) => {
                    const ct = contracts.find((c) => c.id === e.target.value);
                    setForm({
                      ...form,
                      contractId: e.target.value,
                      contractNumber: ct?.contractNumber || '',
                      clientId: ct?.clientId || form.clientId,
                      clientName: ct?.clientName || form.clientName,
                      vehicleId: ct?.vehicleId || form.vehicleId,
                      vehiclePlate: ct?.vehiclePlate || form.vehiclePlate,
                    });
                  }}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="">Opcional</option>
                  {contracts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.contractNumber} — {ct.clientName}
                    </option>
                  ))}
                </select>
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
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Fornecedor</label>
                  <input
                    type="text"
                    value={form.supplierName}
                    onChange={(e) => setForm({ ...form, supplierName: e.target.value })}
                    placeholder="Ex.: Galp Frota, Fidelidade, Auto Braga"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Viatura (Opcional)</label>
                  <select
                    value={form.vehicleId}
                    onChange={(e) => {
                      const v = vehicles.find((vh) => vh.id === e.target.value);
                      setForm({ ...form, vehicleId: e.target.value, vehiclePlate: v?.plate || '' });
                    }}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="">Despesa geral da empresa</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} — {v.brand} {v.model}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Natureza da Despesa</label>
                  <select
                    value={form.costNature}
                    onChange={(e) => setForm({ ...form, costNature: e.target.value as CostNature })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="variable">Despesa Variável</option>
                    <option value="fixed">Despesa Fixa</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={form.isRecurring}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        isRecurring: e.target.checked,
                        recurrenceInterval: e.target.checked ? 'monthly' : 'none',
                      })
                    }
                    className="rounded border-zinc-300"
                  />
                  Pagamento Recorrente
                </label>
                {form.isRecurring && (
                  <select
                    value={form.recurrenceInterval}
                    onChange={(e) => setForm({ ...form, recurrenceInterval: e.target.value as RecurrenceInterval })}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensal</option>
                    <option value="quarterly">Trimestral</option>
                    <option value="annual">Anual</option>
                  </select>
                )}
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-3 py-1.5 text-xs text-zinc-600 hover:border-[#C6A15B] dark:border-zinc-700 dark:text-zinc-300">
                  <Upload className="h-3.5 w-3.5 text-[#C6A15B]" />
                  {form.proofName || 'Anexar Comprovativo / Fatura'}
                  <input type="file" accept="image/*" onChange={handleProofUpload} className="hidden" />
                </label>
              </div>
            </div>
          )}

          {/* SMART FINANCE: AI CATEGORY SUGGESTION, PRORATION, INSTALLMENTS, ASSET DESTINATION & RATEIO */}
          <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Opções Inteligentes (IA, Competência Multi-Mês, Parcelas e Rateio)
              </span>
              <button
                type="button"
                disabled={aiSuggestBusy}
                onClick={handleRequestAiCategory}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#C6A15B]/50 bg-[#C6A15B]/10 px-2.5 py-1 text-[11px] font-semibold text-[#9A7732] hover:bg-[#C6A15B]/20 dark:text-[#C6A15B]"
              >
                <Sparkles className="h-3 w-3" />
                {aiSuggestBusy ? 'A consultar IA...' : 'Sugerir Categoria por IA'}
              </button>
            </div>

            {aiCatSuggestion && (
              <div className="rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 p-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                      Sugestão IA (Pendente Validação):{' '}
                      <span className="text-[#9A7732] dark:text-[#C6A15B]">
                        {ALL_CATEGORY_LABELS[aiCatSuggestion.suggestedCategory] || aiCatSuggestion.suggestedCategory}
                      </span>{' '}
                      · Confiança {aiCatSuggestion.confidence}%
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                      {aiCatSuggestion.reasoning}
                    </p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">{aiCatSuggestion.dataSource}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({
                          ...prev,
                          category: aiCatSuggestion.suggestedCategory,
                          operationType: aiCatSuggestion.suggestedOperationType,
                        }));
                        setAiCatSuggestion(null);
                      }}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      Aceitar
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiCatSuggestion(null)}
                      className="rounded border border-zinc-300 px-2.5 py-1 text-[11px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      Rejeitar
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Início Serviço (Rateio DRE)
                </label>
                <input
                  type="date"
                  value={form.serviceStartDate}
                  onChange={(e) => setForm({ ...form, serviceStartDate: e.target.value })}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                  Fim Serviço (Rateio DRE)
                </label>
                <input
                  type="date"
                  value={form.serviceEndDate}
                  onChange={(e) => setForm({ ...form, serviceEndDate: e.target.value })}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                />
              </div>
              {!editing && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    N.º de Parcelas
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="36"
                    value={form.installmentCount}
                    onChange={(e) => setForm({ ...form, installmentCount: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              )}
              {form.type === 'expense' && form.category === 'purchase' && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Destino da Viatura
                  </label>
                  <select
                    value={form.assetDestination}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        assetDestination: e.target.value as '' | 'fleet_asset' | 'resale_inventory',
                      })
                    }
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="">Padrão</option>
                    <option value="fleet_asset">Ativo Fixo (Frota Aluguer)</option>
                    <option value="resale_inventory">Stock para Venda (Revenda)</option>
                  </select>
                </div>
              )}
            </div>

            {/* Cost Allocations (Rateio por Viaturas / Centros de Custo) */}
            {form.type === 'expense' && (
              <div className="space-y-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                    Rateio por Viaturas / Centros de Custo ({allocations.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAllocations((prev) => [
                        ...prev,
                        {
                          id: `al_${Date.now().toString(36)}_${prev.length}`,
                          vehiclePlate: vehicles[0]?.plate || '',
                          costCenterId: costCenters[0]?.id || '',
                          costCenterName: costCenters[0]?.name || '',
                          amount: Math.max(
                            0,
                            Math.round((Number(form.amount) - prev.reduce((s, a) => s + a.amount, 0)) * 100) / 100
                          ),
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[11px] font-medium hover:border-[#C6A15B] dark:border-zinc-700"
                  >
                    <Plus className="h-3 w-3" />
                    Adicionar linha de rateio
                  </button>
                </div>
                {allocations.map((alloc, idx) => (
                  <div key={alloc.id} className="grid grid-cols-12 items-center gap-2">
                    <select
                      value={alloc.vehiclePlate || ''}
                      onChange={(e) => {
                        const plate = e.target.value;
                        const v = vehicles.find((veh) => veh.plate === plate);
                        setAllocations((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, vehiclePlate: plate, vehicleId: v?.id } : a))
                        );
                      }}
                      className="col-span-4 rounded border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="">Sem matrícula</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.plate}>
                          {v.plate} ({v.brand})
                        </option>
                      ))}
                    </select>
                    <select
                      value={alloc.costCenterId || ''}
                      onChange={(e) => {
                        const cc = costCenters.find((c) => c.id === e.target.value);
                        setAllocations((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, costCenterId: cc?.id, costCenterName: cc?.name } : a
                          )
                        );
                      }}
                      className="col-span-4 rounded border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="">Centro de custo</option>
                      {costCenters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={alloc.amount}
                      onChange={(e) =>
                        setAllocations((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, amount: Number(e.target.value) || 0 } : a))
                        )
                      }
                      className="col-span-3 rounded border border-zinc-200 bg-white px-2 py-1 text-right font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <button
                      type="button"
                      onClick={() => setAllocations((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-center text-red-500 hover:text-red-600"
                    >
                      ×
                    </button>
                  </div>
                ))}
                {allocations.length > 0 && (
                  <p
                    className={`text-[11px] font-medium ${
                      allocValidation.valid
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {allocValidation.valid
                      ? `Rateio validado: ${fmtMoney(allocValidation.allocatedSum)} = 100% do valor lançado.`
                      : allocValidation.error}
                  </p>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Observações</label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !allocValidation.valid}
              className="rounded-lg bg-[#C6A15B] px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b] disabled:opacity-50"
            >
              {saving ? 'A guardar...' : editing ? 'Guardar Alterações' : 'Guardar Lançamento'}
            </button>
          </div>
        </form>
        )}
      </Modal>

      {/* PARTIAL / FULL PAYMENT MODAL */}
      <Modal
        open={Boolean(paymentTx)}
        onClose={() => setPaymentTx(null)}
        title={paymentTx ? `Registar Pagamento · ${paymentTx.reference}` : 'Registar Pagamento'}
        size="md"
      >
        {paymentTx && (
          <form onSubmit={(e) => handleConfirmPayment(e, false)} className="space-y-4">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                {paymentTx.clientName || paymentTx.supplierName || paymentTx.description}
              </p>
              <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-500">
                <span>Total: {fmtMoney(getNetTotal(paymentTx))}</span>
                <span>Pago: {fmtMoney(getPaidSoFar(paymentTx))}</span>
                <span className="font-semibold text-[#C6A15B]">Em Aberto: {fmtMoney(getOpenBalance(paymentTx))}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Montante a Liquidar (Parcial ou Total)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={getOpenBalance(paymentTx)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Método</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {Object.entries(METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Conta Bancária / Caixa</label>
                <select
                  value={payBankId}
                  onChange={(e) => setPayBankId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <option value="">Sem conta</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Notas do Recibo</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Ex.: Transferência bancária ref. 12345"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Comprovativo</label>
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-xs text-zinc-600 hover:border-[#C6A15B] dark:border-zinc-700 dark:text-zinc-300">
                  <Upload className="h-3.5 w-3.5 text-[#C6A15B]" />
                  <span className="truncate">{payProofName || 'Anexar comprovativo'}</span>
                  <input type="file" accept="image/*" onChange={handleSettlementProofUpload} className="hidden" />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setPaymentTx(null)}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={payBusy}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950"
              >
                Registar Liquidação
              </button>
              {paymentTx.type === 'income' && (
                <button
                  type="button"
                  disabled={payBusy}
                  onClick={(e) => handleConfirmPayment(e, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Liquidar e Emitir Recibo PDF
                </button>
              )}
            </div>
          </form>
        )}
      </Modal>

      {/* AUDITABLE REOPEN / REVERSAL / ADJUSTMENT MODAL */}
      <Modal
        open={Boolean(reverseTx)}
        onClose={() => setReverseTx(null)}
        title={
          reverseTx
            ? `Voltar Pagamento / Estorno Auditável · ${reverseTx.reference}`
            : 'Voltar Pagamento / Estorno Auditável'
        }
        size="md"
      >
        {reverseTx && (
          <form onSubmit={handleConfirmReverse} className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              {reverseMode === 'reopen'
                ? 'Volta este lançamento já liquidado para Pendente / Em Atraso, devolve o saldo à conta bancária e permite editar, alterar e receber/pagar novamente (com registo completo na auditoria).'
                : 'Regista um contra-lançamento ou ajuste contabilístico com data, utilizador e motivo auditável, mantendo o histórico original.'}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className={reverseMode === 'reopen' ? 'col-span-2' : ''}>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Operação</label>
                <select
                  value={reverseMode}
                  onChange={(e) => setReverseMode(e.target.value as 'reopen' | 'reversal' | 'adjustment')}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {canReopenSettled && (
                    <option value="reopen">
                      Voltar Pagamento para Pendente / Em Atraso ({fmtMoney(getPaidSoFar(reverseTx) || reverseTx.amount)})
                    </option>
                  )}
                  {canReverse && (
                    <>
                      <option value="reversal">Estorno Total — Contra-lançamento ({fmtMoney(getPaidSoFar(reverseTx) || reverseTx.amount)})</option>
                      <option value="adjustment">Lançamento de Ajuste</option>
                    </>
                  )}
                </select>
              </div>
              {reverseMode !== 'reopen' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Efetiva</label>
                  <input
                    type="date"
                    value={reverseDate}
                    onChange={(e) => setReverseDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    required
                  />
                </div>
              )}
            </div>
            {reverseMode === 'adjustment' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Tipo de Ajuste</label>
                  <select
                    value={reverseAdjType}
                    onChange={(e) => setReverseAdjType(e.target.value as 'income' | 'expense')}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <option value="income">Crédito / Receita</option>
                    <option value="expense">Débito / Despesa</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Valor do Ajuste</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={reverseAdjAmount}
                    onChange={(e) => setReverseAdjAmount(Number(e.target.value))}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    required
                  />
                </div>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Motivo Auditável *
              </label>
              <textarea
                rows={2}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Ex.: Recebimento marcado por engano / corrigir valor ou conta bancária..."
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setReverseTx(null)}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={reverseBusy}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                {reverseBusy
                  ? 'A gravar...'
                  : reverseMode === 'reopen'
                    ? 'Voltar Pagamento para Aberto'
                    : 'Confirmar Operação Auditável'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* FUEL SUPPLIER INVOICE CONSOLIDATION MODAL (PRIO / GALP / VIA VERDE) */}
      <Modal
        open={fuelModalOpen}
        onClose={() => setFuelModalOpen(false)}
        title="Consolidar Fatura PRIO / GALP / Via Verde (1 Obrigação + Rateio por Matrícula)"
        size="lg"
      >
        <form onSubmit={handleConfirmFuelConsolidation} className="space-y-4">
          <div className="rounded-lg border border-[#C6A15B]/30 bg-[#C6A15B]/10 p-3 text-xs text-zinc-700 dark:text-zinc-300">
            Os abastecimentos/portagens importados ficam detalhados por matrícula no rateio contabilístico (DRE), mas geram <strong>uma única conta a pagar</strong> para a fatura do fornecedor — evitando duplicação de custos ou obrigações.
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Fornecedor *</label>
              <input
                type="text"
                value={fuelSupplier}
                onChange={(e) => setFuelSupplier(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">N.º Fatura *</label>
              <input
                type="text"
                value={fuelInvoiceNum}
                onChange={(e) => setFuelInvoiceNum(e.target.value)}
                placeholder="Ex.: FT-GALP-2026-001"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data Emissão</label>
              <input
                type="date"
                value={fuelInvoiceDate}
                onChange={(e) => setFuelInvoiceDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Vencimento</label>
              <input
                type="date"
                value={fuelDueDate}
                onChange={(e) => setFuelDueDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            {pendingFuelMovements.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500">
                Não existem movimentos PRIO, GALP ou Via Verde pendentes de consolidação nas Integrações.
              </p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 text-zinc-500 dark:bg-zinc-900">
                  <tr>
                    <th className="p-2 text-left">Sel.</th>
                    <th className="p-2 text-left">Data</th>
                    <th className="p-2 text-left">Origem</th>
                    <th className="p-2 text-left">Matrícula</th>
                    <th className="p-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {pendingFuelMovements.map((m) => {
                    const checked = fuelSelectedIds.includes(m.id);
                    return (
                      <tr key={m.id}>
                        <td className="p-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setFuelSelectedIds((prev) =>
                                e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                              )
                            }
                          />
                        </td>
                        <td className="p-2 font-mono">{m.date}</td>
                        <td className="p-2 uppercase">{m.provider}</td>
                        <td className="p-2 font-mono font-semibold">{m.vehiclePlate}</td>
                        <td className="p-2 text-right font-mono">{fmtMoney(m.amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <span className="font-mono text-xs font-semibold">
              Total selecionado ({fuelSelectedIds.length}):{' '}
              {fmtMoney(
                pendingFuelMovements
                  .filter((m) => fuelSelectedIds.includes(m.id))
                  .reduce((s, m) => s + m.amount, 0)
              )}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFuelModalOpen(false)}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={fuelBusy || fuelSelectedIds.length === 0}
                className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b] disabled:opacity-50"
              >
                {fuelBusy ? 'A consolidar...' : 'Gerar 1 Conta a Pagar Consolidada'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* RENEGOTIATION MODAL */}
      <Modal
        open={Boolean(renegTx)}
        onClose={() => setRenegTx(null)}
        title={renegTx ? `Renegociar Título · ${renegTx.reference}` : 'Renegociar Título'}
        size="md"
      >
        {renegTx && (
          <form onSubmit={handleConfirmRenegotiation} className="space-y-4">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              <p className="font-semibold">{renegTx.clientName || renegTx.description}</p>
              <p className="text-[11px] text-zinc-500">
                Vencimento atual: <span className="font-mono">{renegTx.dueDate}</span> · Valor atual:{' '}
                <span className="font-mono font-semibold">{fmtMoney(getNetTotal(renegTx))}</span>
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Novo Vencimento</label>
                <input
                  type="date"
                  value={renegDueDate}
                  onChange={(e) => setRenegDueDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Juros (+)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={renegInterest}
                  onChange={(e) => setRenegInterest(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Desconto (-)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={renegDiscount}
                  onChange={(e) => setRenegDiscount(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Motivo / Acordo de Renegociação *
              </label>
              <textarea
                rows={2}
                value={renegReason}
                onChange={(e) => setRenegReason(e.target.value)}
                placeholder="Descreva o acordo celebrado com o cliente..."
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setRenegTx(null)}
                className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={renegBusy}
                className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                Confirmar Renegociação
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* PROOF PREVIEW MODAL */}
      <Modal
        open={Boolean(previewProof)}
        onClose={() => setPreviewProof(null)}
        title={previewProof ? `Comprovativo · ${previewProof.title}` : 'Comprovativo'}
        size="lg"
      >
        {previewProof && (
          <div className="flex justify-center">
            <img
              src={previewProof.url}
              alt={previewProof.title}
              className="max-h-[70vh] rounded-lg border border-zinc-200 object-contain dark:border-zinc-800"
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
