import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderTree,
  Landmark,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { exportAccountantBundleExcel, exportToCSV } from '../lib/exportUtils';
import { SNC_CLASS_NAMES, mapTransactionCategoryToSnc } from '../lib/sncDefaults';
import {
  CostCenter,
  CostCenterCategory,
  JournalEntryLine,
  SncAccount,
  SncAccountType,
} from '../types/erp';
import { Modal } from '../components/Modal';

type AccountingTab =
  | 'plan'
  | 'centers'
  | 'diary'
  | 'ledger'
  | 'balance'
  | 'taxes'
  | 'closures';

interface Props {
  highlightId?: string;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const AccountingModule: React.FC<Props> = ({ highlightId }) => {
  const {
    activeCompany,
    language,
    userProfile,
    hasPermission,
    sncAccounts,
    costCenters,
    journalEntries,
    accountingClosures,
    vehicles,
    transactions,
    invoices,
    seedDefaultSncPlan,
    syncVehicleCostCenters,
    saveSncAccount,
    deleteSncAccount,
    saveCostCenter,
    deleteCostCenter,
    saveJournalEntry,
    reverseJournalEntry,
    deleteJournalEntry,
    saveAccountingClosure,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const fmt = (v: number) => formatCurrency(v, language, cur);
  const canCreate = hasPermission('accounting', 'create');
  const canEdit = hasPermission('accounting', 'edit');
  const canDelete = hasPermission('accounting', 'delete');
  const canExport = hasPermission('accounting', 'export');

  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);

  const [tab, setTab] = useState<AccountingTab>('plan');
  const [periodMonth, setPeriodMonth] = useState<string>(currentMonth);
  const [allPeriods, setAllPeriods] = useState<boolean>(true);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [selectedLedgerCode, setSelectedLedgerCode] = useState<string>('121');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Account Modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<SncAccount | null>(null);
  const [accForm, setAccForm] = useState({
    code: '',
    name: '',
    sncClass: 6,
    accountType: 'expense' as SncAccountType,
    parentCode: '',
    defaultNature: 'debit' as SncAccount['defaultNature'],
    isSummary: false,
    dreLineKey: '',
    accountantValidated: false,
    notes: '',
  });

  // Cost Center Modal
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [editingCc, setEditingCc] = useState<CostCenter | null>(null);
  const [ccForm, setCcForm] = useState({
    code: '',
    name: '',
    kind: 'both' as CostCenter['kind'],
    category: 'rental' as CostCenterCategory,
    vehicleId: '',
    notes: '',
  });

  // Journal Entry Modal
  const [jeModalOpen, setJeModalOpen] = useState(false);
  const [jeForm, setJeForm] = useState<{
    date: string;
    competenceDate: string;
    description: string;
    referenceDoc: string;
    notes: string;
    lines: Array<{
      id: string;
      accountCode: string;
      debit: string;
      credit: string;
      costCenterId: string;
      vehicleId: string;
      description: string;
    }>;
  }>({
    date: today,
    competenceDate: today,
    description: '',
    referenceDoc: '',
    notes: '',
    lines: [
      { id: 'l1', accountCode: '121', debit: '', credit: '', costCenterId: '', vehicleId: '', description: '' },
      { id: 'l2', accountCode: '721', debit: '', credit: '', costCenterId: '', vehicleId: '', description: '' },
    ],
  });

  // Accrual / Deferral Quick Modal
  const [accrualForm, setAccrualForm] = useState({
    kind: 'accrued_expense' as 'accrued_expense' | 'accrued_income' | 'deferred_expense' | 'deferred_income',
    date: today,
    competenceDate: today,
    amount: '',
    counterpartAccount: '626',
    costCenterId: '',
    description: '',
  });

  // Closure Form
  const [closureType, setClosureType] = useState<'monthly' | 'annual'>('monthly');
  const [closurePeriodKey, setClosurePeriodKey] = useState<string>(currentMonth);
  const [closureNotes, setClosureNotes] = useState<string>('');

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((curMsg) => (curMsg?.text === text ? null : curMsg)), 5000);
  };

  // Filtered entries by active period
  const scopedEntries = useMemo(() => {
    return journalEntries.filter((e) => {
      if (!allPeriods && periodMonth) {
        const ref = e.competenceDate || e.date;
        if (!ref.startsWith(periodMonth)) return false;
      }
      return true;
    });
  }, [journalEntries, allPeriods, periodMonth]);

  // Active posted entries (including reversals, which mathematically cancel reversed originals)
  const effectiveEntries = useMemo(
    () => scopedEntries.filter((e) => e.status === 'posted' || e.status === 'reversed'),
    [scopedEntries]
  );

  // Trial Balance (Balancete)
  const trialBalance = useMemo(() => {
    const map = new Map<
      string,
      {
        code: string;
        name: string;
        accountClass: number;
        debit: number;
        credit: number;
        debitBalance: number;
        creditBalance: number;
      }
    >();

    for (const acc of sncAccounts) {
      map.set(acc.code, {
        code: acc.code,
        name: acc.name,
        accountClass: acc.sncClass,
        debit: 0,
        credit: 0,
        debitBalance: 0,
        creditBalance: 0,
      });
    }

    for (const entry of effectiveEntries) {
      for (const line of entry.lines) {
        const existing = map.get(line.accountCode) || {
          code: line.accountCode,
          name: line.accountName,
          accountClass: Number(line.accountCode.slice(0, 1)) || 6,
          debit: 0,
          credit: 0,
          debitBalance: 0,
          creditBalance: 0,
        };
        existing.debit = r2(existing.debit + (line.debit || 0));
        existing.credit = r2(existing.credit + (line.credit || 0));
        map.set(line.accountCode, existing);
      }
    }

    return Array.from(map.values())
      .filter((r) => r.debit > 0 || r.credit > 0)
      .map((r) => {
        const diff = r2(r.debit - r.credit);
        return {
          ...r,
          debitBalance: diff > 0 ? diff : 0,
          creditBalance: diff < 0 ? Math.abs(diff) : 0,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [sncAccounts, effectiveEntries]);

  const trialTotals = useMemo(() => {
    return trialBalance.reduce(
      (acc, r) => ({
        debit: r2(acc.debit + r.debit),
        credit: r2(acc.credit + r.credit),
        debitBal: r2(acc.debitBal + r.debitBalance),
        creditBal: r2(acc.creditBal + r.creditBalance),
      }),
      { debit: 0, credit: 0, debitBal: 0, creditBal: 0 }
    );
  }, [trialBalance]);

  // Ledger (Razão) for selected account
  const ledgerLines = useMemo(() => {
    const rows: Array<{
      entryId: string;
      entryNumber: string;
      date: string;
      competenceDate: string;
      description: string;
      referenceDoc?: string;
      costCenterName?: string;
      vehiclePlate?: string;
      debit: number;
      credit: number;
      runningBalance: number;
    }> = [];

    const chronological = [...effectiveEntries].sort((a, b) =>
      (a.date || '').localeCompare(b.date || '')
    );
    let balance = 0;
    for (const entry of chronological) {
      for (const line of entry.lines) {
        if (line.accountCode === selectedLedgerCode) {
          balance = r2(balance + (line.debit || 0) - (line.credit || 0));
          rows.push({
            entryId: entry.id,
            entryNumber: entry.entryNumber,
            date: entry.date,
            competenceDate: entry.competenceDate,
            description: line.memo || entry.description,
            referenceDoc: entry.documentRef,
            costCenterName: line.costCenterName,
            vehiclePlate: line.vehiclePlate,
            debit: line.debit || 0,
            credit: line.credit || 0,
            runningBalance: balance,
          });
        }
      }
    }
    return rows;
  }, [effectiveEntries, selectedLedgerCode]);

  // Cost Center summary
  const costCenterTotals = useMemo(() => {
    const map = new Map<string, { debit: number; credit: number; count: number }>();
    for (const entry of effectiveEntries) {
      for (const line of entry.lines) {
        if (!line.costCenterId) continue;
        const curCc = map.get(line.costCenterId) || { debit: 0, credit: 0, count: 0 };
        // Class 6 expenses (debit) and Class 7 revenues (credit)
        if (line.accountCode.startsWith('6')) curCc.debit = r2(curCc.debit + line.debit - line.credit);
        if (line.accountCode.startsWith('7')) curCc.credit = r2(curCc.credit + line.credit - line.debit);
        curCc.count++;
        map.set(line.costCenterId, curCc);
      }
    }
    return map;
  }, [effectiveEntries]);

  // VAT Summary (2433 vs 2432)
  const vatSummary = useMemo(() => {
    let vatCollected = 0;
    let vatDeductible = 0;
    for (const entry of effectiveEntries) {
      if (entry.journalType === 'vat_settlement') continue;
      for (const line of entry.lines) {
        if (line.accountCode.startsWith('2433')) {
          vatCollected = r2(vatCollected + (line.credit - line.debit));
        } else if (line.accountCode.startsWith('2432')) {
          vatDeductible = r2(vatDeductible + (line.debit - line.credit));
        }
      }
    }
    const vatPayable = r2(vatCollected - vatDeductible);
    return { vatCollected, vatDeductible, vatPayable };
  }, [effectiveEntries]);

  // Balance Sheet (Balanço SNC)
  const balanceSheet = useMemo(() => {
    const netByPrefix = (prefix: string) =>
      trialBalance
        .filter((r) => r.code.startsWith(prefix))
        .reduce((s, r) => r2(s + (r.debit - r.credit)), 0);

    const fixedAssets = r2(netByPrefix('4')); // 43 (+) minus 438 (-)
    const cashAndBanks = r2(netByPrefix('1'));
    const clientsReceivable = Math.max(0, netByPrefix('21'));
    const accrualsAsset = r2(Math.max(0, netByPrefix('2721')) + Math.max(0, netByPrefix('281')));
    const stateReceivable = Math.max(0, netByPrefix('24'));
    const totalAssets = r2(
      fixedAssets + cashAndBanks + clientsReceivable + accrualsAsset + stateReceivable
    );

    // Equity & Liabilities (credit balances shown positive)
    const equityBase = r2(-netByPrefix('5'));
    const class7Revenues = r2(-netByPrefix('7'));
    const class6Expenses = r2(netByPrefix('6'));
    const periodNetResult = r2(class7Revenues - class6Expenses);
    const totalEquity = r2(equityBase + periodNetResult);

    const financingLiabilities = Math.max(0, r2(-netByPrefix('25')));
    const suppliersPayable = Math.max(0, r2(-netByPrefix('22')));
    const statePayable = Math.max(0, r2(-netByPrefix('24')));
    const depositsLiability = Math.max(0, r2(-netByPrefix('278')));
    const accrualsLiability = r2(Math.max(0, -netByPrefix('2722')) + Math.max(0, -netByPrefix('282')));
    const totalLiabilities = r2(
      financingLiabilities + suppliersPayable + statePayable + depositsLiability + accrualsLiability
    );

    return {
      fixedAssets,
      cashAndBanks,
      clientsReceivable,
      accrualsAsset,
      stateReceivable,
      totalAssets,
      equityBase,
      periodNetResult,
      totalEquity,
      financingLiabilities,
      suppliersPayable,
      statePayable,
      depositsLiability,
      accrualsLiability,
      totalLiabilities,
      totalEquityAndLiabilities: r2(totalEquity + totalLiabilities),
    };
  }, [trialBalance]);

  // Fleet Monthly Depreciation Preview
  const fleetDepreciations = useMemo(() => {
    return vehicles
      .filter((v) => (v.purchasePrice || 0) > 0 && v.status !== 'sold' && v.status !== 'inactive')
      .map((v) => {
        const annualPct = v.depreciationAnnualPct || 25;
        const monthlyAmount = r2(((v.purchasePrice || 0) * (annualPct / 100)) / 12);
        return {
          vehicleId: v.id,
          plate: v.plate,
          label: `${v.brand} ${v.model}`,
          purchasePrice: v.purchasePrice || 0,
          annualPct,
          monthlyAmount,
        };
      });
  }, [vehicles]);

  const totalMonthlyDepreciation = useMemo(
    () => r2(fleetDepreciations.reduce((s, d) => s + d.monthlyAmount, 0)),
    [fleetDepreciations]
  );

  // Handlers
  const handleSeedSnc = async () => {
    setBusy(true);
    try {
      const res = await seedDefaultSncPlan();
      showNotice(
        'ok',
        `Plano SNC PT inicializado: ${res.accountsCreated} contas e ${res.centersCreated} centros de custo criados.`
      );
    } catch (e) {
      showNotice('err', e instanceof Error ? e.message : 'Erro ao inicializar Plano SNC.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncVehicleCenters = async () => {
    setBusy(true);
    try {
      const n = await syncVehicleCostCenters();
      showNotice(
        'ok',
        n > 0
          ? `${n} centro(s) de custo por viatura criados.`
          : 'Todas as viaturas já possuem centro de custo individual.'
      );
    } catch (e) {
      showNotice('err', e instanceof Error ? e.message : 'Erro ao sincronizar viaturas.');
    } finally {
      setBusy(false);
    }
  };

  const handleAutoPostOperations = async () => {
    setBusy(true);
    try {
      const postedOriginIds = new Set(
        journalEntries
          .filter((e) => e.sourceRecordId)
          .map((e) => `${e.sourceModule}:${e.sourceRecordId}`)
      );

      const getAccName = (code: string) =>
        sncAccounts.find((a) => a.code === code)?.name || `Conta ${code}`;

      let created = 0;

      // 1. Post issued Invoices (FT, FR, NC, ND)
      for (const inv of invoices) {
        if (inv.status === 'draft' || inv.status === 'cancelled') continue;
        if (!['invoice', 'invoice_receipt', 'credit_note', 'debit_note'].includes(inv.docType)) continue;
        if (postedOriginIds.has(`invoicing:${inv.id}`)) continue;

        const isCreditNote = inv.docType === 'credit_note';
        const revCode =
          inv.operationType === 'tvde'
            ? '722'
            : inv.operationType === 'uber_eats'
              ? '723'
              : inv.operationType === 'vehicle_sale'
                ? '711'
                : inv.operationType === 'workshop'
                  ? '724'
                  : '721';
        const cashOrClient = inv.docType === 'invoice_receipt' ? '121' : '211';

        const lines: JournalEntryLine[] = [];
        if (!isCreditNote) {
          lines.push({
            id: 'l1',
            accountCode: cashOrClient,
            accountName: getAccName(cashOrClient),
            debit: inv.totalGross,
            credit: 0,
            costCenterId: inv.costCenterId,
            costCenterName: inv.costCenterName,
            vehicleId: inv.vehicleId,
            vehiclePlate: inv.vehiclePlate,
            memo: `${inv.documentNumber} — ${inv.clientName}`,
          });
          if (inv.subtotalNet > 0) {
            lines.push({
              id: 'l2',
              accountCode: revCode,
              accountName: getAccName(revCode),
              debit: 0,
              credit: inv.subtotalNet,
              costCenterId: inv.costCenterId,
              costCenterName: inv.costCenterName,
              vehicleId: inv.vehicleId,
              vehiclePlate: inv.vehiclePlate,
              memo: `Base tributável ${inv.documentNumber}`,
            });
          }
          if (inv.totalVat > 0) {
            lines.push({
              id: 'l3',
              accountCode: '2433',
              accountName: getAccName('2433'),
              debit: 0,
              credit: inv.totalVat,
              vatType: 'iva_liquidado',
              memo: `IVA liquidado ${inv.documentNumber}`,
            });
          }
        } else {
          lines.push({
            id: 'l1',
            accountCode: '728',
            accountName: getAccName('728'),
            debit: inv.subtotalNet,
            credit: 0,
            costCenterId: inv.costCenterId,
            costCenterName: inv.costCenterName,
            vehicleId: inv.vehicleId,
            vehiclePlate: inv.vehiclePlate,
            memo: `Nota de Crédito ${inv.documentNumber}`,
          });
          if (inv.totalVat > 0) {
            lines.push({
              id: 'l2',
              accountCode: '2434',
              accountName: getAccName('2434'),
              debit: inv.totalVat,
              credit: 0,
              memo: `Regularização IVA ${inv.documentNumber}`,
            });
          }
          lines.push({
            id: 'l3',
            accountCode: '211',
            accountName: getAccName('211'),
            debit: 0,
            credit: inv.totalGross,
            memo: `Crédito cliente ${inv.clientName}`,
          });
        }

        if (lines.length >= 2) {
          const compDate = inv.competenceDate || inv.issueDate;
          await saveJournalEntry({
            entryNumber: '',
            date: inv.issueDate,
            competenceDate: compDate,
            period: compDate.slice(0, 7),
            journalType: 'sales',
            description: `Contabilização ${inv.documentNumber} — ${inv.clientName}`,
            sourceModule: 'invoicing',
            sourceRecordId: inv.id,
            documentRef: inv.documentNumber,
            status: 'posted',
            lines,
            totalDebit: inv.totalGross,
            totalCredit: inv.totalGross,
          });
          created++;
        }
      }

      // 2. Post standalone Finance transactions (not linked to an invoice, not refundable deposits)
      for (const tx of transactions) {
        if (tx.status === 'cancelled' || tx.category === 'deposit' || tx.invoiceId) continue;
        if (postedOriginIds.has(`finance:${tx.id}`)) continue;

        const gross = r2(tx.amount);
        if (gross <= 0) continue;

        const lines: JournalEntryLine[] = [];
        const bankOrCounter =
          tx.status === 'paid'
            ? tx.paymentMethod === 'cash'
              ? '111'
              : '121'
            : tx.type === 'income'
              ? '211'
              : '221';

        if (tx.category === 'financing' && tx.type === 'expense') {
          const interest = r2(tx.financingInterest || 0);
          const principal = r2(
            tx.financingPrincipal !== undefined ? tx.financingPrincipal : Math.max(0, gross - interest)
          );
          if (principal > 0) {
            lines.push({
              id: 'l1',
              accountCode: '251',
              accountName: getAccName('251'),
              debit: principal,
              credit: 0,
              costCenterId: tx.costCenterId,
              costCenterName: tx.costCenterName,
              vehicleId: tx.vehicleId,
              vehiclePlate: tx.vehiclePlate,
              memo: `Amortização capital ${tx.reference}`,
            });
          }
          if (interest > 0) {
            lines.push({
              id: 'l2',
              accountCode: '691',
              accountName: getAccName('691'),
              debit: interest,
              credit: 0,
              costCenterId: tx.costCenterId,
              costCenterName: tx.costCenterName,
              vehicleId: tx.vehicleId,
              vehiclePlate: tx.vehiclePlate,
              memo: `Juros financiamento ${tx.reference}`,
            });
          }
          lines.push({
            id: 'l3',
            accountCode: bankOrCounter,
            accountName: getAccName(bankOrCounter),
            debit: 0,
            credit: r2(principal + interest),
            memo: tx.description,
          });
        } else {
          const mappedSnc = mapTransactionCategoryToSnc(tx.type, tx.category);
          const sncCode = mappedSnc.code;
          const vatAmt =
            tx.vatAmount !== undefined
              ? r2(tx.vatAmount)
              : tx.vatRate && tx.vatRate > 0
                ? r2(gross - gross / (1 + tx.vatRate / 100))
                : 0;
          const netAmt = r2(gross - vatAmt);

          if (tx.type === 'income') {
            lines.push({
              id: 'l1',
              accountCode: bankOrCounter,
              accountName: getAccName(bankOrCounter),
              debit: gross,
              credit: 0,
              costCenterId: tx.costCenterId,
              costCenterName: tx.costCenterName,
              vehicleId: tx.vehicleId,
              vehiclePlate: tx.vehiclePlate,
              memo: tx.description,
            });
            lines.push({
              id: 'l2',
              accountCode: sncCode,
              accountName: getAccName(sncCode),
              debit: 0,
              credit: netAmt,
              costCenterId: tx.costCenterId,
              costCenterName: tx.costCenterName,
              vehicleId: tx.vehicleId,
              vehiclePlate: tx.vehiclePlate,
              memo: tx.description,
            });
            if (vatAmt > 0) {
              lines.push({
                id: 'l3',
                accountCode: '2433',
                accountName: getAccName('2433'),
                debit: 0,
                credit: vatAmt,
                vatType: 'iva_liquidado',
                memo: `IVA liquidado ${tx.reference}`,
              });
            }
          } else {
            lines.push({
              id: 'l1',
              accountCode: sncCode,
              accountName: getAccName(sncCode),
              debit: netAmt,
              credit: 0,
              costCenterId: tx.costCenterId,
              costCenterName: tx.costCenterName,
              vehicleId: tx.vehicleId,
              vehiclePlate: tx.vehiclePlate,
              memo: tx.description,
            });
            if (vatAmt > 0) {
              lines.push({
                id: 'l2',
                accountCode: '2432',
                accountName: getAccName('2432'),
                debit: vatAmt,
                credit: 0,
                vatType: 'iva_dedutivel',
                memo: `IVA dedutível ${tx.reference}`,
              });
            }
            lines.push({
              id: 'l3',
              accountCode: bankOrCounter,
              accountName: getAccName(bankOrCounter),
              debit: 0,
              credit: gross,
              memo: tx.description,
            });
          }
        }

        const tot = r2(lines.reduce((s, l) => s + l.debit, 0));
        if (lines.length >= 2 && tot > 0) {
          const compDate = tx.competenceDate || tx.date;
          await saveJournalEntry({
            entryNumber: '',
            date: tx.date,
            competenceDate: compDate,
            period: compDate.slice(0, 7),
            journalType: tx.type === 'income' ? 'sales' : 'purchases',
            description: `Financeiro ${tx.reference} — ${tx.description}`,
            sourceModule: 'finance',
            sourceRecordId: tx.id,
            documentRef: tx.reference,
            status: 'posted',
            lines,
            totalDebit: tot,
            totalCredit: tot,
          });
          created++;
        }
      }

      showNotice(
        'ok',
        created > 0
          ? `${created} lançamento(s) contabilístico(s) gerados em partidas dobradas.`
          : 'Todas as faturas e movimentos financeiros já estão contabilizados.'
      );
    } catch (e) {
      showNotice('err', e instanceof Error ? e.message : 'Erro ao contabilizar movimentos.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostVatSettlement = async () => {
    if (vatSummary.vatCollected <= 0 && vatSummary.vatDeductible <= 0) {
      showNotice('err', 'Não existem movimentos de IVA (2432/2433) no período selecionado.');
      return;
    }
    setBusy(true);
    try {
      const lines: JournalEntryLine[] = [];
      if (vatSummary.vatCollected > 0) {
        lines.push({
          id: 'v1',
          accountCode: '2433',
          accountName: 'IVA - Liquidado',
          debit: vatSummary.vatCollected,
          credit: 0,
          memo: `Transferência IVA liquidado (${allPeriods ? 'Acumulado' : periodMonth})`,
        });
      }
      if (vatSummary.vatDeductible > 0) {
        lines.push({
          id: 'v2',
          accountCode: '2432',
          accountName: 'IVA - Dedutível',
          debit: 0,
          credit: vatSummary.vatDeductible,
          memo: `Transferência IVA dedutível (${allPeriods ? 'Acumulado' : periodMonth})`,
        });
      }
      if (vatSummary.vatPayable > 0) {
        lines.push({
          id: 'v3',
          accountCode: '2435',
          accountName: 'IVA - Apuramento (A Pagar)',
          debit: 0,
          credit: vatSummary.vatPayable,
          memo: 'IVA a entregar ao Estado',
        });
      } else if (vatSummary.vatPayable < 0) {
        lines.push({
          id: 'v3',
          accountCode: '2436',
          accountName: 'IVA - A Recuperar',
          debit: Math.abs(vatSummary.vatPayable),
          credit: 0,
          memo: 'IVA a recuperar',
        });
      }
      const tot = r2(lines.reduce((s, l) => s + l.debit, 0));
      const vatComp = allPeriods ? today : `${periodMonth}-28`;
      await saveJournalEntry({
        entryNumber: '',
        date: today,
        competenceDate: vatComp,
        period: vatComp.slice(0, 7),
        journalType: 'vat_settlement',
        description: `Apuramento de IVA — ${allPeriods ? currentMonth : periodMonth}`,
        documentRef: `IVA-${allPeriods ? currentMonth : periodMonth}`,
        status: 'posted',
        lines,
        totalDebit: tot,
        totalCredit: tot,
      });
      showNotice('ok', 'Lançamento de apuramento de IVA registado no Diário.');
    } catch (e) {
      showNotice('err', e instanceof Error ? e.message : 'Erro ao lançar apuramento de IVA.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostMonthlyDepreciations = async () => {
    if (fleetDepreciations.length === 0) {
      showNotice('err', 'Nenhuma viatura ativa com valor de aquisição configurado.');
      return;
    }
    setBusy(true);
    try {
      const targetMonth = allPeriods ? currentMonth : periodMonth;
      const lines: JournalEntryLine[] = [];
      let idx = 1;
      for (const item of fleetDepreciations) {
        if (item.monthlyAmount <= 0) continue;
        const cc = costCenters.find((c) => c.vehicleId === item.vehicleId);
        lines.push({
          id: `dep_d_${idx}`,
          accountCode: '642',
          accountName: 'Gastos de depreciação - Ativos fixos tangíveis',
          debit: item.monthlyAmount,
          credit: 0,
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          vehicleId: item.vehicleId,
          vehiclePlate: item.plate,
          memo: `Depreciação ${targetMonth} — ${item.plate} (${item.annualPct}%/ano)`,
        });
        lines.push({
          id: `dep_c_${idx}`,
          accountCode: '438',
          accountName: 'Depreciações acumuladas',
          debit: 0,
          credit: item.monthlyAmount,
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          vehicleId: item.vehicleId,
          vehiclePlate: item.plate,
          memo: `Depreciação acumulada — ${item.plate}`,
        });
        idx++;
      }
      const tot = r2(lines.reduce((s, l) => s + l.debit, 0));
      await saveJournalEntry({
        entryNumber: '',
        date: today,
        competenceDate: `${targetMonth}-28`,
        period: targetMonth,
        journalType: 'depreciation',
        description: `Depreciações Mensais da Frota (${targetMonth})`,
        documentRef: `DEP-${targetMonth}`,
        status: 'posted',
        lines,
        totalDebit: tot,
        totalCredit: tot,
      });
      showNotice('ok', `Depreciações de ${targetMonth} contabilizadas (${fmt(tot)}).`);
    } catch (e) {
      showNotice('err', e instanceof Error ? e.message : 'Erro ao lançar depreciações.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostAccrual = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = r2(parseFloat(accrualForm.amount));
    if (!amount || amount <= 0) {
      showNotice('err', 'Indique um valor superior a zero.');
      return;
    }
    const cc = costCenters.find((c) => c.id === accrualForm.costCenterId);
    const counterpartName =
      sncAccounts.find((a) => a.code === accrualForm.counterpartAccount)?.name ||
      `Conta ${accrualForm.counterpartAccount}`;

    let debitCode = '';
    let debitName = '';
    let creditCode = '';
    let creditName = '';
    let label = '';

    if (accrualForm.kind === 'accrued_expense') {
      debitCode = accrualForm.counterpartAccount;
      debitName = counterpartName;
      creditCode = '2722';
      creditName = 'Credores por acréscimos de gastos';
      label = 'Acréscimo de Gasto';
    } else if (accrualForm.kind === 'accrued_income') {
      debitCode = '2721';
      debitName = 'Devedores por acréscimos de rendimentos';
      creditCode = accrualForm.counterpartAccount;
      creditName = counterpartName;
      label = 'Acréscimo de Rendimento';
    } else if (accrualForm.kind === 'deferred_expense') {
      debitCode = '281';
      debitName = 'Gastos a reconhecer (Diferimentos)';
      creditCode = accrualForm.counterpartAccount;
      creditName = counterpartName;
      label = 'Diferimento de Gasto';
    } else {
      debitCode = accrualForm.counterpartAccount;
      debitName = counterpartName;
      creditCode = '282';
      creditName = 'Rendimentos a reconhecer (Diferimentos)';
      label = 'Diferimento de Rendimento';
    }

    setBusy(true);
    try {
      const compDate = accrualForm.competenceDate || accrualForm.date;
      await saveJournalEntry({
        entryNumber: '',
        date: accrualForm.date,
        competenceDate: compDate,
        period: compDate.slice(0, 7),
        journalType: 'accrual_deferral',
        description: `${label}: ${accrualForm.description || counterpartName}`,
        documentRef: `ACR-${compDate}`,
        status: 'posted',
        lines: [
          {
            id: 'a1',
            accountCode: debitCode,
            accountName: debitName,
            debit: amount,
            credit: 0,
            costCenterId: cc?.id,
            costCenterName: cc?.name,
            memo: accrualForm.description || label,
          },
          {
            id: 'a2',
            accountCode: creditCode,
            accountName: creditName,
            debit: 0,
            credit: amount,
            costCenterId: cc?.id,
            costCenterName: cc?.name,
            memo: accrualForm.description || label,
          },
        ],
        totalDebit: amount,
        totalCredit: amount,
      });
      setAccrualForm((p) => ({ ...p, amount: '', description: '' }));
      showNotice('ok', `${label} contabilizado no Diário.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao lançar acréscimo/diferimento.');
    } finally {
      setBusy(false);
    }
  };

  const inferAccountType = (cls: number): SncAccountType => {
    if (cls === 1 || cls === 3 || cls === 4) return 'asset';
    if (cls === 2) return 'liability';
    if (cls === 5) return 'equity';
    if (cls === 6) return 'expense';
    if (cls === 7) return 'revenue';
    return 'result';
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accForm.code.trim() || !accForm.name.trim()) return;
    setBusy(true);
    try {
      await saveSncAccount(
        {
          code: accForm.code.trim(),
          name: accForm.name.trim(),
          sncClass: accForm.sncClass,
          accountType: accForm.accountType || inferAccountType(accForm.sncClass),
          parentCode: accForm.parentCode.trim() || undefined,
          defaultNature: accForm.defaultNature,
          isSummary: accForm.isSummary,
          dreLineKey: accForm.dreLineKey || undefined,
          accountantValidated: accForm.accountantValidated,
          validatedBy: accForm.accountantValidated
            ? userProfile?.displayName || 'Contabilista'
            : undefined,
          validatedAt: accForm.accountantValidated ? new Date().toISOString().slice(0, 10) : undefined,
          active: true,
          notes: accForm.notes.trim() || undefined,
        },
        editingAcc?.id
      );
      setAccModalOpen(false);
      setEditingAcc(null);
      showNotice('ok', 'Conta SNC guardada.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao guardar conta SNC.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCostCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ccForm.code.trim() || !ccForm.name.trim()) return;
    const veh = vehicles.find((v) => v.id === ccForm.vehicleId);
    setBusy(true);
    try {
      await saveCostCenter(
        {
          code: ccForm.code.trim().toUpperCase(),
          name: ccForm.name.trim(),
          kind: ccForm.kind,
          category: ccForm.category,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          active: true,
          notes: ccForm.notes.trim() || undefined,
        },
        editingCc?.id
      );
      setCcModalOpen(false);
      setEditingCc(null);
      showNotice('ok', 'Centro de custo guardado.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao guardar centro de custo.');
    } finally {
      setBusy(false);
    }
  };

  const jeDebitSum = r2(jeForm.lines.reduce((s, l) => s + (parseFloat(l.debit) || 0), 0));
  const jeCreditSum = r2(jeForm.lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0));
  const jeBalanced = jeDebitSum > 0 && Math.abs(jeDebitSum - jeCreditSum) <= 0.01;

  const handleSaveJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jeBalanced) {
      showNotice('err', 'Partidas dobradas exigem Total Débito igual a Total Crédito.');
      return;
    }
    const builtLines: JournalEntryLine[] = jeForm.lines
      .filter((l) => (parseFloat(l.debit) || 0) > 0 || (parseFloat(l.credit) || 0) > 0)
      .map((l) => {
        const acc = sncAccounts.find((a) => a.code === l.accountCode);
        const cc = costCenters.find((c) => c.id === l.costCenterId);
        const veh = vehicles.find((v) => v.id === l.vehicleId);
        return {
          id: l.id,
          accountCode: l.accountCode,
          accountName: acc?.name || `Conta ${l.accountCode}`,
          debit: r2(parseFloat(l.debit) || 0),
          credit: r2(parseFloat(l.credit) || 0),
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          memo: l.description.trim() || undefined,
        };
      });

    setBusy(true);
    try {
      const compDate = jeForm.competenceDate || jeForm.date;
      await saveJournalEntry({
        entryNumber: '',
        date: jeForm.date,
        competenceDate: compDate,
        period: compDate.slice(0, 7),
        journalType: 'operations',
        description: jeForm.description.trim() || 'Lançamento Manual SNC',
        documentRef: jeForm.referenceDoc.trim() || undefined,
        status: 'posted',
        lines: builtLines,
        totalDebit: jeDebitSum,
        totalCredit: jeCreditSum,
        notes: jeForm.notes.trim() || undefined,
      });
      setJeModalOpen(false);
      showNotice('ok', 'Lançamento por partidas dobradas registado com sucesso.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao registar lançamento.');
    } finally {
      setBusy(false);
    }
  };

  const handleClosePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closurePeriodKey.trim()) return;
    setBusy(true);
    try {
      const existing = accountingClosures.find((c) => c.period === closurePeriodKey.trim());
      const revTotal = r2(
        trialBalance.filter((r) => r.code.startsWith('7')).reduce((s, r) => s + (r.credit - r.debit), 0)
      );
      const expTotal = r2(
        trialBalance.filter((r) => r.code.startsWith('6')).reduce((s, r) => s + (r.debit - r.credit), 0)
      );
      await saveAccountingClosure(
        {
          closureType,
          period: closurePeriodKey.trim(),
          status: 'closed',
          totalRevenue: revTotal,
          totalExpenses: expTotal,
          netResult: balanceSheet.periodNetResult,
          vatPayable: vatSummary.vatPayable,
          entriesCount: effectiveEntries.length,
          closedAt: new Date().toISOString().slice(0, 10),
          closedBy: userProfile?.displayName || 'Contabilista',
          notes: closureNotes.trim() || undefined,
        },
        existing?.id
      );
      setClosureNotes('');
      showNotice('ok', `Período ${closurePeriodKey} fechado e protegido contra alterações.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao fechar período.');
    } finally {
      setBusy(false);
    }
  };

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sncAccounts.filter((a) => {
      if (classFilter !== 'all' && String(a.sncClass) !== classFilter) return false;
      if (!q) return true;
      return `${a.code} ${a.name} ${a.dreLineKey || ''}`.toLowerCase().includes(q);
    });
  }, [sncAccounts, classFilter, search]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedEntries.filter((e) => {
      if (!q) return true;
      return `${e.entryNumber} ${e.description} ${e.documentRef || ''} ${e.lines
        .map((l) => `${l.accountCode} ${l.accountName} ${l.vehiclePlate || ''}`)
        .join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [scopedEntries, search]);

  const validatedCount = sncAccounts.filter((a) => a.accountantValidated).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white tracking-tight">
            Plano de Contas & Contabilidade (SNC PT)
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Partidas dobradas, centros de custo por unidade e viatura, Diário, Razão, Balancete, Balanço e Apuramento de IVA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={allPeriods}
                onChange={(e) => setAllPeriods(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              Todo o exercício
            </label>
            {!allPeriods && (
              <input
                type="month"
                value={periodMonth}
                onChange={(e) => setPeriodMonth(e.target.value)}
                className="text-xs bg-transparent border-l border-zinc-200 dark:border-zinc-800 pl-2 text-zinc-900 dark:text-white focus:outline-none"
              />
            )}
          </div>

          {canCreate && (
            <button
              type="button"
              disabled={busy}
              onClick={handleAutoPostOperations}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#C6A15B] ${busy ? 'animate-spin' : ''}`} />
              Contabilizar Financeiro/Faturação
            </button>
          )}

          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportAccountantBundleExcel({
                  company: activeCompany,
                  periodLabel: allPeriods ? 'Exercicio_Completo' : periodMonth,
                  accounts: sncAccounts,
                  entries: effectiveEntries,
                  trialBalance: trialBalance.map((r) => ({ ...r, sncClass: r.accountClass })),
                  vatSummary,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] text-xs font-semibold hover:bg-[#D4AF37] cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exportar para Contabilista (.xlsx)
            </button>
          )}
        </div>
      </div>

      {/* Accountant Validation Notice */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-900 dark:text-amber-200">
            <strong>Aviso SNC Português:</strong> Plano de contas configurável baseado no Sistema de Normalização Contabilística,{' '}
            <strong>sujeito à validação do Contabilista Certificado</strong> ({validatedCount}/{sncAccounts.length} contas validadas).
          </p>
        </div>
        {canCreate && sncAccounts.length === 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={handleSeedSnc}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer"
          >
            Inicializar Plano SNC PT & Centros de Custo
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Contas SNC / Centros</p>
          <p className="text-xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {sncAccounts.length} <span className="text-sm font-normal text-zinc-400">/ {costCenters.length}</span>
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">{validatedCount} contas validadas pelo contabilista</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Total Débitos = Créditos</p>
          <p className="text-xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {fmt(trialTotals.debit)}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
            {effectiveEntries.length} lançamentos · {Math.abs(trialTotals.debit - trialTotals.credit) < 0.01 ? 'Partidas equilibradas' : 'Verificar diferença'}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">
            {vatSummary.vatPayable >= 0 ? 'IVA a Entregar (Estimado)' : 'IVA a Recuperar (Estimado)'}
          </p>
          <p className="text-xl font-mono font-bold tabular-nums text-[#9A7732] dark:text-[#D4AF37] mt-1">
            {fmt(Math.abs(vatSummary.vatPayable))}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            Liq: {fmt(vatSummary.vatCollected)} · Ded: {fmt(vatSummary.vatDeductible)}
          </p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Resultado Contabilístico (Cl. 7 - Cl. 6)</p>
          <p
            className={`text-xl font-mono font-bold tabular-nums mt-1 ${
              balanceSheet.periodNetResult >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {fmt(balanceSheet.periodNetResult)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {accountingClosures.filter((c) => c.status === 'closed').length} período(s) fechado(s)
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800 pb-px">
        {[
          { id: 'plan', label: 'Plano de Contas SNC', icon: FolderTree },
          { id: 'centers', label: 'Centros de Custo', icon: Layers },
          { id: 'diary', label: 'Diário (Partidas Dobradas)', icon: BookOpen },
          { id: 'ledger', label: 'Razão & Balancete', icon: Scale },
          { id: 'balance', label: 'Balanço', icon: Landmark },
          { id: 'taxes', label: 'IVA, Depreciações & Acréscimos', icon: Calculator },
          { id: 'closures', label: 'Fechos & Exportação', icon: Lock },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AccountingTab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'border-[#C6A15B] text-zinc-950 dark:text-[#D4AF37]'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PLANO DE CONTAS SNC */}
      {tab === 'plan' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar código ou conta SNC..."
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 w-64"
              />
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="all">Todas as Classes (1–8)</option>
                {Object.entries(SNC_CLASS_NAMES).map(([k, v]) => (
                  <option key={k} value={k}>
                    Classe {k} — {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              {canCreate && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSeedSnc}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                >
                  Carregar / Completar Plano SNC PT
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAcc(null);
                    setAccForm({
                      code: '',
                      name: '',
                      sncClass: 6,
                      accountType: 'expense',
                      parentCode: '',
                      defaultNature: 'debit',
                      isSummary: false,
                      dreLineKey: '',
                      accountantValidated: false,
                      notes: '',
                    });
                    setAccModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nova Conta / Subconta
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Código</th>
                  <th className="text-left px-4 py-3 font-medium">Designação da Conta SNC</th>
                  <th className="text-left px-4 py-3 font-medium">Classe</th>
                  <th className="text-left px-4 py-3 font-medium">Natureza</th>
                  <th className="text-left px-4 py-3 font-medium">Validação Contabilista</th>
                  <th className="text-right px-4 py-3 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                      Nenhuma conta SNC configurada. Clique em <strong>Carregar / Completar Plano SNC PT</strong> para inicializar o plano contabilístico.
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                      <td className="px-4 py-2.5 font-mono font-semibold text-zinc-950 dark:text-white">
                        {acc.code}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className={`text-zinc-900 dark:text-zinc-100 ${acc.isSummary ? 'font-semibold' : ''}`}>
                          {acc.name}
                        </p>
                        {acc.parentCode && (
                          <p className="text-[11px] text-zinc-400">Subconta de {acc.parentCode}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-500">Cl. {acc.sncClass}</td>
                      <td className="px-4 py-2.5 text-zinc-500 capitalize">
                        {acc.defaultNature === 'debit' ? 'Devedora' : 'Credora'}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            saveSncAccount(
                              {
                                ...acc,
                                accountantValidated: !acc.accountantValidated,
                                validatedBy: !acc.accountantValidated
                                  ? userProfile?.displayName || 'Contabilista'
                                  : undefined,
                                validatedAt: !acc.accountantValidated ? today : undefined,
                              },
                              acc.id
                            )
                          }
                          className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                            acc.accountantValidated
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {acc.accountantValidated ? 'Validada' : 'Pendente validação'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAcc(acc);
                              setAccForm({
                                code: acc.code,
                                name: acc.name,
                                sncClass: acc.sncClass,
                                accountType: acc.accountType,
                                parentCode: acc.parentCode || '',
                                defaultNature: acc.defaultNature,
                                isSummary: acc.isSummary,
                                dreLineKey: acc.dreLineKey || '',
                                accountantValidated: acc.accountantValidated,
                                notes: acc.notes || '',
                              });
                              setAccModalOpen(true);
                            }}
                            className="text-zinc-500 hover:text-[#C6A15B] cursor-pointer"
                          >
                            Editar
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteSncAccount(acc.id)}
                            className="text-zinc-400 hover:text-red-500 cursor-pointer"
                            title="Eliminar conta"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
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
      )}

      {/* TAB 2: CENTROS DE CUSTO E RESULTADOS */}
      {tab === 'centers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-zinc-500">
              Centros de custo e resultados iniciais (Aluguer, TVDE, Uber Eats, SLOT, Compra e Venda, Oficina, Administração, Marketing) + centro individual por viatura.
            </p>
            <div className="flex items-center gap-2">
              {canCreate && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSyncVehicleCenters}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                >
                  Sincronizar Viaturas ({vehicles.length})
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCc(null);
                    setCcForm({
                      code: '',
                      name: '',
                      kind: 'both',
                      category: 'rental',
                      vehicleId: '',
                      notes: '',
                    });
                    setCcModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Novo Centro de Custo
                </button>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Código</th>
                  <th className="text-left px-4 py-3 font-medium">Designação</th>
                  <th className="text-left px-4 py-3 font-medium">Tipo</th>
                  <th className="text-right px-4 py-3 font-medium">Rendimentos (Cl. 7)</th>
                  <th className="text-right px-4 py-3 font-medium">Gastos (Cl. 6)</th>
                  <th className="text-right px-4 py-3 font-medium">Resultado</th>
                  <th className="text-right px-4 py-3 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {costCenters.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-zinc-500">
                      Sem centros de custo. Clique em <strong>Carregar / Completar Plano SNC PT</strong> no separador anterior.
                    </td>
                  </tr>
                ) : (
                  costCenters.map((cc) => {
                    const stats = costCenterTotals.get(cc.id) || { debit: 0, credit: 0, count: 0 };
                    const net = r2(stats.credit - stats.debit);
                    return (
                      <tr key={cc.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-950 dark:text-white">
                          {cc.code}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">{cc.name}</span>
                          {cc.vehiclePlate && (
                            <span className="ml-2 text-[11px] font-mono text-[#9A7732] dark:text-[#D4AF37]">
                              {cc.vehiclePlate}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-500">
                          {cc.category === 'vehicle'
                            ? 'Viatura Individual'
                            : cc.kind === 'both'
                              ? 'Custo & Resultados'
                              : cc.kind === 'profit_center'
                                ? 'Centro de Resultados'
                                : 'Centro de Custo'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {fmt(stats.credit)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                          {fmt(stats.debit)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {fmt(net)}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2">
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => deleteCostCenter(cc.id)}
                              className="text-zinc-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DIÁRIO (PARTIDAS DOBRADAS) */}
      {tab === 'diary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar lançamento, conta, documento ou matrícula..."
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 w-72"
            />
            <div className="flex items-center gap-2">
              {canExport && (
                <button
                  type="button"
                  onClick={() =>
                    exportToCSV('diario_snc', filteredEntries, [
                      { key: 'num', label: 'Nº', getValue: (r) => r.entryNumber },
                      { key: 'date', label: 'Data', getValue: (r) => r.date },
                      { key: 'comp', label: 'Competência', getValue: (r) => r.competenceDate },
                      { key: 'desc', label: 'Descrição', getValue: (r) => r.description },
                      { key: 'doc', label: 'Documento', getValue: (r) => r.documentRef || '' },
                      { key: 'deb', label: 'Débito', getValue: (r) => r.totalDebit },
                      { key: 'cred', label: 'Crédito', getValue: (r) => r.totalCredit },
                      { key: 'st', label: 'Estado', getValue: (r) => r.status },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV Diário
                </button>
              )}
              {canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    setJeForm({
                      date: today,
                      competenceDate: today,
                      description: '',
                      referenceDoc: '',
                      notes: '',
                      lines: [
                        { id: 'l1', accountCode: sncAccounts[0]?.code || '121', debit: '', credit: '', costCenterId: '', vehicleId: '', description: '' },
                        { id: 'l2', accountCode: sncAccounts[1]?.code || '721', debit: '', credit: '', costCenterId: '', vehicleId: '', description: '' },
                      ],
                    });
                    setJeModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Novo Lançamento (Partidas Dobradas)
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {filteredEntries.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-10 text-center text-xs text-zinc-500">
                Sem lançamentos no Diário para o filtro atual. Use <strong>Contabilizar Financeiro/Faturação</strong> ou crie um novo lançamento por partidas dobradas.
              </div>
            ) : (
              filteredEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`rounded-xl border bg-white dark:bg-zinc-950 overflow-hidden ${
                    highlightId === entry.id
                      ? 'border-[#C6A15B] ring-1 ring-[#C6A15B]'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="px-4 py-3 bg-zinc-50/80 dark:bg-zinc-900/50 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="font-mono font-bold text-zinc-950 dark:text-[#D4AF37]">
                        {entry.entryNumber}
                      </span>
                      <span className="font-mono text-zinc-500">
                        {entry.date} (Comp: {entry.competenceDate})
                      </span>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {entry.description}
                      </span>
                      {entry.documentRef && (
                        <span className="text-[11px] font-mono text-zinc-500">
                          Doc: {entry.documentRef}
                        </span>
                      )}
                      {entry.status === 'reversed' && (
                        <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                          [ESTORNADO]
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono font-semibold tabular-nums text-zinc-900 dark:text-white">
                        D = C: {fmt(entry.totalDebit)}
                      </span>
                      {canEdit && entry.status === 'posted' && entry.journalType !== 'reversal' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await reverseJournalEntry(entry, 'Estorno contabilístico');
                              showNotice('ok', `Lançamento ${entry.entryNumber} estornado com lançamento inverso.`);
                            } catch (err) {
                              showNotice('err', err instanceof Error ? err.message : 'Erro ao estornar.');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 hover:text-amber-500 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Estornar
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => deleteJournalEntry(entry.id)}
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                          title="Mover para reciclagem"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {entry.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-4 py-2 font-mono font-semibold text-zinc-800 dark:text-zinc-200 w-24">
                              {line.accountCode}
                            </td>
                            <td className="px-4 py-2 text-zinc-700 dark:text-zinc-300">
                              {line.accountName}
                              {line.memo && (
                                <span className="text-zinc-400 ml-2">— {line.memo}</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-zinc-500 w-44 truncate">
                              {line.costCenterName || line.vehiclePlate || '—'}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums w-32 text-zinc-900 dark:text-white">
                              {line.debit > 0 ? fmt(line.debit) : '—'}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums w-32 text-zinc-900 dark:text-white">
                              {line.credit > 0 ? fmt(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: RAZÃO & BALANCETE */}
      {tab === 'ledger' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {/* Balancete */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Balancete de Verificação
                </h2>
                <p className="text-[11px] text-zinc-500">Clique numa conta para abrir o respetivo Razão</p>
              </div>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                Σ D = {fmt(trialTotals.debit)} · Σ C = {fmt(trialTotals.credit)}
              </span>
            </div>
            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-medium">Conta</th>
                    <th className="text-right px-3 py-2.5 font-medium">Débito</th>
                    <th className="text-right px-3 py-2.5 font-medium">Crédito</th>
                    <th className="text-right px-3 py-2.5 font-medium">S. Devedor</th>
                    <th className="text-right px-3 py-2.5 font-medium">S. Credor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {trialBalance.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                        Sem movimentos contabilizados no período.
                      </td>
                    </tr>
                  ) : (
                    trialBalance.map((row) => (
                      <tr
                        key={row.code}
                        onClick={() => setSelectedLedgerCode(row.code)}
                        className={`cursor-pointer hover:bg-zinc-50 dark:hover:bg-zinc-900 ${
                          selectedLedgerCode === row.code ? 'bg-[#C6A15B]/10' : ''
                        }`}
                      >
                        <td className="px-3 py-2">
                          <span className="font-mono font-semibold text-zinc-950 dark:text-white mr-1.5">
                            {row.code}
                          </span>
                          <span className="text-zinc-600 dark:text-zinc-400">{row.name}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{fmt(row.debit)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{fmt(row.credit)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {row.debitBalance > 0 ? fmt(row.debitBalance) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {row.creditBalance > 0 ? fmt(row.creditBalance) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Razão da Conta */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Extrato de Razão (Conta {selectedLedgerCode})
              </h2>
              <select
                value={selectedLedgerCode}
                onChange={(e) => setSelectedLedgerCode(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 max-w-[260px]"
              >
                {sncAccounts.map((a) => (
                  <option key={a.id} value={a.code}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-medium">Data / Nº</th>
                    <th className="text-left px-3 py-2.5 font-medium">Descrição</th>
                    <th className="text-right px-3 py-2.5 font-medium">Débito</th>
                    <th className="text-right px-3 py-2.5 font-medium">Crédito</th>
                    <th className="text-right px-3 py-2.5 font-medium">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {ledgerLines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                        Sem movimentos na conta {selectedLedgerCode}.
                      </td>
                    </tr>
                  ) : (
                    ledgerLines.map((l, i) => (
                      <tr key={`${l.entryId}-${i}`}>
                        <td className="px-3 py-2 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                          <div>{l.date}</div>
                          <div className="text-[10px]">{l.entryNumber}</div>
                        </td>
                        <td className="px-3 py-2 text-zinc-900 dark:text-zinc-200">
                          <div>{l.description}</div>
                          {(l.costCenterName || l.vehiclePlate) && (
                            <div className="text-[10px] text-zinc-400">
                              {l.costCenterName || l.vehiclePlate}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {l.debit > 0 ? fmt(l.debit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {l.credit > 0 ? fmt(l.credit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-zinc-950 dark:text-white">
                          {fmt(l.runningBalance)}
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

      {/* TAB 5: BALANÇO SNC */}
      {tab === 'balance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#D4AF37] uppercase tracking-wider">
              ATIVO
            </h2>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Ativos Fixos Tangíveis Líquidos (Cl. 4)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.fixedAssets)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Clientes — Contas a Receber (21)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.clientsReceivable)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Estado e Outros Entes Públicos — A Recuperar (24)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.stateReceivable)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Acréscimos & Diferimentos Ativos (2721/281)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.accrualsAsset)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Caixa e Depósitos Bancários (Cl. 1)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.cashAndBanks)}</span>
              </div>
              <div className="pt-3 flex justify-between text-sm font-bold text-zinc-950 dark:text-white">
                <span>TOTAL DO ATIVO</span>
                <span className="font-mono tabular-nums">{fmt(balanceSheet.totalAssets)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-[#D4AF37] uppercase tracking-wider">
              CAPITAL PRÓPRIO & PASSIVO
            </h2>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Capital, Reservas e Resultados Transitados (Cl. 5)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.equityBase)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Resultado Líquido do Período (Cl. 7 − Cl. 6)</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    balanceSheet.periodNetResult >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'
                  }`}
                >
                  {fmt(balanceSheet.periodNetResult)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Financiamentos Obtidos — Capital (25)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.financingLiabilities)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Fornecedores (22)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.suppliersPayable)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Estado e Outros Entes Públicos — A Pagar (24)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.statePayable)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Cauções Reembolsáveis de Clientes (278)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.depositsLiability)}</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-300">Acréscimos & Diferimentos Passivos (2722/282)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(balanceSheet.accrualsLiability)}</span>
              </div>
              <div className="pt-3 flex justify-between text-sm font-bold text-zinc-950 dark:text-white">
                <span>TOTAL CAPITAL PRÓPRIO + PASSIVO</span>
                <span className="font-mono tabular-nums">{fmt(balanceSheet.totalEquityAndLiabilities)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: IVA, DEPRECIAÇÕES & ACRÉSCIMOS/DIFERIMENTOS */}
      {tab === 'taxes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Apuramento de IVA */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">Apuramento de IVA</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-900">
                <span className="text-zinc-500">IVA Liquidado (2433)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(vatSummary.vatCollected)}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-zinc-100 dark:border-zinc-900">
                <span className="text-zinc-500">IVA Dedutível (2432)</span>
                <span className="font-mono font-semibold tabular-nums">{fmt(vatSummary.vatDeductible)}</span>
              </div>
              <div className="flex justify-between py-2 font-semibold text-sm">
                <span>{vatSummary.vatPayable >= 0 ? 'IVA a Entregar' : 'IVA a Recuperar'}</span>
                <span className="font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
                  {fmt(Math.abs(vatSummary.vatPayable))}
                </span>
              </div>
            </div>
            {canCreate && (
              <button
                type="button"
                disabled={busy}
                onClick={handlePostVatSettlement}
                className="w-full py-2.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Lançar Apuramento de IVA no Diário
              </button>
            )}
          </div>

          {/* Depreciações da Frota */}
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">Depreciações Mensais</h2>
              <span className="font-mono text-xs font-bold text-[#9A7732] dark:text-[#D4AF37]">
                {fmt(totalMonthlyDepreciation)}/mês
              </span>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
              {fleetDepreciations.length === 0 ? (
                <p className="text-zinc-500 py-4">
                  Configure o valor de aquisição nas viaturas para calcular depreciações automáticas (25%/ano por omissão).
                </p>
              ) : (
                fleetDepreciations.map((d) => (
                  <div key={d.vehicleId} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{d.plate}</p>
                      <p className="text-[11px] text-zinc-500">
                        {d.label} · {d.annualPct}%/ano
                      </p>
                    </div>
                    <span className="font-mono tabular-nums">{fmt(d.monthlyAmount)}</span>
                  </div>
                ))
              )}
            </div>
            {canCreate && (
              <button
                type="button"
                disabled={busy || fleetDepreciations.length === 0}
                onClick={handlePostMonthlyDepreciations}
                className="w-full py-2.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Contabilizar Depreciações ({allPeriods ? currentMonth : periodMonth})
              </button>
            )}
          </div>

          {/* Acréscimos e Diferimentos */}
          <form
            onSubmit={handlePostAccrual}
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Acréscimos & Diferimentos (272 / 28)
            </h2>
            <div className="space-y-2.5 text-xs">
              <select
                value={accrualForm.kind}
                onChange={(e) =>
                  setAccrualForm((p) => ({
                    ...p,
                    kind: e.target.value as typeof accrualForm.kind,
                    counterpartAccount: e.target.value.includes('income') ? '721' : '626',
                  }))
                }
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="accrued_expense">Acréscimo de Gasto (D 6x / C 2722)</option>
                <option value="accrued_income">Acréscimo de Rendimento (D 2721 / C 7x)</option>
                <option value="deferred_expense">Gasto Diferido / Seguros (D 281 / C 6x)</option>
                <option value="deferred_income">Rendimento Diferido (D 7x / C 282)</option>
              </select>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={accrualForm.competenceDate}
                  onChange={(e) => setAccrualForm((p) => ({ ...p, competenceDate: e.target.value }))}
                  className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                  title="Data de competência"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="Valor"
                  value={accrualForm.amount}
                  onChange={(e) => setAccrualForm((p) => ({ ...p, amount: e.target.value }))}
                  className="px-2.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
                />
              </div>

              <select
                value={accrualForm.counterpartAccount}
                onChange={(e) => setAccrualForm((p) => ({ ...p, counterpartAccount: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                {sncAccounts
                  .filter((a) => a.sncClass === 6 || a.sncClass === 7)
                  .map((a) => (
                    <option key={a.id} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
              </select>

              <input
                type="text"
                placeholder="Descrição (ex: Seguro anual diferido 12 meses)"
                value={accrualForm.description}
                onChange={(e) => setAccrualForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>

            {canCreate && (
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Registar Acréscimo / Diferimento
              </button>
            )}
          </form>
        </div>
      )}

      {/* TAB 7: FECHOS MENSAL / ANUAL & EXPORTAÇÃO */}
      {tab === 'closures' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleClosePeriod}
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Novo Fecho Contabilístico
            </h2>
            <p className="text-xs text-zinc-500">
              Fechar um mês ou ano bloqueia lançamentos retroativos nesse período até reabertura autorizada.
            </p>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setClosureType('monthly');
                    setClosurePeriodKey(currentMonth);
                  }}
                  className={`py-2 rounded-lg border font-medium cursor-pointer ${
                    closureType === 'monthly'
                      ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-zinc-950 dark:text-[#D4AF37]'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                  }`}
                >
                  Fecho Mensal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClosureType('annual');
                    setClosurePeriodKey(today.slice(0, 4));
                  }}
                  className={`py-2 rounded-lg border font-medium cursor-pointer ${
                    closureType === 'annual'
                      ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-zinc-950 dark:text-[#D4AF37]'
                      : 'border-zinc-200 dark:border-zinc-800 text-zinc-500'
                  }`}
                >
                  Fecho Anual
                </button>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">
                  {closureType === 'monthly' ? 'Mês (AAAA-MM)' : 'Ano Fiscal (AAAA)'}
                </label>
                {closureType === 'monthly' ? (
                  <input
                    type="month"
                    value={closurePeriodKey}
                    onChange={(e) => setClosurePeriodKey(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                  />
                ) : (
                  <input
                    type="text"
                    value={closurePeriodKey}
                    onChange={(e) => setClosurePeriodKey(e.target.value)}
                    placeholder="2026"
                    required
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
                  />
                )}
              </div>
              <textarea
                rows={2}
                value={closureNotes}
                onChange={(e) => setClosureNotes(e.target.value)}
                placeholder="Notas para o contabilista..."
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
            {canCreate && (
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-[#0A0A0B] text-xs font-semibold cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Executar Fecho do Período
              </button>
            )}
          </form>

          <div className="lg:col-span-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Histórico de Fechos Mensais e Anuais
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Período</th>
                    <th className="text-left px-4 py-3 font-medium">Tipo</th>
                    <th className="text-right px-4 py-3 font-medium">Resultado Líquido</th>
                    <th className="text-left px-4 py-3 font-medium">Estado</th>
                    <th className="text-right px-4 py-3 font-medium">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {accountingClosures.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-zinc-500">
                        Nenhum período fechado ainda.
                      </td>
                    </tr>
                  ) : (
                    accountingClosures.map((cls) => (
                      <tr key={cls.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-950 dark:text-white">
                          {cls.period}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-500">
                          {cls.closureType === 'annual' ? 'Anual' : 'Mensal'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {fmt(cls.netResult)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`text-[11px] font-semibold ${
                              cls.status === 'closed'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {cls.status === 'closed' ? `Fechado (${cls.closedAt})` : 'Aberto / Reaberto'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                saveAccountingClosure(
                                  {
                                    ...cls,
                                    status: cls.status === 'closed' ? 'open' : 'closed',
                                    reopenedAt: cls.status === 'closed' ? today : cls.reopenedAt,
                                    reopenedBy:
                                      cls.status === 'closed'
                                        ? userProfile?.displayName || 'Contabilista'
                                        : cls.reopenedBy,
                                    closedAt: cls.status === 'closed' ? cls.closedAt : today,
                                    closedBy: cls.status === 'closed' ? cls.closedBy : userProfile?.displayName || 'Contabilista',
                                  },
                                  cls.id
                                )
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#C6A15B] cursor-pointer"
                            >
                              {cls.status === 'closed' ? (
                                <>
                                  <Unlock className="w-3.5 h-3.5" /> Reabrir
                                </>
                              ) : (
                                <>
                                  <Lock className="w-3.5 h-3.5" /> Fechar
                                </>
                              )}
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

      {/* MODAL: NOVA / EDITAR CONTA SNC */}
      <Modal
        open={accModalOpen}
        onClose={() => setAccModalOpen(false)}
        title={editingAcc ? `Editar Conta ${editingAcc.code}` : 'Nova Conta / Subconta SNC'}
        size="md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Código SNC *</label>
              <input
                type="text"
                required
                value={accForm.code}
                onChange={(e) => {
                  const v = e.target.value;
                  const first = Number(v.slice(0, 1));
                  setAccForm((p) => ({
                    ...p,
                    code: v,
                    sncClass: first >= 1 && first <= 8 ? first : p.sncClass,
                    accountType: first >= 1 && first <= 8 ? inferAccountType(first) : p.accountType,
                  }));
                }}
                placeholder="ex: 62421"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Conta Mãe (Opcional)</label>
              <input
                type="text"
                value={accForm.parentCode}
                onChange={(e) => setAccForm((p) => ({ ...p, parentCode: e.target.value }))}
                placeholder="ex: 6242"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-zinc-500 mb-1">Designação *</label>
            <input
              type="text"
              required
              value={accForm.name}
              onChange={(e) => setAccForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Classe SNC</label>
              <select
                value={accForm.sncClass}
                onChange={(e) => {
                  const cls = Number(e.target.value);
                  setAccForm((p) => ({ ...p, sncClass: cls, accountType: inferAccountType(cls) }));
                }}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                {Object.entries(SNC_CLASS_NAMES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {k} — {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Natureza</label>
              <select
                value={accForm.defaultNature}
                onChange={(e) =>
                  setAccForm((p) => ({ ...p, defaultNature: e.target.value as SncAccount['defaultNature'] }))
                }
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="debit">Devedora</option>
                <option value="credit">Credora</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!accForm.isSummary}
                onChange={(e) => setAccForm((p) => ({ ...p, isSummary: !e.target.checked }))}
                className="accent-[#C6A15B]"
              />
              Aceita lançamentos diretos
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={accForm.accountantValidated}
                onChange={(e) => setAccForm((p) => ({ ...p, accountantValidated: e.target.checked }))}
                className="accent-[#C6A15B]"
              />
              Validada pelo contabilista
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setAccModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
            >
              Guardar Conta
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: CENTRO DE CUSTO */}
      <Modal
        open={ccModalOpen}
        onClose={() => setCcModalOpen(false)}
        title={editingCc ? 'Editar Centro de Custo' : 'Novo Centro de Custo / Resultados'}
        size="md"
      >
        <form onSubmit={handleSaveCostCenter} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Código *</label>
              <input
                type="text"
                required
                value={ccForm.code}
                onChange={(e) => setCcForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="ex: CC-FROTA2"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Categoria</label>
              <select
                value={ccForm.category}
                onChange={(e) =>
                  setCcForm((p) => ({ ...p, category: e.target.value as CostCenterCategory }))
                }
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="rental">Aluguer Particular</option>
                <option value="tvde">TVDE</option>
                <option value="uber_eats">Uber Eats</option>
                <option value="slot">SLOT</option>
                <option value="buy_sell">Compra e Venda</option>
                <option value="workshop">Oficina</option>
                <option value="admin">Administração</option>
                <option value="marketing">Marketing</option>
                <option value="vehicle">Viatura Individual</option>
                <option value="custom">Personalizado</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-zinc-500 mb-1">Designação *</label>
            <input
              type="text"
              required
              value={ccForm.name}
              onChange={(e) => setCcForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            />
          </div>
          {ccForm.category === 'vehicle' && (
            <div>
              <label className="block text-zinc-500 mb-1">Associar Viatura</label>
              <select
                value={ccForm.vehicleId}
                onChange={(e) => setCcForm((p) => ({ ...p, vehicleId: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="">Selecionar viatura...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-zinc-500 mb-1">Classificação</label>
            <select
              value={ccForm.kind}
              onChange={(e) => setCcForm((p) => ({ ...p, kind: e.target.value as CostCenter['kind'] }))}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="both">Centro de Custo & Resultados</option>
              <option value="cost_center">Apenas Centro de Custo</option>
              <option value="profit_center">Centro de Resultados</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setCcModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
            >
              Guardar Centro
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: LANÇAMENTO PARTIDAS DOBRADAS */}
      <Modal
        open={jeModalOpen}
        onClose={() => setJeModalOpen(false)}
        title="Novo Lançamento Contabilístico (Partidas Dobradas)"
        subtitle="A soma dos Débitos tem de igualar exatamente a soma dos Créditos."
        size="xl"
      >
        <form onSubmit={handleSaveJournal} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Data do Registo *</label>
              <input
                type="date"
                required
                value={jeForm.date}
                onChange={(e) => setJeForm((p) => ({ ...p, date: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Data de Competência *</label>
              <input
                type="date"
                required
                value={jeForm.competenceDate}
                onChange={(e) => setJeForm((p) => ({ ...p, competenceDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Documento de Suporte</label>
              <input
                type="text"
                value={jeForm.referenceDoc}
                onChange={(e) => setJeForm((p) => ({ ...p, referenceDoc: e.target.value }))}
                placeholder="ex: FT 2026/12"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-zinc-500 mb-1">Descrição do Lançamento *</label>
            <input
              type="text"
              required
              value={jeForm.description}
              onChange={(e) => setJeForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="ex: Registo de fatura de manutenção ou regularização contabilística"
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">Linhas do Diário</span>
              <button
                type="button"
                onClick={() =>
                  setJeForm((p) => ({
                    ...p,
                    lines: [
                      ...p.lines,
                      {
                        id: `l_${Date.now()}`,
                        accountCode: sncAccounts[0]?.code || '121',
                        debit: '',
                        credit: '',
                        costCenterId: '',
                        vehicleId: '',
                        description: '',
                      },
                    ],
                  }))
                }
                className="text-[#9A7732] dark:text-[#D4AF37] font-semibold cursor-pointer"
              >
                + Adicionar Linha
              </button>
            </div>

            {jeForm.lines.map((line, idx) => (
              <div
                key={line.id}
                className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40"
              >
                <select
                  value={line.accountCode}
                  onChange={(e) =>
                    setJeForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) => (i === idx ? { ...x, accountCode: e.target.value } : x)),
                    }))
                  }
                  className="col-span-12 sm:col-span-4 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  {sncAccounts.map((a) => (
                    <option key={a.id} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={line.costCenterId}
                  onChange={(e) =>
                    setJeForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) => (i === idx ? { ...x, costCenterId: e.target.value } : x)),
                    }))
                  }
                  className="col-span-6 sm:col-span-3 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="">Centro de custo...</option>
                  {costCenters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Débito"
                  value={line.debit}
                  onChange={(e) =>
                    setJeForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, debit: e.target.value, credit: e.target.value ? '' : x.credit } : x
                      ),
                    }))
                  }
                  className="col-span-3 sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-right"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Crédito"
                  value={line.credit}
                  onChange={(e) =>
                    setJeForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, credit: e.target.value, debit: e.target.value ? '' : x.debit } : x
                      ),
                    }))
                  }
                  className="col-span-3 sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-right"
                />
                <button
                  type="button"
                  disabled={jeForm.lines.length <= 2}
                  onClick={() =>
                    setJeForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }))
                  }
                  className="col-span-12 sm:col-span-1 text-zinc-400 hover:text-red-500 disabled:opacity-30 cursor-pointer flex justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center gap-6 font-mono">
              <span>Débito: <strong>{fmt(jeDebitSum)}</strong></span>
              <span>Crédito: <strong>{fmt(jeCreditSum)}</strong></span>
              <span className={jeBalanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'}>
                {jeBalanced ? 'Equilibrado (Δ = 0,00)' : `Diferença: ${fmt(Math.abs(jeDebitSum - jeCreditSum))}`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setJeModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || !jeBalanced}
                className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold disabled:opacity-40 cursor-pointer"
              >
                Confirmar Lançamento
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
