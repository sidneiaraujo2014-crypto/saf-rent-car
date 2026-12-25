import type {
  DepositRecord,
  DreLineItem,
  DrePeriodKind,
  DreReport,
  DreSourceRecord,
  DreVehicleProfitabilityRow,
  InvoiceDocument,
  JournalEntry,
  MaintenanceOrder,
  OperationType,
  Transaction,
  TvdeEarning,
  Vehicle,
} from '../types/erp.ts';
import { prorateAmountForPeriod } from './smartFinanceEngine.ts';
import type { MultiMonthProrationRule } from './smartFinanceEngine.ts';

export interface DreFilters {
  periodKind: DrePeriodKind;
  referenceDate: string; // YYYY-MM-DD
  companyId?: string;
  branchId?: string;
  vehiclePlate?: string;
  driverId?: string;
  clientId?: string;
  costCenterId?: string;
  operationType?: OperationType | 'all';
  prorationRule?: MultiMonthProrationRule;
}

export function getDrePeriodRange(periodKind: DrePeriodKind, referenceDateStr: string): { start: string; end: string } {
  const ref = new Date(`${referenceDateStr.slice(0, 10)}T12:00:00`);
  const safeRef = Number.isNaN(ref.getTime()) ? new Date() : ref;
  const y = safeRef.getFullYear();
  const m = safeRef.getMonth();
  const d = safeRef.getDate();

  const fmt = (dt: Date) => dt.toISOString().slice(0, 10);

  if (periodKind === 'day') {
    const dayStr = fmt(new Date(y, m, d));
    return { start: dayStr, end: dayStr };
  }
  if (periodKind === 'week') {
    const dow = safeRef.getDay();
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const start = new Date(y, m, d + mondayOffset);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { start: fmt(start), end: fmt(end) };
  }
  if (periodKind === 'month') {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return { start: fmt(start), end: fmt(end) };
  }
  if (periodKind === 'quarter') {
    const qStartMonth = Math.floor(m / 3) * 3;
    const start = new Date(y, qStartMonth, 1);
    const end = new Date(y, qStartMonth + 3, 0);
    return { start: fmt(start), end: fmt(end) };
  }
  // year
  return { start: `${y}-01-01`, end: `${y}-12-31` };
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function inDateRange(dateStr: string | undefined, start: string, end: string): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= start && d <= end;
}

function inferOperationType(category: string, explicit?: OperationType): OperationType {
  if (explicit) return explicit;
  if (category === 'rental') return 'rental';
  if (category === 'tvde_uber' || category === 'tvde_bolt') return 'tvde';
  if (category === 'tvde_eats') return 'uber_eats';
  if (category === 'vehicle_sale' || category === 'cost_of_sold_vehicles') return 'vehicle_sale';
  if (category === 'workshop_income' || category === 'maintenance' || category === 'tires' || category === 'parts') return 'workshop';
  return 'admin';
}

function extractNetAndVat(tx: Transaction): { net: number; vat: number; gross: number } {
  const gross = round2(tx.amount);
  if (typeof tx.netAmount === 'number' && tx.netAmount >= 0) {
    const vat = typeof tx.vatAmount === 'number' ? round2(tx.vatAmount) : round2(Math.max(0, gross - tx.netAmount));
    return { net: round2(tx.netAmount), vat, gross };
  }
  if (typeof tx.vatRate === 'number' && tx.vatRate > 0) {
    const net = round2(gross / (1 + tx.vatRate / 100));
    return { net, vat: round2(gross - net), gross };
  }
  return { net: gross, vat: 0, gross };
}

export interface ComputeDreInput {
  filters: DreFilters;
  invoices: InvoiceDocument[];
  transactions: Transaction[];
  journalEntries: JournalEntry[];
  maintenances: MaintenanceOrder[];
  tvdeEarnings: TvdeEarning[];
  deposits: DepositRecord[];
  vehicles: Vehicle[];
}

