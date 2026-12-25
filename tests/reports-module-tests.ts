import assert from 'node:assert/strict';
import {
  buildReport,
  type ReportDataBundle,
  type ReportFilterState,
  type ReportPermissions,
} from '../src/lib/reportsEngine.ts';
import {
  evaluateReportServerPermission,
  executeAuthorizedReportQuery,
} from '../src/lib/reportsServerAuth.ts';
import { buildStructuredReportTableData } from '../src/lib/exportUtils.ts';
import type {
  Contract,
  DepositRecord,
  DriverSettlement,
  MaintenanceOrder,
  SupplierInvoice,
  Transaction,
  Vehicle,
} from '../src/types/erp.ts';

function createEmptyBundle(): ReportDataBundle {
  return {
    vehicles: [],
    clients: [],
    suppliers: [],
    parties: [],
    contracts: [],
    inspections: [],
    deposits: [],
    transactions: [],
    bankAccounts: [],
    bankStatementLines: [],
    invoices: [],
    journalEntries: [],
    costCenters: [],
    maintenances: [],
    purchaseOrders: [],
    supplierInvoices: [],
    stockParts: [],
    stockMovements: [],
    tvdeEarnings: [],
    driverSettlements: [],
    insurancePolicies: [],
    insuranceClaims: [],
    trafficFinesTolls: [],
    vehicleSales: [],
    fleetDocuments: [],
    integrationConfigs: [],
    integrationSyncLogs: [],
    integrationRecords: [],
    websiteInquiries: [],
    auditLogs: [],
  };
}

