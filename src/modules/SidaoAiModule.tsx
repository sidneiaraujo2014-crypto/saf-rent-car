import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileSearch,
  Fuel,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../lib/format';
import { AiActionProposal } from '../types/erp';

const QUICK_PROMPTS = [
  'Quanto lucrei este mês?',
  'Qual viatura dá mais lucro?',
  'Qual viatura está a dar prejuízo?',
  'Quem está com pagamentos atrasados?',
  'Quanto tenho para pagar esta semana?',
  'Quanto tenho para receber?',
  'Quanto gastei na GALP?',
  'Qual motorista consome mais combustível?',
  'Qual viatura precisa de manutenção?',
  'Quanto recebi da Uber e Bolt?',
  'Qual o resultado financeiro da empresa?',
  'Quanto tenho em cauções para devolver?',
  'Qual viatura devo avaliar para venda?',
];

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  dataSources?: string[];
  alerts?: string[];
  suggestedAction?: {
    title: string;
    category: AiActionProposal['category'];
    summary: string;
    proposedChanges: string;
    estimatedImpactAmount?: number;
    targetRecordLabel?: string;
  } | null;
  proposalSubmitted?: boolean;
  timestamp: string;
}

interface DocAnalysisResult {
  documentType?: string;
  issuerName?: string;
  issuerTaxId?: string;
  documentNumber?: string;
  documentDate?: string;
  dueDate?: string;
  vehiclePlate?: string;
  netAmount?: number;
  vatAmount?: number;
  totalAmount?: number;
  suggestedSncCode?: string;
  suggestedSncName?: string;
  suggestedCostCenter?: string;
  summary?: string;
  confidence?: number;
}

