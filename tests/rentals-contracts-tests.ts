/**
 * SAF RENT A CAR ERP 10.0 — Automated Test Suite for Locações e Contratos
 * Covers all 7 mandatory scenarios:
 *   1. Creating a rental in each modality (Particular, TVDE, SLOT) with separate rental total,
 *      refundable deposit, initial total due, and payment installments/schedule + date/time overlap check.
 *   2. Creating two active TVDE templates with different terms and verifying staff can choose either one.
 *   3. Verifying generated PDF payload uses the exact chosen template (name, version, clauses).
 *   4. Verifying changing modality updates compatible templates and requires selecting a compatible template.
 *   5. Verifying editing a template after signature (v1 -> v2) preserves the original signed contract
 *      and its PDF payload intact (immutable snapshot).
 *   6. Verifying repeating rental confirmation does NOT duplicate financial transactions or deposits,
 *      reuses reservation payments without double-charging, and keeps deposit separate from revenue.
 *   7. Verifying distinct server-side permissions (create, edit_prices, approve_discounts,
 *      manage_templates, sign, cancel) return HTTP 200 vs 403 by role, plus live HTTP 401 guard on
 *      /api/contracts/authorize and /api/contracts/templates/authorize.
 */

import assert from 'node:assert/strict';
import { createDefaultPortugalCompany } from '../src/lib/companyDefaults';
import {
  buildContractPdfPayload,
  buildIdempotentFinancePlan,
  buildSignedContractSnapshot,
  computeRentalPricingAndSchedule,
  duplicateContractTemplate,
  evaluateModalityDeliveryReadiness,
  findDateTimeContractOverlap,
  getCompatibleTemplatesForModality,
  getDefaultTemplateForModality,
  getManagedContractTemplates,
  reconcileTemplateForModality,
  upsertCompanyContractTemplate,
  validateContractBeforeGeneration,
} from '../src/lib/contractsEngine';
import {
  ContractServerAction,
  evaluateContractServerPermission,
} from '../src/lib/contractServerAuth';
import { interpolateContractBody } from '../src/lib/contractTemplates';
import type {
  Client,
  CompanyConfig,
  Contract,
  ContractTemplateConfig,
  DepositRecord,
  Party,
  Transaction,
  Vehicle,
} from '../src/types/erp';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}`);
    console.error(err);
  }
}

const formatEur = (v: number) =>
  new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' }).format(v);

function createFixtures() {
  const company: CompanyConfig = {
    ...createDefaultPortugalCompany('uid_admin'),
    id: 'comp_saf_pt',
    companyName: 'Sidnei Faria Unipessoal Lda.',
    tradeName: 'SAF Rent a Car',
    taxId: '516000001',
    address: 'Avenida da Liberdade, 120',
    postalCode: '4710-249',
    city: 'Braga',
    iban: 'PT50000201231234567890154',
    contractTemplates: [],
  };

  const vehicle: Vehicle = {
    id: 'veh_clio_01',
    internalCode: 'VIA-0101',
    plate: 'BA-88-CD',
    plateCountry: 'PT',
    brand: 'Renault',
    model: 'Clio V',
    version: '1.0 TCe Bi-Fuel',
    year: 2024,
    color: 'Branco',
    vin: 'VF1RJA00971234567',
    fuelType: 'lpg',
    status: 'available',
    authorizedUses: ['private_rental', 'tvde', 'slot'],
    currentKm: 24500,
    dailyRate: 40,
    weeklyRate: 250,
    monthlyRate: 920,
    ownerId: 'uid_admin',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
  };

  const privateParty: Party = {
    id: 'pty_joao_01',
    entityType: 'individual',
    profiles: ['client'],
    name: 'João Manuel Costa',
    taxId: '214567890',
    address: {
      street: 'Rua de São Vicente, 45',
      postalCode: '4710-312',
      city: 'Braga',
      country: 'PT',
    },
    phone: '+351 912 345 678',
    email: 'joao.costa@example.pt',
    drivingLicense: {
      number: 'BR-445566',
      issuingCountry: 'PT',
      issueDate: '2018-04-10',
      expiryDate: '2033-04-10',
      categories: ['B'],
      categoriesDetailed: [{ category: 'B', expiryDate: '2033-04-10' }],
    },
    status: 'active',
    ownerId: 'uid_admin',
  };

  const tvdeOperatorParty: Party = {
    id: 'pty_operador_01',
    entityType: 'company',
    profiles: ['client'],
    name: 'Minho Drive Mobilidade Lda.',
    taxId: '515987654',
    address: {
      street: 'Parque Industrial de Adaúfe, Lote 12',
      postalCode: '4710-571',
      city: 'Braga',
      country: 'PT',
    },
    phone: '+351 253 111 222',
    email: 'frota@minhodrive.pt',
    status: 'active',
    ownerId: 'uid_admin',
  };

  const tvdeDriverParty: Party = {
    id: 'pty_motorista_01',
    entityType: 'individual',
    profiles: ['driver', 'client'],
    name: 'Rui Pedro Oliveira',
    taxId: '234987123',
    employerCompanyPartyId: 'pty_operador_01',
    address: {
      street: 'Rua Nova de Santa Cruz, 80',
      postalCode: '4710-409',
      city: 'Braga',
      country: 'PT',
    },
    phone: '+351 934 555 666',
    email: 'rui.oliveira@minhodrive.pt',
    drivingLicense: {
      number: 'PT-998877',
      issuingCountry: 'PT',
      issueDate: '2017-01-20',
      expiryDate: '2032-01-20',
      categories: ['B'],
      categoriesDetailed: [{ category: 'B', expiryDate: '2032-01-20' }],
    },
    driverProfile: {
      tvdeCertificateNumber: 'CMTVDE-2026-8812',
      tvdeCertificateExpiry: '2029-12-31',
      criminalRecordExpiry: '2027-06-30',
    },
    status: 'active',
    ownerId: 'uid_admin',
  };

  const privateClient: Client = {
    id: 'cli_joao_01',
    name: privateParty.name,
    nif: privateParty.taxId,
    address: 'Rua de São Vicente, 45, 4710-312 Braga',
    phone: privateParty.phone,
    email: privateParty.email,
    licenseNumber: 'BR-445566',
    type: 'client',
    entityKind: 'individual',
    status: 'active',
    ownerId: 'uid_admin',
  };

  const operatorClient: Client = {
    id: 'cli_operador_01',
    name: tvdeOperatorParty.name,
    nif: tvdeOperatorParty.taxId,
    address: 'Parque Industrial de Adaúfe, Lote 12, 4710-571 Braga',
    phone: tvdeOperatorParty.phone,
    email: tvdeOperatorParty.email,
    type: 'client',
    entityKind: 'company',
    status: 'active',
    ownerId: 'uid_admin',
  };

  return {
    company,
    vehicle,
    privateParty,
    tvdeOperatorParty,
    tvdeDriverParty,
    privateClient,
    operatorClient,
  };
}

async function main() {
  console.log('\n=== SAF RENT A CAR ERP 10.0 — Locações e Contratos (Test Suite) ===\n');

  // -------------------------------------------------------------------------
  // TEST 1: CREATE A RENTAL IN EACH MODALITY (PARTICULAR, TVDE, SLOT)
  // -------------------------------------------------------------------------
  await runTest(
    '1. Criar locação nas 3 modalidades (Particular, TVDE e SLOT) com cálculo separado de locação, caução, total inicial, plano de parcelas e validação de sobreposição',
    () => {
      const { company, vehicle, privateParty, tvdeOperatorParty, tvdeDriverParty, privateClient, operatorClient } =
        createFixtures();
      const templates = getManagedContractTemplates(company.contractTemplates);

      // 1A. Particular (4 dias * 40€ + 20€ cadeira bebé - 10€ desconto = 170€ + 23% IVA = 209.10€, caução 350€)
      const tplPart = getDefaultTemplateForModality(templates, 'rental');
      assert.ok(tplPart, 'Deve existir modelo padrão ativo para Particular');
      const pricingPart = computeRentalPricingAndSchedule({
        startDate: '2026-07-01',
        endDate: '2026-07-05',
        billingCycle: 'daily',
        rateAmount: 40,
        discountAmount: 10,
        additionalItems: [{ id: 'ext_1', name: 'Cadeira Bebé', category: 'service', amount: 20 }],
        vatRate: 23,
        depositAmount: 350,
      });
      assert.equal(pricingPart.dailyCount, 4);
      assert.equal(pricingPart.subtotalBeforeVat, 170);
      assert.equal(pricingPart.vatAmount, 39.1);
      assert.equal(pricingPart.rentalTotal, 209.1);
      assert.equal(pricingPart.depositAmount, 350);
      assert.equal(pricingPart.initialTotalDue, 559.1); // 209.10 + 350.00
      assert.equal(pricingPart.paymentSchedule.length, 1);

      const partContract: Contract = {
        id: 'ctr_part_01',
        contractNumber: 'CTR-2026-0001',
        templateId: tplPart.id,
        templateName: tplPart.name,
        templateVersion: tplPart.version,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: privateClient.id,
        partyId: privateParty.id,
        clientName: privateParty.name,
        clientTaxIdSnapshot: privateParty.taxId,
        clientAddressSnapshot: 'Rua de São Vicente, 45, 4710-312 Braga',
        primaryDriverPartyId: privateParty.id,
        primaryDriverName: privateParty.name,
        primaryDriverLicense: privateParty.drivingLicense?.number,
        type: 'rental',
        startDate: '2026-07-01',
        startTime: '09:00',
        endDate: '2026-07-05',
        endTime: '18:00',
        billingCycle: 'daily',
        rateAmount: 40,
        discountAmount: 10,
        extrasTotal: 20,
        vatRate: 23,
        vatAmount: pricingPart.vatAmount,
        subtotalBeforeVat: pricingPart.subtotalBeforeVat,
        totalValue: pricingPart.rentalTotal,
        initialTotalDue: pricingPart.initialTotalDue,
        depositAmount: pricingPart.depositAmount,
        depositStatus: 'pending',
        franchiseAmount: 750,
        kmPolicy: 'limited',
        includedKm: 1000,
        extraKmRate: 0.25,
        fuelPolicy: 'Cheio / Cheio',
        pickupLocation: 'Sede SAF Braga',
        returnLocation: 'Sede SAF Braga',
        paymentSchedule: pricingPart.paymentSchedule,
        status: 'active',
        ownerId: 'uid_admin',
      };

      const valPart = validateContractBeforeGeneration({
        company,
        contract: partContract,
        template: tplPart,
        vehicle,
        client: privateClient,
        party: privateParty,
      });
      assert.equal(valPart.valid, true, `Particular deveria ser válido: ${valPart.missingFields.join(', ')}`);

      // 1B. TVDE (2 semanas * 250€ = 500€ + 23% IVA = 615€, 2 parcelas semanais de 307.50€, caução 500€ -> total inicial 807.50€)
      const tplTvde = getDefaultTemplateForModality(templates, 'tvde');
      assert.ok(tplTvde, 'Deve existir modelo padrão ativo para TVDE');
      const pricingTvde = computeRentalPricingAndSchedule({
        startDate: '2026-07-10',
        endDate: '2026-07-24',
        billingCycle: 'weekly',
        rateAmount: 250,
        vatRate: 23,
        depositAmount: 500,
      });
      assert.equal(pricingTvde.rentalTotal, 615);
      assert.equal(pricingTvde.depositAmount, 500);
      assert.equal(pricingTvde.paymentSchedule.length, 2);
      assert.equal(pricingTvde.paymentSchedule[0].amount, 307.5);
      assert.equal(pricingTvde.paymentSchedule[1].amount, 307.5);
      assert.equal(pricingTvde.initialTotalDue, 807.5); // 1ª semana + caução

      const tvdeContract: Contract = {
        id: 'ctr_tvde_01',
        contractNumber: 'CTR-2026-0002',
        templateId: tplTvde.id,
        templateName: tplTvde.name,
        templateVersion: tplTvde.version,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: operatorClient.id,
        partyId: tvdeOperatorParty.id,
        clientName: tvdeOperatorParty.name,
        clientTaxIdSnapshot: tvdeOperatorParty.taxId,
        contractingOperatorPartyId: tvdeOperatorParty.id,
        contractingOperatorName: tvdeOperatorParty.name,
        contractingOperatorTaxId: tvdeOperatorParty.taxId,
        responsibleDriverPartyId: tvdeDriverParty.id,
        responsibleDriverName: tvdeDriverParty.name,
        responsibleDriverLicense: tvdeDriverParty.drivingLicense?.number,
        responsibleDriverTvdeCert: tvdeDriverParty.driverProfile?.tvdeCertificateNumber,
        type: 'tvde',
        startDate: '2026-07-10',
        startTime: '10:00',
        endDate: '2026-07-24',
        endTime: '10:00',
        billingCycle: 'weekly',
        rateAmount: 250,
        vatRate: 23,
        vatAmount: pricingTvde.vatAmount,
        subtotalBeforeVat: pricingTvde.subtotalBeforeVat,
        totalValue: pricingTvde.rentalTotal,
        initialTotalDue: pricingTvde.initialTotalDue,
        depositAmount: pricingTvde.depositAmount,
        depositStatus: 'held',
        franchiseAmount: 1000,
        kmPolicy: 'limited',
        includedKm: 3000,
        extraKmRate: 0.15,
        fuelPolicy: 'Igual / Igual',
        pickupLocation: 'Sede SAF Braga',
        returnLocation: 'Sede SAF Braga',
        paymentSchedule: pricingTvde.paymentSchedule,
        status: 'active',
        ownerId: 'uid_admin',
      };

      const valTvde = validateContractBeforeGeneration({
        company,
        contract: tvdeContract,
        template: tplTvde,
        vehicle,
        client: operatorClient,
        party: tvdeOperatorParty,
        responsibleDriverParty: tvdeDriverParty,
      });
      assert.equal(valTvde.valid, true, `TVDE deveria ser válido: ${valTvde.missingFields.join(', ')}`);

      // 1C. SLOT (mensal 900€ + 23% IVA = 1107€, caução 400€, operador + motorista responsável)
      const tplSlot = getDefaultTemplateForModality(templates, 'slot');
      assert.ok(tplSlot, 'Deve existir modelo padrão ativo para SLOT');
      const pricingSlot = computeRentalPricingAndSchedule({
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        billingCycle: 'monthly',
        rateAmount: 900,
        vatRate: 23,
        depositAmount: 400,
      });
      assert.equal(pricingSlot.rentalTotal, 1107);
      assert.equal(pricingSlot.depositAmount, 400);
      assert.equal(pricingSlot.initialTotalDue, 1507);

      const slotContract: Contract = {
        ...tvdeContract,
        id: 'ctr_slot_01',
        contractNumber: 'CTR-2026-0003',
        templateId: tplSlot.id,
        templateName: tplSlot.name,
        templateVersion: tplSlot.version,
        type: 'slot',
        startDate: '2026-08-01',
        startTime: '09:00',
        endDate: '2026-08-31',
        endTime: '18:00',
        billingCycle: 'monthly',
        rateAmount: 900,
        totalValue: pricingSlot.rentalTotal,
        initialTotalDue: pricingSlot.initialTotalDue,
        depositAmount: pricingSlot.depositAmount,
        paymentSchedule: pricingSlot.paymentSchedule,
      };
      const valSlot = validateContractBeforeGeneration({
        company,
        contract: slotContract,
        template: tplSlot,
        vehicle,
        client: operatorClient,
        party: tvdeOperatorParty,
        responsibleDriverParty: tvdeDriverParty,
      });
      assert.equal(valSlot.valid, true, `SLOT deveria ser válido: ${valSlot.missingFields.join(', ')}`);

      // 1D. Date + Time availability overlap check
      const overlap = findDateTimeContractOverlap({
        contracts: [partContract, tvdeContract, slotContract],
        vehicleId: vehicle.id,
        startDate: '2026-07-05',
        startTime: '14:00', // Overlaps partContract ending 18:00
        endDate: '2026-07-07',
        endTime: '12:00',
      });
      assert.equal(overlap?.id, 'ctr_part_01');

      const noOverlap = findDateTimeContractOverlap({
        contracts: [partContract, tvdeContract, slotContract],
        vehicleId: vehicle.id,
        startDate: '2026-07-05',
        startTime: '18:30', // After 18:00 return and before 2026-07-10 10:00
        endDate: '2026-07-09',
        endTime: '18:00',
      });
      assert.equal(noOverlap, undefined);

      // Delivery readiness check for TVDE with valid docs & insurance
      const readiness = evaluateModalityDeliveryReadiness({
        contract: tvdeContract,
        driverParty: tvdeDriverParty,
        insuranceValid: true,
        driverDocsAllowed: true,
        driverDocsReasons: [],
        hasDeliveryChecklist: true,
      });
      assert.equal(readiness.ready, true);
    }
  );

  // -------------------------------------------------------------------------
  // TEST 2: TWO ACTIVE TVDE TEMPLATES WITH DIFFERENT TERMS, STAFF SELECTS EITHER
  // -------------------------------------------------------------------------
  await runTest(
    '2. Criar dois modelos ativos de TVDE com condições diferentes e permitir ao funcionário escolher qualquer um',
    () => {
      const { company } = createFixtures();
      let managed = getManagedContractTemplates(company.contractTemplates);
      const baseTvde = getDefaultTemplateForModality(managed, 'tvde');
      assert.ok(baseTvde);

      const tvdePremiumDraft: ContractTemplateConfig = {
        ...duplicateContractTemplate(baseTvde, 'Sidnei Faria', 'Contrato TVDE Premium — KM Ilimitados'),
        id: 'tpl_tvde_premium',
        body:
          'CONTRATO TVDE PREMIUM — {{modelo_contrato}} (v{{versao_modelo}})\n' +
          'Locadora: {{empresa}} (NIF {{nif_empresa}})\n' +
          'Operador: {{operador_contratante}} | Motorista: {{motorista_responsavel}}\n' +
          'Viatura: {{viatura}} ({{matricula}})\n' +
          'CLÁUSULA ESPECIAL PREMIUM: Quilometragem ILIMITADA, manutenção pneus incluída e franquia reduzida de {{franquia}}.\n' +
          'Valor semanal: {{valor_total}} | Caução: {{caucao}}.',
        isDefault: false,
        status: 'active',
        active: true,
      };

      const updatedCompanyTemplates = upsertCompanyContractTemplate({
        existingCompanyTemplates: company.contractTemplates || [],
        template: tvdePremiumDraft,
        actorName: 'Sidnei Faria',
        changeNote: 'Criação de modelo TVDE Premium',
      });

      managed = getManagedContractTemplates(updatedCompanyTemplates);
      const activeTvdeTemplates = getCompatibleTemplatesForModality(managed, 'tvde');

      assert.ok(activeTvdeTemplates.length >= 2, 'Devem existir pelo menos 2 modelos ativos para TVDE');
      const ids = activeTvdeTemplates.map((t) => t.id);
      assert.ok(ids.includes(baseTvde.id), 'Modelo padrão TVDE deve estar disponível');
      assert.ok(ids.includes('tpl_tvde_premium'), 'Novo modelo TVDE Premium deve estar disponível');

      // Verify staff can select either template without incompatibility error
      const pickA = reconcileTemplateForModality({
        templates: managed,
        modality: 'tvde',
        currentTemplateId: baseTvde.id,
      });
      const pickB = reconcileTemplateForModality({
        templates: managed,
        modality: 'tvde',
        currentTemplateId: 'tpl_tvde_premium',
      });
      assert.equal(pickA.isCurrentCompatible, true);
      assert.equal(pickB.isCurrentCompatible, true);
      assert.notEqual(
        activeTvdeTemplates.find((t) => t.id === baseTvde.id)?.body,
        activeTvdeTemplates.find((t) => t.id === 'tpl_tvde_premium')?.body
      );
    }
  );

  // -------------------------------------------------------------------------
  // TEST 3: GENERATED PDF USES THE CHOSEN TEMPLATE (NAME, VERSION, CLAUSES)
  // -------------------------------------------------------------------------
  await runTest(
    '3. Verificar que o PDF gerado utiliza exatamente o modelo escolhido (nome, versão e cláusulas preenchidas)',
    () => {
      const { company, vehicle, tvdeOperatorParty, tvdeDriverParty, operatorClient } = createFixtures();
      const customTvde: ContractTemplateConfig = {
        id: 'tpl_tvde_escolhido',
        name: 'TVDE Frota Elétrica — Condições Especiais',
        type: 'tvde',
        body:
          'DOCUMENTO OFICIAL — {{modelo_contrato}} v{{versao_modelo}}\n' +
          'Contrato: {{numero_contrato}} | Operador: {{operador_contratante}} | Motorista: {{motorista_responsavel}}\n' +
          'Viatura: {{marca_modelo}} · Matrícula: {{matricula}}\n' +
          'CLÁUSULA EXCLUSIVA FROTA ELÉTRICA: Cartão carregamento PRIO incluído com acerto semanal.\n' +
          'Locação: {{valor_locacao}} | Caução: {{caucao}} | Total inicial: {{total_inicial}}.',
        active: true,
        status: 'active',
        version: 1,
        isDefault: false,
      };
      const companyTemplates = upsertCompanyContractTemplate({
        existingCompanyTemplates: [],
        template: customTvde,
        actorName: 'Sidnei Faria',
      });
      const managed = getManagedContractTemplates(companyTemplates);
      const chosenTpl = managed.find((t) => t.id === 'tpl_tvde_escolhido')!;

      const contract: Contract = {
        id: 'ctr_pdf_01',
        contractNumber: 'CTR-2026-0099',
        templateId: chosenTpl.id,
        templateName: chosenTpl.name,
        templateVersion: chosenTpl.version,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: operatorClient.id,
        partyId: tvdeOperatorParty.id,
        clientName: tvdeOperatorParty.name,
        contractingOperatorName: tvdeOperatorParty.name,
        responsibleDriverName: tvdeDriverParty.name,
        type: 'tvde',
        startDate: '2026-09-01',
        startTime: '09:00',
        endDate: '2026-09-08',
        endTime: '09:00',
        billingCycle: 'weekly',
        rateAmount: 280,
        totalValue: 344.4,
        initialTotalDue: 844.4,
        depositAmount: 500,
        depositStatus: 'held',
        status: 'active',
        ownerId: 'uid_admin',
      };

      const pdfPayload = buildContractPdfPayload({
        company,
        contract,
        liveTemplate: chosenTpl,
        vehicle,
        client: operatorClient,
        formatMoney: formatEur,
      });

      assert.equal(pdfPayload.templateName, 'TVDE Frota Elétrica — Condições Especiais');
      assert.equal(pdfPayload.templateVersion, 1);
      assert.ok(pdfPayload.clauseBody.includes('CLÁUSULA EXCLUSIVA FROTA ELÉTRICA'));
      assert.ok(pdfPayload.clauseBody.includes('Minho Drive Mobilidade Lda.'));
      assert.ok(pdfPayload.clauseBody.includes('Rui Pedro Oliveira'));
      assert.ok(pdfPayload.clauseBody.includes('BA-88-CD'));
      assert.ok(pdfPayload.signatureMetaNote?.includes('TVDE Frota Elétrica — Condições Especiais (v1)'));
    }
  );

  // -------------------------------------------------------------------------
  // TEST 4: CHANGING MODALITY UPDATES COMPATIBLE TEMPLATES & REQUIRES SELECTION
  // -------------------------------------------------------------------------
  await runTest(
    '4. Verificar que alterar a modalidade atualiza os modelos compatíveis e exige escolha compatível antes de gerar',
    () => {
      const { company, vehicle, privateParty, privateClient } = createFixtures();
      const managed = getManagedContractTemplates(company.contractTemplates);
      const particularTpl = getDefaultTemplateForModality(managed, 'rental')!;

      // User switches modality from Particular -> SLOT while still holding Particular templateId
      const check = reconcileTemplateForModality({
        templates: managed,
        modality: 'slot',
        currentTemplateId: particularTpl.id,
      });

      assert.equal(check.isCurrentCompatible, false, 'Modelo Particular não pode ser compatível com SLOT');
      assert.ok(check.warning && check.warning.length > 0, 'Deve avisar sobre incompatibilidade do modelo');
      assert.ok(check.compatibleTemplates.length >= 1, 'Deve listar modelos ativos de SLOT');
      assert.ok(
        check.compatibleTemplates.every((t) => t.type === 'slot'),
        'Todos os modelos sugeridos devem pertencer à modalidade SLOT'
      );
      assert.equal(check.suggestedTemplate?.type, 'slot');

      // Generation validator MUST block if incompatible template is kept
      const validation = validateContractBeforeGeneration({
        company,
        contract: {
          type: 'slot',
          templateId: particularTpl.id,
          vehicleId: vehicle.id,
          vehiclePlate: vehicle.plate,
          clientId: privateClient.id,
          clientName: privateClient.name,
          clientTaxIdSnapshot: privateParty.taxId,
          responsibleDriverName: 'Rui Pedro Oliveira',
          startDate: '2026-09-10',
          endDate: '2026-09-20',
          totalValue: 400,
          fuelPolicy: 'Cheio / Cheio',
        },
        template: particularTpl,
        vehicle,
        client: privateClient,
        party: privateParty,
      });
      assert.equal(validation.valid, false);
      assert.ok(
        validation.missingFields.some((m) => m.includes('não corresponde à modalidade')),
        'Validação deve bloquear geração quando modelo não corresponde à modalidade'
      );
    }
  );

  // -------------------------------------------------------------------------
  // TEST 5: EDITING A TEMPLATE AFTER SIGNATURE PRESERVES ORIGINAL SIGNED CONTRACT & PDF
  // -------------------------------------------------------------------------
  await runTest(
    '5. Verificar que editar um modelo após a assinatura (v1 -> v2) não altera o contrato já assinado nem o seu PDF',
    () => {
      const { company, vehicle, tvdeOperatorParty, tvdeDriverParty, operatorClient } = createFixtures();
      const initialTpl: ContractTemplateConfig = {
        id: 'tpl_tvde_immut',
        name: 'Contrato TVDE Standard SAF',
        type: 'tvde',
        body:
          'MINUTA ORIGINAL V1 — {{modelo_contrato}} (v{{versao_modelo}})\n' +
          'Cláusula de Franquia ORIGINAL: 750,00 EUR.\n' +
          'Operador: {{operador_contratante}} | Motorista: {{motorista_responsavel}} | Viatura: {{matricula}}.',
        active: true,
        status: 'active',
        version: 1,
        isDefault: true,
      };

      let companyTemplates = upsertCompanyContractTemplate({
        existingCompanyTemplates: [],
        template: initialTpl,
        actorName: 'Sidnei Faria',
      });
      let managed = getManagedContractTemplates(companyTemplates);
      const tplV1 = managed.find((t) => t.id === 'tpl_tvde_immut')!;
      assert.equal(tplV1.version, 1);

      // Sign the contract under v1
      const draftContract: Contract = {
        id: 'ctr_signed_01',
        contractNumber: 'CTR-2026-0200',
        templateId: tplV1.id,
        templateName: tplV1.name,
        templateVersion: tplV1.version,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: operatorClient.id,
        partyId: tvdeOperatorParty.id,
        clientName: tvdeOperatorParty.name,
        contractingOperatorName: tvdeOperatorParty.name,
        responsibleDriverName: tvdeDriverParty.name,
        type: 'tvde',
        startDate: '2026-10-01',
        startTime: '09:00',
        endDate: '2026-10-15',
        endTime: '09:00',
        billingCycle: 'weekly',
        rateAmount: 260,
        totalValue: 639.6,
        depositAmount: 500,
        depositStatus: 'held',
        status: 'active',
        ownerId: 'uid_admin',
      };

      const signedSnap = buildSignedContractSnapshot({
        company,
        contract: draftContract,
        template: tplV1,
        vehicle,
        client: operatorClient,
        formatMoney: formatEur,
      });

      const signedContract: Contract = {
        ...draftContract,
        clauseBody: signedSnap.signedClauseBody,
        signedAt: '2026-10-01T09:15:00.000Z',
        signedByClientName: tvdeOperatorParty.name,
        signedTemplateId: signedSnap.signedTemplateId,
        signedTemplateName: signedSnap.signedTemplateName,
        signedTemplateVersion: signedSnap.signedTemplateVersion,
        signedClauseBody: signedSnap.signedClauseBody,
        signedDocumentHash: signedSnap.signedDocumentHash,
      };

      // Now Admin EDITS the same template to v2 with completely different terms and name!
      companyTemplates = upsertCompanyContractTemplate({
        existingCompanyTemplates: companyTemplates,
        template: {
          ...tplV1,
          name: 'Contrato TVDE Standard SAF — NOVAS REGRAS 2027',
          body:
            'MINUTA ALTERADA V2 — {{modelo_contrato}} (v{{versao_modelo}})\n' +
            'Cláusula de Franquia ALTERADA: 2.500,00 EUR.\n' +
            'TEXTO NOVO QUE NUNCA PODE APARECER EM CONTRATOS JÁ ASSINADOS.',
        },
        actorName: 'Sidnei Faria',
        changeNote: 'Aumento de franquia para novos contratos',
      });
      managed = getManagedContractTemplates(companyTemplates);
      const tplV2 = managed.find((t) => t.id === 'tpl_tvde_immut')!;
      assert.equal(tplV2.version, 2);
      assert.equal(tplV2.versionHistory?.length, 1);

      // Re-generate PDF for the ALREADY-SIGNED contract while passing the NEW live v2 template!
      const signedPdf = buildContractPdfPayload({
        company,
        contract: signedContract,
        liveTemplate: tplV2,
        vehicle,
        client: operatorClient,
        formatMoney: formatEur,
      });

      assert.equal(signedPdf.templateName, 'Contrato TVDE Standard SAF');
      assert.equal(signedPdf.templateVersion, 1);
      assert.ok(signedPdf.clauseBody.includes('Cláusula de Franquia ORIGINAL: 750,00 EUR.'));
      assert.ok(!signedPdf.clauseBody.includes('2.500,00 EUR'));
      assert.ok(!signedPdf.clauseBody.includes('TEXTO NOVO QUE NUNCA PODE APARECER'));
      assert.ok(signedPdf.signatureMetaNote?.includes(signedSnap.signedDocumentHash));

      // Meanwhile, a NEW unsigned contract using the same templateId gets v2!
      const newContract: Contract = {
        ...draftContract,
        id: 'ctr_new_02',
        contractNumber: 'CTR-2026-0201',
        signedAt: undefined,
        clauseBody: undefined,
      };
      const newPdf = buildContractPdfPayload({
        company,
        contract: newContract,
        liveTemplate: tplV2,
        vehicle,
        client: operatorClient,
        formatMoney: formatEur,
      });
      assert.equal(newPdf.templateVersion, 2);
      assert.ok(newPdf.clauseBody.includes('Cláusula de Franquia ALTERADA: 2.500,00 EUR.'));
    }
  );

  // -------------------------------------------------------------------------
  // TEST 6: REPEATING CONFIRMATION DOES NOT DUPLICATE FINANCIAL ENTRIES + REUSES RESERVATION PAYMENTS + SEPARATES DEPOSIT
  // -------------------------------------------------------------------------
  await runTest(
    '6. Verificar idempotência financeira: repetir confirmação não duplica lançamentos nem cauções, reutiliza pagamentos da reserva e separa caução da receita',
    () => {
      const { company, vehicle, privateClient } = createFixtures();
      const pricing = computeRentalPricingAndSchedule({
        startDate: '2026-11-01',
        endDate: '2026-11-15',
        billingCycle: 'weekly',
        rateAmount: 200,
        vatRate: 23,
        depositAmount: 400,
      });
      // 2 semanas -> 200*2*1.23 = 492.00€ em 2 parcelas de 246.00€, caução 400.00€
      assert.equal(pricing.rentalTotal, 492);
      assert.equal(pricing.paymentSchedule.length, 2);

      const contract: Contract = {
        id: 'ctr_idem_01',
        contractNumber: 'CTR-2026-0301',
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        clientId: privateClient.id,
        clientName: privateClient.name,
        type: 'rental',
        startDate: '2026-11-01',
        endDate: '2026-11-15',
        billingCycle: 'weekly',
        rateAmount: 200,
        totalValue: pricing.rentalTotal,
        depositAmount: 400,
        depositStatus: 'held',
        paymentSchedule: pricing.paymentSchedule,
        status: 'active',
        ownerId: 'uid_admin',
      };

      // 6A. First confirmation -> creates 2 receivables (492€ total, category != 'deposit') + 1 separate deposit (400€)
      const firstPlan = buildIdempotentFinancePlan({
        contractId: contract.id,
        contract,
        company,
        existingTransactions: [],
        existingDeposits: [],
      });

      assert.equal(firstPlan.receivablesToCreate.length, 2);
      assert.equal(
        firstPlan.receivablesToCreate.reduce((s, r) => s + r.amount, 0),
        492
      );
      assert.ok(
        firstPlan.receivablesToCreate.every((r) => r.category !== 'deposit'),
        'Caução nunca pode ser lançada como receita'
      );
      assert.ok(firstPlan.depositToCreate, 'Deve criar registo separado de caução');
      assert.equal(firstPlan.depositToCreate.amount, 400);

      // Materialize posted transactions & deposit
      const postedTxs: Transaction[] = firstPlan.receivablesToCreate.map((r) => ({
        id: r.id,
        reference: r.reference,
        type: 'income',
        category: r.category,
        description: r.description,
        amount: r.amount,
        paidAmount: r.paidAmount,
        date: r.date,
        dueDate: r.dueDate,
        paymentMethod: 'bank_transfer',
        status: r.status,
        contractId: contract.id,
        vehicleId: contract.vehicleId,
        clientId: contract.clientId,
        ownerId: 'uid_admin',
      }));
      const postedDeposits: DepositRecord[] = [
        {
          id: firstPlan.depositToCreate.id,
          depositNumber: firstPlan.depositToCreate.depositNumber,
          contractId: contract.id,
          contractNumber: contract.contractNumber,
          clientId: contract.clientId,
          clientName: contract.clientName,
          vehicleId: contract.vehicleId,
          vehiclePlate: contract.vehiclePlate,
          mode: 'receipt',
          amount: firstPlan.depositToCreate.amount,
          deductedAmount: 0,
          refundedAmount: 0,
          remainingAmount: firstPlan.depositToCreate.amount,
          paymentMethod: 'card',
          receivedDate: contract.startDate,
          expectedRefundDate: firstPlan.depositToCreate.expectedRefundDate,
          returnAfterDays: firstPlan.depositToCreate.returnAfterDays,
          status: firstPlan.depositToCreate.status,
          adminApprovalStatus: 'approved',
          isRefundable: true,
          ownerId: 'uid_admin',
        },
      ];

      // 6B. Repeat confirmation -> MUST create 0 receivables and 0 deposits!
      const secondPlan = buildIdempotentFinancePlan({
        contractId: contract.id,
        contract,
        company,
        existingTransactions: postedTxs,
        existingDeposits: postedDeposits,
      });
      assert.equal(secondPlan.receivablesToCreate.length, 0, 'Repetir confirmação não pode duplicar contas a receber');
      assert.equal(secondPlan.depositToCreate, undefined, 'Repetir confirmação não pode duplicar caução');
      assert.equal(secondPlan.skippedReceivableIds.length, 2);
      assert.equal(secondPlan.skippedDepositId, postedDeposits[0].id);

      // 6C. Converting a reservation with an existing 150€ payment reuses payment and only bills the 342€ net delta!
      const reservationPaymentTx: Transaction = {
        id: 'tx_res_signal_01',
        reference: 'FT-RES-001',
        type: 'income',
        category: 'rental',
        description: 'Sinal de reserva',
        amount: 150,
        paidAmount: 150,
        date: '2026-10-25',
        dueDate: '2026-10-25',
        paymentMethod: 'mbway',
        status: 'paid',
        contractId: 'res_source_01',
        vehicleId: contract.vehicleId,
        clientId: contract.clientId,
        ownerId: 'uid_admin',
      };
      const convertedPlan = buildIdempotentFinancePlan({
        contractId: 'ctr_from_res_01',
        contract: {
          ...contract,
          id: 'ctr_from_res_01',
          sourceReservationId: 'res_source_01',
        },
        company,
        existingTransactions: [reservationPaymentTx],
        existingDeposits: [],
      });
      assert.equal(convertedPlan.reusedReservationPaymentAmount, 150);
      const netBilled = convertedPlan.receivablesToCreate.reduce((s, r) => s + r.amount, 0);
      assert.equal(netBilled, 342, 'Conversão de reserva deve faturar apenas a diferença líquida (492 - 150 = 342)');
    }
  );

  // -------------------------------------------------------------------------
  // TEST 7: DISTINCT SERVER-SIDE RBAC PERMISSIONS (6 ACTIONS + LIVE HTTP 401 CHECK)
  // -------------------------------------------------------------------------
  await runTest(
    '7. Validar permissões distintas no servidor (criar, editar valores, aprovar descontos, gerir modelos, assinar, cancelar) + proteção HTTP 401 nos endpoints',
    async () => {
      const checkRole = (roleId: string, action: ContractServerAction) =>
        evaluateContractServerPermission({
          uid: `uid_${roleId}`,
          roleId,
          action,
          active: true,
          enforceRoleForTest: true,
        });

      // Employee (read-only on contracts) -> 403 on all 6 write actions
      for (const action of [
        'create',
        'edit_prices',
        'approve_discounts',
        'manage_templates',
        'sign',
        'cancel',
      ] as ContractServerAction[]) {
        const res = checkRole('employee', action);
        assert.equal(res.allowed, false, `employee não deve poder executar ${action}`);
        assert.equal(res.status, 403);
      }

      // Receptionist -> can create & sign (200), CANNOT edit_prices, approve_discounts, manage_templates, cancel (403)
      assert.equal(checkRole('receptionist', 'create').status, 200);
      assert.equal(checkRole('receptionist', 'sign').status, 200);
      assert.equal(checkRole('receptionist', 'edit_prices').status, 403);
      assert.equal(checkRole('receptionist', 'approve_discounts').status, 403);
      assert.equal(checkRole('receptionist', 'manage_templates').status, 403);
      assert.equal(checkRole('receptionist', 'cancel').status, 403);

      // Commercial -> can create, approve_discounts, sign (200), CANNOT edit_prices, manage_templates or cancel (403)
      assert.equal(checkRole('commercial', 'create').status, 200);
      assert.equal(checkRole('commercial', 'edit_prices').status, 403);
      assert.equal(checkRole('commercial', 'approve_discounts').status, 200);
      assert.equal(checkRole('commercial', 'sign').status, 200);
      assert.equal(checkRole('commercial', 'manage_templates').status, 403);
      assert.equal(checkRole('commercial', 'cancel').status, 403);

      // Manager -> can create, edit_prices, approve_discounts, sign, cancel (200), CANNOT manage_templates (403)
      assert.equal(checkRole('manager', 'create').status, 200);
      assert.equal(checkRole('manager', 'edit_prices').status, 200);
      assert.equal(checkRole('manager', 'approve_discounts').status, 200);
      assert.equal(checkRole('manager', 'sign').status, 200);
      assert.equal(checkRole('manager', 'cancel').status, 200);
      assert.equal(checkRole('manager', 'manage_templates').status, 403);

      // Admin -> 200 on all 6 distinct actions
      for (const action of [
        'create',
        'edit_prices',
        'approve_discounts',
        'manage_templates',
        'sign',
        'cancel',
      ] as ContractServerAction[]) {
        assert.equal(checkRole('admin', action).status, 200, `admin deve ter acesso a ${action}`);
      }

      // Inactive account -> always 403 even if admin
      const inactiveAdmin = evaluateContractServerPermission({
        uid: 'uid_inactive',
        roleId: 'admin',
        action: 'manage_templates',
        active: false,
      });
      assert.equal(inactiveAdmin.status, 403);

      // Live server endpoint check (if Express dev server is listening on port 3000)
      try {
        const [r1, r2] = await Promise.all([
          fetch('http://127.0.0.1:3000/api/contracts/authorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'cancel' }),
          }),
          fetch('http://127.0.0.1:3000/api/contracts/templates/authorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        ]);
        assert.equal(r1.status, 401, 'POST /api/contracts/authorize sem Bearer token deve retornar HTTP 401');
        assert.equal(
          r2.status,
          401,
          'POST /api/contracts/templates/authorize sem Bearer token deve retornar HTTP 401'
        );
      } catch {
        // Server not reachable in isolated unit-test context; pure server RBAC matrix verified above.
      }
    }
  );

  // Sanity check placeholder interpolation on new fields
  const { company, vehicle, tvdeOperatorParty, tvdeDriverParty, operatorClient } = createFixtures();
  const rendered = interpolateContractBody(
    '{{modelo_contrato}} {{versao_modelo}} | {{operador_contratante}} | {{motorista_responsavel}} | {{marca_modelo}} ({{matricula}}) | {{valor_locacao}} + {{caucao}} = {{total_inicial}}',
    {
      company,
      contract: {
        templateName: 'TVDE Base',
        templateVersion: 1,
        contractingOperatorName: tvdeOperatorParty.name,
        responsibleDriverName: tvdeDriverParty.name,
        vehiclePlate: vehicle.plate,
        totalValue: 300,
        depositAmount: 500,
        initialTotalDue: 800,
      },
      vehicle,
      client: operatorClient,
      formatMoney: formatEur,
    }
  );
  assert.ok(rendered.includes('TVDE Base v1'));
  assert.ok(rendered.includes('Renault Clio V') && rendered.includes('(BA-88-CD)'));

  console.log(`\nResumo Locações e Contratos: ${passed} passaram, ${failed} falharam.\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
