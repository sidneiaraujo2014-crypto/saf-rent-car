import assert from 'node:assert/strict';
import {
  buildTransferHistoryEntry,
  computeSeminovosFinancials,
  isVehicleBlockedForRental,
  isVehicleInSeminovos,
  prepareIdempotentSaleConfirmation,
  validateReturnToFleet,
  validateTransferToSeminovos,
} from '../src/lib/seminovosEngine.ts';
import { evaluateSeminovosServerPermission } from '../src/lib/seminovosServerAuth.ts';
import type { Contract, MaintenanceOrder, Vehicle, VehicleSaleDeal } from '../src/types/erp.ts';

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

console.log('Running Seminovos Module Acceptance Tests (5 mandatory scenarios)...');

const baseVehicle: Vehicle = {
  id: 'veh-sem-01',
  internalCode: 'VTR-0101',
  plate: 'AF-44-GH',
  brand: 'Renault',
  model: 'Clio',
  version: '1.0 TCe Techno',
  year: 2023,
  fuelType: 'petrol',
  transmission: 'manual',
  category: 'economy',
  status: 'available',
  currentKm: 64200,
  dailyRate: 35,
  weeklyRate: 210,
  purchasePrice: 12800,
  supplier: 'Stand Auto Norte Lda',
  ownerId: 'u1',
};

// 1. Transfer available vehicle → appears once in sale stock & blocked for rental
test('Test 1: Transferir viatura disponível da Frota para Seminovos cria 1 registo único e bloqueia novas reservas de aluguer', () => {
  const deals: VehicleSaleDeal[] = [];
  const check = validateTransferToSeminovos({
    vehicle: baseVehicle,
    contracts: [],
    inspections: [],
    deals,
  });
  assert.equal(check.allowed, true, 'Viatura disponível sem contratos deve poder ser transferida');

  const createdDeal: VehicleSaleDeal = {
    id: 'deal-001',
    dealNumber: 'VDA-2026-001',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    vehicleLabel: `${baseVehicle.brand} ${baseVehicle.model} (${baseVehicle.year})`,
    stockEntryDate: '2026-03-15',
    transferDate: '2026-03-15',
    transferReason: 'Renovação de frota',
    purchasePrice: baseVehicle.purchasePrice || 0,
    purchaseSupplier: baseVehicle.supplier,
    preparationCost: 0,
    repairsCost: 0,
    transportCost: 0,
    legalizationCost: 0,
    otherCosts: 0,
    totalCost: baseVehicle.purchasePrice || 0,
    targetMarginPct: 15,
    askingPrice: 15900,
    agreedSalePrice: 0,
    tradeInValue: 0,
    reservationDeposit: 0,
    paymentMode: 'cash_transfer',
    warrantyType: 'legal_18m',
    warrantyMonths: 18,
    ownershipTransferStatus: 'pending',
    commissionRatePct: 2,
    commissionAmount: 0,
    grossProfit: 0,
    netProfit: 0,
    marginRealizedPct: 0,
    status: 'preparing',
    ownerId: 'u1',
  };
  deals.push(createdDeal);

  const transferredVehicle: Vehicle = { ...baseVehicle, status: 'for_sale' };
  assert.equal(isVehicleInSeminovos(transferredVehicle, deals), true);

  // Attempting to transfer again must be blocked (no duplicate Seminovos entry)
  const dupCheck = validateTransferToSeminovos({
    vehicle: transferredVehicle,
    contracts: [],
    inspections: [],
    deals,
  });
  assert.equal(dupCheck.allowed, false, 'Não pode duplicar entrada em Seminovos para a mesma viatura');
  assert.ok(dupCheck.impediments.some((i) => i.code === 'already_in_seminovos'));

  // Rental booking must now be blocked
  const rentalBlock = isVehicleBlockedForRental({
    vehicle: transferredVehicle,
    deals,
    startDate: '2026-03-20',
    endDate: '2026-03-25',
  });
  assert.equal(rentalBlock.blocked, true, 'Viatura em Seminovos deve estar bloqueada para aluguer');
  assert.equal(rentalBlock.blockingType, 'seminovos');
});

