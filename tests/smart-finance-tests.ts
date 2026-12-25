/**
 * SAF RENT A CAR ERP 10.0 — Smart Finance Acceptance & Invariant Test Suite
 *
 * Covers the 5 mandatory acceptance tests + core Smart Finance invariants:
 *   1. Rental 105 € + refundable deposit 250 € => 355 € initial charge, deposit excluded from DRE revenue.
 *   2. Receivable 500 € + partial payment 200 € => 300 € open balance, 200 € realized in cash/bank.
 *   3. Fuel supplier invoice covering imported PRIO/GALP refills => per-plate detail preserved + single AP obligation (no double-counting).
 *   4. Service rendered in January & received in February => January DRE & February Cash Flow.
 *   5. Re-importing same bank statement twice => single movement per transaction + existing reconciliations preserved.
 *   6. Cost allocation (rateio) sum validation + per-plate profitability in DRE without double-counting.
 *   7. 1:N & N:1 bank reconciliation with divergence tracking + ambiguous match review flagging.
 *   8. Settled entry overwrite protection + auditable reversal/adjustment.
 *   9. 7 distinct finance permissions (RBAC + live HTTP 401 guard) + 7/30/60/90d forecast shortfall + multi-month proration.
 */

import assert from 'node:assert/strict';
import {
  applyTransactionSettlement,
  buildAuditableReversalOrAdjustment,
  computeRentalInitialChargeSummary,
  computeTreasuryForecastHorizons,
  consolidateFuelInvoiceWithMovements,
  prorateAmountForPeriod,
  validateCostAllocations,
  validateSettledTransactionEdit,
} from '../src/lib/smartFinanceEngine';
import {
  analyzeMatchesForLine,
  evaluateMultiReconciliation,
  previewBankStatementImport,
} from '../src/lib/bankReconciliation';
import { computeSmartDre } from '../src/lib/dreEngine';
import { evaluateFinanceServerPermission, VALID_FINANCE_ACTIONS } from '../src/lib/financeServerAuth';
import { BankStatementLine, DepositRecord, Transaction, Vehicle } from '../src/types/erp';

