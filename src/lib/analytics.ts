import {
  BankAccount,
  Client,
  Contract,
  DepositRecord,
  FleetDocument,
  ForecastHorizon,
  MaintenanceOrder,
  RealTimeAlert,
  Transaction,
  TvdeEarning,
  Vehicle,
} from '../types/erp';

export type PeriodWindow = 'day' | 'week' | 'month' | 'year';

function parseDateStr(str?: string): Date | null {
  if (!str) return null;
  const d = new Date(str.length === 10 ? `${str}T00:00:00` : str);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function getPeriodBounds(period: PeriodWindow, referenceDate = new Date()) {
  const now = new Date(referenceDate);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (period === 'week') {
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
  } else if (period === 'month') {
    start.setDate(1);
  } else if (period === 'year') {
    start.setMonth(0, 1);
  }

  const durationMs = end.getTime() - start.getTime() + 1;
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);
  prevStart.setHours(0, 0, 0, 0);

  return { start, end, prevStart, prevEnd };
}

function isInRange(dateStr: string | undefined, start: Date, end: Date): boolean {
  const d = parseDateStr(dateStr);
  if (!d) return false;
  return d >= start && d <= end;
}

export function calcDeltaPercent(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export interface PlateProfitability {
  vehicleId: string;
  plate: string;
  brandModel: string;
  revenue: number;
  expenses: number;
  profit: number;
  kmDriven: number;
  costPerKm: number;
}

export interface DriverRevenue {
  driverId: string;
  driverName: string;
  uberRevenue: number;
  boltRevenue: number;
  otherRevenue: number;
  totalRevenue: number;
  entriesCount: number;
}

export interface ExecutiveMetrics {
  dailyRevenue: number;
  weeklyRevenue: number;
  monthlyRevenue: number;
  annualRevenue: number;
  periodRevenue: number;
  prevPeriodRevenue: number;
  periodRevenueDelta: number | null;
  periodExpenses: number;
  prevPeriodExpenses: number;
  periodExpensesDelta: number | null;
  netProfit: number;
  prevNetProfit: number;
  netProfitDelta: number | null;
  bankBalance: number;
  cashFlowNet: number;
  receivablesTotal: number;
  receivablesList: Transaction[];
  payablesTotal: number;
  payablesList: Transaction[];
  overdueClientsList: Client[];
  overdueReceivablesList: Transaction[];
  fleetAvailable: Vehicle[];
  fleetRented: Vehicle[];
  fleetReserved: Vehicle[];
  fleetMaintenance: Vehicle[];
  fleetForSale: Vehicle[];
  occupancyRate: number;
  profitabilityByPlate: PlateProfitability[];
  averageCostPerKm: number;
  totalKmTracked: number;
  revenueByDriver: DriverRevenue[];
  uberTotal: number;
  boltTotal: number;
  uberBoltTotal: number;
  fuelExpenses: number;
  fuelList: Transaction[];
  tollsExpenses: number;
  tollsList: Transaction[];
  insuranceExpenses: number;
  insuranceList: Transaction[];
  financingExpenses: number;
  financingList: Transaction[];
  pendingDepositsTotal: number;
  pendingDepositsContracts: Contract[];
  expiringContracts: Contract[];
  expiringDocuments: FleetDocument[];
  alerts: RealTimeAlert[];
  forecasts: ForecastHorizon[];
  cashflowChartData: { label: string; income: number; expense: number; net: number }[];
  expenseBreakdown: { key: string; amount: number }[];
}

export function computeLocalForecasts(
  currentBankBalance: number,
  contracts: Contract[],
  transactions: Transaction[]
): ForecastHorizon[] {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  return [30, 60, 90].map((horizonDays) => {
    const horizonEnd = new Date(now);
    horizonEnd.setDate(horizonEnd.getDate() + horizonDays);

    let scheduledReceivables = 0;
    let scheduledPayables = 0;
    const contributingTxIds: string[] = [];

    for (const tx of transactions) {
      if (tx.status !== 'pending' && tx.status !== 'overdue') continue;
      if (tx.category === 'deposit') continue; // Cauções reembolsáveis não entram na faturação prevista
      const due = parseDateStr(tx.dueDate);
      if (!due || due > horizonEnd) continue;
      const openAmt = Math.max(0, tx.amount + (tx.interestAmount || 0) - (tx.discountAmount || 0) - (tx.paidAmount || 0));
      if (tx.type === 'income') {
        scheduledReceivables += openAmt;
      } else {
        scheduledPayables += openAmt;
      }
      contributingTxIds.push(tx.id);
    }

    let recurringContractRevenue = 0;
    const contributingContractIds: string[] = [];

    for (const c of contracts) {
      if (c.status !== 'active' && c.status !== 'reserved') continue;
      const start = parseDateStr(c.startDate);
      const end = parseDateStr(c.endDate);
      if (!start || !end) continue;
      const overlapStart = start > now ? start : now;
      const overlapEnd = end < horizonEnd ? end : horizonEnd;
      if (overlapEnd < overlapStart) continue;

      const overlapDays =
        Math.ceil((overlapEnd.getTime() - overlapStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
      const dailyEq =
        c.billingCycle === 'daily'
          ? c.rateAmount
          : c.billingCycle === 'weekly'
            ? c.rateAmount / 7
            : c.rateAmount / 30;
      recurringContractRevenue += dailyEq * overlapDays;
      contributingContractIds.push(c.id);
    }

    const totalProjectedInflow = scheduledReceivables + recurringContractRevenue;
    const totalProjectedOutflow = scheduledPayables;
    const netDelta = totalProjectedInflow - totalProjectedOutflow;
    return {
      horizonDays,
      scheduledReceivables: Math.round(scheduledReceivables * 100) / 100,
      recurringContractRevenue: Math.round(recurringContractRevenue * 100) / 100,
      totalProjectedInflow: Math.round(totalProjectedInflow * 100) / 100,
      totalProjectedOutflow: Math.round(totalProjectedOutflow * 100) / 100,
      netDelta: Math.round(netDelta * 100) / 100,
      projectedBalance: Math.round((currentBankBalance + netDelta) * 100) / 100,
      contributingTxIds,
      contributingContractIds,
    };
  });
}

export function computeExecutiveMetrics(params: {
  period: PeriodWindow;
  vehicles: Vehicle[];
  clients: Client[];
  contracts: Contract[];
  bankAccounts: BankAccount[];
  transactions: Transaction[];
  tvdeEarnings: TvdeEarning[];
  documents: FleetDocument[];
  maintenances: MaintenanceOrder[];
  deposits?: DepositRecord[];
}): ExecutiveMetrics {
  const {
    period,
    vehicles,
    clients,
    contracts,
    bankAccounts,
    transactions,
    tvdeEarnings,
    documents,
    deposits = [],
  } = params;

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const dayBounds = getPeriodBounds('day', now);
  const weekBounds = getPeriodBounds('week', now);
  const monthBounds = getPeriodBounds('month', now);
  const yearBounds = getPeriodBounds('year', now);
  const activeBounds = getPeriodBounds(period, now);

  // Regra contabilística obrigatória (Secção 11): Não contabilizar cauções reembolsáveis como faturação!
  const paidIncome = transactions.filter(
    (t) => t.type === 'income' && t.status === 'paid' && t.category !== 'deposit'
  );
  const paidExpenses = transactions.filter(
    (t) => t.type === 'expense' && t.status === 'paid' && t.category !== 'deposit'
  );

  const sumInBounds = (list: Transaction[], s: Date, e: Date) =>
    list
      .filter((t) => isInRange(t.paidDate || t.date, s, e))
      .reduce((acc, t) => acc + t.amount, 0);

  const dailyRevenue = sumInBounds(paidIncome, dayBounds.start, dayBounds.end);
  const weeklyRevenue = sumInBounds(paidIncome, weekBounds.start, weekBounds.end);
  const monthlyRevenue = sumInBounds(paidIncome, monthBounds.start, monthBounds.end);
  const annualRevenue = sumInBounds(paidIncome, yearBounds.start, yearBounds.end);

  const periodRevenue = sumInBounds(paidIncome, activeBounds.start, activeBounds.end);
  const prevPeriodRevenue = sumInBounds(paidIncome, activeBounds.prevStart, activeBounds.prevEnd);
  const periodExpenses = sumInBounds(paidExpenses, activeBounds.start, activeBounds.end);
  const prevPeriodExpenses = sumInBounds(paidExpenses, activeBounds.prevStart, activeBounds.prevEnd);

  const netProfit = periodRevenue - periodExpenses;
  const prevNetProfit = prevPeriodRevenue - prevPeriodExpenses;

  const bankBalance = bankAccounts
    .filter((b) => b.active)
    .reduce((acc, b) => acc + b.currentBalance, 0);

  const cashFlowNet = paidIncome.reduce((a, t) => a + t.amount, 0) - paidExpenses.reduce((a, t) => a + t.amount, 0);

  const isOverdueTx = (t: Transaction) => {
    if (t.status === 'overdue') return true;
    if (t.status === 'pending') {
      const due = parseDateStr(t.dueDate);
      return Boolean(due && due < today);
    }
    return false;
  };

  const receivablesList = transactions.filter(
    (t) =>
      t.type === 'income' &&
      t.category !== 'deposit' &&
      (t.status === 'pending' || t.status === 'overdue')
  );
  const receivablesTotal = receivablesList.reduce(
    (acc, t) => acc + Math.max(0, t.amount + (t.interestAmount || 0) - (t.discountAmount || 0) - (t.paidAmount || 0)),
    0
  );

  const payablesList = transactions.filter(
    (t) =>
      t.type === 'expense' &&
      t.category !== 'deposit' &&
      (t.status === 'pending' || t.status === 'overdue')
  );
  const payablesTotal = payablesList.reduce(
    (acc, t) => acc + Math.max(0, t.amount + (t.interestAmount || 0) - (t.discountAmount || 0) - (t.paidAmount || 0)),
    0
  );

  const overdueReceivablesList = receivablesList.filter(isOverdueTx);
  const overdueClientIds = new Set(overdueReceivablesList.map((t) => t.clientId).filter(Boolean));
  const overdueClientsList = clients.filter(
    (c) => c.status === 'overdue' || overdueClientIds.has(c.id)
  );

  // Fleet status slices (12 statuses)
  const fleetAvailable = vehicles.filter((v) => v.status === 'available');
  const fleetRented = vehicles.filter((v) =>
    ['rented', 'tvde', 'uber_eats', 'slot'].includes(v.status)
  );
  const fleetReserved = vehicles.filter((v) => v.status === 'reserved');
  const fleetMaintenance = vehicles.filter(
    (v) => v.status === 'maintenance' || v.status === 'damaged'
  );
  const fleetForSale = vehicles.filter((v) => v.status === 'for_sale');

  const operationalFleetCount = vehicles.filter(
    (v) => v.status !== 'sold' && v.status !== 'for_sale' && v.status !== 'inactive'
  ).length;
  const occupancyRate =
    operationalFleetCount > 0
      ? ((fleetRented.length + fleetReserved.length) / operationalFleetCount) * 100
      : 0;

  // Expenses by category
  const validExpenses = transactions.filter((t) => t.type === 'expense' && t.status !== 'cancelled');
  const fuelList = validExpenses.filter((t) => t.category === 'fuel');
  const tollsList = validExpenses.filter((t) => t.category === 'tolls');
  const insuranceList = validExpenses.filter((t) => t.category === 'insurance');
  const financingList = validExpenses.filter((t) => t.category === 'financing');

  const fuelExpenses = fuelList.reduce((a, t) => a + t.amount, 0);
  const tollsExpenses = tollsList.reduce((a, t) => a + t.amount, 0);
  const insuranceExpenses = insuranceList.reduce((a, t) => a + t.amount, 0);
  const financingExpenses = financingList.reduce((a, t) => a + t.amount, 0);

  // Profitability by Plate & Cost per Km
  const profitabilityByPlate: PlateProfitability[] = vehicles.map((v) => {
    const revTx = transactions
      .filter(
        (t) =>
          t.vehicleId === v.id &&
          t.type === 'income' &&
          t.category !== 'deposit' &&
          t.status !== 'cancelled'
      )
      .reduce((a, t) => a + t.amount, 0);
    const revTvde = tvdeEarnings
      .filter((e) => e.vehicleId === v.id)
      .reduce((a, e) => a + e.netAmount, 0);
    // Avoid double-counting if user already settled TVDE as tx; keep clear net sum of distinct sources
    const txHasTvdeForVehicle = transactions.some(
      (t) =>
        t.vehicleId === v.id &&
        (t.category === 'tvde_uber' || t.category === 'tvde_bolt') &&
        t.status !== 'cancelled'
    );
    const revenue = txHasTvdeForVehicle ? revTx : revTx + revTvde;

    const expenses = validExpenses
      .filter((t) => t.vehicleId === v.id)
      .reduce((a, t) => a + t.amount, 0);

    const kmDriven = Math.max(0, v.currentKm - (v.initialKm ?? 0));
    const costPerKm = kmDriven > 0 ? expenses / kmDriven : 0;

    return {
      vehicleId: v.id,
      plate: v.plate,
      brandModel: `${v.brand} ${v.model}`,
      revenue,
      expenses,
      profit: revenue - expenses,
      kmDriven,
      costPerKm,
    };
  });

  profitabilityByPlate.sort((a, b) => b.profit - a.profit);

  const totalKmTracked = profitabilityByPlate.reduce((a, p) => a + p.kmDriven, 0);
  const totalVehicleExpenses = profitabilityByPlate.reduce((a, p) => a + p.expenses, 0);
  const averageCostPerKm = totalKmTracked > 0 ? totalVehicleExpenses / totalKmTracked : 0;

  // TVDE Uber & Bolt + Revenue per driver
  const driverMap = new Map<string, DriverRevenue>();
  let uberTotal = 0;
  let boltTotal = 0;

  for (const e of tvdeEarnings) {
    if (e.platform === 'uber') uberTotal += e.netAmount;
    else if (e.platform === 'bolt') boltTotal += e.netAmount;

    const existing = driverMap.get(e.driverId) || {
      driverId: e.driverId,
      driverName: e.driverName,
      uberRevenue: 0,
      boltRevenue: 0,
      otherRevenue: 0,
      totalRevenue: 0,
      entriesCount: 0,
    };
    if (e.platform === 'uber') existing.uberRevenue += e.netAmount;
    else if (e.platform === 'bolt') existing.boltRevenue += e.netAmount;
    else existing.otherRevenue += e.netAmount;
    existing.totalRevenue += e.netAmount;
    existing.entriesCount += 1;
    driverMap.set(e.driverId, existing);
  }

  // Also include direct rental/tvde transactions linked to drivers if no TVDE settlement exists
  if (tvdeEarnings.length === 0) {
    for (const t of transactions) {
      if (t.type !== 'income' || t.status === 'cancelled') continue;
      if (t.category === 'tvde_uber') uberTotal += t.amount;
      if (t.category === 'tvde_bolt') boltTotal += t.amount;
      if (t.clientId && t.clientName) {
        const existing = driverMap.get(t.clientId) || {
          driverId: t.clientId,
          driverName: t.clientName,
          uberRevenue: 0,
          boltRevenue: 0,
          otherRevenue: 0,
          totalRevenue: 0,
          entriesCount: 0,
        };
        if (t.category === 'tvde_uber') existing.uberRevenue += t.amount;
        else if (t.category === 'tvde_bolt') existing.boltRevenue += t.amount;
        else existing.otherRevenue += t.amount;
        existing.totalRevenue += t.amount;
        existing.entriesCount += 1;
        driverMap.set(t.clientId, existing);
      }
    }
  }

  const revenueByDriver = Array.from(driverMap.values()).sort(
    (a, b) => b.totalRevenue - a.totalRevenue
  );
  const uberBoltTotal = uberTotal + boltTotal;

  // Pending Deposits (Dedicated Gestão de Cauções + Contracts without dedicated deposit record)
  const pendingDepositsContracts = contracts.filter(
    (c) => c.depositAmount > 0 && (c.depositStatus === 'held' || c.depositStatus === 'pending')
  );
  const activeDepositRecords = deposits.filter(
    (d) => d.status === 'pre_authorized' || d.status === 'held' || d.status === 'partial_refund'
  );
  const linkedContractIds = new Set(deposits.map((d) => d.contractId).filter(Boolean));
  const unlinkedContractsDepositSum = pendingDepositsContracts
    .filter((c) => !linkedContractIds.has(c.id))
    .reduce((a, c) => a + c.depositAmount, 0);
  const pendingDepositsTotal =
    activeDepositRecords.reduce((a, d) => a + (d.remainingAmount ?? d.amount), 0) +
    unlinkedContractsDepositSum;

  // Expiring Contracts (next 15 days or past endDate while still active)
  const in15Days = new Date(today);
  in15Days.setDate(in15Days.getDate() + 15);
  const expiringContracts = contracts.filter((c) => {
    if (c.status !== 'active') return false;
    const end = parseDateStr(c.endDate);
    return Boolean(end && end <= in15Days);
  });

  // Expiring Documents (next 30 days or already expired)
  const in30Days = new Date(today);
  in30Days.setDate(in30Days.getDate() + 30);
  const expiringDocuments = documents.filter((doc) => {
    const exp = parseDateStr(doc.expiryDate);
    return Boolean(exp && exp <= in30Days);
  });

  // Real-time Alerts Engine
  const alerts: RealTimeAlert[] = [];

  for (const tx of overdueReceivablesList) {
    alerts.push({
      id: `alert-rec-${tx.id}`,
      severity: 'critical',
      category: 'financial',
      title: `Recebimento em atraso: ${tx.clientName || tx.reference}`,
      detail: `${tx.description} (vencimento ${tx.dueDate})`,
      date: tx.dueDate,
      amount: tx.amount,
      targetModule: 'finance',
      targetFilter: { status: 'overdue', type: 'income' },
      targetRecordId: tx.id,
    });
  }

  for (const tx of payablesList.filter(isOverdueTx)) {
    alerts.push({
      id: `alert-pay-${tx.id}`,
      severity: 'critical',
      category: 'financial',
      title: `Pagamento em atraso: ${tx.reference}`,
      detail: `${tx.description} (vencimento ${tx.dueDate})`,
      date: tx.dueDate,
      amount: tx.amount,
      targetModule: 'finance',
      targetFilter: { status: 'overdue', type: 'expense' },
      targetRecordId: tx.id,
    });
  }

  for (const acc of bankAccounts.filter((b) => b.active && b.currentBalance < 0)) {
    alerts.push({
      id: `alert-bank-${acc.id}`,
      severity: 'critical',
      category: 'financial',
      title: `Saldo bancário negativo: ${acc.name}`,
      detail: `${acc.bankName} — saldo atual abaixo de zero`,
      amount: acc.currentBalance,
      targetModule: 'treasury',
      targetRecordId: acc.id,
    });
  }

  for (const c of expiringContracts) {
    const end = parseDateStr(c.endDate);
    const isPast = Boolean(end && end < today);
    alerts.push({
      id: `alert-contract-${c.id}`,
      severity: isPast ? 'critical' : 'warning',
      category: 'contract',
      title: `Contrato ${c.contractNumber} (${c.vehiclePlate})`,
      detail: `${c.clientName} — término em ${c.endDate}`,
      date: c.endDate,
      amount: c.totalValue,
      targetModule: 'contracts',
      targetFilter: { status: 'active' },
      targetRecordId: c.id,
    });
  }

  for (const doc of expiringDocuments) {
    const exp = parseDateStr(doc.expiryDate);
    const isExpired = Boolean(exp && exp < today);
    alerts.push({
      id: `alert-doc-${doc.id}`,
      severity: isExpired ? 'critical' : 'warning',
      category: 'document',
      title: `${doc.title} (${doc.entityLabel})`,
      detail: isExpired ? `Expirado em ${doc.expiryDate}` : `Vence em ${doc.expiryDate}`,
      date: doc.expiryDate,
      targetModule: 'documents',
      targetRecordId: doc.id,
    });
  }

  for (const dep of activeDepositRecords) {
    const exp = parseDateStr(dep.expectedRefundDate);
    if (exp && exp <= today) {
      alerts.push({
        id: `alert-dep-rec-${dep.id}`,
        severity: 'warning',
        category: 'deposit',
        title: `Devolução de caução prevista: ${dep.depositNumber}`,
        detail: `${dep.clientName} (${dep.vehiclePlate || '—'}) — prevista para ${dep.expectedRefundDate}`,
        date: dep.expectedRefundDate,
        amount: dep.remainingAmount,
        targetModule: 'deposits',
        targetRecordId: dep.id,
      });
    }
  }

  for (const c of pendingDepositsContracts) {
    if (c.status === 'completed' && !linkedContractIds.has(c.id)) {
      alerts.push({
        id: `alert-dep-${c.id}`,
        severity: 'warning',
        category: 'deposit',
        title: `Caução por regularizar: ${c.contractNumber}`,
        detail: `${c.clientName} (${c.vehiclePlate}) — contrato concluído com caução retida`,
        amount: c.depositAmount,
        targetModule: 'deposits',
        targetRecordId: c.id,
      });
    }
  }

  alerts.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return rank[a.severity] - rank[b.severity];
  });

  // Cashflow Chart Series (Last 6 months real data)
  const cashflowChartData: { label: string; income: number; expense: number; net: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const mStart = new Date(d.getFullYear(), d.getMonth(), 1);
    const mEnd = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    const inc = sumInBounds(paidIncome, mStart, mEnd);
    const exp = sumInBounds(paidExpenses, mStart, mEnd);
    const label = d.toLocaleDateString('pt-PT', { month: 'short', year: '2-digit' });
    cashflowChartData.push({ label, income: inc, expense: exp, net: inc - exp });
  }

  // Expense breakdown
  const catTotals = new Map<string, number>();
  for (const t of validExpenses) {
    catTotals.set(t.category, (catTotals.get(t.category) || 0) + t.amount);
  }
  const expenseBreakdown = Array.from(catTotals.entries())
    .map(([key, amount]) => ({ key, amount }))
    .sort((a, b) => b.amount - a.amount);

  const forecasts = computeLocalForecasts(bankBalance, contracts, transactions);

  return {
    dailyRevenue,
    weeklyRevenue,
    monthlyRevenue,
    annualRevenue,
    periodRevenue,
    prevPeriodRevenue,
    periodRevenueDelta: calcDeltaPercent(periodRevenue, prevPeriodRevenue),
    periodExpenses,
    prevPeriodExpenses,
    periodExpensesDelta: calcDeltaPercent(periodExpenses, prevPeriodExpenses),
    netProfit,
    prevNetProfit,
    netProfitDelta: calcDeltaPercent(netProfit, prevNetProfit),
    bankBalance,
    cashFlowNet,
    receivablesTotal,
    receivablesList,
    payablesTotal,
    payablesList,
    overdueClientsList,
    overdueReceivablesList,
    fleetAvailable,
    fleetRented,
    fleetReserved,
    fleetMaintenance,
    fleetForSale,
    occupancyRate,
    profitabilityByPlate,
    averageCostPerKm,
    totalKmTracked,
    revenueByDriver,
    uberTotal,
    boltTotal,
    uberBoltTotal,
    fuelExpenses,
    fuelList,
    tollsExpenses,
    tollsList,
    insuranceExpenses,
    insuranceList,
    financingExpenses,
    financingList,
    pendingDepositsTotal,
    pendingDepositsContracts,
    expiringContracts,
    expiringDocuments,
    alerts,
    forecasts,
    cashflowChartData,
    expenseBreakdown,
  };
}
