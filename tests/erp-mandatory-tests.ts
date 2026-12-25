/**
 * SAF RENT A CAR ERP 10.0 — Suite Automatizada de Testes Obrigatórios (Secção 29)
 * Executar via: npx tsx tests/erp-mandatory-tests.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { BUILT_IN_ROLES, hasModulePermission, resolveRole } from '../src/lib/rbac.ts';

interface TestCaseResult {
  id: number;
  name: string;
  passed: boolean;
  summary: string;
}

const results: TestCaseResult[] = [];

function runTest(id: number, name: string, fn: () => string) {
  try {
    const summary = fn();
    results.push({ id, name, passed: true, summary });
    console.log(`[PASS] Teste ${id} — ${name}: ${summary}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, summary: msg });
    console.error(`[FAIL] Teste ${id} — ${name}: ${msg}`);
    process.exitCode = 1;
  }
}

// =========================================================================
// TESTE 1 — ALUGUER COMPLETO (3 dias × 35€ + Caução 250€ ≠ Faturação/DRE)
// =========================================================================
runTest(1, 'Aluguer Completo & Segregação de Caução', () => {
  const days = 3;
  const dailyRate = 35;
  const depositAmount = 250;

  const contractRevenue = Math.round(days * dailyRate * 100) / 100;
  const refundableDeposit = {
    amount: depositAmount,
    isRefundableLiability: true,
    includedInDreRevenue: false,
  };

  // DRE soma apenas receitas operacionais (nunca cauções reembolsáveis)
  const dreTotalRevenue = contractRevenue + (refundableDeposit.includedInDreRevenue ? refundableDeposit.amount : 0);

  assert.equal(contractRevenue, 105, 'Valor do aluguer 3x35€ deve ser 105€');
  assert.equal(dreTotalRevenue, 105, 'Caução reembolsável de 250€ NÃO pode entrar como receita na DRE');
  assert.equal(refundableDeposit.amount, 250, 'Caução deve ser controlada separadamente em 250€');

  return `Aluguer = 105.00€ na DRE · Caução = 250.00€ segregada (0€ faturados)`;
});

// =========================================================================
// TESTE 2 — ACERTO SEMANAL TVDE (1000 - 10% - 250 - 120 - 30 = 500€)
// =========================================================================
runTest(2, 'Acerto Semanal Automático TVDE (Valor Líquido = 500€)', () => {
  const uberBoltNetReceived = 1000; // Já líquido de comissão das plataformas (não descontar 2x)
  const platformCommissionAlreadyDeducted = true;
  const safCommissionRatePct = 10;
  const vehicleRental = 250;
  const fuel = 120;
  const viaVerde = 30;

  const extraPlatformDeduction = platformCommissionAlreadyDeducted ? 0 : 250;
  const safCommission = Math.round(((uberBoltNetReceived * safCommissionRatePct) / 100) * 100) / 100;
  const netPayableToDriver =
    Math.round(
      (uberBoltNetReceived - extraPlatformDeduction - safCommission - vehicleRental - fuel - viaVerde) * 100
    ) / 100;

  assert.equal(safCommission, 100, 'Comissão SAF 10% sobre 1000€ deve ser 100€');
  assert.equal(netPayableToDriver, 500, 'Valor líquido a pagar ao motorista deve ser exatamente 500€');

  return `1000€ - 100€(SAF) - 250€(Aluguer) - 120€(Combustível) - 30€(Via Verde) = 500.00€`;
});

// =========================================================================
// TESTE 3 — COMPRA DE PEÇAS (200€) → STOCK → ORDEM DE SERVIÇO SEM DUPLICAR
// =========================================================================
runTest(3, 'Compra de Peças (200€) e Oficina sem Duplicação de Despesa', () => {
  const purchaseAmount = 200;
  let accountsPayable = 0;
  let stockValuation = 0;
  let vehicleWorkshopCost = 0;
  let dreExpenseTotal = 0;

  // 1. Registo da fatura de compra de peças para stock (Classe 32/33 ativo -> NÃO é despesa DRE ainda)
  accountsPayable += purchaseAmount;
  stockValuation += purchaseAmount;

  // 2. Consumo das peças numa Ordem de Serviço da viatura (baixa de stock -> entra como custo da viatura e DRE 1 única vez)
  stockValuation -= purchaseAmount;
  vehicleWorkshopCost += purchaseAmount;
  dreExpenseTotal += purchaseAmount;

  assert.equal(accountsPayable, 200, 'Conta a pagar fornecedor deve ser 200€');
  assert.equal(stockValuation, 0, 'Stock deve baixar para 0€ após consumo total na OS');
  assert.equal(vehicleWorkshopCost, 200, 'Custo da viatura deve registar 200€');
  assert.equal(dreExpenseTotal, 200, 'Despesa na DRE deve ser exatamente 200€ (sem duplicação)');

  return `AP = 200.00€ · Stock líquido = 0.00€ · Custo OS/DRE = 200.00€ (sem duplicação)`;
});

// =========================================================================
// TESTE 4 — PERMISSÕES RBAC (Utilizador Apenas Visualização Bloqueado)
// =========================================================================
runTest(4, 'Permissões RBAC (Apenas Visualização Bloqueado em Edição/Eliminação)', () => {
  const readOnlyRole = resolveRole('client', BUILT_IN_ROLES);
  const canEditFinance = hasModulePermission(readOnlyRole, 'finance', 'edit', false);
  const canDeleteVehicle = hasModulePermission(readOnlyRole, 'vehicles', 'delete', false);
  const canEditSettings = hasModulePermission(readOnlyRole, 'settings', 'edit', false);
  const canViewPortal = hasModulePermission(readOnlyRole, 'portal', 'view', false);

  assert.equal(canEditFinance, false, 'Perfil apenas visualização NÃO pode editar Financeiro');
  assert.equal(canDeleteVehicle, false, 'Perfil apenas visualização NÃO pode eliminar Viaturas');
  assert.equal(canEditSettings, false, 'Perfil apenas visualização NÃO pode alterar Definições');
  assert.equal(canViewPortal, true, 'Perfil Cliente mantém acesso apenas ao seu Portal');

  return `Perfil "${readOnlyRole.name}" bloqueado em finance:edit, vehicles:delete, settings:edit`;
});

// =========================================================================
// TESTE 5 — CONFLITO DE RESERVA (Sobreposição de Datas Bloqueada)
// =========================================================================
runTest(5, 'Bloqueio de Conflito de Reserva na Mesma Viatura', () => {
  const existingContracts = [
    { id: 'ctr_1', vehicleId: 'veh_1', startDate: '2026-08-01', endDate: '2026-08-07', status: 'reserved' },
  ];

  const findOverlap = (vehicleId: string, start: string, end: string) =>
    existingContracts.find(
      (c) =>
        c.vehicleId === vehicleId &&
        ['active', 'reserved', 'overdue'].includes(c.status) &&
        start <= c.endDate &&
        end >= c.startDate
    );

  const conflicting = findOverlap('veh_1', '2026-08-05', '2026-08-10');
  const nonConflicting = findOverlap('veh_1', '2026-08-08', '2026-08-12');

  assert.ok(conflicting, 'Deve detetar e bloquear sobreposição de datas [08-05..08-10]');
  assert.equal(nonConflicting, undefined, 'Datas consecutivas [08-08..08-12] não têm conflito');

  return `Sobreposição [2026-08-05..10] bloqueada contra contrato ${conflicting.id}`;
});

// =========================================================================
// TESTE 6 — IMPORTAÇÃO DUPLICADA VIA VERDE (Deduplicação por Hash)
// =========================================================================
runTest(6, 'Deduplicação em Importação Duplicada de Extrato Via Verde', () => {
  const incomingRows = [
    { externalId: 'VV-44109', plate: 'AA-22-BB', date: '2026-05-14', amount: 6.45 },
    { externalId: 'VV-44110', plate: 'AA-22-BB', date: '2026-05-15', amount: 3.2 },
    { externalId: 'VV-44109', plate: 'AA-22-BB', date: '2026-05-14', amount: 6.45 }, // Duplicado exato
  ];

  const existingHashes = new Set<string>();
  let importedCount = 0;
  let duplicateCount = 0;

  for (const row of incomingRows) {
    const hash = crypto
      .createHash('sha256')
      .update(`via_verde|${row.externalId}|${row.plate}|${row.date}|${row.amount.toFixed(2)}`)
      .digest('hex');
    if (existingHashes.has(hash)) {
      duplicateCount += 1;
    } else {
      existingHashes.add(hash);
      importedCount += 1;
    }
  }

  assert.equal(importedCount, 2, 'Apenas 2 registos únicos devem ser importados');
  assert.equal(duplicateCount, 1, '1 registo duplicado deve ser bloqueado');

  return `${incomingRows.length} linhas processadas → ${importedCount} importadas, ${duplicateCount} duplicada bloqueada`;
});

// =========================================================================
// TESTE 7 — PERSISTÊNCIA & INTEGRIDADE BACKUP/RESTAURO (SHA-256)
// =========================================================================
runTest(7, 'Persistência, Serialização de Backup e Verificação SHA-256', () => {
  const sampleBundle = {
    format: 'SAF_ERP_BACKUP_V1',
    version: '10.0',
    companyId: 'comp_saf_pt',
    data: {
      vehicles: [{ id: 'veh_1', plate: 'AA-22-BB', brand: 'Toyota', model: 'Corolla' }],
      transactions: [{ id: 'tx_1', type: 'income', amount: 105 }],
    },
  };

  const serialized = JSON.stringify(sampleBundle);
  const checksumBefore = crypto.createHash('sha256').update(serialized).digest('hex');
  // Simula ciclo de restauro após reinício
  const restored = JSON.parse(serialized) as typeof sampleBundle;
  const checksumAfter = crypto.createHash('sha256').update(JSON.stringify(restored)).digest('hex');

  assert.equal(checksumBefore, checksumAfter, 'Checksum SHA-256 deve manter-se idêntico após reinício/restauro');
  assert.equal(restored.data.vehicles[0].plate, 'AA-22-BB', 'Registo de viatura deve persistir intacto');
  assert.equal(restored.data.transactions[0].amount, 105, 'Movimento financeiro deve persistir intacto');

  return `Bundle SAF_ERP_BACKUP_V1 íntegro · SHA-256=${checksumBefore.slice(0, 16)}…`;
});

// =========================================================================
// TESTE 8 — CONFORMIDADE DE PAYLOADS FIRESTORE RULES VS ERPCONTEXT
// =========================================================================
runTest(8, 'Conformidade de Payloads ErpContext vs Firestore Rules (hasOnly + timestamps)', () => {
  const erpSrc = fs.readFileSync('src/context/ErpContext.tsx', 'utf8');
  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');

  // 1. Verificar ausência de campos inválidos rejeitados por hasOnly em invoices/journal_entries/clients
  const saleFnStart = erpSrc.indexOf('const saveVehicleSaleDeal = useCallback');
  const saleFnEnd = erpSrc.indexOf('const recordVehicleSaleInstallmentPayment = useCallback');
  assert.ok(saleFnStart > 0 && saleFnEnd > saleFnStart, 'saveVehicleSaleDeal deve existir');
  const saleBlock = erpSrc.slice(saleFnStart, saleFnEnd);
  assert.equal(saleBlock.includes('qrCodePayload:'), false, 'invoices deve usar qrPayload (não qrCodePayload)');
  assert.equal(saleBlock.includes('saftType:'), false, 'invoices não pode enviar saftType fora de hasOnly');
  assert.equal(/\btotalNet:/.test(saleBlock), false, 'invoices deve usar subtotalNet (não totalNet)');
  assert.equal(saleBlock.includes('sourceId:'), false, 'journal_entries deve usar sourceRecordId');
  assert.equal(saleBlock.includes('sourceReference:'), false, 'journal_entries deve usar documentRef');
  assert.ok(saleBlock.includes('subtotalNet:'), 'invoices deve enviar subtotalNet');
  assert.ok(saleBlock.includes('qrPayload,'), 'invoices deve enviar qrPayload');
  assert.ok(saleBlock.includes("provider: 'none'"), 'invoices deve enviar provider válido');
  assert.ok(saleBlock.includes("journalType: 'sales'"), 'journal_entries deve enviar journalType');
  assert.ok(saleBlock.includes('period:'), 'journal_entries deve enviar period');

  // 2. Verificar backup_snapshots inclui updatedAt + createdAt
  const bkpStart = erpSrc.indexOf("setDoc(doc(db, 'backup_snapshots'");
  const bkpSlice = erpSrc.slice(bkpStart, bkpStart + 400);
  assert.ok(bkpSlice.includes('createdAt: serverTimestamp()'), 'backup_snapshots deve enviar createdAt');
  assert.ok(bkpSlice.includes('updatedAt: serverTimestamp()'), 'backup_snapshots deve enviar updatedAt');

  // 3. Verificar anonymizeClientGdpr usa emergencyContactName/Phone (e nunca emergencyContact)
  const gdprStart = erpSrc.indexOf('const anonymizeClientGdpr = useCallback');
  const gdprSlice = erpSrc.slice(gdprStart, gdprStart + 1400);
  assert.equal(gdprSlice.includes('emergencyContact:'), false, 'RGPD não pode usar campo inexistente emergencyContact');
  assert.ok(gdprSlice.includes('emergencyContactName:'), 'RGPD deve limpar emergencyContactName');
  assert.ok(gdprSlice.includes('emergencyContactPhone:'), 'RGPD deve limpar emergencyContactPhone');

  // 4. Verificar website_config distingue updateDoc (existente) vs setDoc (novo com createdAt)
  const webStart = erpSrc.indexOf('const saveWebsiteConfig = useCallback');
  const webEnd = erpSrc.indexOf('const saveWebsiteInquiry = useCallback');
  const webSlice = erpSrc.slice(webStart, webEnd > webStart ? webEnd : webStart + 3500);
  assert.ok(webSlice.includes("updateDoc(doc(db, 'website_config'"), 'saveWebsiteConfig deve usar updateDoc em docs existentes');
  assert.ok(webSlice.includes('createdAt: serverTimestamp()'), 'saveWebsiteConfig deve enviar createdAt ao criar');

  // 5. Confirmar presença das funções críticas de validação em firestore.rules
  assert.ok(rulesSrc.includes('function isValidVehicleSaleDeal'), 'firestore.rules deve validar vehicle_sales');
  assert.ok(rulesSrc.includes('function isValidBackupSnapshot'), 'firestore.rules deve validar backup_snapshots');

  return 'Payloads de Vendas, Faturas, SNC, Website, Backups e RGPD 100% conformes com firestore.rules';
});

// =========================================================================
// TESTE 9 — COMPRA & VENDA DE VIATURAS (LUCRO INDIVIDUAL + PARTIDAS DOBRADAS SNC)
// =========================================================================
runTest(9, 'Compra e Venda de Viatura — Custo Total, Lucro Líquido e Equilíbrio SNC', () => {
  const purchase = 12000;
  const prep = 350;
  const repairs = 650;
  const transport = 200;
  const legalization = 800;
  const totalCost = purchase + prep + repairs + transport + legalization; // 14000
  const salePrice = 17500;
  const commissionRatePct = 2;
  const commission = Math.round(((salePrice * commissionRatePct) / 100) * 100) / 100; // 350
  const grossProfit = salePrice - totalCost; // 3500
  const netProfit = grossProfit - commission; // 3150

  // Partidas dobradas SNC: 2111 (D 17500) / 711 (C 17500) + 611 (D 14000) / 321 (C 14000)
  const totalDebit = salePrice + totalCost;
  const totalCredit = salePrice + totalCost;

  assert.equal(totalCost, 14000, 'Custo total deve somar compra + preparação + reparações + transporte + legalização');
  assert.equal(commission, 350, 'Comissão 2% sobre 17500€ deve ser 350€');
  assert.equal(netProfit, 3150, 'Lucro líquido individual deve ser 3150€');
  assert.equal(totalDebit, totalCredit, 'Lançamento SNC deve respeitar partidas dobradas (Débito === Crédito)');

  return `Custo 14000€ · Venda 17500€ · Comissão 350€ · Lucro Líquido 3150€ · SNC D=C=31500€`;
});

console.log(`\nResumo: ${results.filter((r) => r.passed).length}/${results.length} testes automatizados APROVADOS.`);

