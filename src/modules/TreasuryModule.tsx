import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bot,
  CheckCircle2,
  CreditCard,
  Eye,
  FileSpreadsheet,
  Landmark,
  Layers,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Modal } from '../components/Modal';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { auth, formatSaveError } from '../lib/firebase';
import {
  analyzeMatchesForLine,
  BankStatementPreviewResult,
  evaluateMultiReconciliation,
  previewBankStatementImport,
} from '../lib/bankReconciliation';
import { computeTreasuryForecastHorizons } from '../lib/smartFinanceEngine';
import { BankAccount, BankAccountType, BankStatementLine, CashSession } from '../types/erp';

type TreasuryTab = 'accounts_transfers' | 'cash_register' | 'reconciliation' | 'cashflow_forecast';

interface TreasuryModuleProps {
  highlightId?: string;
}

interface AiReconSuggestionState {
  loading: boolean;
  error?: string;
  suggestion?: {
    matchedTransactionIds: string[];
    matchedReferences: string[];
    confidence: number;
    reason: string;
    dataSource: string;
    requiresHumanValidation: boolean;
  };
}

export const TreasuryModule: React.FC<TreasuryModuleProps> = ({ highlightId }) => {
  const {
    bankAccounts,
    transactions,
    contracts,
    cashSessions,
    bankTransfers,
    bankStatementLines,
    activeCompany,
    userProfile,
    user,
    hasPermission,
    language,
    saveBankAccount,
    deleteBankAccount,
    saveCashSession,
    createBankTransfer,
    deleteBankTransfer,
    importBankStatementLines,
    reconcileBankStatementLine,
    reconcileBankStatementMulti,
    ignoreBankStatementLine,
    deleteBankStatementLine,
    saveTransaction,
    getNextAutoNumber,
  } = useErp();

  const canCreate = hasPermission('treasury', 'create');
  const canEdit = hasPermission('treasury', 'edit');
  const canDelete = hasPermission('treasury', 'delete');

  const today = new Date().toISOString().slice(0, 10);
  const actorName = userProfile?.displayName || user?.displayName || user?.email || 'Utilizador';
  const fmtMoney = (v: number) => formatCurrency(v, language, activeCompany.currency || 'EUR');

  const [activeTab, setActiveTab] = useState<TreasuryTab>('accounts_transfers');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Bank Account Modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<BankAccount | null>(null);
  const [accSaving, setAccSaving] = useState(false);
  const [accForm, setAccForm] = useState({
    name: '',
    bankName: '',
    iban: '',
    bicSwift: '',
    accountType: 'checking' as BankAccountType,
    initialBalance: 0,
    currentBalance: 0,
    currency: activeCompany.currency || 'EUR',
    active: true,
  });

  // Transfer Modal
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferForm, setTransferForm] = useState({
    reference: '',
    fromAccountId: '',
    toAccountId: '',
    amount: 0,
    date: today,
    notes: '',
  });

  // Cash Register Modals (Open / Close)
  const [openCashModal, setOpenCashModal] = useState(false);
  const [closeCashTarget, setCloseCashTarget] = useState<CashSession | null>(null);
  const [cashForm, setCashForm] = useState({
    bankAccountId: '',
    openingBalance: 0,
    notes: '',
  });
  const [countedBalance, setCountedBalance] = useState<number>(0);
  const [closeNotes, setCloseNotes] = useState<string>('');
  const [cashBusy, setCashBusy] = useState(false);

  // Bank Reconciliation state
  const [reconAccountId, setReconAccountId] = useState<string>('');
  const [reconStatusFilter, setReconStatusFilter] = useState<'all' | 'unmatched' | 'matched' | 'ignored'>('unmatched');
  const [importingFile, setImportingFile] = useState(false);
  const [reconBusyId, setReconBusyId] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    result: BankStatementPreviewResult;
  } | null>(null);
  const [confirmingImport, setConfirmingImport] = useState(false);

  // 1:N & N:1 Multi-Reconciliation selection
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [multiReconBusy, setMultiReconBusy] = useState(false);
  const [aiReconMap, setAiReconMap] = useState<Record<string, AiReconSuggestionState>>({});

  // Forecast horizon selector (7 / 30 / 60 / 90 days)
  const [forecastDays, setForecastDays] = useState<7 | 30 | 60 | 90>(60);

  const showBanner = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 6000);
  };

  const totalBalance = useMemo(
    () => bankAccounts.filter((a) => a.active).reduce((s, a) => s + a.currentBalance, 0),
    [bankAccounts]
  );

  // ==================== CASH REGISTER COMPUTATIONS ====================
  const cashAccounts = useMemo(
    () => bankAccounts.filter((a) => a.accountType === 'cash' || /caixa/i.test(a.name)),
    [bankAccounts]
  );

  const openSessions = useMemo(
    () => cashSessions.filter((s) => s.status === 'open'),
    [cashSessions]
  );

  const computeLiveCashStats = (session: CashSession) => {
    const startDay = session.openingDate.slice(0, 10);
    const matchingTxs = transactions.filter(
      (t) =>
        t.status === 'paid' &&
        t.category !== 'deposit' &&
        (t.bankAccountId === session.bankAccountId || t.cashSessionId === session.id) &&
        (t.paidDate || t.date) >= startDay
    );
    const inflows = matchingTxs
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + (t.paidAmount ?? t.amount), 0);
    const outflows = matchingTxs
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + (t.paidAmount ?? t.amount), 0);
    const expected = Math.round((session.openingBalance + inflows - outflows) * 100) / 100;
    return { inflows, outflows, expected, txCount: matchingTxs.length };
  };

  // ==================== BANK RECONCILIATION ====================
  const activeReconAccountId = reconAccountId || bankAccounts[0]?.id || '';

  const filteredStatementLines = useMemo(() => {
    return bankStatementLines
      .filter((l) => {
        if (activeReconAccountId && l.bankAccountId !== activeReconAccountId) return false;
        if (reconStatusFilter !== 'all' && l.status !== reconStatusFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [bankStatementLines, activeReconAccountId, reconStatusFilter]);

  const reconStats = useMemo(() => {
    const scoped = activeReconAccountId
      ? bankStatementLines.filter((l) => l.bankAccountId === activeReconAccountId)
      : bankStatementLines;
    return {
      total: scoped.length,
      unmatched: scoped.filter((l) => l.status === 'unmatched').length,
      matched: scoped.filter((l) => l.status === 'matched').length,
      ignored: scoped.filter((l) => l.status === 'ignored').length,
    };
  }, [bankStatementLines, activeReconAccountId]);

  const handleStatementUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!activeReconAccountId) {
      showBanner('err', 'Crie ou selecione uma conta bancária antes de importar um extrato.');
      return;
    }
    setImportingFile(true);
    try {
      const content = await file.text();
      const preview = previewBankStatementImport(file.name, content, activeReconAccountId, bankStatementLines);
      if (preview.totalParsed === 0) {
        showBanner(
          'err',
          `Nenhuma linha válida encontrada em "${file.name}". Verifique o formato CSV ou OFX.`
        );
        return;
      }
      setImportPreview({ fileName: file.name, result: preview });
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Erro ao ler o ficheiro de extrato.');
    } finally {
      setImportingFile(false);
    }
  };

  const handleConfirmStatementImport = async () => {
    if (!importPreview) return;
    const { fileName, result } = importPreview;
    if (result.newLines.length === 0) {
      showBanner(
        'ok',
        `Todas as ${result.duplicatesCount} linhas de "${fileName}" já existiam (${result.preservedReconciledCount} conciliação(ões) preservada(s)).`
      );
      setImportPreview(null);
      return;
    }
    setConfirmingImport(true);
    try {
      const savedCount = await importBankStatementLines(result.newLines);
      showBanner(
        'ok',
        `Importação ${result.format.toUpperCase()} concluída: ${savedCount} movimento(s) novos, ${result.duplicatesCount} duplicado(s) ignorado(s), ${result.preservedReconciledCount} conciliação(ões) existente(s) preservada(s).`
      );
      setImportPreview(null);
      setReconStatusFilter('unmatched');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Erro ao gravar movimentos do extrato.');
    } finally {
      setConfirmingImport(false);
    }
  };

  const toggleSelectLine = (lineId: string) => {
    setSelectedLineIds((prev) =>
      prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId]
    );
  };

  const toggleSelectTx = (txId: string) => {
    setSelectedTxIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  const selectedStatementLines = useMemo(
    () => bankStatementLines.filter((l) => selectedLineIds.includes(l.id) && l.status === 'unmatched'),
    [bankStatementLines, selectedLineIds]
  );

  const openUnreconciledTransactions = useMemo(() => {
    const dir = selectedStatementLines[0]?.type;
    return transactions
      .filter((t) => {
        if (t.status === 'cancelled' || t.reconciled) return false;
        if (dir === 'credit' && t.type !== 'income') return false;
        if (dir === 'debit' && t.type !== 'expense') return false;
        return true;
      })
      .sort((a, b) => (b.dueDate || b.date).localeCompare(a.dueDate || a.date))
      .slice(0, 60);
  }, [transactions, selectedStatementLines]);

  const selectedTransactionsForMulti = useMemo(
    () => transactions.filter((t) => selectedTxIds.includes(t.id)),
    [transactions, selectedTxIds]
  );

  const multiEval = useMemo(
    () =>
      evaluateMultiReconciliation({
        statementLines: selectedStatementLines,
        transactions: selectedTransactionsForMulti,
      }),
    [selectedStatementLines, selectedTransactionsForMulti]
  );

  const handleExecuteMultiReconciliation = async () => {
    if (!multiEval.valid) {
      showBanner('err', multiEval.error || 'Seleção inválida para conciliação.');
      return;
    }
    setMultiReconBusy(true);
    try {
      const res = await reconcileBankStatementMulti({
        lineIds: selectedStatementLines.map((l) => l.id),
        transactionIds: selectedTransactionsForMulti.map((t) => t.id),
      });
      if (!res.ok) {
        showBanner('err', res.error || 'Falha ao conciliar seleção.');
        return;
      }
      const modeLabel =
        res.mode === 'one_to_many'
          ? '1:N (1 extrato → vários lançamentos)'
          : res.mode === 'many_to_one'
            ? 'N:1 (vários extratos → 1 lançamento)'
            : '1:1';
      const divNote =
        res.divergenceAmount && Math.abs(res.divergenceAmount) > 0.01
          ? ` · Divergência registada: ${fmtMoney(res.divergenceAmount)}`
          : '';
      showBanner('ok', `Conciliação ${modeLabel} concluída com sucesso${divNote}.`);
      setSelectedLineIds([]);
      setSelectedTxIds([]);
    } catch (err) {
      showBanner('err', formatSaveError(err, 'Não foi possível concluir a conciliação na base de dados.'));
    } finally {
      setMultiReconBusy(false);
    }
  };

  const handleRequestAiReconcile = async (line: BankStatementLine) => {
    setAiReconMap((prev) => ({ ...prev, [line.id]: { loading: true } }));
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const expectedType = line.type === 'credit' ? 'income' : 'expense';
      const candidates = transactions
        .filter((t) => t.status !== 'cancelled' && !t.reconciled && t.type === expectedType)
        .slice(0, 20)
        .map((t) => ({
          id: t.id,
          reference: t.reference,
          description: t.description,
          amount: t.amount,
          date: t.date,
          dueDate: t.dueDate,
          entity: t.clientName || t.supplierName || t.driverName || '',
          vehiclePlate: t.vehiclePlate || '',
        }));

      const resp = await fetch('/api/finance/ai-suggest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          mode: 'reconcile',
          companyName: activeCompany.tradeName,
          statementLine: {
            id: line.id,
            date: line.date,
            amount: line.amount,
            type: line.type,
            description: line.description,
          },
          candidates,
        }),
      });

      const data = await resp.json();
      if (!resp.ok || !data?.suggestion) {
        setAiReconMap((prev) => ({
          ...prev,
          [line.id]: {
            loading: false,
            error: data?.error || 'Não foi possível obter sugestão da IA.',
          },
        }));
        return;
      }

      const rawIds: string[] = Array.isArray(data.suggestion.matchedTransactionIds)
        ? data.suggestion.matchedTransactionIds
        : [];
      const validMatched = candidates.filter((c) => rawIds.includes(c.id));
      setAiReconMap((prev) => ({
        ...prev,
        [line.id]: {
          loading: false,
          suggestion: {
            matchedTransactionIds: validMatched.map((c) => c.id),
            matchedReferences: validMatched.map((c) => c.reference),
            confidence: Number(data.suggestion.confidence) || 0,
            reason: String(data.suggestion.reason || 'Correspondência sugerida pela IA.'),
            dataSource: String(
              data.dataSource ||
                `Extrato ${line.sourceFormat.toUpperCase()} (${line.date}) vs ${candidates.length} lançamentos em aberto`
            ),
            requiresHumanValidation: true,
          },
        },
      }));
    } catch (err) {
      setAiReconMap((prev) => ({
        ...prev,
        [line.id]: {
          loading: false,
          error: err instanceof Error ? err.message : 'Erro ao consultar IA.',
        },
      }));
    }
  };

  const handleQuickCreateFromStatement = async (line: BankStatementLine) => {
    setReconBusyId(line.id);
    try {
      const ref = getNextAutoNumber('transaction');
      await saveTransaction({
        reference: ref,
        type: line.type === 'credit' ? 'income' : 'expense',
        category: line.type === 'credit' ? 'services' : 'other',
        description: line.description.slice(0, 220),
        amount: line.amount,
        paidAmount: line.amount,
        date: line.date,
        dueDate: line.date,
        paidDate: line.date,
        status: 'paid',
        paymentMethod: 'bank_transfer',
        bankAccountId: line.bankAccountId,
        approvalStatus: 'approved',
        notes: `Criado a partir do extrato ${line.sourceFormat.toUpperCase()} (${line.importedBatchId}).`,
      });
      showBanner('ok', `Lançamento ${ref} criado no Financeiro. Clique em "Conciliar" na sugestão para emparelhar.`);
    } catch (err) {
      showBanner('err', formatSaveError(err, 'Não foi possível criar o lançamento na base de dados.'));
    } finally {
      setReconBusyId(null);
    }
  };

  // ==================== REALIZED VS. FORECAST CASH FLOW (7 / 30 / 60 / 90 DAYS) ====================
  const lowBalanceThreshold = activeCompany.financeAccountingRules?.lowCashAlertThreshold ?? 500;
  const horizonForecasts = useMemo(
    () =>
      computeTreasuryForecastHorizons({
        currentBalance: totalBalance,
        transactions,
        contracts,
        referenceDate: today,
        lowBalanceThreshold,
      }),
    [totalBalance, transactions, contracts, today, lowBalanceThreshold]
  );

  const forecast7d = horizonForecasts.find((f) => f.horizonDays === 7);
  const forecast30d = horizonForecasts.find((f) => f.horizonDays === 30);

  const cashFlowChartData = useMemo(() => {
    const now = new Date();
    const months: {
      key: string;
      label: string;
      phase: 'Realizado' | 'Previsto';
      inflows: number;
      outflows: number;
      net: number;
      balance: number;
    }[] = [];

    // 3 historical months (Realized)
    for (let offset = -3; offset <= 0; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' });
      let inflows = 0;
      let outflows = 0;
      for (const tx of transactions) {
        if (tx.status === 'cancelled' || tx.category === 'deposit') continue;
        if (tx.partialPayments && tx.partialPayments.length > 0) {
          for (const pp of tx.partialPayments) {
            if ((pp.date || '').slice(0, 7) !== ym) continue;
            if (tx.type === 'income') inflows += pp.amount;
            else outflows += pp.amount;
          }
        } else if (tx.status === 'paid') {
          const txMonth = (tx.paidDate || tx.date).slice(0, 7);
          if (txMonth !== ym) continue;
          const val = tx.paidAmount ?? tx.amount;
          if (tx.type === 'income') inflows += val;
          else outflows += val;
        }
      }
      months.push({
        key: ym,
        label: offset === 0 ? `${label} (Atual)` : label,
        phase: 'Realizado',
        inflows: Math.round(inflows * 100) / 100,
        outflows: Math.round(outflows * 100) / 100,
        net: Math.round((inflows - outflows) * 100) / 100,
        balance: Math.round(totalBalance * 100) / 100,
      });
    }

    // Reconstruct running historical balance backwards from current totalBalance
    let running = totalBalance;
    for (let i = months.length - 1; i >= 0; i--) {
      months[i].balance = Math.round(running * 100) / 100;
      running -= months[i].net;
    }

    // Future 7 / 30 / 60 / 90 day buckets (Forecast)
    let prevIn = 0;
    let prevOut = 0;
    const horizons = horizonForecasts.filter((f) => f.horizonDays <= forecastDays);
    for (const h of horizons) {
      const bucketIn = Math.max(0, Math.round((h.projectedInflow - prevIn) * 100) / 100);
      const bucketOut = Math.max(0, Math.round((h.projectedOutflow - prevOut) * 100) / 100);
      prevIn = h.projectedInflow;
      prevOut = h.projectedOutflow;
      months.push({
        key: `proj_${h.horizonDays}`,
        label: `+${h.horizonDays}d (Prev.)`,
        phase: 'Previsto',
        inflows: bucketIn,
        outflows: bucketOut,
        net: Math.round((bucketIn - bucketOut) * 100) / 100,
        balance: Math.round(h.projectedBalance * 100) / 100,
      });
    }

    return months;
  }, [transactions, totalBalance, horizonForecasts, forecastDays]);

  // ==================== HANDLERS ====================
  const openCreateAccount = () => {
    setEditingAcc(null);
    setAccForm({
      name: '',
      bankName: '',
      iban: '',
      bicSwift: '',
      accountType: 'checking',
      initialBalance: 0,
      currentBalance: 0,
      currency: activeCompany.currency || 'EUR',
      active: true,
    });
    setAccModalOpen(true);
  };

  const openEditAccount = (acc: BankAccount) => {
    setEditingAcc(acc);
    setAccForm({
      name: acc.name,
      bankName: acc.bankName,
      iban: acc.iban || '',
      bicSwift: acc.bicSwift || '',
      accountType: acc.accountType,
      initialBalance: acc.initialBalance,
      currentBalance: acc.currentBalance,
      currency: acc.currency,
      active: acc.active,
    });
    setAccModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccSaving(true);
    try {
      await saveBankAccount(
        {
          name: accForm.name.trim(),
          bankName: accForm.bankName.trim(),
          iban: accForm.iban.trim() || undefined,
          bicSwift: accForm.bicSwift.trim() || undefined,
          accountType: accForm.accountType,
          initialBalance: Number(accForm.initialBalance) || 0,
          currentBalance: editingAcc
            ? Number(accForm.currentBalance) || 0
            : Number(accForm.initialBalance) || 0,
          currency: accForm.currency || activeCompany.currency || 'EUR',
          active: accForm.active,
        },
        editingAcc?.id
      );
      setAccModalOpen(false);
      showBanner('ok', editingAcc ? 'Conta bancária atualizada.' : 'Conta bancária criada.');
    } catch (err) {
      showBanner('err', formatSaveError(err, 'Não foi possível guardar a conta bancária.'));
    } finally {
      setAccSaving(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const fromAcc = bankAccounts.find((b) => b.id === transferForm.fromAccountId);
    const toAcc = bankAccounts.find((b) => b.id === transferForm.toAccountId);
    if (!fromAcc || !toAcc || fromAcc.id === toAcc.id) {
      showBanner('err', 'Selecione contas de origem e destino diferentes.');
      return;
    }
    if (Number(transferForm.amount) <= 0) {
      showBanner('err', 'O montante da transferência deve ser superior a zero.');
      return;
    }
    setTransferSaving(true);
    try {
      await createBankTransfer({
        reference: transferForm.reference.trim() || `TRF-${Date.now().toString().slice(-6)}`,
        fromAccountId: fromAcc.id,
        fromAccountName: fromAcc.name,
        toAccountId: toAcc.id,
        toAccountName: toAcc.name,
        amount: Math.round(Number(transferForm.amount) * 100) / 100,
        date: transferForm.date,
        notes: transferForm.notes.trim() || undefined,
      });
      setTransferModalOpen(false);
      showBanner('ok', `Transferência interna de ${fmtMoney(Number(transferForm.amount))} concluída.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Erro ao executar transferência.');
    } finally {
      setTransferSaving(false);
    }
  };

  const handleOpenCashSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const acc = bankAccounts.find((b) => b.id === cashForm.bankAccountId);
    if (!acc) return;
    setCashBusy(true);
    try {
      await saveCashSession({
        sessionNumber: `CX-${new Date().getFullYear()}-${String(cashSessions.length + 1).padStart(4, '0')}`,
        bankAccountId: acc.id,
        accountName: acc.name,
        openingDate: new Date().toISOString().slice(0, 16),
        openingBalance: Number(cashForm.openingBalance) || 0,
        openedBy: actorName,
        status: 'open',
        notes: cashForm.notes.trim() || undefined,
      });
      setOpenCashModal(false);
      showBanner('ok', `Abertura de caixa registada para ${acc.name}.`);
    } catch (err) {
      showBanner('err', formatSaveError(err, 'Não foi possível abrir a sessão de caixa.'));
    } finally {
      setCashBusy(false);
    }
  };

  const handleCloseCashSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeCashTarget) return;
    const stats = computeLiveCashStats(closeCashTarget);
    const counted = Math.round((Number(countedBalance) || 0) * 100) / 100;
    const diff = Math.round((counted - stats.expected) * 100) / 100;
    setCashBusy(true);
    try {
      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = closeCashTarget;
      await saveCashSession(
        {
          ...rest,
          closingDate: new Date().toISOString().slice(0, 16),
          totalInflows: stats.inflows,
          totalOutflows: stats.outflows,
          expectedClosingBalance: stats.expected,
          countedClosingBalance: counted,
          difference: diff,
          closedBy: actorName,
          status: 'closed',
          notes: closeNotes.trim() || closeCashTarget.notes,
        },
        id
      );
      setCloseCashTarget(null);
      showBanner(
        'ok',
        `Fecho de caixa ${closeCashTarget.sessionNumber} concluído (Diferença: ${fmtMoney(diff)}).`
      );
    } catch (err) {
      showBanner('err', formatSaveError(err, 'Não foi possível encerrar a sessão de caixa.'));
    } finally {
      setCashBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Consolidated Liquidity Banner */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#C6A15B]/40 bg-zinc-950 p-4 text-white">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Liquidez Consolidada
            </p>
            <Landmark className="h-4 w-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold text-[#C6A15B]">{fmtMoney(totalBalance)}</p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {bankAccounts.filter((b) => b.active).length} conta(s) ativa(s)
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Caixas Abertas</p>
            <Wallet className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            {openSessions.length}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">{cashSessions.length} sessão(ões) registadas</p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Conciliação Pendente
            </p>
            <FileSpreadsheet className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
            {reconStats.unmatched}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            {reconStats.matched} conciliada(s) · CSV & OFX
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Previsão 7d / 30d
            </p>
            <BarChart3 className="h-4 w-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            {fmtMoney(forecast30d?.projectedBalance ?? totalBalance)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            7d: <span className="font-mono font-semibold">{fmtMoney(forecast7d?.projectedBalance ?? totalBalance)}</span>
            {(forecast7d?.lowBalanceRisk || forecast30d?.lowBalanceRisk) && (
              <span className="ml-1.5 font-semibold text-red-500">· Risco saldo baixo</span>
            )}
          </p>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            banner.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {[
          { id: 'accounts_transfers', label: 'Contas Bancárias & Transferências', icon: Landmark },
          { id: 'cash_register', label: 'Caixa (Abertura e Fecho)', icon: Wallet },
          { id: 'reconciliation', label: 'Conciliação Bancária (CSV/OFX)', icon: FileSpreadsheet },
          { id: 'cashflow_forecast', label: 'Previsão & Fluxo de Caixa', icon: BarChart3 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as TreasuryTab)}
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

      {/* TAB 1: BANK ACCOUNTS & INTERNAL TRANSFERS */}
      {activeTab === 'accounts_transfers' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Múltiplas Contas Bancárias e Caixa
              </h3>
              <p className="text-xs text-zinc-500">
                Saldos atualizados automaticamente por entradas, saídas, cauções e transferências internas.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canCreate && bankAccounts.length >= 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setTransferForm({
                      reference: `TRF-${Date.now().toString().slice(-6)}`,
                      fromAccountId: bankAccounts[0]?.id || '',
                      toAccountId: bankAccounts[1]?.id || '',
                      amount: 0,
                      date: today,
                      notes: '',
                    });
                    setTransferModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A15B]/50 bg-[#C6A15B]/10 px-3.5 py-2 text-xs font-semibold text-[#9A7732] hover:bg-[#C6A15B]/20 dark:text-[#C6A15B]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Transferência Interna
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={openCreateAccount}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nova Conta
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {bankAccounts.length === 0 ? (
              <div className="col-span-full rounded-xl border border-dashed border-zinc-300 p-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Nenhuma conta bancária ou caixa registada. Adicione a primeira conta para controlar a tesouraria.
              </div>
            ) : (
              bankAccounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white p-4 dark:bg-zinc-950 ${
                    highlightId === acc.id
                      ? 'border-[#C6A15B] ring-1 ring-[#C6A15B]'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {acc.accountType === 'cash'
                          ? 'Caixa'
                          : acc.accountType === 'savings'
                            ? 'Poupança'
                            : 'Ordem'}
                      </span>
                      <h4 className="mt-1.5 text-sm font-bold text-zinc-900 dark:text-zinc-100">{acc.name}</h4>
                      <p className="text-xs text-zinc-500">{acc.bankName}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditAccount(acc)}
                          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => deleteBankAccount(acc.id)}
                          className="rounded p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                    {acc.iban && (
                      <p className="mb-1 truncate font-mono text-[11px] text-zinc-500">IBAN: {acc.iban}</p>
                    )}
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] text-zinc-500">Saldo Atual</span>
                      <span
                        className={`font-mono text-lg font-bold ${
                          acc.currentBalance >= 0 ? 'text-[#C6A15B]' : 'text-red-500'
                        }`}
                      >
                        {formatCurrency(acc.currentBalance, language, acc.currency || activeCompany.currency || 'EUR')}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Internal Transfers History */}
          <div className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Histórico de Transferências Internas ({bankTransfers.length})
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                  <tr>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5">Referência</th>
                    <th className="px-4 py-2.5">Origem → Destino</th>
                    <th className="px-4 py-2.5">Notas</th>
                    <th className="px-4 py-2.5 text-right">Valor</th>
                    <th className="px-4 py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {bankTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-zinc-500">
                        Sem transferências internas registadas.
                      </td>
                    </tr>
                  ) : (
                    [...bankTransfers]
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((trf) => (
                        <tr key={trf.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                          <td className="px-4 py-2.5 font-mono">{trf.date}</td>
                          <td className="px-4 py-2.5 font-mono font-semibold">{trf.reference}</td>
                          <td className="px-4 py-2.5">
                            {trf.fromAccountName} <span className="text-[#C6A15B]">→</span> {trf.toAccountName}
                          </td>
                          <td className="px-4 py-2.5 text-zinc-500">{trf.notes || '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#C6A15B]">
                            {fmtMoney(trf.amount)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => deleteBankTransfer(trf.id)}
                                className="rounded p-1 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CASH REGISTER (OPENING & CLOSING) */}
      {activeTab === 'cash_register' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Controlo de Caixa — Abertura, Entradas, Saídas e Fecho
              </h3>
              <p className="text-xs text-zinc-500">
                Abra sessões de caixa diárias, acompanhe entradas/saídas em tempo real e apure diferenças no fecho.
              </p>
            </div>
            {canCreate && bankAccounts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const defaultCash = cashAccounts[0] || bankAccounts[0];
                  setCashForm({
                    bankAccountId: defaultCash?.id || '',
                    openingBalance: defaultCash?.currentBalance || 0,
                    notes: '',
                  });
                  setOpenCashModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
              >
                <Unlock className="h-3.5 w-3.5" />
                Abrir Caixa
              </button>
            )}
          </div>

          {/* Open Cash Sessions Cards */}
          {openSessions.length > 0 && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {openSessions.map((sess) => {
                const stats = computeLiveCashStats(sess);
                return (
                  <div
                    key={sess.id}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 dark:bg-emerald-500/10"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                          Caixa Aberta
                        </span>
                        <h4 className="mt-1 text-sm font-bold text-zinc-900 dark:text-zinc-100">
                          {sess.sessionNumber} — {sess.accountName}
                        </h4>
                        <p className="text-[11px] text-zinc-500">
                          Aberta em {sess.openingDate} por {sess.openedBy}
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setCloseCashTarget(sess);
                            setCountedBalance(stats.expected);
                            setCloseNotes('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-[#C6A15B] hover:bg-zinc-800 dark:bg-[#C6A15B] dark:text-zinc-950"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          Fechar Caixa
                        </button>
                      )}
                    </div>

                    <div className="mt-4 grid grid-cols-4 gap-2 rounded-lg bg-white/80 p-3 text-xs dark:bg-zinc-950/70">
                      <div>
                        <p className="text-[10px] text-zinc-500">Abertura</p>
                        <p className="font-mono font-semibold">{fmtMoney(sess.openingBalance)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">Entradas</p>
                        <p className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                          +{fmtMoney(stats.inflows)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">Saídas</p>
                        <p className="font-mono font-semibold text-red-500">-{fmtMoney(stats.outflows)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500">Esperado</p>
                        <p className="font-mono font-bold text-[#C6A15B]">{fmtMoney(stats.expected)}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Sessions History Table */}
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-3">Sessão</th>
                  <th className="px-4 py-3">Conta / Caixa</th>
                  <th className="px-4 py-3">Abertura / Fecho</th>
                  <th className="px-4 py-3 text-right">Saldo Inicial</th>
                  <th className="px-4 py-3 text-right">Esperado</th>
                  <th className="px-4 py-3 text-right">Contado</th>
                  <th className="px-4 py-3 text-right">Diferença</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {cashSessions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-zinc-500">
                      Sem sessões de caixa registadas. Clique em &ldquo;Abrir Caixa&rdquo; para iniciar.
                    </td>
                  </tr>
                ) : (
                  [...cashSessions]
                    .sort((a, b) => b.openingDate.localeCompare(a.openingDate))
                    .map((s) => (
                      <tr key={s.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                        <td className="px-4 py-2.5 font-mono font-semibold">{s.sessionNumber}</td>
                        <td className="px-4 py-2.5">{s.accountName}</td>
                        <td className="px-4 py-2.5 text-[11px] text-zinc-500">
                          <div>{s.openingDate} ({s.openedBy})</div>
                          {s.closingDate && <div>Fecho: {s.closingDate} ({s.closedBy})</div>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{fmtMoney(s.openingBalance)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {s.expectedClosingBalance !== undefined ? fmtMoney(s.expectedClosingBalance) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {s.countedClosingBalance !== undefined ? fmtMoney(s.countedClosingBalance) : '—'}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold ${
                            (s.difference || 0) === 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-500'
                          }`}
                        >
                          {s.difference !== undefined ? fmtMoney(s.difference) : '—'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                              s.status === 'open'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {s.status === 'open' ? 'Aberta' : 'Fechada'}
                          </span>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: BANK RECONCILIATION (CSV & OFX + DUPLICATE DETECTION + INTELLIGENT MATCHING) */}
      {activeTab === 'reconciliation' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={activeReconAccountId}
                onChange={(e) => setReconAccountId(e.target.value)}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                {bankAccounts.length === 0 ? (
                  <option value="">Sem contas bancárias</option>
                ) : (
                  bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.bankName})
                    </option>
                  ))
                )}
              </select>

              <select
                value={reconStatusFilter}
                onChange={(e) =>
                  setReconStatusFilter(e.target.value as 'all' | 'unmatched' | 'matched' | 'ignored')
                }
                className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="unmatched">Por Conciliar ({reconStats.unmatched})</option>
                <option value="matched">Conciliados ({reconStats.matched})</option>
                <option value="ignored">Ignorados ({reconStats.ignored})</option>
                <option value="all">Todos ({reconStats.total})</option>
              </select>
            </div>

            {canCreate && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]">
                <Upload className="h-3.5 w-3.5" />
                {importingFile ? 'A processar ficheiro...' : 'Importar Extrato CSV ou OFX'}
                <input
                  type="file"
                  accept=".csv,.ofx,.qfx,.txt"
                  onChange={handleStatementUpload}
                  disabled={importingFile}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {/* 1:N & N:1 MULTI-RECONCILIATION WORKSPACE */}
          {selectedStatementLines.length > 0 && canEdit && (
            <div className="rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-[#C6A15B]" />
                  <div>
                    <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      Conciliação Múltipla (1:1, 1:N ou N:1)
                    </h4>
                    <p className="text-[11px] text-zinc-500">
                      {selectedStatementLines.length} movimento(s) bancário(s) selecionado(s) ·{' '}
                      {selectedTransactionsForMulti.length} lançamento(s) selecionado(s)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLineIds([]);
                    setSelectedTxIds([]);
                  }}
                  className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  Limpar seleção
                </button>
              </div>

              <div className="max-h-44 overflow-y-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 divide-y divide-zinc-100 dark:divide-zinc-900">
                {openUnreconciledTransactions.length === 0 ? (
                  <p className="p-3 text-center text-xs text-zinc-500">
                    Sem lançamentos por conciliar com o mesmo sentido ({selectedStatementLines[0]?.type === 'credit' ? 'Receita' : 'Despesa'}).
                  </p>
                ) : (
                  openUnreconciledTransactions.map((tx) => {
                    const checked = selectedTxIds.includes(tx.id);
                    return (
                      <label
                        key={tx.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs ${
                          checked ? 'bg-[#C6A15B]/10' : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectTx(tx.id)}
                            className="rounded border-zinc-300"
                          />
                          <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {tx.reference}
                          </span>
                          <span className="truncate text-zinc-600 dark:text-zinc-400">
                            {tx.description}
                          </span>
                          <span className="text-[10px] text-zinc-400 shrink-0">{tx.dueDate}</span>
                        </div>
                        <span className="font-mono font-semibold shrink-0">{fmtMoney(tx.amount)}</span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span>
                    Extrato:{' '}
                    <strong className="font-mono">
                      {fmtMoney(selectedStatementLines.reduce((s, l) => s + l.amount, 0))}
                    </strong>
                  </span>
                  <span>
                    Lançamentos:{' '}
                    <strong className="font-mono">{fmtMoney(multiEval.transactionsTotal)}</strong>
                  </span>
                  {selectedTransactionsForMulti.length > 0 && (
                    <span
                      className={`font-mono font-semibold ${
                        multiEval.hasDivergence ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      Divergência: {multiEval.divergenceAmount >= 0 ? '+' : ''}
                      {fmtMoney(multiEval.divergenceAmount)}
                    </span>
                  )}
                  {!multiEval.valid && selectedTransactionsForMulti.length > 0 && (
                    <span className="text-red-500">{multiEval.error}</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!multiEval.valid || multiReconBusy}
                  onClick={handleExecuteMultiReconciliation}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {multiReconBusy
                    ? 'A conciliar...'
                    : `Conciliar (${multiEval.mode === 'one_to_many' ? '1:N' : multiEval.mode === 'many_to_one' ? 'N:1' : '1:1'})`}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {filteredStatementLines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
                Sem linhas de extrato para o filtro selecionado. Importe um ficheiro bancário <strong>.CSV</strong> ou{' '}
                <strong>.OFX</strong> para pré-visualizar, bloquear duplicados e conciliar (1:1, 1:N ou N:1).
              </div>
            ) : (
              filteredStatementLines.map((line) => {
                const matchAnalysis =
                  line.status === 'unmatched'
                    ? analyzeMatchesForLine(line, transactions)
                    : { suggestions: [], ambiguous: false, requiresReview: false };
                const suggestions = matchAnalysis.suggestions;
                const isSelected = selectedLineIds.includes(line.id);
                const aiState = aiReconMap[line.id];

                return (
                  <div
                    key={line.id}
                    className={`rounded-xl border bg-white p-4 dark:bg-zinc-950 ${
                      isSelected
                        ? 'border-[#C6A15B] ring-1 ring-[#C6A15B]/40'
                        : 'border-zinc-200 dark:border-zinc-800'
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                      <div className="flex items-start gap-2.5">
                        {line.status === 'unmatched' && canEdit && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectLine(line.id)}
                            title="Selecionar para conciliação 1:N ou N:1"
                            className="mt-0.5 rounded border-zinc-300"
                          />
                        )}
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {line.date}
                            </span>
                            <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                              {line.sourceFormat}
                            </span>
                            <span
                              className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                line.status === 'matched'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : line.status === 'ignored'
                                    ? 'bg-zinc-500/15 text-zinc-500'
                                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {line.status === 'matched'
                                ? `Conciliado (${line.matchedTransactionRefs?.join(', ') || line.matchedTransactionRef || ''})`
                                : line.status === 'ignored'
                                  ? 'Ignorado'
                                  : 'Por Conciliar'}
                            </span>
                            {line.status === 'matched' &&
                              line.matchDivergenceAmount !== undefined &&
                              Math.abs(line.matchDivergenceAmount) > 0.01 && (
                                <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  Divergência: {fmtMoney(line.matchDivergenceAmount)}
                                </span>
                              )}
                            {line.status === 'unmatched' && matchAnalysis.ambiguous && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-3 w-3" />
                                Ambíguo — Revisão manual obrigatória
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">{line.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono text-sm font-bold ${
                            line.type === 'credit'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {line.type === 'credit' ? '+' : '-'}
                          {fmtMoney(line.amount)}
                        </span>
                        {line.status === 'unmatched' && canEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={aiState?.loading}
                              onClick={() => handleRequestAiReconcile(line)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#C6A15B]/50 bg-[#C6A15B]/10 px-2.5 py-1 text-[11px] font-semibold text-[#9A7732] hover:bg-[#C6A15B]/20 dark:text-[#C6A15B]"
                            >
                              <Bot className="h-3 w-3" />
                              {aiState?.loading ? 'IA...' : 'Sugerir IA'}
                            </button>
                            <button
                              type="button"
                              disabled={reconBusyId === line.id}
                              onClick={() => handleQuickCreateFromStatement(line)}
                              className="rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-medium hover:border-[#C6A15B] dark:border-zinc-700"
                            >
                              + Criar Lançamento
                            </button>
                            <button
                              type="button"
                              onClick={() => ignoreBankStatementLine(line.id)}
                              title="Ignorar linha"
                              className="rounded p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteBankStatementLine(line.id)}
                            className="rounded p-1.5 text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* AI Reconciliation Suggestion Banner (Always Pending Human Validation) */}
                    {aiState?.error && (
                      <div className="mt-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-600 dark:text-red-400">
                        IA: {aiState.error}
                      </div>
                    )}
                    {aiState?.suggestion && line.status === 'unmatched' && (
                      <div className="mt-3 rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Bot className="h-3.5 w-3.5 text-indigo-500" />
                            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                              Sugestão IA (Pendente de validação humana) · Confiança {aiState.suggestion.confidence}%
                            </span>
                          </div>
                          <span className="text-[10px] text-zinc-500">
                            Origem dos dados: {aiState.suggestion.dataSource}
                          </span>
                        </div>
                        <p className="text-zinc-700 dark:text-zinc-300">
                          {aiState.suggestion.matchedReferences.length > 0 ? (
                            <>
                              Correspondência sugerida:{' '}
                              <strong className="font-mono">
                                {aiState.suggestion.matchedReferences.join(', ')}
                              </strong>{' '}
                              — {aiState.suggestion.reason}
                            </>
                          ) : (
                            aiState.suggestion.reason
                          )}
                        </p>
                        <div className="flex items-center gap-2">
                          {aiState.suggestion.matchedTransactionIds.length > 0 && canEdit && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await reconcileBankStatementMulti({
                                  lineIds: [line.id],
                                  transactionIds: aiState.suggestion!.matchedTransactionIds,
                                });
                                if (res.ok) {
                                  setAiReconMap((prev) => {
                                    const next = { ...prev };
                                    delete next[line.id];
                                    return next;
                                  });
                                  showBanner(
                                    'ok',
                                    `Sugestão IA validada e conciliada (${aiState.suggestion!.matchedReferences.join(', ')}).`
                                  );
                                } else {
                                  showBanner('err', res.error || 'Falha ao conciliar sugestão IA.');
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Aprovar e Conciliar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setAiReconMap((prev) => {
                                const next = { ...prev };
                                delete next[line.id];
                                return next;
                              })
                            }
                            className="rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300"
                          >
                            Rejeitar Sugestão
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Intelligent Match Suggestions */}
                    {line.status === 'unmatched' && suggestions.length > 0 && (
                      <div className="mt-3 space-y-1.5 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9A7732] dark:text-[#C6A15B]">
                            <Sparkles className="h-3.5 w-3.5" />
                            Sugestões Inteligentes de Correspondência:
                          </p>
                          {matchAnalysis.reviewReason && (
                            <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                              {matchAnalysis.reviewReason}
                            </span>
                          )}
                        </div>
                        {suggestions.map((sug) => (
                          <div
                            key={sug.transaction.id}
                            className="flex flex-col justify-between gap-2 rounded-lg border border-[#C6A15B]/30 bg-[#C6A15B]/5 px-3 py-2 text-xs sm:flex-row sm:items-center"
                          >
                            <div>
                              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                                {sug.transaction.reference}
                              </span>{' '}
                              · {sug.transaction.description}{' '}
                              <span className="text-zinc-500">
                                ({sug.transaction.date} · {fmtMoney(sug.transaction.amount)})
                              </span>
                              <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] text-zinc-500">
                                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                  Confiança {sug.score}%
                                </span>
                                {sug.reasons.map((r) => (
                                  <span key={r}>· {r}</span>
                                ))}
                              </div>
                            </div>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await reconcileBankStatementLine(line.id, sug.transaction.id);
                                  showBanner(
                                    'ok',
                                    `Linha de ${line.date} conciliada com ${sug.transaction.reference}.`
                                  );
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Conciliar
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: TREASURY FORECAST (7 / 30 / 60 / 90 DAYS) & REALIZED VS. FORECAST CASH FLOW */}
      {activeTab === 'cashflow_forecast' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                Fluxo de Caixa Realizado vs. Previsto & Previsão de Tesouraria (7 / 30 / 60 / 90 Dias)
              </h3>
              <p className="text-xs text-zinc-500">
                Baseado nos lançamentos reais em aberto e saldos bancários. Cauções reembolsáveis e transferências internas não criam receita nem despesa na DRE.
              </p>
            </div>
            <div className="flex gap-1.5">
              {([7, 30, 60, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setForecastDays(d)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    forecastDays === d
                      ? 'bg-[#C6A15B] text-zinc-950'
                      : 'border border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {horizonForecasts.map((f) => (
              <div
                key={f.horizonDays}
                className={`rounded-xl border bg-white p-4 dark:bg-zinc-950 ${
                  f.lowBalanceRisk
                    ? 'border-red-500/50 bg-red-500/5'
                    : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C6A15B]">
                    Previsão {f.horizonDays} Dias
                  </p>
                  {f.lowBalanceRisk && (
                    <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-3 w-3" />
                      Risco Saldo
                    </span>
                  )}
                </div>
                <p
                  className={`mt-1 font-mono text-xl font-bold ${
                    f.lowBalanceRisk
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {fmtMoney(f.projectedBalance)}
                </p>
                <div className="mt-2 space-y-1 text-xs text-zinc-500">
                  <div className="flex justify-between">
                    <span>Entradas Previstas:</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      +{fmtMoney(f.projectedInflow)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Saídas Previstas:</span>
                    <span className="font-mono text-red-500">-{fmtMoney(f.projectedOutflow)}</span>
                  </div>
                  <div className="flex justify-between border-t border-zinc-100 pt-1 font-semibold dark:border-zinc-800">
                    <span>Variação Líquida:</span>
                    <span className={`font-mono ${f.netDelta >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                      {f.netDelta >= 0 ? '+' : ''}
                      {fmtMoney(f.netDelta)}
                    </span>
                  </div>
                  {f.lowBalanceRisk && (
                    <p className="pt-1 text-[10px] font-medium text-red-600 dark:text-red-400">
                      Abaixo do limite de {fmtMoney(lowBalanceThreshold)} (défice: {fmtMoney(f.shortfallAmount)}).
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <h4 className="mb-4 text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              Gráfico Realizado (Últimos 3 Meses) vs. Previsto (+{forecastDays} Dias)
            </h4>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={cashFlowChartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" opacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => fmtMoney(Number(val) || 0)}
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#3f3f46',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f4f4f5',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="inflows" name="Entradas" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="outflows" name="Saídas" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Line
                    type="monotone"
                    dataKey="balance"
                    name="Saldo Acumulado"
                    stroke="#C6A15B"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#C6A15B' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* BANK ACCOUNT MODAL */}
      <Modal
        open={accModalOpen}
        onClose={() => setAccModalOpen(false)}
        title={editingAcc ? `Editar Conta · ${editingAcc.name}` : 'Nova Conta Bancária / Caixa'}
        size="md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Nome da Conta *</label>
              <input
                type="text"
                value={accForm.name}
                onChange={(e) => setAccForm({ ...accForm, name: e.target.value })}
                placeholder="Ex.: Conta Principal Millennium / Caixa Balcão"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Banco / Entidade *</label>
              <input
                type="text"
                value={accForm.bankName}
                onChange={(e) => setAccForm({ ...accForm, bankName: e.target.value })}
                placeholder="Ex.: Millennium BCP / Caixa Física"
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Tipo</label>
              <select
                value={accForm.accountType}
                onChange={(e) => setAccForm({ ...accForm, accountType: e.target.value as BankAccountType })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="checking">Conta à Ordem</option>
                <option value="savings">Poupança / Garantia</option>
                <option value="cash">Caixa Física</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                {editingAcc ? 'Saldo Atual' : 'Saldo Inicial'}
              </label>
              <input
                type="number"
                step="0.01"
                value={editingAcc ? accForm.currentBalance : accForm.initialBalance}
                onChange={(e) =>
                  editingAcc
                    ? setAccForm({ ...accForm, currentBalance: Number(e.target.value) })
                    : setAccForm({ ...accForm, initialBalance: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Moeda</label>
              <input
                type="text"
                value={accForm.currency}
                onChange={(e) => setAccForm({ ...accForm, currency: e.target.value.toUpperCase() })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">IBAN</label>
              <input
                type="text"
                value={accForm.iban}
                onChange={(e) => setAccForm({ ...accForm, iban: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">BIC / SWIFT</label>
              <input
                type="text"
                value={accForm.bicSwift}
                onChange={(e) => setAccForm({ ...accForm, bicSwift: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setAccModalOpen(false)}
              className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={accSaving}
              className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
            >
              {accSaving ? 'A guardar...' : 'Guardar Conta'}
            </button>
          </div>
        </form>
      </Modal>

      {/* INTERNAL TRANSFER MODAL */}
      <Modal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        title="Nova Transferência Interna entre Contas"
        size="md"
      >
        <form onSubmit={handleCreateTransfer} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Conta de Origem *</label>
              <select
                value={transferForm.fromAccountId}
                onChange={(e) => setTransferForm({ ...transferForm, fromAccountId: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({fmtMoney(b.currentBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Conta de Destino *</label>
              <select
                value={transferForm.toAccountId}
                onChange={(e) => setTransferForm({ ...transferForm, toAccountId: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({fmtMoney(b.currentBalance)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Montante *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={transferForm.amount || ''}
                onChange={(e) => setTransferForm({ ...transferForm, amount: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Data</label>
              <input
                type="date"
                value={transferForm.date}
                onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Referência</label>
              <input
                type="text"
                value={transferForm.reference}
                onChange={(e) => setTransferForm({ ...transferForm, reference: e.target.value })}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Notas</label>
            <input
              type="text"
              value={transferForm.notes}
              onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
              placeholder="Ex.: Depósito de caixa física no banco"
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setTransferModalOpen(false)}
              className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={transferSaving}
              className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
            >
              {transferSaving ? 'A transferir...' : 'Executar Transferência'}
            </button>
          </div>
        </form>
      </Modal>

      {/* OPEN CASH SESSION MODAL */}
      <Modal open={openCashModal} onClose={() => setOpenCashModal(false)} title="Abertura de Caixa" size="md">
        <form onSubmit={handleOpenCashSession} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Conta / Caixa</label>
            <select
              value={cashForm.bankAccountId}
              onChange={(e) => {
                const acc = bankAccounts.find((b) => b.id === e.target.value);
                setCashForm({
                  ...cashForm,
                  bankAccountId: e.target.value,
                  openingBalance: acc?.currentBalance || 0,
                });
              }}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              required
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.bankName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Fundo de Maneio / Saldo de Abertura ({activeCompany.currency})
            </label>
            <input
              type="number"
              step="0.01"
              value={cashForm.openingBalance}
              onChange={(e) => setCashForm({ ...cashForm, openingBalance: Number(e.target.value) })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Observações</label>
            <input
              type="text"
              value={cashForm.notes}
              onChange={(e) => setCashForm({ ...cashForm, notes: e.target.value })}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setOpenCashModal(false)}
              className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={cashBusy}
              className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
            >
              Confirmar Abertura
            </button>
          </div>
        </form>
      </Modal>

      {/* CLOSE CASH SESSION MODAL */}
      <Modal
        open={Boolean(closeCashTarget)}
        onClose={() => setCloseCashTarget(null)}
        title={closeCashTarget ? `Fecho de Caixa · ${closeCashTarget.sessionNumber}` : 'Fecho de Caixa'}
        size="md"
      >
        {closeCashTarget && (() => {
          const stats = computeLiveCashStats(closeCashTarget);
          const diff = Math.round(((Number(countedBalance) || 0) - stats.expected) * 100) / 100;
          return (
            <form onSubmit={handleCloseCashSession} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                <div>Abertura: <strong className="font-mono">{fmtMoney(closeCashTarget.openingBalance)}</strong></div>
                <div>Entradas: <strong className="font-mono text-emerald-500">+{fmtMoney(stats.inflows)}</strong></div>
                <div>Saídas: <strong className="font-mono text-red-500">-{fmtMoney(stats.outflows)}</strong></div>
                <div>Saldo Esperado: <strong className="font-mono text-[#C6A15B]">{fmtMoney(stats.expected)}</strong></div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Valor Contado Fisicamente ({activeCompany.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={countedBalance}
                  onChange={(e) => setCountedBalance(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  required
                />
                <p className={`mt-1 font-mono text-xs font-semibold ${diff === 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  Diferença apurada: {diff >= 0 ? '+' : ''}{fmtMoney(diff)}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Notas de Fecho</label>
                <input
                  type="text"
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>
              <div className="flex justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setCloseCashTarget(null)}
                  className="rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={cashBusy}
                  className="rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b]"
                >
                  Confirmar Fecho de Caixa
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* BANK STATEMENT IMPORT PREVIEW MODAL (BEFORE SAVING) */}
      <Modal
        open={Boolean(importPreview)}
        onClose={() => !confirmingImport && setImportPreview(null)}
        title={
          importPreview
            ? `Pré-visualização do Extrato ${importPreview.result.format.toUpperCase()} — ${importPreview.fileName}`
            : 'Pré-visualização do Extrato'
        }
        subtitle="Verifique os movimentos detetados, duplicados bloqueados e conciliações já existentes preservadas antes de importar."
        size="xl"
      >
        {importPreview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900">
                <p className="text-[10px] uppercase text-zinc-500">Total Lidas</p>
                <p className="font-mono text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  {importPreview.result.totalParsed}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                <p className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Novas a Importar</p>
                <p className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  {importPreview.result.newLines.length}
                </p>
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                <p className="text-[10px] uppercase text-amber-700 dark:text-amber-300">Duplicadas Ignoradas</p>
                <p className="font-mono text-lg font-bold text-amber-600 dark:text-amber-400">
                  {importPreview.result.duplicatesCount}
                </p>
              </div>
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3">
                <p className="text-[10px] uppercase text-indigo-700 dark:text-indigo-300">
                  Conciliações Preservadas
                </p>
                <p className="font-mono text-lg font-bold text-indigo-600 dark:text-indigo-400">
                  {importPreview.result.preservedReconciledCount}
                </p>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Descrição</th>
                    <th className="px-3 py-2 text-right">Valor</th>
                    <th className="px-3 py-2">Estado na Pré-visualização</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {importPreview.result.rows.slice(0, 100).map((row, idx) => (
                    <tr key={`${row.candidate.dedupHash}-${idx}`}>
                      <td className="px-3 py-2 font-mono">{row.candidate.date}</td>
                      <td className="px-3 py-2 max-w-xs truncate">{row.candidate.description}</td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-semibold ${
                          row.candidate.type === 'credit'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-500'
                        }`}
                      >
                        {row.candidate.type === 'credit' ? '+' : '-'}
                        {fmtMoney(row.candidate.amount)}
                      </td>
                      <td className="px-3 py-2">
                        {!row.isDuplicate ? (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Novo movimento
                          </span>
                        ) : row.existingStatus === 'matched' ? (
                          <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                            Duplicado · Já conciliado ({row.existingMatchedRef || 'preservado'})
                          </span>
                        ) : (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            Duplicado · Será ignorado
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button
                type="button"
                disabled={confirmingImport}
                onClick={() => setImportPreview(null)}
                className="rounded-lg border border-zinc-200 px-3.5 py-2 text-xs dark:border-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirmingImport}
                onClick={handleConfirmStatementImport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b5914b] disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {confirmingImport
                  ? 'A importar...'
                  : importPreview.result.newLines.length > 0
                    ? `Confirmar Importação (${importPreview.result.newLines.length} novas)`
                    : 'Fechar (Sem linhas novas)'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