// 2. Transfer vehicle with active contract → blocked showing exact contract
test('Test 2: Tentar transferir viatura com contrato ativo é bloqueado e indica o contrato impeditivo', () => {
  const activeContract: Contract = {
    id: 'ctr-active-99',
    contractNumber: 'CTR-2026-099',
    type: 'rental',
    clientId: 'cli-1',
    clientName: 'Maria Fernandes',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    startDate: '2026-03-10',
    endDate: '2026-03-20',
    billingCycle: 'daily',
    rateAmount: 35,
    totalValue: 350,
    depositAmount: 250,
    depositStatus: 'held',
    status: 'active',
    ownerId: 'u1',
  };

  const check = validateTransferToSeminovos({
    vehicle: { ...baseVehicle, status: 'rented' },
    contracts: [activeContract],
    inspections: [],
    deals: [],
  });

  assert.equal(check.allowed, false, 'Transferência deve ser bloqueada');
  assert.equal(check.impediments.length, 1);
  assert.equal(check.impediments[0].code, 'active_contract');
  assert.equal(check.impediments[0].recordId, 'ctr-active-99');
  assert.equal(check.impediments[0].targetModule, 'contracts');
  assert.ok(check.impediments[0].recordLabel.includes('CTR-2026-099'));
});

// 3. Purchase value & full history accessible on same vehicleId per permissions
test('Test 3: Valor de compra, custos de preparação sem duplicação e histórico permanecem acessíveis conforme permissões', () => {
  const prepOrder: MaintenanceOrder = {
    id: 'wo-prep-1',
    orderNumber: 'OS-2026-050',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    type: 'bodywork',
    description: 'Polimento e preparação estética Seminovos',
    entryDate: '2026-03-16',
    cost: 420,
    linkedSeminovosDealId: 'deal-hist',
    status: 'completed',
    ownerId: 'u1',
  };
  const deal: VehicleSaleDeal = {
    id: 'deal-hist',
    dealNumber: 'VDA-2026-002',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    vehicleLabel: 'Renault Clio (2023)',
    stockEntryDate: '2026-03-15',
    purchasePrice: 12800,
    preparationCost: 0,
    repairsCost: 0,
    transportCost: 0,
    legalizationCost: 80,
    otherCosts: 0,
    totalCost: 13300,
    targetMarginPct: 15,
    askingPrice: 16200,
    minAuthorizedPrice: 15500,
    agreedSalePrice: 16000,
    tradeInValue: 0,
    reservationDeposit: 500,
    paymentMode: 'cash_transfer',
    warrantyType: 'legal_18m',
    warrantyMonths: 18,
    ownershipTransferStatus: 'pending',
    commissionRatePct: 2,
    commissionAmount: 320,
    grossProfit: 2700,
    netProfit: 2380,
    marginRealizedPct: 14.9,
    linkedMaintenanceIds: ['wo-prep-1'],
    status: 'available',
    ownerId: 'u1',
  };

  // Authorized user sees purchasePrice, prep costs, minAuthorizedPrice, and margin
  const finFull = computeSeminovosFinancials({
    vehicle: baseVehicle,
    deal,
    maintenances: [prepOrder],
    transactions: [],
    supplierInvoices: [],
    canViewFinancials: true,
  });
  assert.equal(finFull.purchasePrice, 12800);
  assert.equal(finFull.linkedWorkshopCost, 420);
  assert.equal(finFull.totalPreparationCost, 500);
  assert.equal(finFull.totalCostBasis, 13300);
  assert.equal(finFull.estimatedMargin, 2700);
  assert.equal(finFull.minAuthorizedPrice, 15500);

  // Unauthorized user gets null for restricted financial fields
  const finRedacted = computeSeminovosFinancials({
    vehicle: baseVehicle,
    deal,
    maintenances: [prepOrder],
    transactions: [],
    supplierInvoices: [],
    canViewFinancials: false,
  });
  assert.equal(finRedacted.purchasePrice, null);
  assert.equal(finRedacted.totalPreparationCost, null);
  assert.equal(finRedacted.minAuthorizedPrice, null);
  assert.equal(finRedacted.estimatedMargin, null);

  // Server RBAC denies view_financials for mechanic (Oficina) role
  const rbacDenied = evaluateSeminovosServerPermission({
    uid: 'u-w',
    roleId: 'mechanic',
    action: 'view_financials',
  });
  assert.equal(rbacDenied.allowed, false);
  assert.equal(rbacDenied.status, 403);
});