export function computeSmartDre(input: ComputeDreInput): DreReport {
  const { filters, invoices, transactions, journalEntries, maintenances, tvdeEarnings, deposits, vehicles } = input;
  const { start, end } = getDrePeriodRange(filters.periodKind, filters.referenceDate);
  const prorationRule: MultiMonthProrationRule = filters.prorationRule || 'prorate_by_days';

  const buckets: Record<string, { value: number; sources: DreSourceRecord[] }> = {
    rev_rental: { value: 0, sources: [] },
    rev_tvde: { value: 0, sources: [] },
    rev_uber_eats: { value: 0, sources: [] },
    rev_sales: { value: 0, sources: [] },
    rev_workshop: { value: 0, sources: [] },
    rev_other: { value: 0, sources: [] },
    discounts_returns: { value: 0, sources: [] },
    direct_cost: { value: 0, sources: [] },
    cost_of_sold_vehicles: { value: 0, sources: [] },
    fuel: { value: 0, sources: [] },
    tolls: { value: 0, sources: [] },
    insurance: { value: 0, sources: [] },
    maintenance: { value: 0, sources: [] },
    tires: { value: 0, sources: [] },
    salaries: { value: 0, sources: [] },
    commissions: { value: 0, sources: [] },
    admin_expenses: { value: 0, sources: [] },
    depreciation: { value: 0, sources: [] },
    financial_expenses: { value: 0, sources: [] },
    income_tax: { value: 0, sources: [] },
  };

  const pushBucket = (key: string, amount: number, src: DreSourceRecord) => {
    if (!buckets[key] || Math.abs(amount) < 0.005) return;
    buckets[key].value = round2(buckets[key].value + amount);
    buckets[key].sources.push(src);
  };

  const matchesCommonFilters = (rec: {
    branchId?: string;
    vehiclePlate?: string;
    driverId?: string;
    clientId?: string;
    costCenterId?: string;
    operationType?: OperationType;
  }): boolean => {
    if (filters.branchId && filters.branchId !== 'all' && rec.branchId && rec.branchId !== filters.branchId) {
      return false;
    }
    if (filters.vehiclePlate && filters.vehiclePlate !== 'all' && (rec.vehiclePlate || '') !== filters.vehiclePlate) {
      return false;
    }
    if (filters.driverId && filters.driverId !== 'all' && (rec.driverId || '') !== filters.driverId) {
      return false;
    }
    if (filters.clientId && filters.clientId !== 'all' && (rec.clientId || '') !== filters.clientId) {
      return false;
    }
    if (filters.costCenterId && filters.costCenterId !== 'all' && (rec.costCenterId || '') !== filters.costCenterId) {
      return false;
    }
    if (filters.operationType && filters.operationType !== 'all' && rec.operationType !== filters.operationType) {
      return false;
    }
    return true;
  };

  let deduplicatedCount = 0;
  const accountedInvoiceIds = new Set<string>();
  const accountedTxIds = new Set<string>();

  // 1. INVOICES (Revenue by competence, excluding quotes, proformas, receipts, guides, drafts, cancelled)
  const revenueDocTypes = new Set(['invoice', 'invoice_receipt', 'debit_note', 'credit_note']);
  for (const inv of invoices) {
    if (inv.status === 'draft' || inv.status === 'cancelled') continue;
    if (!revenueDocTypes.has(inv.docType)) continue;
    const compDate = inv.competenceDate || inv.issueDate;
    if (!inDateRange(compDate, start, end)) continue;

    const opType = inv.operationType || (inv.contractNumber ? 'rental' : 'other');
    if (
      !matchesCommonFilters({
        branchId: inv.branchId,
        vehiclePlate: inv.vehiclePlate,
        driverId: inv.driverId,
        clientId: inv.clientId,
        costCenterId: inv.costCenterId,
        operationType: opType,
      })
    ) {
      continue;
    }

    accountedInvoiceIds.add(inv.id);
    if (inv.linkedTransactionId) accountedTxIds.add(inv.linkedTransactionId);

    if (inv.docType === 'credit_note') {
      pushBucket('discounts_returns', inv.subtotalNet, {
        id: `inv_${inv.id}`,
        sourceType: 'invoice',
        targetModule: 'invoicing',
        recordId: inv.id,
        reference: inv.documentNumber,
        date: inv.issueDate,
        competenceDate: compDate,
        description: `Nota de Crédito — ${inv.clientName}`,
        entityName: inv.clientName,
        vehiclePlate: inv.vehiclePlate,
        costCenterName: inv.costCenterName,
        grossAmount: inv.totalGross,
        vatAmount: inv.totalVat,
        netImpact: -inv.subtotalNet,
        note: inv.fiscalMode === 'demo_test' ? 'Modo de testes' : undefined,
      });
      continue;
    }

    // Track invoice-level discounts if any
    if (inv.totalDiscount > 0) {
      pushBucket('discounts_returns', inv.totalDiscount, {
        id: `inv_disc_${inv.id}`,
        sourceType: 'invoice',
        targetModule: 'invoicing',
        recordId: inv.id,
        reference: inv.documentNumber,
        date: inv.issueDate,
        competenceDate: compDate,
        description: `Desconto comercial em ${inv.documentNumber}`,
        entityName: inv.clientName,
        vehiclePlate: inv.vehiclePlate,
        costCenterName: inv.costCenterName,
        grossAmount: inv.totalDiscount,
        vatAmount: 0,
        netImpact: -inv.totalDiscount,
      });
    }

    // Allocate line items net totals (before discount? subtotalNet already has discount removed; we add gross-of-discount to revenue line so Net Revenue = Gross Revenue - Discounts)
    for (const item of inv.items || []) {
      const baseBeforeDisc = round2(item.quantity * item.unitPrice);
      const cat = item.dreCategory || (opType === 'tvde' ? 'tvde_uber' : opType === 'uber_eats' ? 'tvde_eats' : opType === 'vehicle_sale' ? 'vehicle_sale' : opType === 'workshop' ? 'workshop_income' : 'rental');
      let targetKey = 'rev_other';
      if (cat === 'rental') targetKey = 'rev_rental';
      else if (cat === 'tvde_uber' || cat === 'tvde_bolt') targetKey = 'rev_tvde';
      else if (cat === 'tvde_eats') targetKey = 'rev_uber_eats';
      else if (cat === 'vehicle_sale') targetKey = 'rev_sales';
      else if (cat === 'workshop_income') targetKey = 'rev_workshop';

      pushBucket(targetKey, baseBeforeDisc, {
        id: `inv_${inv.id}_${item.id}`,
        sourceType: 'invoice',
        targetModule: 'invoicing',
        recordId: inv.id,
        reference: inv.documentNumber,
        date: inv.issueDate,
        competenceDate: compDate,
        description: item.description,
        entityName: inv.clientName,
        vehiclePlate: inv.vehiclePlate,
        costCenterName: inv.costCenterName,
        grossAmount: item.grossTotal,
        vatAmount: item.vatAmount,
        netImpact: baseBeforeDisc,
      });
    }
  }

  // 2. TRANSACTIONS (Competence date + multi-month proration + costAllocations + skipping deposits & invoice duplicates + splitting Financing Capital vs Interest + fleet_asset destination!)
  let financingPrincipalOutflow = 0;
  for (const tx of transactions) {
    if (tx.status === 'cancelled') continue;
    if (tx.category === 'deposit') continue; // NEVER count refundable deposits in DRE
    // Vehicle purchase destined for Fleet Asset (Ativo Fixo Tangível) is capitalized on Balance Sheet and enters DRE via Depreciation.
    // Parts entering Stock Inventory (Inventários) are excluded on purchase and enter DRE when consumed in a workshop work order.
    if (
      tx.type === 'expense' &&
      (tx.assetDestination === 'fleet_asset' || tx.assetDestination === 'stock_inventory')
    ) {
      continue;
    }

    // Prevent duplication if already counted via InvoiceDocument
    if (tx.invoiceId && accountedInvoiceIds.has(tx.invoiceId)) {
      deduplicatedCount++;
      continue;
    }
    if (accountedTxIds.has(tx.id)) {
      deduplicatedCount++;
      continue;
    }

    const compDate = tx.competenceDate || tx.date;
    const { net: fullNet, vat: fullVat, gross: fullGross } = extractNetAndVat(tx);

    // Multi-month proration for service contracts spanning multiple months
    const periodNet = prorateAmountForPeriod({
      amount: fullNet,
      competenceDate: compDate,
      serviceStartDate: tx.serviceStartDate,
      serviceEndDate: tx.serviceEndDate,
      periodStart: start,
      periodEnd: end,
      rule: prorationRule,
    });
    if (Math.abs(periodNet) < 0.005) continue;

    const prorationRatio = fullNet > 0 ? periodNet / fullNet : 1;
    const net = round2(periodNet);
    const vat = round2(fullVat * prorationRatio);
    const gross = round2(fullGross * prorationRatio);
    const opType = inferOperationType(tx.category, tx.operationType);

    // Handle multi-vehicle / multi-cost-center costAllocations (e.g., consolidated PRIO/GALP fuel invoices!)
    if (tx.type === 'expense' && tx.costAllocations && tx.costAllocations.length > 0) {
      accountedTxIds.add(tx.id);
      const allocTotal = tx.costAllocations.reduce((s, a) => s + (a.amount || 0), 0) || fullGross || 1;
      let expenseKey = 'admin_expenses';
      switch (tx.category) {
        case 'direct_cost':
        case 'purchase':
        case 'parts':
          expenseKey = 'direct_cost';
          break;
        case 'cost_of_sold_vehicles':
          expenseKey = 'cost_of_sold_vehicles';
          break;
        case 'fuel':
          expenseKey = 'fuel';
          break;
        case 'tolls':
          expenseKey = 'tolls';
          break;
        case 'insurance':
          expenseKey = 'insurance';
          break;
        case 'maintenance':
          expenseKey = 'maintenance';
          break;
        case 'tires':
          expenseKey = 'tires';
          break;
        case 'salary':
          expenseKey = 'salaries';
          break;
        case 'commissions':
          expenseKey = 'commissions';
          break;
        case 'depreciation':
          expenseKey = 'depreciation';
          break;
        case 'financing_interest':
          expenseKey = 'financial_expenses';
          break;
        case 'income_tax':
          expenseKey = 'income_tax';
          break;
        default:
          expenseKey = 'admin_expenses';
          break;
      }

      for (const alloc of tx.costAllocations) {
        const share = alloc.amount / allocTotal;
        const allocNet = round2(net * share);
        const allocGross = round2(gross * share);
        const allocVat = round2(vat * share);
        if (
          !matchesCommonFilters({
            branchId: tx.branchId,
            vehiclePlate: alloc.vehiclePlate || tx.vehiclePlate,
            driverId: tx.driverId,
            clientId: tx.clientId,
            costCenterId: alloc.costCenterId || tx.costCenterId,
            operationType: opType,
          })
        ) {
          continue;
        }
        const purchaseTargetId = tx.supplierInvoiceId || (tx.sourceDocType === 'supplier_invoice' ? tx.sourceDocId : undefined);
        pushBucket(expenseKey, allocNet, {
          id: `tx_${tx.id}_${alloc.id}`,
          sourceType: 'transaction',
          targetModule: purchaseTargetId ? 'purchasing' : 'finance',
          recordId: purchaseTargetId || tx.id,
          reference: tx.reference,
          date: tx.date,
          competenceDate: compDate,
          description: `${tx.description}${alloc.vehiclePlate ? ` [${alloc.vehiclePlate}]` : ''}`,
          entityName: tx.supplierName || tx.clientName || tx.driverName,
          vehiclePlate: alloc.vehiclePlate || tx.vehiclePlate,
          costCenterName: alloc.costCenterName || tx.costCenterName,
          grossAmount: allocGross,
          vatAmount: allocVat,
          netImpact: -allocNet,
          note: alloc.notes || 'Rateio por matrícula / centro de custo',
        });
      }
      continue;
    }

    if (
      !matchesCommonFilters({
        branchId: tx.branchId,
        vehiclePlate: tx.vehiclePlate,
        driverId: tx.driverId,
        clientId: tx.clientId,
        costCenterId: tx.costCenterId,
        operationType: opType,
      })
    ) {
      continue;
    }

    accountedTxIds.add(tx.id);

    if (tx.type === 'income') {
      let targetKey = 'rev_other';
      if (tx.category === 'rental') targetKey = 'rev_rental';
      else if (tx.category === 'tvde_uber' || tx.category === 'tvde_bolt') targetKey = 'rev_tvde';
      else if (tx.category === 'tvde_eats') targetKey = 'rev_uber_eats';
      else if (tx.category === 'vehicle_sale') targetKey = 'rev_sales';
      else if (tx.category === 'workshop_income') targetKey = 'rev_workshop';

      pushBucket(targetKey, net, {
        id: `tx_${tx.id}`,
        sourceType: 'transaction',
        targetModule: 'finance',
        recordId: tx.id,
        reference: tx.reference,
        date: tx.date,
        competenceDate: compDate,
        description: tx.description,
        entityName: tx.clientName || tx.driverName,
        vehiclePlate: tx.vehiclePlate,
        costCenterName: tx.costCenterName,
        grossAmount: gross,
        vatAmount: vat,
        netImpact: net,
        note:
          prorationRatio < 0.999
            ? `Receita rateada por competência (${Math.round(prorationRatio * 100)}% do período ${tx.serviceStartDate} → ${tx.serviceEndDate})`
            : undefined,
      });

      if (tx.discountAmount && tx.discountAmount > 0) {
        const discProrated = round2(tx.discountAmount * prorationRatio);
        pushBucket('discounts_returns', discProrated, {
          id: `tx_disc_${tx.id}`,
          sourceType: 'transaction',
          targetModule: 'finance',
          recordId: tx.id,
          reference: tx.reference,
          date: tx.date,
          competenceDate: compDate,
          description: `Desconto concedido — ${tx.description}`,
          entityName: tx.clientName,
          vehiclePlate: tx.vehiclePlate,
          costCenterName: tx.costCenterName,
          grossAmount: discProrated,
          vatAmount: 0,
          netImpact: -discProrated,
        });
      }
      continue;
    }

    // EXPENSE TRANSACTIONS
    if (tx.category === 'financing') {
      // STRICT RULE: Separate Capital (Principal -> Balance Sheet, NOT DRE) vs Interest (DRE Financial Expense)
      const hasExplicitSplit =
        (typeof tx.financingPrincipal === 'number' && tx.financingPrincipal > 0) ||
        (typeof tx.financingInterest === 'number' && tx.financingInterest > 0);
      const principal = hasExplicitSplit
        ? round2((tx.financingPrincipal || 0) * prorationRatio)
        : round2(gross);
      const interest = hasExplicitSplit ? round2((tx.financingInterest || 0) * prorationRatio) : 0;
      financingPrincipalOutflow = round2(financingPrincipalOutflow + principal);

      if (interest > 0) {
        pushBucket('financial_expenses', interest, {
          id: `tx_fin_${tx.id}`,
          sourceType: 'transaction',
          targetModule: 'finance',
          recordId: tx.id,
          reference: tx.reference,
          date: tx.date,
          competenceDate: compDate,
          description: `Juros de financiamento — ${tx.description}`,
          entityName: tx.supplierName,
          vehiclePlate: tx.vehiclePlate,
          costCenterName: tx.costCenterName,
          grossAmount: gross,
          vatAmount: 0,
          netImpact: -interest,
          financingPrincipalExcluded: principal,
          note: `Capital amortizado (${principal.toFixed(2)}) excluído da DRE e refletido no Balanço/Caixa.`,
        });
      }
      continue;
    }

    let expenseKey = 'admin_expenses';
    switch (tx.category) {
      case 'direct_cost':
      case 'purchase':
      case 'parts':
        expenseKey = 'direct_cost';
        break;
      case 'cost_of_sold_vehicles':
        expenseKey = 'cost_of_sold_vehicles';
        break;
      case 'fuel':
        expenseKey = 'fuel';
        break;
      case 'tolls':
        expenseKey = 'tolls';
        break;
      case 'insurance':
        expenseKey = 'insurance';
        break;
      case 'maintenance':
        expenseKey = 'maintenance';
        break;
      case 'tires':
        expenseKey = 'tires';
        break;
      case 'salary':
        expenseKey = 'salaries';
        break;
      case 'commissions':
        expenseKey = 'commissions';
        break;
      case 'depreciation':
        expenseKey = 'depreciation';
        break;
      case 'financing_interest':
        expenseKey = 'financial_expenses';
        break;
      case 'income_tax':
        expenseKey = 'income_tax';
        break;
      default:
        expenseKey = 'admin_expenses';
        break;
    }

    const directPurchaseTargetId = tx.supplierInvoiceId || (tx.sourceDocType === 'supplier_invoice' ? tx.sourceDocId : undefined);
    pushBucket(expenseKey, net, {
      id: `tx_${tx.id}`,
      sourceType: 'transaction',
      targetModule: directPurchaseTargetId ? 'purchasing' : 'finance',
      recordId: directPurchaseTargetId || tx.id,
      reference: tx.reference,
      date: tx.date,
      competenceDate: compDate,
      description: tx.description,
      entityName: tx.supplierName || tx.clientName || tx.driverName,
      vehiclePlate: tx.vehiclePlate,
      costCenterName: tx.costCenterName,
      grossAmount: gross,
      vatAmount: vat,
      netImpact: -net,
    });
  }

  // 3. JOURNAL ENTRIES (Only entries NOT auto-generated from already-counted transactions/invoices, e.g. Depreciations 642, Accruals/Deferrals, Manual SNC adjustments, IRC 812)
  for (const je of journalEntries) {
    if (je.status === 'reversed') continue;
    if (je.sourceRecordId && (accountedTxIds.has(je.sourceRecordId) || accountedInvoiceIds.has(je.sourceRecordId))) {
      deduplicatedCount++;
      continue;
    }
    const compDate = je.competenceDate || je.date;
    if (!inDateRange(compDate, start, end)) continue;

    for (const line of je.lines || []) {
      const code = line.accountCode || '';
      if (!code.startsWith('6') && !code.startsWith('7') && code !== '812') continue;
      if (
        !matchesCommonFilters({
          branchId: je.branchId,
          vehiclePlate: line.vehiclePlate,
          costCenterId: line.costCenterId,
        })
      ) {
        continue;
      }

      if (code.startsWith('7')) {
        const creditNet = round2(line.credit - line.debit);
        if (code.startsWith('728')) {
          pushBucket('discounts_returns', Math.abs(creditNet), {
            id: `je_${je.id}_${line.id}`,
            sourceType: 'journal',
            targetModule: 'accounting',
            recordId: je.id,
            reference: je.entryNumber,
            date: je.date,
            competenceDate: compDate,
            description: `${code} ${line.accountName} — ${je.description}`,
            vehiclePlate: line.vehiclePlate,
            costCenterName: line.costCenterName,
            grossAmount: Math.abs(creditNet),
            vatAmount: 0,
            netImpact: -Math.abs(creditNet),
          });
        } else {
          const revKey = code.startsWith('71')
            ? 'rev_sales'
            : code.startsWith('721')
              ? 'rev_rental'
              : code.startsWith('722')
                ? 'rev_tvde'
                : code.startsWith('723')
                  ? 'rev_uber_eats'
                  : code.startsWith('724')
                    ? 'rev_workshop'
                    : 'rev_other';
          pushBucket(revKey, creditNet, {
            id: `je_${je.id}_${line.id}`,
            sourceType: 'journal',
            targetModule: 'accounting',
            recordId: je.id,
            reference: je.entryNumber,
            date: je.date,
            competenceDate: compDate,
            description: `${code} ${line.accountName} — ${je.description}`,
            vehiclePlate: line.vehiclePlate,
            costCenterName: line.costCenterName,
            grossAmount: creditNet,
            vatAmount: 0,
            netImpact: creditNet,
          });
        }
      } else {
        const debitNet = round2(line.debit - line.credit);
        let expKey = 'admin_expenses';
        if (code.startsWith('61')) expKey = 'cost_of_sold_vehicles';
        else if (code.startsWith('621')) expKey = 'direct_cost';
        else if (code.startsWith('6242')) expKey = 'fuel';
        else if (code.startsWith('625')) expKey = 'tolls';
        else if (code.startsWith('6263')) expKey = 'insurance';
        else if (code.startsWith('6222')) expKey = 'tires';
        else if (code.startsWith('622')) expKey = 'maintenance';
        else if (code.startsWith('631')) expKey = 'salaries';
        else if (code.startsWith('632')) expKey = 'commissions';
        else if (code.startsWith('64')) expKey = 'depreciation';
        else if (code.startsWith('69')) expKey = 'financial_expenses';
        else if (code === '812') expKey = 'income_tax';

        pushBucket(expKey, debitNet, {
          id: `je_${je.id}_${line.id}`,
          sourceType: 'journal',
          targetModule: 'accounting',
          recordId: je.id,
          reference: je.entryNumber,
          date: je.date,
          competenceDate: compDate,
          description: `${code} ${line.accountName} — ${je.description}`,
          vehiclePlate: line.vehiclePlate,
          costCenterName: line.costCenterName,
          grossAmount: debitNet,
          vatAmount: 0,
          netImpact: -debitNet,
        });
      }
    }
  }

  // 4. CHECK MAINTENANCE ORDERS THAT HAVE NO CORRESPONDING FINANCE TRANSACTION (avoid double counting by plate+date+cost)
  for (const m of maintenances) {
    if (m.cost <= 0) continue;
    if (!inDateRange(m.entryDate, start, end)) continue;
    const alreadyInTx = transactions.some(
      (tx) =>
        tx.type === 'expense' &&
        (tx.category === 'maintenance' || tx.category === 'tires') &&
        tx.vehicleId === m.vehicleId &&
        Math.abs(tx.amount - m.cost) < 0.05 &&
        tx.date.slice(0, 10) === m.entryDate.slice(0, 10)
    );
    if (alreadyInTx) {
      deduplicatedCount++;
      continue;
    }
    if (
      !matchesCommonFilters({
        branchId: m.branchId,
        vehiclePlate: m.vehiclePlate,
        operationType: 'workshop',
      })
    ) {
      continue;
    }
    const targetKey = m.type === 'tires' ? 'tires' : 'maintenance';
    pushBucket(targetKey, m.cost, {
      id: `mnt_${m.id}`,
      sourceType: 'maintenance',
      targetModule: 'maintenance',
      recordId: m.id,
      reference: `OF-${m.vehiclePlate}`,
      date: m.entryDate,
      competenceDate: m.entryDate,
      description: `${m.description}${m.workshop ? ` (${m.workshop})` : ''}`,
      entityName: m.workshop,
      vehiclePlate: m.vehiclePlate,
      grossAmount: m.cost,
      vatAmount: 0,
      netImpact: -m.cost,
    });
  }

  // 5. CHECK TVDE EARNINGS NOT ALREADY POSTED AS TRANSACTIONS (avoid double counting)
  for (const tv of tvdeEarnings) {
    if (!inDateRange(tv.periodEnd, start, end)) continue;
    const alreadyInTx = transactions.some(
      (tx) =>
        tx.type === 'income' &&
        (tx.category === 'tvde_uber' || tx.category === 'tvde_bolt' || tx.category === 'tvde_eats') &&
        tx.vehicleId === tv.vehicleId &&
        Math.abs(tx.amount - tv.netAmount) < 0.05 &&
        tx.date.slice(0, 10) === tv.periodEnd.slice(0, 10)
    );
    if (alreadyInTx) {
      deduplicatedCount++;
      continue;
    }
    const opType: OperationType = tv.platform === 'uber_eats' ? 'uber_eats' : 'tvde';
    if (
      !matchesCommonFilters({
        branchId: tv.branchId,
        vehiclePlate: tv.vehiclePlate,
        driverId: tv.driverId,
        operationType: opType,
      })
    ) {
      continue;
    }
    const targetKey = tv.platform === 'uber_eats' ? 'rev_uber_eats' : 'rev_tvde';
    pushBucket(targetKey, tv.netAmount, {
      id: `tvde_${tv.id}`,
      sourceType: 'tvde',
      targetModule: 'tvde',
      recordId: tv.id,
      reference: `${tv.platform.toUpperCase()} ${tv.periodStart}`,
      date: tv.periodEnd,
      competenceDate: tv.periodEnd,
      description: `Fecho ${tv.platform.toUpperCase()} — ${tv.driverName}`,
      entityName: tv.driverName,
      vehiclePlate: tv.vehiclePlate,
      grossAmount: tv.grossAmount,
      vatAmount: 0,
      netImpact: tv.netAmount,
    });
  }

  // ==================== COMPUTE ALL 27 DRE SUBTOTALS ====================
  const grossRevenue = round2(
    buckets.rev_rental.value +
      buckets.rev_tvde.value +
      buckets.rev_uber_eats.value +
      buckets.rev_sales.value +
      buckets.rev_workshop.value +
      buckets.rev_other.value
  );
  const netRevenue = round2(grossRevenue - buckets.discounts_returns.value);
  const grossMargin = round2(netRevenue - buckets.direct_cost.value - buckets.cost_of_sold_vehicles.value);
  const totalOpex = round2(
    buckets.fuel.value +
      buckets.tolls.value +
      buckets.insurance.value +
      buckets.maintenance.value +
      buckets.tires.value +
      buckets.salaries.value +
      buckets.commissions.value +
      buckets.admin_expenses.value
  );
  const ebitda = round2(grossMargin - totalOpex);
  const ebit = round2(ebitda - buckets.depreciation.value);
  const ebt = round2(ebit - buckets.financial_expenses.value);
  const netIncome = round2(ebt - buckets.income_tax.value);
  const netMarginPct = netRevenue > 0 ? round2((netIncome / netRevenue) * 100) : 0;

  const pct = (v: number) => (netRevenue > 0 ? round2((v / netRevenue) * 100) : 0);

  const lines: DreLineItem[] = [
    { key: 'rev_rental', label: 'Receita de alugueres', section: 'revenue', value: buckets.rev_rental.value, pctOfNetRevenue: pct(buckets.rev_rental.value), sources: buckets.rev_rental.sources },
    { key: 'rev_tvde', label: 'Receita TVDE', section: 'revenue', value: buckets.rev_tvde.value, pctOfNetRevenue: pct(buckets.rev_tvde.value), sources: buckets.rev_tvde.sources },
    { key: 'rev_uber_eats', label: 'Receita Uber Eats', section: 'revenue', value: buckets.rev_uber_eats.value, pctOfNetRevenue: pct(buckets.rev_uber_eats.value), sources: buckets.rev_uber_eats.sources },
    { key: 'rev_sales', label: 'Receita de vendas', section: 'revenue', value: buckets.rev_sales.value, pctOfNetRevenue: pct(buckets.rev_sales.value), sources: buckets.rev_sales.sources },
    { key: 'rev_workshop', label: 'Receita de oficina', section: 'revenue', value: buckets.rev_workshop.value, pctOfNetRevenue: pct(buckets.rev_workshop.value), sources: buckets.rev_workshop.sources },
    { key: 'rev_other', label: 'Outras receitas', section: 'revenue', value: buckets.rev_other.value, pctOfNetRevenue: pct(buckets.rev_other.value), sources: buckets.rev_other.sources },
    { key: 'discounts_returns', label: '(-) Descontos e devoluções', section: 'revenue', isDeduction: true, value: -buckets.discounts_returns.value, pctOfNetRevenue: pct(-buckets.discounts_returns.value), sources: buckets.discounts_returns.sources },
    {
      key: 'net_revenue',
      label: '(=) Receita líquida sem IVA',
      section: 'revenue',
      isSubtotal: true,
      value: netRevenue,
      pctOfNetRevenue: netRevenue > 0 ? 100 : 0,
      sources: [
        ...buckets.rev_rental.sources,
        ...buckets.rev_tvde.sources,
        ...buckets.rev_uber_eats.sources,
        ...buckets.rev_sales.sources,
        ...buckets.rev_workshop.sources,
        ...buckets.rev_other.sources,
        ...buckets.discounts_returns.sources,
      ],
    },
    { key: 'direct_cost', label: '(-) Custos diretos', section: 'direct_cost', isDeduction: true, value: -buckets.direct_cost.value, pctOfNetRevenue: pct(-buckets.direct_cost.value), sources: buckets.direct_cost.sources },
    { key: 'cost_of_sold_vehicles', label: '(-) Custo das viaturas vendidas', section: 'direct_cost', isDeduction: true, value: -buckets.cost_of_sold_vehicles.value, pctOfNetRevenue: pct(-buckets.cost_of_sold_vehicles.value), sources: buckets.cost_of_sold_vehicles.sources },
    {
      key: 'gross_margin',
      label: '(=) Margem bruta',
      section: 'direct_cost',
      isSubtotal: true,
      value: grossMargin,
      pctOfNetRevenue: pct(grossMargin),
      sources: [...buckets.direct_cost.sources, ...buckets.cost_of_sold_vehicles.sources],
    },
    { key: 'fuel', label: '(-) Combustíveis', section: 'opex', isDeduction: true, value: -buckets.fuel.value, pctOfNetRevenue: pct(-buckets.fuel.value), sources: buckets.fuel.sources },
    { key: 'tolls', label: '(-) Portagens', section: 'opex', isDeduction: true, value: -buckets.tolls.value, pctOfNetRevenue: pct(-buckets.tolls.value), sources: buckets.tolls.sources },
    { key: 'insurance', label: '(-) Seguros', section: 'opex', isDeduction: true, value: -buckets.insurance.value, pctOfNetRevenue: pct(-buckets.insurance.value), sources: buckets.insurance.sources },
    { key: 'maintenance', label: '(-) Manutenção', section: 'opex', isDeduction: true, value: -buckets.maintenance.value, pctOfNetRevenue: pct(-buckets.maintenance.value), sources: buckets.maintenance.sources },
    { key: 'tires', label: '(-) Pneus', section: 'opex', isDeduction: true, value: -buckets.tires.value, pctOfNetRevenue: pct(-buckets.tires.value), sources: buckets.tires.sources },
    { key: 'salaries', label: '(-) Salários', section: 'opex', isDeduction: true, value: -buckets.salaries.value, pctOfNetRevenue: pct(-buckets.salaries.value), sources: buckets.salaries.sources },
    { key: 'commissions', label: '(-) Comissões', section: 'opex', isDeduction: true, value: -buckets.commissions.value, pctOfNetRevenue: pct(-buckets.commissions.value), sources: buckets.commissions.sources },
    { key: 'admin_expenses', label: '(-) Despesas administrativas', section: 'opex', isDeduction: true, value: -buckets.admin_expenses.value, pctOfNetRevenue: pct(-buckets.admin_expenses.value), sources: buckets.admin_expenses.sources },
    {
      key: 'ebitda',
      label: '(=) EBITDA',
      section: 'ebitda',
      isSubtotal: true,
      value: ebitda,
      pctOfNetRevenue: pct(ebitda),
      sources: [
        ...buckets.fuel.sources,
        ...buckets.tolls.sources,
        ...buckets.insurance.sources,
        ...buckets.maintenance.sources,
        ...buckets.tires.sources,
        ...buckets.salaries.sources,
        ...buckets.commissions.sources,
        ...buckets.admin_expenses.sources,
      ],
    },
    { key: 'depreciation', label: '(-) Depreciações', section: 'depreciation', isDeduction: true, value: -buckets.depreciation.value, pctOfNetRevenue: pct(-buckets.depreciation.value), sources: buckets.depreciation.sources },
    {
      key: 'ebit',
      label: '(=) Resultado operacional (EBIT)',
      section: 'ebit',
      isSubtotal: true,
      value: ebit,
      pctOfNetRevenue: pct(ebit),
      sources: buckets.depreciation.sources,
    },
    { key: 'financial_expenses', label: '(-) Juros e encargos financeiros', section: 'financial', isDeduction: true, value: -buckets.financial_expenses.value, pctOfNetRevenue: pct(-buckets.financial_expenses.value), sources: buckets.financial_expenses.sources },
    {
      key: 'ebt',
      label: '(=) Resultado antes de impostos (EBT)',
      section: 'ebt',
      isSubtotal: true,
      value: ebt,
      pctOfNetRevenue: pct(ebt),
      sources: buckets.financial_expenses.sources,
    },
    { key: 'income_tax', label: '(-) Impostos sobre resultados', section: 'tax', isDeduction: true, value: -buckets.income_tax.value, pctOfNetRevenue: pct(-buckets.income_tax.value), sources: buckets.income_tax.sources },
    {
      key: 'net_income',
      label: '(=) Resultado líquido',
      section: 'net_income',
      isSubtotal: true,
      value: netIncome,
      pctOfNetRevenue: netMarginPct,
      sources: [
        ...buckets.rev_rental.sources,
        ...buckets.rev_tvde.sources,
        ...buckets.rev_uber_eats.sources,
        ...buckets.rev_sales.sources,
        ...buckets.rev_workshop.sources,
        ...buckets.rev_other.sources,
        ...buckets.income_tax.sources,
      ],
    },
    {
      key: 'net_margin',
      label: 'Margem líquida (%)',
      section: 'margin',
      isSubtotal: true,
      isPercentage: true,
      value: netMarginPct,
      pctOfNetRevenue: netMarginPct,
      sources: [],
    },
  ];

  // ==================== CASH FLOW VS. ACCOUNTING RESULT BRIDGE ====================
  let cashInflowsPaid = 0;
  let cashOutflowsPaid = 0;
  for (const tx of transactions) {
    if (tx.status === 'cancelled' || tx.category === 'deposit') continue;

    // When partialPayments exist, attribute each cash movement to its exact effective settlement date!
    if (tx.partialPayments && tx.partialPayments.length > 0) {
      for (const p of tx.partialPayments) {
        if (!inDateRange(p.date, start, end)) continue;
        if (p.amount <= 0) continue;
        if (tx.type === 'income') cashInflowsPaid = round2(cashInflowsPaid + p.amount);
        else cashOutflowsPaid = round2(cashOutflowsPaid + p.amount);
      }
      continue;
    }

    const paidDt = tx.paidDate || (tx.status === 'paid' ? tx.date : undefined);
    if (!inDateRange(paidDt, start, end)) continue;
    const paidAmt = tx.status === 'paid' ? tx.paidAmount ?? tx.amount : tx.paidAmount ?? 0;
    if (paidAmt <= 0) continue;
    if (tx.type === 'income') cashInflowsPaid = round2(cashInflowsPaid + paidAmt);
    else cashOutflowsPaid = round2(cashOutflowsPaid + paidAmt);
  }

  let depositsMovementExcluded = 0;
  for (const dep of deposits) {
    if (inDateRange(dep.receivedDate, start, end)) {
      depositsMovementExcluded = round2(depositsMovementExcluded + dep.amount);
    }
    if (dep.refundedDate && inDateRange(dep.refundedDate, start, end)) {
      depositsMovementExcluded = round2(depositsMovementExcluded - dep.refundedAmount);
    }
  }

  const realizedCashFlowNet = round2(cashInflowsPaid - cashOutflowsPaid);
  const difference = round2(realizedCashFlowNet - netIncome);
  const accrualTimingDelta = round2(
    difference - buckets.depreciation.value + financingPrincipalOutflow
  );

  // ==================== RENTABILIDADE POR MATRÍCULA ====================
  const plateMap = new Map<
    string,
    {
      revenue: number;
      directCosts: number;
      opex: number;
      depreciation: number;
      financialExpenses: number;
      entriesCount: number;
    }
  >();

  const ensurePlate = (plate: string) => {
    const key = plate.trim().toUpperCase();
    let row = plateMap.get(key);
    if (!row) {
      row = { revenue: 0, directCosts: 0, opex: 0, depreciation: 0, financialExpenses: 0, entriesCount: 0 };
      plateMap.set(key, row);
    }
    return row;
  };

  const revKeys = ['rev_rental', 'rev_tvde', 'rev_uber_eats', 'rev_sales', 'rev_workshop', 'rev_other'];
  const directKeys = ['direct_cost', 'cost_of_sold_vehicles'];
  const opexKeys = ['fuel', 'tolls', 'insurance', 'maintenance', 'tires', 'salaries', 'commissions', 'admin_expenses'];

  for (const k of revKeys) {
    for (const s of buckets[k].sources) {
      if (!s.vehiclePlate) continue;
      const row = ensurePlate(s.vehiclePlate);
      row.revenue = round2(row.revenue + s.netImpact);
      row.entriesCount++;
    }
  }
  for (const s of buckets.discounts_returns.sources) {
    if (!s.vehiclePlate) continue;
    const row = ensurePlate(s.vehiclePlate);
    row.revenue = round2(row.revenue + s.netImpact); // negative impact
    row.entriesCount++;
  }
  for (const k of directKeys) {
    for (const s of buckets[k].sources) {
      if (!s.vehiclePlate) continue;
      const row = ensurePlate(s.vehiclePlate);
      row.directCosts = round2(row.directCosts + Math.abs(s.netImpact));
      row.entriesCount++;
    }
  }
  for (const k of opexKeys) {
    for (const s of buckets[k].sources) {
      if (!s.vehiclePlate) continue;
      const row = ensurePlate(s.vehiclePlate);
      row.opex = round2(row.opex + Math.abs(s.netImpact));
      row.entriesCount++;
    }
  }
  for (const s of buckets.depreciation.sources) {
    if (!s.vehiclePlate) continue;
    const row = ensurePlate(s.vehiclePlate);
    row.depreciation = round2(row.depreciation + Math.abs(s.netImpact));
    row.entriesCount++;
  }
  for (const s of buckets.financial_expenses.sources) {
    if (!s.vehiclePlate) continue;
    const row = ensurePlate(s.vehiclePlate);
    row.financialExpenses = round2(row.financialExpenses + Math.abs(s.netImpact));
    row.entriesCount++;
  }

  const vehicleProfitability: DreVehicleProfitabilityRow[] = Array.from(plateMap.entries())
    .map(([plate, data]) => {
      const veh = vehicles.find((v) => v.plate.trim().toUpperCase() === plate);
      const netResult = round2(
        data.revenue - data.directCosts - data.opex - data.depreciation - data.financialExpenses
      );
      const marginPct = data.revenue > 0 ? round2((netResult / data.revenue) * 100) : 0;
      return {
        vehiclePlate: plate,
        vehicleLabel: veh ? `${veh.brand} ${veh.model}` : 'Viatura',
        revenue: data.revenue,
        directCosts: data.directCosts,
        opex: data.opex,
        depreciation: data.depreciation,
        financialExpenses: data.financialExpenses,
        netResult,
        marginPct,
        entriesCount: data.entriesCount,
      };
    })
    .sort((a, b) => b.netResult - a.netResult);

  return {
    periodStart: start,
    periodEnd: end,
    lines,
    netRevenue,
    grossMargin,
    ebitda,
    ebit,
    ebt,
    netIncome,
    netMarginPct,
    cashBridge: {
      accountingNetIncome: netIncome,
      realizedCashFlowNet,
      difference,
      cashInflowsPaid,
      cashOutflowsPaid,
      financingPrincipalOutflow,
      nonCashDepreciation: buckets.depreciation.value,
      depositsMovementExcluded,
      accrualTimingDelta,
    },
    deduplicatedCount,
    prorationRuleUsed: prorationRule,
    vehicleProfitability,
  };
}