export const SidaoAiModule: React.FC = () => {
  const {
    activeCompany,
    userProfile,
    customRoles,
    currentRole,
    isAdmin,
    hasPermission,
    getIdToken,
    vehicles,
    clients,
    contracts,
    transactions,
    bankAccounts,
    tvdeEarnings,
    driverSettlements,
    maintenances,
    deposits,
    invoices,
    integrationRecords,
    insurancePolicies,
    trafficFinesTolls,
    aiProposals,
    saveAiActionProposal,
    reviewAiActionProposal,
  } = useErp();

  const currency = activeCompany.currency || 'EUR';
  const canSeeFinancials =
    hasPermission('finance', 'view_financials') || hasPermission('dashboard', 'view_financials');
  const canApprove = isAdmin || hasPermission('sidao_ai', 'approve');

  const [activeTab, setActiveTab] = useState<'chat' | 'analytics' | 'ocr' | 'approvals'>('chat');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Olá! Sou o SIDÃO EM AÇÃO, o assistente executivo de IA da ${activeCompany.tradeName || 'SAF Rent a Car'}. Consulto apenas os dados reais autorizados do seu ERP, cito sempre a origem dos números e submeto qualquer alteração financeira ou contratual à sua aprovação humana.`,
      dataSources: ['Motor ERP em Tempo Real', `Perfil ativo: ${currentRole.name}`],
      timestamp: new Date().toISOString(),
    },
  ]);

  // Document AI analysis state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docFileName, setDocFileName] = useState('');
  const [docResult, setDocResult] = useState<DocAnalysisResult | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

  // ==================== DETERMINISTIC REAL-TIME INTELLIGENCE ENGINE ====================
  const intelligence = useMemo(() => {
    const now = new Date();
    const currentMonth = now.toISOString().slice(0, 7);
    const todayStr = now.toISOString().slice(0, 10);
    const weekLater = new Date(now);
    weekLater.setDate(weekLater.getDate() + 7);
    const weekLaterStr = weekLater.toISOString().slice(0, 10);

    const isMonth = (d?: string) => Boolean(d && d.startsWith(currentMonth));

    const monthIncome = transactions
      .filter((t) => t.type === 'income' && t.status !== 'cancelled' && isMonth(t.competenceDate || t.date))
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const monthExpense = transactions
      .filter((t) => t.type === 'expense' && t.status !== 'cancelled' && isMonth(t.competenceDate || t.date))
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const totalIncome = transactions
      .filter((t) => t.type === 'income' && t.status !== 'cancelled')
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const totalExpense = transactions
      .filter((t) => t.type === 'expense' && t.status !== 'cancelled')
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);

    const bankTotal = bankAccounts.reduce((acc, b) => acc + (Number(b.currentBalance) || 0), 0);

    const payablesThisWeek = transactions.filter(
      (t) =>
        t.type === 'expense' &&
        (t.status === 'pending' || t.status === 'overdue') &&
        (t.dueDate || t.date) <= weekLaterStr
    );
    const receivablesPending = transactions.filter(
      (t) => t.type === 'income' && (t.status === 'pending' || t.status === 'overdue')
    );
    const overdueClients = transactions.filter(
      (t) => t.type === 'income' && (t.status === 'overdue' || (t.status === 'pending' && (t.dueDate || t.date) < todayStr))
    );

    const galpSpendTx = transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          `${t.description} ${t.supplierName || ''} ${t.reference || ''}`.toLowerCase().includes('galp')
      )
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    const galpSpendInt = integrationRecords
      .filter((r) => r.platform === 'galp' && !r.linkedTransactionId)
      .reduce((acc, r) => acc + Math.abs(Number(r.netAmount) || 0), 0);
    const galpTotal = Math.round((galpSpendTx + galpSpendInt) * 100) / 100;

    // Driver fuel consumption
    const driverFuelMap = new Map<string, number>();
    for (const s of driverSettlements) {
      const fuel = (Number(s.fuelPrioCost) || 0) + (Number(s.fuelGalpCost) || 0) + (Number(s.electricChargingCost) || 0);
      if (fuel > 0) {
        driverFuelMap.set(s.driverName, (driverFuelMap.get(s.driverName) || 0) + fuel);
      }
    }
    for (const r of integrationRecords) {
      if ((r.platform === 'prio' || r.platform === 'galp') && r.driverName) {
        driverFuelMap.set(r.driverName, (driverFuelMap.get(r.driverName) || 0) + Math.abs(Number(r.netAmount) || 0));
      }
    }
    const driverFuelRanking = Array.from(driverFuelMap.entries())
      .map(([driverName, fuelSpend]) => ({ driverName, fuelSpend: Math.round(fuelSpend * 100) / 100 }))
      .sort((a, b) => b.fuelSpend - a.fuelSpend);

    // Uber & Bolt earnings
    const uberTotal = tvdeEarnings
      .filter((e) => e.platform === 'uber' || e.platform === 'uber_eats')
      .reduce((acc, e) => acc + (Number(e.netAmount) || 0), 0);
    const boltTotal = tvdeEarnings
      .filter((e) => e.platform === 'bolt')
      .reduce((acc, e) => acc + (Number(e.netAmount) || 0), 0);

    // Refundable deposits pending return
    const refundableDeposits = deposits
      .filter((d) => ['held', 'pre_authorized', 'retained', 'partial_refund'].includes(d.status))
      .reduce((acc, d) => acc + Math.max(0, (Number(d.amount) || 0) - (Number(d.refundedAmount) || 0) - (Number(d.deductedAmount) || 0)), 0);

    // Vehicle profitability & maintenance & sale candidates
    const vehicleStats = vehicles.map((v) => {
      const rev =
        transactions
          .filter((t) => t.type === 'income' && t.status !== 'cancelled' && (t.vehicleId === v.id || t.vehiclePlate === v.plate))
          .reduce((acc, t) => acc + (Number(t.amount) || 0), 0) +
        tvdeEarnings
          .filter((e) => e.status !== 'settled' && (e.vehicleId === v.id || e.vehiclePlate === v.plate))
          .reduce((acc, e) => acc + (Number(e.netAmount) || 0), 0);
      const exp =
        transactions
          .filter((t) => t.type === 'expense' && t.status !== 'cancelled' && (t.vehicleId === v.id || t.vehiclePlate === v.plate))
          .reduce((acc, t) => acc + (Number(t.amount) || 0), 0) +
        maintenances
          .filter((m) => !m.linkedTransactionId && (m.vehicleId === v.id || m.vehiclePlate === v.plate))
          .reduce((acc, m) => acc + (Number(m.cost) || 0), 0);
      const profit = Math.round((rev - exp) * 100) / 100;
      const openMaint = maintenances.filter(
        (m) => (m.vehicleId === v.id || m.vehiclePlate === v.plate) && m.status !== 'completed'
      ).length;
      const kmToRevision =
        v.nextServiceKm && v.currentKm ? v.nextServiceKm - v.currentKm : null;
      const needsMaintenance =
        openMaint > 0 ||
        (kmToRevision !== null && kmToRevision <= 2000) ||
        (v.inspectionExpiry ? v.inspectionExpiry <= weekLaterStr : false);
      const suggestedDailyRate = Math.max(
        25,
        Math.round(((Number(v.monthlyInstallment) || 450) * 1.45) / 22)
      );
      return {
        id: v.id,
        plate: v.plate,
        label: `${v.brand} ${v.model} (${v.year})`,
        status: v.status,
        mileage: v.currentKm || 0,
        revenue: Math.round(rev * 100) / 100,
        expense: Math.round(exp * 100) / 100,
        profit,
        openMaint,
        kmToRevision,
        needsMaintenance,
        suggestedDailyRate,
        saleCandidateReason:
          profit < 0
            ? `Prejuízo acumulado (${formatCurrency(profit, currency)})`
            : (v.currentKm || 0) >= 220000
              ? `Quilometragem elevada (${(v.currentKm || 0).toLocaleString()} km)`
              : null,
      };
    });

    // Abnormal expenses detection (> mean + 1.8 * stdDev)
    const expenseAmounts = transactions
      .filter((t) => t.type === 'expense' && t.status !== 'cancelled' && Number(t.amount) > 0)
      .map((t) => Number(t.amount));
    const meanExp =
      expenseAmounts.length > 0
        ? expenseAmounts.reduce((a, b) => a + b, 0) / expenseAmounts.length
        : 0;
    const variance =
      expenseAmounts.length > 1
        ? expenseAmounts.reduce((acc, val) => acc + Math.pow(val - meanExp, 2), 0) / expenseAmounts.length
        : 0;
    const stdDev = Math.sqrt(variance);
    const abnormalThreshold = meanExp + Math.max(250, stdDev * 1.8);
    const abnormalExpenses = transactions
      .filter((t) => t.type === 'expense' && t.status !== 'cancelled' && Number(t.amount) > abnormalThreshold)
      .slice(0, 8);

    // Duplicate payment detection
    const dupMap = new Map<string, typeof transactions>();
    for (const t of transactions) {
      if (t.status === 'cancelled') continue;
      const key = `${t.type}|${(Number(t.amount) || 0).toFixed(2)}|${t.date}|${(t.supplierName || t.clientName || t.description.slice(0, 20)).toLowerCase()}`;
      const list = dupMap.get(key) || [];
      list.push(t);
      dupMap.set(key, list);
    }
    const duplicateGroups = Array.from(dupMap.values()).filter((g) => g.length > 1);

    // Consistency alerts
    const inconsistencyAlerts: string[] = [];
    for (const v of vehicles) {
      if (v.status === 'available' || v.status === 'rented' || v.status === 'tvde' || v.status === 'uber_eats') {
        const hasPol = insurancePolicies.some((p) => p.vehicleId === v.id && p.status !== 'expired' && p.status !== 'cancelled');
        if (!hasPol) {
          inconsistencyAlerts.push(`Viatura ${v.plate} (${v.status}) sem apólice de seguro ativa registada.`);
        }
      }
    }
    if (duplicateGroups.length > 0) {
      inconsistencyAlerts.push(`Detetados ${duplicateGroups.length} grupos de possíveis movimentos duplicados no Financeiro.`);
    }
    const pendingFines = trafficFinesTolls.filter((f) => f.status === 'received').length;
    if (pendingFines > 0) {
      inconsistencyAlerts.push(`${pendingFines} multas/portagens por identificar ou autorizar cobrança.`);
    }

    // 30/60/90d cash flow forecast
    const makeForecast = (days: number) => {
      const end = new Date(now);
      end.setDate(end.getDate() + days);
      const endStr = end.toISOString().slice(0, 10);
      const inflow = transactions
        .filter((t) => t.type === 'income' && (t.status === 'pending' || t.status === 'overdue') && (t.dueDate || t.date) <= endStr)
        .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
      const outflow = transactions
        .filter((t) => t.type === 'expense' && (t.status === 'pending' || t.status === 'overdue') && (t.dueDate || t.date) <= endStr)
        .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
      const activeContractMonthly = contracts
        .filter((c) => c.status === 'active' || c.status === 'reserved')
        .reduce((acc, c) => {
          const daily =
            c.billingCycle === 'daily'
              ? Number(c.rateAmount) || 0
              : c.billingCycle === 'weekly'
                ? (Number(c.rateAmount) || 0) / 7
                : (Number(c.rateAmount) || 0) / 30;
          return acc + daily * days;
        }, 0);
      const projectedIn = Math.round((inflow + activeContractMonthly) * 100) / 100;
      const projectedOut = Math.round(outflow * 100) / 100;
      return {
        days,
        projectedIn,
        projectedOut,
        projectedBalance: Math.round((bankTotal + projectedIn - projectedOut) * 100) / 100,
      };
    };

    return {
      currentMonth,
      monthIncome: Math.round(monthIncome * 100) / 100,
      monthExpense: Math.round(monthExpense * 100) / 100,
      monthProfit: Math.round((monthIncome - monthExpense) * 100) / 100,
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100,
      totalProfit: Math.round((totalIncome - totalExpense) * 100) / 100,
      bankTotal: Math.round(bankTotal * 100) / 100,
      payablesThisWeekTotal: Math.round(payablesThisWeek.reduce((a, t) => a + (Number(t.amount) || 0), 0) * 100) / 100,
      payablesThisWeekCount: payablesThisWeek.length,
      receivablesPendingTotal: Math.round(receivablesPending.reduce((a, t) => a + (Number(t.amount) || 0), 0) * 100) / 100,
      overdueClients: overdueClients.map((t) => ({
        client: t.clientName || t.description,
        amount: Number(t.amount) || 0,
        dueDate: t.dueDate || t.date,
        reference: t.reference,
      })),
      galpTotal,
      driverFuelRanking,
      uberTotal: Math.round(uberTotal * 100) / 100,
      boltTotal: Math.round(boltTotal * 100) / 100,
      refundableDeposits: Math.round(refundableDeposits * 100) / 100,
      vehicleStats,
      topProfitVehicles: [...vehicleStats].sort((a, b) => b.profit - a.profit).slice(0, 6),
      lossVehicles: vehicleStats.filter((v) => v.profit < 0).sort((a, b) => a.profit - b.profit),
      maintenanceNeeded: vehicleStats.filter((v) => v.needsMaintenance),
      saleCandidates: vehicleStats.filter((v) => Boolean(v.saleCandidateReason)),
      abnormalExpenses,
      duplicateGroups,
      inconsistencyAlerts,
      forecasts: [makeForecast(30), makeForecast(60), makeForecast(90)],
      counts: {
        vehicles: vehicles.length,
        clients: clients.length,
        contracts: contracts.length,
        invoices: invoices.length,
        transactions: transactions.length,
      },
    };
  }, [
    transactions,
    bankAccounts,
    integrationRecords,
    driverSettlements,
    tvdeEarnings,
    deposits,
    vehicles,
    maintenances,
    insurancePolicies,
    trafficFinesTolls,
    contracts,
    clients.length,
    invoices.length,
    currency,
  ]);

  const sendQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    setErrorMsg(null);

    const userMsg: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setLoading(true);

    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');

      const contextSnapshot = {
        company: {
          legalName: activeCompany.companyName,
          tradeName: activeCompany.tradeName,
          currency,
        },
        counts: intelligence.counts,
        financialSummary: {
          currentMonth: intelligence.currentMonth,
          monthIncome: intelligence.monthIncome,
          monthExpense: intelligence.monthExpense,
          monthProfit: intelligence.monthProfit,
          totalIncome: intelligence.totalIncome,
          totalExpense: intelligence.totalExpense,
          totalProfit: intelligence.totalProfit,
          bankBalanceTotal: intelligence.bankTotal,
        },
        payablesThisWeek: {
          total: intelligence.payablesThisWeekTotal,
          count: intelligence.payablesThisWeekCount,
        },
        receivablesPending: {
          total: intelligence.receivablesPendingTotal,
        },
        overdueClients: intelligence.overdueClients.slice(0, 20),
        galpSpendTotal: intelligence.galpTotal,
        driverFuelRanking: intelligence.driverFuelRanking.slice(0, 15),
        uberAndBoltRevenue: {
          uberAndEats: intelligence.uberTotal,
          bolt: intelligence.boltTotal,
          combined: Math.round((intelligence.uberTotal + intelligence.boltTotal) * 100) / 100,
        },
        depositsSummary: {
          refundableDepositsToReturn: intelligence.refundableDeposits,
          activeDepositsCount: deposits.filter((d) => ['received', 'pre_authorized', 'retained'].includes(d.status)).length,
        },
        vehicleProfitability: intelligence.vehicleStats.slice(0, 40),
        maintenanceNeeded: intelligence.maintenanceNeeded.slice(0, 20),
        saleCandidates: intelligence.saleCandidates.slice(0, 15),
        cashFlowForecast: intelligence.forecasts,
        inconsistencyAlerts: intelligence.inconsistencyAlerts,
        duplicatePaymentGroupsCount: intelligence.duplicateGroups.length,
      };

      const resp = await fetch('/api/ai/sidao', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question: trimmed,
          roleId: userProfile?.role || 'employee',
          customRoles,
          companyName: activeCompany.tradeName || activeCompany.companyName,
          currency,
          contextSnapshot,
          history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = (await resp.json()) as {
        ok?: boolean;
        answer?: string;
        dataSources?: string[];
        alerts?: string[];
        suggestedAction?: ChatTurn['suggestedAction'];
        error?: string;
      };

      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `Erro HTTP ${resp.status}`);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.answer || 'Sem resposta.',
          dataSources: data.dataSources || [],
          alerts: data.alerts || [],
          suggestedAction: data.suggestedAction || null,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao consultar SIDÃO EM AÇÃO.';
      setErrorMsg(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: `Não foi possível concluir a consulta: ${msg}`,
          dataSources: ['Erro de ligação / configuração servidor'],
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitProposalFromChat = async (turn: ChatTurn) => {
    if (!turn.suggestedAction) return;
    await saveAiActionProposal({
      title: turn.suggestedAction.title,
      category: turn.suggestedAction.category,
      summary: turn.suggestedAction.summary,
      dataSources: turn.dataSources || ['SIDÃO EM AÇÃO'],
      proposedChanges: turn.suggestedAction.proposedChanges,
      estimatedImpactAmount: turn.suggestedAction.estimatedImpactAmount || 0,
      requestedBy: userProfile?.displayName || 'SIDÃO EM AÇÃO',
      status: 'pending_approval',
    });
    setMessages((prev) =>
      prev.map((m) => (m.id === turn.id ? { ...m, proposalSubmitted: true } : m))
    );
  };

  const handleAnalyzeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocError(null);
    setDocResult(null);
    setDocFileName(file.name);
    setAnalyzingDoc(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão inválida.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = String(reader.result || '');
          const idx = str.indexOf(',');
          resolve(idx >= 0 ? str.slice(idx + 1) : str);
        };
        reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
        reader.readAsDataURL(file);
      });

      const resp = await fetch('/api/ai/analyze-document', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mimeType: file.type || 'application/pdf',
          base64,
          fileName: file.name,
          roleId: userProfile?.role || 'employee',
          customRoles,
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; analysis?: DocAnalysisResult; error?: string };
      if (!resp.ok || !json.ok || !json.analysis) {
        throw new Error(json.error || 'Não foi possível analisar o documento.');
      }
      setDocResult(json.analysis);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Erro na análise do documento.');
    } finally {
      setAnalyzingDoc(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const pendingApprovalsCount = aiProposals.filter((p) => p.status === 'pending_approval').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900 text-[#C6A15B] dark:bg-[#C6A15B] dark:text-zinc-950">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              SIDÃO EM AÇÃO — Inteligência Artificial SAF
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Assistente executivo via Gemini no servidor · Respeita RBAC ({currentRole.name}) · Cita origem dos dados · Requer aprovação humana.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium ${
              canSeeFinancials
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {canSeeFinancials ? 'RBAC: Acesso Financeiro Autorizado' : 'RBAC: Dados Financeiros Restritos'}
          </span>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
        {[
          { id: 'chat', label: 'Assistente SIDÃO EM AÇÃO', icon: Sparkles },
          { id: 'analytics', label: 'Previsões, Anomalias & Rentabilidade', icon: TrendingUp },
          { id: 'ocr', label: 'Leitura Inteligente & Classificação SNC', icon: FileSearch },
          {
            id: 'approvals',
            label: `Aprovações Humanas${pendingApprovalsCount > 0 ? ` (${pendingApprovalsCount})` : ''}`,
            icon: ShieldAlert,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                activeTab === tab.id
                  ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CONVERSATIONAL AI */}
      {activeTab === 'chat' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col rounded-xl border border-zinc-200 bg-white lg:col-span-8 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: '540px' }}>
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                        : 'border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.text}</div>

                    {m.dataSources && m.dataSources.length > 0 && (
                      <div className="mt-3 border-t border-zinc-200 pt-2 text-[11px] text-zinc-500 dark:border-zinc-800">
                        <span className="font-semibold uppercase tracking-wider">Origem dos dados: </span>
                        {m.dataSources.join(' · ')}
                      </div>
                    )}

                    {m.alerts && m.alerts.length > 0 && (
                      <div className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        {m.alerts.map((al, i) => (
                          <div key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>{al}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {m.suggestedAction && (
                      <div className="mt-3 rounded-lg border border-[#C6A15B]/50 bg-[#C6A15B]/10 p-3 text-xs">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          Ação Sugerida (Requer Aprovação Humana): {m.suggestedAction.title}
                        </div>
                        <p className="mt-1 text-zinc-600 dark:text-zinc-300">{m.suggestedAction.summary}</p>
                        <p className="mt-1 font-mono text-[11px] text-zinc-500">{m.suggestedAction.proposedChanges}</p>
                        <div className="mt-2">
                          {m.proposalSubmitted ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Submetido para fila de aprovação humana
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSubmitProposalFromChat(m)}
                              className="rounded-md bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#b59049]"
                            >
                              Submeter para Aprovação
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#C6A15B]" />
                  SIDÃO EM AÇÃO a analisar os dados reais do ERP...
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion(question);
              }}
              className="flex items-center gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800"
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Pergunte ao SIDÃO EM AÇÃO em linguagem natural..."
                className="flex-1 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
              />
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#b59049] disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Perguntar
              </button>
            </form>
          </div>

          {/* 13 Executive Quick Prompts */}
          <div className="rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900/70">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Perguntas Rápidas Executivas (13)
            </h3>
            <div className="space-y-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => sendQuestion(q)}
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-left text-xs font-medium text-zinc-700 transition hover:border-[#C6A15B] hover:bg-[#C6A15B]/10 dark:border-zinc-800 dark:text-zinc-300"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PREDICTIVE ANALYTICS & ANOMALIES */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* Cash Flow Forecast 30/60/90 */}
          {canSeeFinancials ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {intelligence.forecasts.map((f) => (
                <div key={f.days} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Previsão Fluxo de Caixa · {f.days} Dias
                  </div>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatCurrency(f.projectedBalance, currency)}
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-zinc-500">
                    <span className="text-emerald-600">Entradas: +{formatCurrency(f.projectedIn, currency)}</span>
                    <span className="text-rose-600">Saídas: -{formatCurrency(f.projectedOut, currency)}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              Previsões financeiras ocultadas de acordo com as permissões do perfil {currentRole.name}.
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Profitability & Sale Evaluation */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Rentabilidade & Sugestão de Preço Diário por Viatura
                </h3>
                <TrendingUp className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="space-y-2">
                {intelligence.topProfitVehicles.length === 0 ? (
                  <p className="text-xs text-zinc-500">Sem viaturas registadas ainda.</p>
                ) : (
                  intelligence.topProfitVehicles.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg border border-zinc-100 px-3 py-2 text-xs dark:border-zinc-800"
                    >
                      <div>
                        <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{v.plate}</span>{' '}
                        <span className="text-zinc-500">{v.label}</span>
                        <div className="text-[11px] text-zinc-500">
                          Tarifa diária sugerida: <strong className="font-mono">{formatCurrency(v.suggestedDailyRate, currency)}/dia</strong>
                        </div>
                      </div>
                      {canSeeFinancials && (
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            v.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {formatCurrency(v.profit, currency)}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Maintenance Forecast & Fuel Consumption */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Previsão de Manutenção & Consumo de Combustível
                </h3>
                <Wrench className="h-4 w-4 text-amber-500" />
              </div>
              <div className="space-y-2">
                {intelligence.maintenanceNeeded.length === 0 ? (
                  <p className="text-xs text-emerald-600">Nenhuma viatura em alerta crítico de manutenção/revisão.</p>
                ) : (
                  intelligence.maintenanceNeeded.slice(0, 6).map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/70 bg-amber-50/40 px-3 py-2 text-xs dark:border-amber-900/50 dark:bg-amber-950/20"
                    >
                      <span>
                        <strong className="font-mono">{v.plate}</strong> · {v.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-amber-700 dark:text-amber-300">
                          {v.openMaint > 0 ? `${v.openMaint} OS aberta(s)` : v.kmToRevision !== null ? `${v.kmToRevision} km p/ revisão` : 'Inspeção próxima'}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await saveAiActionProposal({
                              title: `Agendar revisão preventiva ${v.plate}`,
                              category: 'maintenance',
                              summary: `Alerta preditivo de manutenção para ${v.plate} (${v.label}) com ${v.mileage.toLocaleString()} km.`,
                              dataSources: ['Motor Preditivo Frota/Oficina'],
                              proposedChanges: `Criar Ordem de Serviço preventiva para ${v.plate} e atualizar agenda da Oficina.`,
                              estimatedImpactAmount: 0,
                              requestedBy: userProfile?.displayName || 'SIDÃO EM AÇÃO',
                              status: 'pending_approval',
                            });
                            setApprovalNotice(`Proposta de revisão preventiva para ${v.plate} enviada para a fila de aprovações.`);
                            setActiveTab('approvals');
                          }}
                          className="rounded bg-amber-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-amber-700"
                        >
                          Propor OS
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {intelligence.driverFuelRanking.length > 0 && (
                <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                    <Fuel className="h-3.5 w-3.5 text-[#C6A15B]" /> Top Consumo Combustível (Motoristas)
                  </div>
                  {intelligence.driverFuelRanking.slice(0, 4).map((d) => (
                    <div key={d.driverName} className="flex justify-between py-1 text-xs">
                      <span>{d.driverName}</span>
                      <span className="font-mono font-semibold">{formatCurrency(d.fuelSpend, currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Abnormal Expenses & Duplicate Payments */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Despesas Anormais & Pagamentos Duplicados
                </h3>
                <TrendingDown className="h-4 w-4 text-rose-500" />
              </div>
              {canSeeFinancials ? (
                <div className="space-y-2 text-xs">
                  {intelligence.abnormalExpenses.length === 0 && intelligence.duplicateGroups.length === 0 ? (
                    <p className="text-emerald-600">Sem despesas anormais nem duplicados detetados no momento.</p>
                  ) : (
                    <>
                      {intelligence.abnormalExpenses.map((tx) => (
                        <div key={tx.id} className="flex justify-between rounded-lg bg-rose-50 px-3 py-2 text-rose-800 dark:bg-rose-950/30 dark:text-rose-300">
                          <span>Anomalia: {tx.description.slice(0, 55)} ({tx.date})</span>
                          <span className="font-mono font-bold">{formatCurrency(tx.amount, currency)}</span>
                        </div>
                      ))}
                      {intelligence.duplicateGroups.map((grp, idx) => (
                        <div key={idx} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                          Possível duplicado ({grp.length}x): {grp[0].description.slice(0, 50)} ·{' '}
                          <strong className="font-mono">{formatCurrency(grp[0].amount, currency)}</strong> em {grp[0].date}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-500">Acesso financeiro restrito.</p>
              )}
            </div>

            {/* Inconsistency Alerts */}
            <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Alertas de Inconsistências & Viaturas p/ Avaliar Venda
                </h3>
                <AlertTriangle className="h-4 w-4 text-amber-500" />
              </div>
              <div className="space-y-2 text-xs">
                {intelligence.inconsistencyAlerts.map((al, idx) => (
                  <div key={idx} className="rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-300">
                    {al}
                  </div>
                ))}
                {intelligence.saleCandidates.map((v) => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                    <span>
                      Avaliar venda <strong className="font-mono">{v.plate}</strong> ({v.label}) — {v.saleCandidateReason}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await saveAiActionProposal({
                          title: `Colocar viatura ${v.plate} para venda`,
                          category: 'pricing',
                          summary: `Candidata a alienação (${v.saleCandidateReason}).`,
                          dataSources: ['Análise de Rentabilidade por Matrícula'],
                          proposedChanges: `Alterar estado da viatura ${v.plate} para "Para Venda" (for_sale) após aprovação.`,
                          estimatedImpactAmount: Math.abs(v.profit),
                          requestedBy: userProfile?.displayName || 'SIDÃO EM AÇÃO',
                          status: 'pending_approval',
                        });
                        setApprovalNotice(`Proposta de avaliação para venda de ${v.plate} enviada para a fila de aprovações.`);
                        setActiveTab('approvals');
                      }}
                      className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-[#C6A15B] dark:text-zinc-950"
                    >
                      Propor Venda
                    </button>
                  </div>
                ))}
                {intelligence.inconsistencyAlerts.length === 0 && intelligence.saleCandidates.length === 0 && (
                  <p className="text-emerald-600">Sem inconsistências operacionais detetadas.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INTELLIGENT DOCUMENT OCR & SNC CLASSIFICATION */}
      {activeTab === 'ocr' && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900/70">
          <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Leitura Inteligente de Faturas/Documentos & Sugestão Contabilística SNC
          </h3>
          <p className="mt-1 text-xs text-zinc-500">
            Carregue uma fatura, recibo ou documento (PDF, JPG, PNG ou WebP). O SIDÃO EM AÇÃO extrai os dados via Gemini no servidor e sugere a classificação SNC e centro de custo sujeitos a aprovação.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={handleAnalyzeFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={analyzingDoc}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#C6A15B] px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#b59049] disabled:opacity-50"
            >
              {analyzingDoc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {analyzingDoc ? 'A analisar documento...' : 'Carregar Documento (PDF / Imagem)'}
            </button>
            {docFileName && <span className="text-xs text-zinc-500">Ficheiro: {docFileName}</span>}
          </div>

          {docError && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
              {docError}
            </div>
          )}

          {docResult && (
            <div className="mt-5 space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-zinc-500">Tipo Documento:</span>
                  <div className="font-semibold">{docResult.documentType || '—'}</div>
                </div>
                <div>
                  <span className="text-zinc-500">Emitente / NIF:</span>
                  <div className="font-semibold">
                    {docResult.issuerName || '—'} {docResult.issuerTaxId ? `(${docResult.issuerTaxId})` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Nº / Data:</span>
                  <div className="font-mono font-semibold">
                    {docResult.documentNumber || '—'} · {docResult.documentDate || '—'}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Total / IVA:</span>
                  <div className="font-mono font-semibold text-[#C6A15B]">
                    {formatCurrency(Number(docResult.totalAmount) || 0, currency)} (IVA {formatCurrency(Number(docResult.vatAmount) || 0, currency)})
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Conta SNC Sugerida:</span>
                  <div className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    {docResult.suggestedSncCode || '62'} — {docResult.suggestedSncName || 'Classificação SNC'}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">Centro de Custo:</span>
                  <div className="font-semibold">{docResult.suggestedCostCenter || 'Administração'}</div>
                </div>
              </div>
              {docResult.summary && <p className="text-xs text-zinc-600 dark:text-zinc-400">{docResult.summary}</p>}
              <button
                type="button"
                onClick={() =>
                  saveAiActionProposal({
                    title: `Classificar ${docResult.documentType || 'Documento'} ${docResult.documentNumber || docFileName}`,
                    category: 'accounting',
                    summary: `Emitente ${docResult.issuerName || 'N/D'} · Total ${formatCurrency(Number(docResult.totalAmount) || 0, currency)}`,
                    dataSources: [`Leitura IA: ${docFileName}`],
                    proposedChanges: `Classificar na conta SNC ${docResult.suggestedSncCode || '62'} (${docResult.suggestedSncName || ''}) · Centro de Custo: ${docResult.suggestedCostCenter || 'Administração'}`,
                    estimatedImpactAmount: Number(docResult.totalAmount) || 0,
                    requestedBy: userProfile?.displayName || 'SIDÃO EM AÇÃO',
                    status: 'pending_approval',
                  })
                }
                className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-[#C6A15B] dark:text-zinc-950"
              >
                Submeter Sugestão Contabilística para Aprovação
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: HUMAN APPROVALS QUEUE */}
      {activeTab === 'approvals' && (
        <div className="space-y-3">
          {approvalNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
              {approvalNotice}
            </div>
          )}
          {aiProposals.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70">
              Nenhuma proposta submetida pelo SIDÃO EM AÇÃO ainda. Todas as sugestões financeiras ou contratuais passam obrigatoriamente por esta fila antes de qualquer execução.
            </div>
          ) : (
            aiProposals.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                        {p.category}
                      </span>
                      <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">{p.title}</h4>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{p.summary}</p>
                    <p className="mt-1 font-mono text-xs text-zinc-500">{p.proposedChanges}</p>
                    <div className="mt-2 text-[11px] text-zinc-500">
                      Origem: {(p.dataSources || []).join(' · ')} · Submetido por: {p.requestedBy}
                    </div>
                    {p.reviewNotes && (
                      <div className="mt-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        Nota de Revisão: {p.reviewNotes}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {p.status === 'pending_approval' ? (
                      canApprove ? (
                        <>
                          <button
                            onClick={async () => {
                              const summary = await reviewAiActionProposal(
                                p.id,
                                'approved',
                                'Aprovado e executado pela administração',
                                true
                              );
                              setApprovalNotice(summary || 'Proposta aprovada e executada no ERP.');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#b59049]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Aprovar & Executar
                          </button>
                          <button
                            onClick={async () => {
                              await reviewAiActionProposal(p.id, 'approved', 'Aprovado pela administração', false);
                              setApprovalNotice('Proposta marcada como aprovada (sem ação automática).');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            Apenas Aprovar
                          </button>
                          <button
                            onClick={async () => {
                              await reviewAiActionProposal(p.id, 'rejected', 'Rejeitado pela administração', false);
                              setApprovalNotice('Proposta rejeitada e registada na auditoria.');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Rejeitar
                          </button>
                        </>
                      ) : (
                        <span className="text-xs font-medium text-amber-600">Aguarda Admin</span>
                      )
                    ) : (
                      <span
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                          p.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        }`}
                      >
                        {p.status === 'approved' ? `Aprovada (${p.reviewedBy || ''})` : `Rejeitada (${p.reviewedBy || ''})`}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