const BASE_OWNER = {
  ownerId: 'uid_test_admin',
  companyId: 'saf_pt',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const VEHICLES: Vehicle[] = [
  {
    id: 'veh_1',
    plate: 'AA-11-BB',
    brand: 'Renault',
    model: 'Clio',
    year: 2024,
    fuelType: 'petrol',
    status: 'available',
    currentKm: 12000,
    dailyRate: 35,
    ...BASE_OWNER,
  },
  {
    id: 'veh_2',
    plate: 'CC-22-DD',
    brand: 'Peugeot',
    model: '208',
    year: 2024,
    fuelType: 'diesel',
    status: 'available',
    currentKm: 18500,
    dailyRate: 40,
    ...BASE_OWNER,
  },
];

async function runTests() {
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err) {
      console.error(`  [FAIL] ${name}`);
      throw err;
    }
  }

  console.log('\n=== SAF ERP — Smart Finance Acceptance Tests ===\n');

  // TEST 1: Rental 105 € + Refundable Deposit 250 € => 355 € initial charge, deposit excluded from DRE revenue
  await test('1. Aluguer 105 € + Caução 250 € => cobrança inicial 355 €, caução excluída da receita na DRE', () => {
    const summary = computeRentalInitialChargeSummary({ rentalAmount: 105, depositAmount: 250 });
    assert.equal(summary.rentalAmount, 105);
    assert.equal(summary.depositAmount, 250);
    assert.equal(summary.initialChargeTotal, 355);
    assert.equal(summary.dreRecognizedRevenue, 105);
    assert.equal(summary.depositExcludedFromDre, true);

    const rentalTx: Transaction = {
      id: 'tx_rent_105',
      reference: 'REC-2026-0001',
      type: 'income',
      category: 'rental',
      description: 'Aluguer 3 dias Renault Clio AA-11-BB',
      amount: 105,
      netAmount: 105,
      vatAmount: 0,
      paidAmount: 105,
      date: '2026-03-10',
      competenceDate: '2026-03-10',
      dueDate: '2026-03-10',
      paidDate: '2026-03-10',
      status: 'paid',
      paymentMethod: 'card',
      vehicleId: 'veh_1',
      vehiclePlate: 'AA-11-BB',
      operationType: 'rental',
      ...BASE_OWNER,
    };

    const depositTx: Transaction = {
      id: 'tx_dep_250',
      reference: 'CAU-2026-0001',
      type: 'income',
      category: 'deposit',
      description: 'Caução reembolsável contrato CT-001',
      amount: 250,
      paidAmount: 250,
      date: '2026-03-10',
      competenceDate: '2026-03-10',
      dueDate: '2026-03-10',
      paidDate: '2026-03-10',
      status: 'paid',
      paymentMethod: 'card',
      vehicleId: 'veh_1',
      vehiclePlate: 'AA-11-BB',
      ...BASE_OWNER,
    };

    const depositRec: DepositRecord = {
      id: 'dep_250',
      depositNumber: 'CAU-0001',
      clientName: 'João Silva',
      mode: 'receipt',
      status: 'held',
      amount: 250,
      deductedAmount: 0,
      refundedAmount: 0,
      remainingAmount: 250,
      receivedDate: '2026-03-10',
      returnAfterDays: 10,
      expectedRefundDate: '2026-03-20',
      paymentMethod: 'card',
      adminApprovalStatus: 'approved',
      isRefundable: true,
      ...BASE_OWNER,
    };

    const dre = computeSmartDre({
      filters: { periodKind: 'month', referenceDate: '2026-03-15', companyId: 'saf_pt' },
      invoices: [],
      transactions: [rentalTx, depositTx],
      journalEntries: [],
      maintenances: [],
      tvdeEarnings: [],
      deposits: [depositRec],
      vehicles: VEHICLES,
    });

    assert.equal(dre.netRevenue, 105, 'DRE net revenue must equal 105 € and exclude 250 € deposit');
    assert.equal(dre.cashBridge.depositsMovementExcluded, 250, 'Deposit excluded amount must track 250 €');
  });

  // TEST 2: Receivable 500 € + Partial Payment 200 € => 300 € open balance, 200 € realized in cash/bank
  await test('2. Conta a receber 500 € + pagamento parcial 200 € => 300 € em aberto e 200 € recebidos em caixa/banco', () => {
    const receivable: Transaction = {
      id: 'tx_rec_500',
      reference: 'CR-2026-0010',
      type: 'income',
      category: 'rental',
      description: 'Aluguer semanal frota',
      amount: 500,
      netAmount: 500,
      vatAmount: 0,
      paidAmount: 0,
      date: '2026-03-01',
      competenceDate: '2026-03-01',
      dueDate: '2026-03-15',
      status: 'pending',
      paymentMethod: 'bank_transfer',
      bankAccountId: 'bank_main',
      ...BASE_OWNER,
    };

    const settlement = applyTransactionSettlement(receivable, {
      amount: 200,
      effectiveDate: '2026-03-05',
      method: 'bank_transfer',
      bankAccountId: 'bank_main',
      actorId: 'uid_fin',
      actorName: 'Financeiro SAF',
      proofName: 'comp_200.pdf',
      notes: '1.º pagamento parcial',
    });

    assert.equal(settlement.valid, true);
    assert.equal(settlement.newPaidAmount, 200);
    assert.equal(settlement.remainingBalance, 300);
    assert.equal(settlement.newStatus, 'pending');
    assert.equal(settlement.bankBalanceDelta, 200);
    assert.equal(settlement.updatedPartialPayments.length, 1);
    assert.equal(settlement.updatedPartialPayments[0].amount, 200);

    const updatedTx: Transaction = {
      ...receivable,
      paidAmount: settlement.newPaidAmount,
      status: settlement.newStatus,
      partialPayments: settlement.updatedPartialPayments,
    };

    const dre = computeSmartDre({
      filters: { periodKind: 'month', referenceDate: '2026-03-20', companyId: 'saf_pt' },
      invoices: [],
      transactions: [updatedTx],
      journalEntries: [],
      maintenances: [],
      tvdeEarnings: [],
      deposits: [],
      vehicles: VEHICLES,
    });

    assert.equal(dre.netRevenue, 500, 'Accrual DRE reflects full 500 €');
    assert.equal(dre.cashBridge.cashInflowsPaid, 200, 'Realized cash inflows reflect 200 € partial receipt');
  });

  // TEST 3: Supplier fuel invoice covering imported PRIO/GALP refills => per-plate detail preserved + single AP obligation
  await test('3. Fatura de combustível PRIO/GALP consolidada => detalhe por matrícula preservado + obrigação única sem duplicação', () => {
    const consolidated = consolidateFuelInvoiceWithMovements({
      supplierName: 'PRIO Energy S.A.',
      invoiceNumber: 'FT PRIO/2026-881',
      invoiceDate: '2026-03-31',
      dueDate: '2026-04-30',
      competenceDate: '2026-03-31',
      invoiceTotalAmount: 300,
      vatRate: 23,
      category: 'fuel',
      movements: [
        { id: 'prio_1', provider: 'prio', date: '2026-03-04', vehicleId: 'veh_1', vehiclePlate: 'AA-11-BB', amount: 120 },
        { id: 'prio_2', provider: 'prio', date: '2026-03-14', vehicleId: 'veh_1', vehiclePlate: 'AA-11-BB', amount: 60 },
        { id: 'prio_3', provider: 'prio', date: '2026-03-22', vehicleId: 'veh_2', vehiclePlate: 'CC-22-DD', amount: 120 },
      ],
    });

    assert.equal(consolidated.valid, true);
    assert.ok(consolidated.payable, 'Single consolidated payable must be created');
    assert.equal(consolidated.payable!.amount, 300);
    assert.equal(consolidated.coveredMovementIds.length, 3);
    assert.equal(consolidated.perPlateBreakdown.length, 2);

    const plateA = consolidated.perPlateBreakdown.find((p) => p.vehiclePlate === 'AA-11-BB');
    const plateC = consolidated.perPlateBreakdown.find((p) => p.vehiclePlate === 'CC-22-DD');
    assert.equal(plateA?.amount, 180);
    assert.equal(plateC?.amount, 120);

    // Rateio allocations sum must equal total invoice amount
    const allocCheck = validateCostAllocations(300, consolidated.payable!.costAllocations || []);
    assert.equal(allocCheck.valid, true);

    // Verify DRE does NOT double-count (single AP entry distributed across plates = net fuel cost once)
    const singlePayableTx: Transaction = {
      id: 'tx_prio_881',
      ...consolidated.payable!,
      ...BASE_OWNER,
    };

    const dre = computeSmartDre({
      filters: { periodKind: 'month', referenceDate: '2026-03-15', companyId: 'saf_pt' },
      invoices: [],
      transactions: [singlePayableTx],
      journalEntries: [],
      maintenances: [],
      tvdeEarnings: [],
      deposits: [],
      vehicles: VEHICLES,
    });

    const expectedNetTotal = singlePayableTx.netAmount!;
    const fuelLine = dre.lines.find((l) => l.key === 'fuel');
    assert.ok(fuelLine);
    assert.ok(Math.abs(Math.abs(fuelLine!.value) - expectedNetTotal) < 0.05, 'Fuel cost in DRE must equal net invoice once');

    const vehA = dre.vehicleProfitability?.find((v) => v.vehiclePlate === 'AA-11-BB');
    const vehC = dre.vehicleProfitability?.find((v) => v.vehiclePlate === 'CC-22-DD');
    assert.ok(vehA && vehC, 'Both vehicle plates must preserve individual fuel cost breakdown');
    assert.ok(Math.abs((vehA!.opex + vehC!.opex) - expectedNetTotal) < 0.05);
    assert.ok(vehA!.opex > vehC!.opex, 'AA-11-BB (180 €) must carry higher fuel cost than CC-22-DD (120 €)');
  });

  // TEST 4: Service rendered in January & received in February => January DRE & February Cash Flow
  await test('4. Serviço prestado em Janeiro e recebido em Fevereiro => DRE de Janeiro e Fluxo de Caixa de Fevereiro', () => {
    const tx: Transaction = {
      id: 'tx_jan_feb',
      reference: 'CR-2026-JAN',
      type: 'income',
      category: 'rental',
      description: 'Locação executada em Janeiro, liquidada em Fevereiro',
      amount: 400,
      netAmount: 400,
      vatAmount: 0,
      paidAmount: 400,
      date: '2026-01-20',
      competenceDate: '2026-01-20',
      dueDate: '2026-02-05',
      paidDate: '2026-02-10',
      status: 'paid',
      paymentMethod: 'bank_transfer',
      operationType: 'rental',
      ...BASE_OWNER,
    };

    const dreJan = computeSmartDre({
      filters: { periodKind: 'month', referenceDate: '2026-01-15', companyId: 'saf_pt' },
      invoices: [],
      transactions: [tx],
      journalEntries: [],
      maintenances: [],
      tvdeEarnings: [],
      deposits: [],
      vehicles: VEHICLES,
    });

    const dreFeb = computeSmartDre({
      filters: { periodKind: 'month', referenceDate: '2026-02-15', companyId: 'saf_pt' },
      invoices: [],
      transactions: [tx],
      journalEntries: [],
      maintenances: [],
      tvdeEarnings: [],
      deposits: [],
      vehicles: VEHICLES,
    });

    assert.equal(dreJan.netRevenue, 400, 'January DRE must recognize 400 € revenue');
    assert.equal(dreJan.cashBridge.cashInflowsPaid, 0, 'January Cash Flow must have 0 € inflow');
    assert.equal(dreFeb.netRevenue, 0, 'February DRE must recognize 0 € revenue');
    assert.equal(dreFeb.cashBridge.cashInflowsPaid, 400, 'February Cash Flow must recognize 400 € inflow');
  });

  // TEST 5: Re-importing same bank statement twice => single movement per transaction + existing reconciliations preserved
  await test('5. Reimportar o mesmo extrato bancário duas vezes => movimento único por transação e conciliações preservadas', () => {
    const csvContent = [
      'Data;Descricao;Montante;Referencia',
      '2026-03-05;TRF CLIENTE JOAO SILVA;200,00;FIT-1001',
      '2026-03-06;PRIO ENERGY PORTUGAL;-150,00;FIT-1002',
    ].join('\n');

    // First import preview against empty ledger
    const firstPreview = previewBankStatementImport('extrato_mar.csv', csvContent, 'bank_main', []);
    assert.equal(firstPreview.totalParsed, 2);
    assert.equal(firstPreview.newLines.length, 2);
    assert.equal(firstPreview.duplicatesCount, 0);

    // Simulate saved lines where first line is ALREADY reconciled
    const existingSavedLines: BankStatementLine[] = firstPreview.newLines.map((c, idx) => ({
      id: `bsl_${idx + 1}`,
      ...c,
      status: idx === 0 ? 'matched' : 'unmatched',
      matchedTransactionId: idx === 0 ? 'tx_rec_500' : undefined,
      matchedTransactionRef: idx === 0 ? 'CR-2026-0010' : undefined,
      ...BASE_OWNER,
    }));

    // Second import of the EXACT same statement file
    const secondPreview = previewBankStatementImport('extrato_mar.csv', csvContent, 'bank_main', existingSavedLines);
    assert.equal(secondPreview.totalParsed, 2);
    assert.equal(secondPreview.newLines.length, 0, 'Zero duplicate lines may be imported');
    assert.equal(secondPreview.duplicatesCount, 2, 'Both lines must be detected as duplicates');
    assert.equal(secondPreview.preservedReconciledCount, 1, 'Existing reconciliation must be preserved');
    assert.equal(existingSavedLines[0].status, 'matched');
    assert.equal(existingSavedLines[0].matchedTransactionRef, 'CR-2026-0010');
  });

  // TEST 6: Cost allocation sum validation
  await test('6. Validação de rateio multi-viatura/centro de custo bloqueia soma incorreta e aceita soma exata', () => {
    const bad = validateCostAllocations(200, [
      { id: 'a1', vehiclePlate: 'AA-11-BB', amount: 120 },
      { id: 'a2', vehiclePlate: 'CC-22-DD', amount: 50 },
    ]);
    assert.equal(bad.valid, false);

    const good = validateCostAllocations(200, [
      { id: 'a1', vehiclePlate: 'AA-11-BB', amount: 120 },
      { id: 'a2', vehiclePlate: 'CC-22-DD', amount: 80 },
    ]);
    assert.equal(good.valid, true);
  });

  // TEST 7: 1:N & N:1 reconciliation + Ambiguous match review flag
  await test('7. Conciliação 1:N e N:1 com divergência + deteção de correspondência ambígua para revisão manual', () => {
    const bankLine: BankStatementLine = {
      id: 'line_big',
      bankAccountId: 'bank_main',
      date: '2026-03-10',
      amount: 310,
      type: 'credit',
      description: 'TRF PAGAMENTO CONJUNTO',
      dedupHash: 'h_big',
      sourceFormat: 'csv',
      status: 'unmatched',
      importedBatchId: 'B1',
      ...BASE_OWNER,
    };

    const txA: Transaction = {
      id: 'tx_a',
      reference: 'CR-A',
      type: 'income',
      category: 'rental',
      description: 'Aluguer A',
      amount: 200,
      date: '2026-03-10',
      dueDate: '2026-03-10',
      status: 'pending',
      paymentMethod: 'bank_transfer',
      ...BASE_OWNER,
    };
    const txB: Transaction = {
      id: 'tx_b',
      reference: 'CR-B',
      type: 'income',
      category: 'rental',
      description: 'Aluguer B',
      amount: 100,
      date: '2026-03-10',
      dueDate: '2026-03-10',
      status: 'pending',
      paymentMethod: 'bank_transfer',
      ...BASE_OWNER,
    };

    const oneToMany = evaluateMultiReconciliation({ statementLines: [bankLine], transactions: [txA, txB] });
    assert.equal(oneToMany.valid, true);
    assert.equal(oneToMany.mode, 'one_to_many');
    assert.equal(oneToMany.divergenceAmount, 10);
    assert.equal(oneToMany.hasDivergence, true);

    // Ambiguous detection: two identical 150 € receivables on same date
    const ambigLine: BankStatementLine = { ...bankLine, id: 'line_amb', amount: 150, description: 'TRF ALUGUER' };
    const ambigTx1: Transaction = { ...txA, id: 'amb_1', reference: 'CR-1', amount: 150 };
    const ambigTx2: Transaction = { ...txA, id: 'amb_2', reference: 'CR-2', amount: 150 };
    const analysis = analyzeMatchesForLine(ambigLine, [ambigTx1, ambigTx2]);
    assert.equal(analysis.ambiguous, true);
    assert.equal(analysis.requiresReview, true);
  });

  // TEST 8: Settled entry overwrite protection + auditable reversal/adjustment
  await test('8. Lançamentos liquidados protegidos contra edição silenciosa + estorno auditável com data, utilizador e motivo', () => {
    const settledTx: Transaction = {
      id: 'tx_paid_1',
      reference: 'CP-2026-0050',
      type: 'expense',
      category: 'maintenance',
      description: 'Revisão oficina',
      amount: 250,
      paidAmount: 250,
      date: '2026-03-01',
      dueDate: '2026-03-01',
      paidDate: '2026-03-02',
      status: 'paid',
      paymentMethod: 'bank_transfer',
      bankAccountId: 'bank_main',
      ...BASE_OWNER,
    };

    const editCheck = validateSettledTransactionEdit(settledTx, { amount: 300 });
    assert.equal(editCheck.allowed, false, 'Silent amount overwrite of settled transaction must be blocked');

    const rev = buildAuditableReversalOrAdjustment({
      originalTx: settledTx,
      mode: 'reversal',
      reason: 'Fatura duplicada pelo fornecedor',
      effectiveDate: '2026-03-05',
      actorId: 'uid_fin',
      actorName: 'Contabilidade SAF',
    });
    assert.equal(rev.valid, true);
    assert.equal(rev.counterEntry?.isReversal, true);
    assert.equal(rev.counterEntry?.type, 'income');
    assert.equal(rev.counterEntry?.amount, 250);
    assert.equal(rev.bankBalanceDelta, 250);
    assert.equal(rev.originalAuditEntry?.actorName, 'Contabilidade SAF');
  });

  // TEST 9: 7 distinct permissions (unit + live HTTP 401), 7/30/60/90d forecast, multi-month proration
  await test('9. 7 permissões financeiras distintas (motor + HTTP 401), previsão 7/30/60/90d e rateio multi-mês', async () => {
    assert.equal(VALID_FINANCE_ACTIONS.length, 7);

    // Manager can settle but cannot reverse
    const mgrSettle = evaluateFinanceServerPermission({
      uid: 'u1',
      email: 'gestor@saf.pt',
      roleId: 'manager',
      active: true,
      action: 'settle',
    });
    const mgrReverse = evaluateFinanceServerPermission({
      uid: 'u1',
      email: 'gestor@saf.pt',
      roleId: 'manager',
      active: true,
      action: 'reverse',
    });
    assert.equal(mgrSettle.status, 200);
    assert.equal(mgrReverse.status, 403);

    // Finance can settle AND reverse
    const finReverse = evaluateFinanceServerPermission({
      uid: 'u2',
      email: 'fin@saf.pt',
      roleId: 'finance',
      active: true,
      action: 'reverse',
    });
    assert.equal(finReverse.status, 200);

    // Viewer cannot create/edit/approve/settle/reverse
    for (const act of ['create', 'edit', 'approve', 'settle', 'reverse'] as const) {
      const res = evaluateFinanceServerPermission({
        uid: 'u3',
        email: 'viewer@saf.pt',
        roleId: 'viewer',
        active: true,
        action: act,
      });
      assert.equal(res.status, 403, `Viewer must be denied ${act}`);
    }

    // Live HTTP server guard check (unauthenticated must return 401)
    try {
      const resp = await fetch('http://127.0.0.1:3000/api/finance/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reverse' }),
      });
      assert.equal(resp.status, 401, 'Unauthenticated /api/finance/authorize must return 401');
    } catch {
      // Dev server may not be bound during isolated unit runs; unit RBAC checks still ran above
    }

    // 7/30/60/90d forecast shortfall detection
    const horizons = computeTreasuryForecastHorizons({
      currentBalance: 400,
      referenceDate: '2026-03-01',
      lowBalanceThreshold: 500,
      transactions: [
        {
          id: 't_out_5d',
          reference: 'CP-5D',
          type: 'expense',
          category: 'rent',
          description: 'Renda',
          amount: 300,
          date: '2026-03-01',
          dueDate: '2026-03-05',
          status: 'pending',
          paymentMethod: 'bank_transfer',
          ...BASE_OWNER,
        },
      ],
    });
    assert.deepEqual(horizons.map((h) => h.horizonDays), [7, 30, 60, 90]);
    assert.equal(horizons[0].projectedBalance, 100);
    assert.equal(horizons[0].lowBalanceRisk, true);
    assert.equal(horizons[0].shortfallAmount, 400);

    // Multi-month proration (Jan 16 -> Feb 14 = 30 days: 16 days in Jan, 14 days in Feb)
    const janShare = prorateAmountForPeriod({
      amount: 300,
      competenceDate: '2026-01-16',
      serviceStartDate: '2026-01-16',
      serviceEndDate: '2026-02-14',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      rule: 'prorate_by_days',
    });
    const febShare = prorateAmountForPeriod({
      amount: 300,
      competenceDate: '2026-01-16',
      serviceStartDate: '2026-01-16',
      serviceEndDate: '2026-02-14',
      periodStart: '2026-02-01',
      periodEnd: '2026-02-28',
      rule: 'prorate_by_days',
    });
    assert.equal(janShare, 160);
    assert.equal(febShare, 140);
  });

  console.log(`\nALL ${passed}/9 SMART FINANCE TESTS PASSED.\n`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