// 4. Repeat sale confirmation → idempotent single stock exit, deposit application & AR plan
test('Test 4: Repetir a confirmação da venda mantém saída única de stock, sinal aplicado uma vez e plano único de contas a receber', () => {
  const deal: VehicleSaleDeal = {
    id: 'deal-idem',
    dealNumber: 'VDA-2026-003',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    vehicleLabel: 'Renault Clio (2023)',
    stockEntryDate: '2026-03-15',
    purchasePrice: 12800,
    preparationCost: 200,
    repairsCost: 0,
    transportCost: 0,
    legalizationCost: 0,
    otherCosts: 0,
    totalCost: 13000,
    targetMarginPct: 20,
    askingPrice: 16000,
    agreedSalePrice: 15500,
    buyerName: 'Pedro Martins',
    buyerNif: '234567890',
    tradeInValue: 0,
    reservationDeposit: 1500,
    paymentMode: 'installments',
    installmentsCount: 2,
    installments: [
      { id: 'i1', number: 1, dueDate: '2026-04-15', amount: 7000, paid: false },
      { id: 'i2', number: 2, dueDate: '2026-05-15', amount: 7000, paid: false },
    ],
    warrantyType: 'legal_18m',
    warrantyMonths: 18,
    ownershipTransferStatus: 'pending',
    commissionRatePct: 2,
    commissionAmount: 310,
    grossProfit: 2500,
    netProfit: 2190,
    marginRealizedPct: 14.1,
    status: 'reserved',
    ownerId: 'u1',
  };

  // First confirmation
  const first = prepareIdempotentSaleConfirmation({
    deal,
    vehicle: { ...baseVehicle, status: 'for_sale' },
    existingTransactions: [],
    ownerId: 'u1',
    nowIso: '2026-03-25T10:00:00.000Z',
  });
  assert.equal(first.alreadyConfirmed, false);
  assert.equal(first.stockExitCount, 1, 'Deve gerar exatamente 1 saída de stock');
  assert.equal(first.shouldUnpublishWebsite, true);
  assert.equal(first.depositAppliedAmount, 1500);
  assert.equal(first.transactionsToCreate.length, 2, 'Deve gerar exatamente 2 prestações em contas a receber');

  // Repeat confirmation on already-confirmed deal
  const second = prepareIdempotentSaleConfirmation({
    deal: first.updatedDeal,
    vehicle: first.updatedVehicle,
    existingTransactions: [],
    ownerId: 'u1',
    nowIso: '2026-03-25T10:05:00.000Z',
  });
  assert.equal(second.alreadyConfirmed, true, 'Segunda confirmação deve ser detetada como idempotente');
  assert.equal(second.stockExitCount, 0, 'Não deve efetuar segunda saída de stock');
  assert.equal(second.depositAppliedAmount, 0, 'Não deve reaplicar sinal');
  assert.equal(second.transactionsToCreate.length, 0, 'Não deve duplicar contas a receber');
});

// 5. Return unsold vehicle to fleet → removes Website ad & records transfer history; blocks if reserved
test('Test 5: Devolver à Frota viatura não vendida remove anúncio do website e regista histórico (bloqueia se reservada)', () => {
  const availableDeal: VehicleSaleDeal = {
    id: 'deal-ret',
    dealNumber: 'VDA-2026-004',
    vehicleId: baseVehicle.id,
    vehiclePlate: baseVehicle.plate,
    vehicleLabel: 'Renault Clio (2023)',
    stockEntryDate: '2026-03-15',
    purchasePrice: 12800,
    preparationCost: 0,
    repairsCost: 0,
    transportCost: 0,
    legalizationCost: 0,
    otherCosts: 0,
    totalCost: 12800,
    targetMarginPct: 15,
    askingPrice: 15500,
    agreedSalePrice: 0,
    tradeInValue: 0,
    reservationDeposit: 0,
    paymentMode: 'cash_transfer',
    warrantyType: 'legal_18m',
    warrantyMonths: 18,
    ownershipTransferStatus: 'pending',
    commissionRatePct: 2,
    commissionAmount: 0,
    grossProfit: 0,
    netProfit: 0,
    marginRealizedPct: 0,
    publishedOnWebsite: true,
    status: 'available',
    ownerId: 'u1',
  };

  // Reserved vehicle cannot return to fleet
  const reservedCheck = validateReturnToFleet({
    deal: { ...availableDeal, status: 'reserved' },
    reason: 'Procura elevada',
  });
  assert.equal(reservedCheck.allowed, false, 'Viatura reservada para venda não pode regressar à frota');

  // Available unsold vehicle can return with reason and triggers Website unpublish
  const okCheck = validateReturnToFleet({
    deal: availableDeal,
    reason: 'Reforço de frota de verão em Braga',
  });
  assert.equal(okCheck.allowed, true);
  assert.equal(okCheck.shouldUnpublishWebsite, true, 'Deve remover o anúncio de venda do website');

  const histEntry = buildTransferHistoryEntry({
    origin: 'seminovos',
    destination: 'fleet',
    transferDate: '2026-03-26',
    reason: 'Reforço de frota de verão em Braga',
    actorUid: 'u-mgr',
    actorName: 'Gerente SAF',
    dealId: availableDeal.id,
    websiteUnpublished: true,
  });
  assert.equal(histEntry.origin, 'seminovos');
  assert.equal(histEntry.destination, 'fleet');
  assert.equal(histEntry.websiteUnpublished, true);
});

console.log(`Seminovos Module Tests finished: ${passed}/5 passed.`);