const FULL_PERMS: ReportPermissions = {
  canViewReports: true,
  canViewFinancials: true,
  canViewAttachments: true,
  canViewAudit: true,
  canExport: true,
};

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}:`, err);
    process.exitCode = 1;
  }
}

console.log('Running Reports Module Acceptance Tests (6 mandatory scenarios)...');

// 1. Plate drill-down to rental contract + maintenance invoice
test('Test 1: Gerar relatório de uma matrícula com locação e manutenção e abrir os documentos de origem', () => {
  const bundle = createEmptyBundle();
  const vehicle: Vehicle = {
    id: 'veh-aa11',
    plate: 'AA-11-BB',
    brand: 'Peugeot',
    model: '308',
    year: 2024,
    fuelType: 'diesel',
    transmission: 'manual',
    category: 'compact',
    status: 'rented',
    currentKm: 42500,
    dailyRate: 45,
    weeklyRate: 260,
    purchasePrice: 18500,
    ownerId: 'u1',
  };
  const contract: Contract = {
    id: 'ctr-001',
    contractNumber: 'CTR-2026-001',
    type: 'rental',
    clientId: 'cli-1',
    clientName: 'João Silva',
    vehicleId: 'veh-aa11',
    vehiclePlate: 'AA-11-BB',
    startDate: '2026-03-01',
    endDate: '2026-03-11',
    billingCycle: 'daily',
    rateAmount: 45,
    totalValue: 450,
    depositAmount: 300,
    depositStatus: 'held',
    status: 'active',
    ownerId: 'u1',
  };
  const maint: MaintenanceOrder = {
    id: 'wo-001',
    orderNumber: 'OS-2026-001',
    vehicleId: 'veh-aa11',
    vehiclePlate: 'AA-11-BB',
    type: 'preventive',
    description: 'Revisão 40.000 km',
    entryDate: '2026-03-12',
    exitDate: '2026-03-13',
    cost: 180,
    linkedSupplierInvoiceId: 'sinv-001',
    status: 'completed',
    ownerId: 'u1',
  };
  const supInv: SupplierInvoice = {
    id: 'sinv-001',
    docType: 'invoice',
    documentNumber: 'FT 2026/99',
    supplierId: 'sup-1',
    supplierName: 'Oficina Minho Lda',
    supplierNif: '509111222',
    issueDate: '2026-03-13',
    dueDate: '2026-04-12',
    vehicleId: 'veh-aa11',
    vehiclePlate: 'AA-11-BB',
    workOrderId: 'wo-001',
    items: [],
    subtotalNet: 146.34,
    totalVat: 33.66,
    totalGross: 180,
    status: 'approved',
    ownerId: 'u1',
  };
  const txIncome: Transaction = {
    id: 'tx-inc-1',
    reference: 'RC-001',
    type: 'income',
    category: 'rental',
    description: 'Contrato CTR-2026-001',
    amount: 450,
    date: '2026-03-01',
    competenceDate: '2026-03-01',
    dueDate: '2026-03-01',
    paidDate: '2026-03-01',
    paymentMethod: 'bank_transfer',
    status: 'paid',
    vehicleId: 'veh-aa11',
    vehiclePlate: 'AA-11-BB',
    contractId: 'ctr-001',
    ownerId: 'u1',
  };
  const txMaint: Transaction = {
    id: 'tx-exp-1',
    reference: 'PG-001',
    type: 'expense',
    category: 'maintenance',
    description: 'Fatura FT 2026/99',
    amount: 180,
    date: '2026-03-13',
    competenceDate: '2026-03-13',
    dueDate: '2026-04-12',
    paymentMethod: 'bank_transfer',
    status: 'pending',
    vehicleId: 'veh-aa11',
    vehiclePlate: 'AA-11-BB',
    ownerId: 'u1',
  };

  bundle.vehicles.push(vehicle);
  bundle.contracts.push(contract);
  bundle.maintenances.push(maint);
  bundle.supplierInvoices.push(supInv);
  bundle.transactions.push(txIncome, txMaint);

  const filters: ReportFilterState = {
    reportId: 'fleet_vehicle',
    startDate: '2026-03-01',
    endDate: '2026-03-31',
    dateBasis: 'competence',
    vehiclePlate: 'AA-11-BB',
  };

  const report = buildReport(bundle, filters, FULL_PERMS);
  assert.equal(report.rows.length, 1, 'Deve retornar 1 linha para a matrícula filtrada');
  const row = report.rows[0];
  assert.equal(row.values.plate, 'AA-11-BB');
  const dd = row.drilldownKey ? report.drilldowns[row.drilldownKey] : undefined;
  assert.ok(dd, 'Linha deve expor drill-down com documentos de origem');
  const sources = dd!.items;
  assert.ok(
    sources.some((s) => s.moduleId === 'contracts' && s.recordId === 'ctr-001'),
    'Drill-down deve incluir o contrato de locação de origem'
  );
  assert.ok(
    sources.some(
      (s) =>
        (s.moduleId === 'maintenance' && s.recordId === 'wo-001') ||
        (s.moduleId === 'purchasing' && s.recordId === 'sinv-001')
    ),
    'Drill-down deve incluir a ordem de manutenção ou fatura de oficina de origem'
  );
});

// 2. Month M accrual DRE vs Month M+1 cash treasury
test('Test 2: Lançamento com competência no mês M e pagamento em M+1 separa DRE (competência) de Tesouraria (caixa)', () => {
  const bundle = createEmptyBundle();
  bundle.transactions.push({
    id: 'tx-accrual-m',
    reference: 'FT-M-001',
    type: 'income',
    category: 'rental',
    description: 'Fatura competência Março paga em Abril',
    amount: 1000,
    netAmount: 1000,
    date: '2026-03-28',
    competenceDate: '2026-03-28',
    dueDate: '2026-04-05',
    paidDate: '2026-04-05',
    paymentMethod: 'bank_transfer',
    status: 'paid',
    ownerId: 'u1',
  });

  const marchReport = buildReport(
    bundle,
    {
      reportId: 'finance_dre',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      dateBasis: 'competence',
    },
    FULL_PERMS
  );

  const aprilCashReport = buildReport(
    bundle,
    {
      reportId: 'finance_dre',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      dateBasis: 'payment',
    },
    FULL_PERMS
  );

  const dreRevenueMarch = Number(marchReport.accrualVsCashSummary?.accrualRevenue || 0);
  const cashInflowMarch = Number(marchReport.accrualVsCashSummary?.realizedTreasuryInflows || 0);
  const cashInflowApril = Number(aprilCashReport.accrualVsCashSummary?.realizedTreasuryInflows || 0);
  const dreRevenueApril = Number(aprilCashReport.accrualVsCashSummary?.accrualRevenue || 0);

  assert.equal(dreRevenueMarch, 1000, 'DRE de Março (competência) deve reconhecer 1.000 €');
  assert.equal(cashInflowMarch, 0, 'Tesouraria realizada de Março deve ser 0 €');
  assert.equal(cashInflowApril, 1000, 'Tesouraria realizada de Abril deve reconhecer 1.000 €');
  assert.equal(dreRevenueApril, 0, 'DRE de Abril (competência) não deve duplicar receita de Março');
});

// 3. Refundable deposit in deposit map excluded from revenue
test('Test 3: Caução reembolsável aparece no mapa de cauções e não entra na receita', () => {
  const bundle = createEmptyBundle();
  const dep: DepositRecord = {
    id: 'dep-001',
    depositNumber: 'CAU-2026-001',
    contractId: 'ctr-1',
    contractNumber: 'CTR-2026-010',
    clientId: 'cli-1',
    clientName: 'Ana Costa',
    vehicleId: 'veh-1',
    vehiclePlate: 'BB-22-CC',
    mode: 'receipt',
    amount: 500,
    deductedAmount: 0,
    refundedAmount: 0,
    remainingAmount: 500,
    receivedDate: '2026-03-10',
    returnAfterDays: 10,
    expectedRefundDate: '2026-03-20',
    paymentMethod: 'bank_transfer',
    status: 'held',
    adminApprovalStatus: 'approved',
    isRefundable: true,
    ownerId: 'u1',
  };
  bundle.deposits.push(dep);
  // Even if a deposit-flagged transaction exists, it must never be counted as revenue
  bundle.transactions.push({
    id: 'tx-dep-1',
    reference: 'CAU-2026-001',
    type: 'income',
    category: 'deposit',
    description: 'Caução reembolsável contrato CTR-2026-010',
    amount: 500,
    date: '2026-03-10',
    competenceDate: '2026-03-10',
    dueDate: '2026-03-10',
    paidDate: '2026-03-10',
    paymentMethod: 'bank_transfer',
    status: 'paid',
    ownerId: 'u1',
  });

  const report = buildReport(
    bundle,
    {
      reportId: 'finance_dre',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      dateBasis: 'competence',
    },
    FULL_PERMS
  );

  assert.equal(
    Number(report.accrualVsCashSummary?.accrualRevenue || 0),
    0,
    'Caução reembolsável não pode entrar na receita da DRE'
  );
  assert.ok(report.depositMap, 'Relatório deve expor o mapa de cauções');
  assert.equal(report.depositMap!.totalReceived, 500, 'Mapa de cauções deve refletir 500 € recebidos');
  assert.equal(report.depositMap!.totalPendingRefund, 500, 'Mapa de cauções deve refletir 500 € por devolver');
});

// 4. TVDE weekly total reconciled with AP/AR
test('Test 4: Relatório TVDE da semana confere com o acerto financeiro em contas a pagar/receber', () => {
  const bundle = createEmptyBundle();
  const settlement: DriverSettlement = {
    id: 'stl-w12',
    settlementNumber: 'ACR-2026-W12',
    driverId: 'drv-1',
    driverName: 'Carlos Mendes',
    vehicleId: 'veh-tvde',
    vehiclePlate: 'CC-33-DD',
    periodStart: '2026-03-16',
    periodEnd: '2026-03-22',
    uberGross: 600,
    boltGross: 200,
    uberEatsGross: 0,
    tips: 20,
    incentives: 0,
    totalGross: 820,
    platformFeesTotal: 160,
    platformCommissionAlreadyDeducted: true,
    commissionPct: 100,
    companyPct: 0,
    driverShare: 660,
    companyShare: 0,
    weeklyRent: 250,
    fuelCost: 80,
    tollsCost: 20,
    advances: 0,
    discounts: 0,
    paymentsMade: 310,
    netSettlement: 310,
    previousBalance: 0,
    newBalance: 0,
    status: 'settled',
    approvalStatus: 'approved',
    linkedTransactionId: 'tx-tvde-ap',
    ownerId: 'u1',
  };
  bundle.driverSettlements.push(settlement);
  // Corresponding AP payout to driver = 310 €
  bundle.transactions.push({
    id: 'tx-tvde-ap',
    reference: 'TVDE-2026-W12',
    type: 'expense',
    category: 'commissions',
    description: 'Acerto semanal Carlos Mendes 2026-W12',
    amount: 310,
    netAmount: 310,
    date: '2026-03-23',
    competenceDate: '2026-03-22',
    dueDate: '2026-03-23',
    paidDate: '2026-03-23',
    paymentMethod: 'bank_transfer',
    status: 'paid',
    vehiclePlate: 'CC-33-DD',
    linkedSettlementId: 'stl-w12',
    ownerId: 'u1',
  });

  const report = buildReport(
    bundle,
    {
      reportId: 'tvde_drivers',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      dateBasis: 'competence',
    },
    FULL_PERMS
  );

  assert.equal(report.rows.length, 1);
  assert.equal(Number(report.rows[0].values.netSettlement), 310);
  assert.ok(
    String(report.rows[0].values.financeReconcile).startsWith('Conciliado'),
    'Acerto semanal TVDE deve estar 100% conciliado com o lançamento AP/AR'
  );
  const dd = report.rows[0].drilldownKey ? report.drilldowns[report.rows[0].drilldownKey] : undefined;
  assert.ok(dd && dd.items.some((i) => i.moduleId === 'finance' && i.recordId === 'tx-tvde-ap'));
});

// 5. Exported filtered totals match screen identically
test('Test 5: Exportação filtrada (PDF/Excel/CSV) produz totais idênticos aos apresentados no ecrã', () => {
  const bundle = createEmptyBundle();
  bundle.contracts.push(
    {
      id: 'c1',
      contractNumber: 'CTR-01',
      type: 'rental',
      clientId: 'cli1',
      clientName: 'Cliente Braga',
      vehicleId: 'v1',
      vehiclePlate: 'AA-01-AA',
      startDate: '2026-03-02',
      endDate: '2026-03-07',
      billingCycle: 'daily',
      rateAmount: 50,
      totalValue: 250,
      depositAmount: 200,
      depositStatus: 'held',
      status: 'active',
      ownerId: 'u1',
    },
    {
      id: 'c2',
      contractNumber: 'CTR-02',
      type: 'tvde',
      clientId: 'cli2',
      clientName: 'Motorista TVDE',
      vehicleId: 'v2',
      vehiclePlate: 'BB-02-BB',
      startDate: '2026-03-05',
      endDate: '2026-03-19',
      billingCycle: 'weekly',
      rateAmount: 250,
      totalValue: 500,
      depositAmount: 300,
      depositStatus: 'held',
      status: 'active',
      ownerId: 'u1',
    }
  );

  const report = buildReport(
    bundle,
    {
      reportId: 'rentals_reservations',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      dateBasis: 'delivery',
      modality: 'rental',
    },
    FULL_PERMS
  );

  assert.equal(report.rows.length, 1, 'Filtro por modalidade deve deixar apenas 1 contrato');
  const exported = buildStructuredReportTableData(report, (v) => `${v.toFixed(2)} €`);
  assert.equal(exported.rows.length, report.rows.length);

  const amountColIdx = report.columns.findIndex((c) => c.key === 'totalValue');
  assert.ok(amountColIdx >= 0);
  assert.equal(
    exported.rows[0][amountColIdx],
    '250.00 €',
    'Linha exportada deve coincidir exatamente com o valor do ecrã'
  );
  assert.equal(
    exported.summaryRow[amountColIdx],
    '250.00 €',
    'Total exportado deve coincidir exatamente com o total filtrado no ecrã'
  );
});

// 6. User without financial permission cannot obtain restricted values via UI, exports, or API
test('Test 6: Utilizador sem permissão financeira não obtém valores restritos na interface, exportação nem API', () => {
  const bundle = createEmptyBundle();
  bundle.vehicles.push({
    id: 'v-sec',
    plate: 'XX-99-ZZ',
    brand: 'Mercedes-Benz',
    model: 'CLA',
    year: 2025,
    fuelType: 'hybrid',
    transmission: 'automatic',
    category: 'premium',
    status: 'available',
    currentKm: 12000,
    dailyRate: 95,
    weeklyRate: 580,
    purchasePrice: 38000,
    ownerId: 'u1',
  });
  bundle.transactions.push({
    id: 'tx-sec',
    reference: 'FT-SEC-1',
    type: 'income',
    category: 'rental',
    description: 'Aluguer premium',
    amount: 950,
    date: '2026-03-10',
    competenceDate: '2026-03-10',
    dueDate: '2026-03-10',
    paymentMethod: 'bank_transfer',
    status: 'paid',
    vehicleId: 'v-sec',
    vehiclePlate: 'XX-99-ZZ',
    ownerId: 'u1',
  });

  // Role 'fleet_manager' can view operational fleet reports, but has NO view_financials permission
  const financeDreDecision = evaluateReportServerPermission({
    uid: 'u-fleet',
    roleId: 'fleet_manager',
    action: 'view',
    reportId: 'finance_dre',
  });
  assert.equal(financeDreDecision.allowed, false, 'Relatório Financeiro e DRE deve ser negado (403)');
  assert.equal(financeDreDecision.status, 403);

  // Even on Fleet report (which fleet_manager can view operationally), financial columns/KPIs MUST be stripped server-side
  const fleetApiResult = executeAuthorizedReportQuery({
    auth: {
      uid: 'u-fleet',
      roleId: 'fleet_manager',
      action: 'view',
      reportId: 'fleet_vehicle',
    },
    bundle,
    filters: {
      reportId: 'fleet_vehicle',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      dateBasis: 'competence',
    },
  });

  assert.equal(fleetApiResult.decision.allowed, true);
  assert.equal(fleetApiResult.decision.permissions.canViewFinancials, false);
  assert.ok(fleetApiResult.report);

  const report = fleetApiResult.report!;
  assert.ok(
    report.columns.every((c) => !c.isFinancial),
    'Colunas financeiras devem ser removidas antes de sair do servidor'
  );
  assert.ok(
    report.kpis.every((k) => !k.isFinancial),
    'KPIs financeiros devem ser removidos antes de sair do servidor'
  );
  const serialized = JSON.stringify(report);
  assert.ok(
    !serialized.includes('38000') && !serialized.includes('950'),
    'Payload JSON da API e exportação não pode conter valor de compra (38000) nem receita (950)'
  );
});

console.log(`Reports Module Tests finished: ${passed}/6 passed.`);
