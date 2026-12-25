/**
 * SAF RENT A CAR ERP 10.0 — Automated Verification Suite for "Pessoas e Empresas"
 *
 * Tests all 5 mandatory user scenarios + core validators + server-side RBAC enforcement:
 *  1. Same NIF individual acts as client, supplier, and driver from a single unified record.
 *  2. A supplier can be registered without a driver's license.
 *  3. An expired driver's license blocks vehicle delivery/handover to the driver (while allowing reservation & warning mid-rental expiry).
 *  4. A user authorized to read the record WITHOUT `view_attachments` CANNOT open identification attachments (UI/RBAC + Server HTTP 403).
 *  5. Updating address appears in a new contract while preserving the content/snapshot of an already signed contract.
 */

import assert from 'node:assert/strict';
import {
  buildPartySnapshot,
  buildUnifiedPartyList,
  checkDriverHandoverEligibility,
  detectLegacyDuplicateGroups,
  evaluatePartyCompliance,
  findDuplicatePartyByTaxId,
  formatStructuredAddress,
  matchesPartySearch,
  validatePostalCode,
  validateTaxId,
} from '../src/lib/parties';
import { interpolateContractBody } from '../src/lib/contractTemplates';
import { evaluatePartyServerPermission } from '../src/lib/partyServerAuth';
import { BUILT_IN_ROLES, hasModulePermission } from '../src/lib/rbac';
import { createDefaultPortugalCompany } from '../src/lib/companyDefaults';
import { Client, Contract, Party, Supplier, Vehicle } from '../src/types/erp';

let passed = 0;

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✓ ${name}`);
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      console.error('   ', err);
      process.exitCode = 1;
    });
}

async function run() {
  console.log('\n=== SAF RENT A CAR ERP 10.0 — Testes Obrigatórios: Pessoas e Empresas ===\n');

  // --- Core Portuguese Validations & Duplicate Detection ---
  await test('Validação oficial NIF/NIPC português (módulo 11) e Código Postal XXXX-XXX', () => {
    // Valid individual NIF (starts with 2): 245678902 -> check digit calculation:
    // 2*9 + 4*8 + 5*7 + 6*6 + 7*5 + 8*4 + 9*3 + 0*2 = 18+32+35+36+35+32+27+0 = 215; 215 % 11 = 6; 11 - 6 = 5 => 245678905
    assert.equal(validateTaxId('245678905', 'PT', 'individual').valid, true);
    assert.equal(validateTaxId('245678900', 'PT', 'individual').valid, false);
    // Valid company NIPC (starts with 5): 50912345? -> 5*9+0*8+9*7+1*6+2*5+3*4+4*3+5*2 = 45+0+63+6+10+12+12+10 = 158; 158%11=4; 11-4=7 => 509123457
    assert.equal(validateTaxId('509123457', 'PT', 'company').valid, true);
    // Individual NIF rejected when entity is company (wrong prefix)
    assert.equal(validateTaxId('245678905', 'PT', 'company').valid, false);
    // Portuguese postal code (accepts XXXX-XXX, normalizes 7 digits to XXXX-XXX, rejects invalid formats)
    assert.equal(validatePostalCode('4700-001', 'PT').valid, true);
    assert.equal(validatePostalCode('4700001', 'PT').formatted, '4700-001');
    assert.equal(validatePostalCode('4700-01', 'PT').valid, false);
    assert.equal(validatePostalCode('ABCD-123', 'PT').valid, false);
  });

  // --- MANDATORY TEST 1: Same NIF works as client, supplier, and driver in ONE unified record ---
  await test('Cenário 1: Mesmo NIF singular funciona como Cliente, Fornecedor e Motorista numa única ficha', () => {
    const unifiedParty: Party = {
      id: 'pty_joao_01',
      partyCode: 'ENT-0001',
      entityType: 'individual',
      profiles: ['client', 'supplier', 'driver'],
      status: 'active',
      name: 'João Manuel Ferreira',
      taxId: '245678905',
      address: {
        street: 'Avenida da Liberdade',
        number: '45',
        complement: '3º Dto',
        postalCode: '4710-251',
        city: 'Braga',
        country: 'PT',
      },
      phone: '+351 912 345 678',
      email: 'joao.ferreira@exemplo.pt',
      linkedClientId: 'cli_joao_01',
      linkedSupplierId: 'sup_joao_01',
      idDocument: {
        docType: 'CC',
        number: '12345678 9 ZX0',
        issuingCountry: 'PT',
        issueDate: '2022-01-10',
        expiryDate: '2032-01-10',
      },
      drivingLicense: {
        number: 'BR-998877',
        issuingCountry: 'PT',
        issueDate: '2020-05-01',
        expiryDate: '2030-05-01',
        categories: ['B'],
        categoriesDetailed: [{ category: 'B', expiryDate: '2030-05-01' }],
      },
      ownerId: 'uid_admin',
    };

    const legacyClient: Client = {
      id: 'cli_joao_01',
      partyId: 'pty_joao_01',
      type: 'both',
      name: 'João Manuel Ferreira',
      nif: '245678905',
      email: 'joao.ferreira@exemplo.pt',
      phone: '+351 912 345 678',
      address: formatStructuredAddress(unifiedParty.address),
      postalCode: '4710-251',
      status: 'active',
      ownerId: 'uid_admin',
    };

    const legacySupplier: Supplier = {
      id: 'sup_joao_01',
      partyId: 'pty_joao_01',
      code: 'FOR-0001',
      name: 'João Manuel Ferreira',
      nif: '245678905',
      address: formatStructuredAddress(unifiedParty.address),
      postalCode: '4710-251',
      city: 'Braga',
      country: 'PT',
      phone: '+351 912 345 678',
      email: 'joao.ferreira@exemplo.pt',
      paymentTerms: '30 dias',
      category: 'services',
      rating: 5,
      active: true,
      ownerId: 'uid_admin',
    };

    // Unified list must contain ONLY ONE unified record, not 2 or 3 duplicates
    const unifiedList = buildUnifiedPartyList([unifiedParty], [legacyClient], [legacySupplier]);
    assert.equal(unifiedList.length, 1);
    assert.deepEqual(unifiedList[0].profiles.sort(), ['client', 'driver', 'supplier']);
    assert.equal(unifiedList[0].linkedClientId, 'cli_joao_01');
    assert.equal(unifiedList[0].linkedSupplierId, 'sup_joao_01');

    // Duplicate detection prevents creating a second record with the same PT NIF
    const dup = findDuplicatePartyByTaxId(unifiedList, 'PT', '245 678 905');
    assert.equal(dup?.id, 'pty_joao_01');

    // Search works by name, NIF, postal code, and phone
    assert.equal(matchesPartySearch(unifiedList[0], 'João'), true);
    assert.equal(matchesPartySearch(unifiedList[0], '245678905'), true);
    assert.equal(matchesPartySearch(unifiedList[0], '4710-251'), true);
    assert.equal(matchesPartySearch(unifiedList[0], '912345678'), true);

    // Also verify legacy duplicate detection catches unmerged client + supplier with same NIF
    const unmergedGroups = detectLegacyDuplicateGroups(
      [],
      [{ ...legacyClient, partyId: undefined }],
      [{ ...legacySupplier, partyId: undefined }]
    );
    assert.equal(unmergedGroups.length, 1);
    assert.equal(unmergedGroups[0].taxId, '245678905');
  });

  // --- MANDATORY TEST 2: Supplier can be registered WITHOUT a driver's license ---
  await test('Cenário 2: Fornecedor pode ser registado sem Carta de Condução', () => {
    const supplierIndividual: Party = {
      id: 'pty_forn_sem_carta',
      entityType: 'individual',
      profiles: ['supplier'],
      status: 'active',
      name: 'António Peças Auto ENI',
      taxId: '245678905',
      address: {
        street: 'Rua das Oficinas',
        number: '12',
        postalCode: '4700-100',
        city: 'Braga',
        country: 'PT',
      },
      phone: '+351 253 111 222',
      // No drivingLicense provided!
      ownerId: 'uid_admin',
    };

    const supplierCompany: Party = {
      id: 'pty_forn_emp',
      entityType: 'company',
      profiles: ['supplier'],
      status: 'active',
      name: 'Pneus do Minho, Lda.',
      taxId: '509123457',
      address: {
        street: 'Zona Industrial',
        postalCode: '4705-002',
        city: 'Braga',
        country: 'PT',
      },
      ownerId: 'uid_admin',
    };

    assert.equal(validateTaxId(supplierIndividual.taxId, 'PT', supplierIndividual.entityType).valid, true);
    assert.equal(validateTaxId(supplierCompany.taxId, 'PT', supplierCompany.entityType).valid, true);

    // Supplier without driver's license is never blocked for supplier operations
    const checkSup = checkDriverHandoverEligibility({
      party: supplierIndividual,
      operation: 'delivery',
      operationDate: '2026-12-13',
      driverWillDrive: false,
    });
    assert.equal(checkSup.allowed, true);
    assert.equal(checkSup.blockingReasons.length, 0);
  });

  // --- MANDATORY TEST 3: Expired driver's license blocks vehicle handover (while allowing reservation + mid-rental warning) ---
  await test('Cenário 3: Carta de condução vencida bloqueia entrega ao motorista, permite reserva e avisa vencimento durante aluguer', () => {
    const expiredDriver: Party = {
      id: 'pty_drv_exp',
      entityType: 'individual',
      profiles: ['driver', 'client'],
      status: 'active',
      name: 'Carlos Motorista TVDE',
      taxId: '245678905',
      address: { street: 'Rua Central', postalCode: '4700-001', city: 'Braga', country: 'PT' },
      drivingLicense: {
        number: 'PT-112233',
        issuingCountry: 'PT',
        issueDate: '2016-01-01',
        expiryDate: '2026-11-01', // Expired before 2026-12-13!
        categories: ['B'],
        categoriesDetailed: [{ category: 'B', expiryDate: '2026-11-01' }],
      },
      ownerId: 'uid_admin',
    };

    // Compliance status must be "expired"
    const comp = evaluatePartyCompliance(expiredDriver, '2026-12-13', [30, 15, 7, 0]);
    assert.equal(comp.drivingLicense.status, 'expired');

    // Handover / delivery MUST BE BLOCKED and name "Carta de condução"
    const deliveryCheck = checkDriverHandoverEligibility({
      party: expiredDriver,
      operation: 'delivery',
      operationDate: '2026-12-13',
      driverWillDrive: true,
      requiredCategory: 'B',
    });
    assert.equal(deliveryCheck.allowed, false);
    assert.ok(
      deliveryCheck.blockingReasons.some(
        (r) => r.toLowerCase().includes('carta de condução') && r.toLowerCase().includes('vencida')
      ),
      `Expected blocking reason naming Carta de condução, got: ${deliveryCheck.blockingReasons.join('; ')}`
    );

    // Driver vehicle assignment MUST ALSO BE BLOCKED
    const assignCheck = checkDriverHandoverEligibility({
      party: expiredDriver,
      operation: 'driver_assignment',
      operationDate: '2026-12-13',
      driverWillDrive: true,
      requiredCategory: 'B',
    });
    assert.equal(assignCheck.allowed, false);

    // Reservation MUST BE ALLOWED (with clear warning)
    const reservationCheck = checkDriverHandoverEligibility({
      party: expiredDriver,
      operation: 'reservation',
      operationDate: '2026-12-13',
      driverWillDrive: true,
      requiredCategory: 'B',
    });
    assert.equal(reservationCheck.allowed, true);
    assert.ok(reservationCheck.warnings.length > 0);

    // Mid-rental expiry warning: license valid on startDate 2026-12-13 but expires on 2026-12-20 before endDate 2026-12-30
    const expiringMidRentalDriver: Party = {
      ...expiredDriver,
      drivingLicense: {
        number: 'PT-445566',
        issuingCountry: 'PT',
        expiryDate: '2026-12-20',
        categories: ['B'],
        categoriesDetailed: [{ category: 'B', expiryDate: '2026-12-20' }],
      },
    };
    const midRentalCheck = checkDriverHandoverEligibility({
      party: expiringMidRentalDriver,
      operation: 'delivery',
      operationDate: '2026-12-13',
      rentalEndDate: '2026-12-30',
      driverWillDrive: true,
      requiredCategory: 'B',
    });
    assert.equal(midRentalCheck.allowed, true);
    assert.ok(
      midRentalCheck.warnings.some((w) => w.includes('durante o período de aluguer')),
      `Expected mid-rental expiry warning, got: ${midRentalCheck.warnings.join('; ')}`
    );

    // Alert thresholds (30, 15, 7, 0 days)
    const expiringIn7 = evaluatePartyCompliance(expiringMidRentalDriver, '2026-12-13', [30, 15, 7, 0]);
    assert.equal(expiringIn7.drivingLicense.status, 'expiring');
    assert.equal(expiringIn7.drivingLicense.daysRemaining, 7);
    assert.equal(expiringIn7.drivingLicense.alertThresholdHit, 7);
  });

  // --- MANDATORY TEST 4: User who can read party WITHOUT view_attachments CANNOT open private ID attachments ---
  await test('Cenário 4: Utilizador com consulta à ficha SEM view_attachments é bloqueado ao abrir anexos (RBAC + HTTP 403)', async () => {
    const employeeRole = BUILT_IN_ROLES.find((r) => r.id === 'employee')!;
    const financeRole = BUILT_IN_ROLES.find((r) => r.id === 'finance')!;
    const managerRole = BUILT_IN_ROLES.find((r) => r.id === 'manager')!;

    // Employee & Finance CAN read party records, CANNOT view_attachments or validate_documents
    assert.equal(hasModulePermission(employeeRole, 'parties', 'view', false), true);
    assert.equal(hasModulePermission(employeeRole, 'parties', 'read_details', false), true);
    assert.equal(hasModulePermission(employeeRole, 'parties', 'view_attachments', false), false);
    assert.equal(hasModulePermission(employeeRole, 'parties', 'validate_documents', false), false);

    assert.equal(hasModulePermission(financeRole, 'parties', 'view', false), true);
    assert.equal(hasModulePermission(financeRole, 'parties', 'view_attachments', false), false);

    // Manager CAN view_attachments and validate_documents
    assert.equal(hasModulePermission(managerRole, 'parties', 'view_attachments', false), true);
    assert.equal(hasModulePermission(managerRole, 'parties', 'validate_documents', false), true);

    // Server-side authorization evaluator returns HTTP 403 for employee/finance and HTTP 200 for manager
    const empAttDecision = evaluatePartyServerPermission({
      uid: 'uid_emp_01',
      email: 'colaborador@safrentacar.pt',
      isBootstrappedSuperAdmin: false,
      roleId: 'employee',
      permission: 'view_attachments',
      active: true,
    });
    assert.equal(empAttDecision.allowed, false);
    assert.equal(empAttDecision.status, 403);

    const empValDecision = evaluatePartyServerPermission({
      uid: 'uid_emp_01',
      email: 'colaborador@safrentacar.pt',
      isBootstrappedSuperAdmin: false,
      roleId: 'employee',
      permission: 'validate_documents',
      active: true,
    });
    assert.equal(empValDecision.allowed, false);
    assert.equal(empValDecision.status, 403);

    const mgrAttDecision = evaluatePartyServerPermission({
      uid: 'uid_mgr_01',
      email: 'gerente@safrentacar.pt',
      isBootstrappedSuperAdmin: false,
      roleId: 'manager',
      permission: 'view_attachments',
      active: true,
    });
    assert.equal(mgrAttDecision.allowed, true);
    assert.equal(mgrAttDecision.status, 200);

    // Live Express endpoint check: unauthenticated call to /api/parties/attachments/authorize MUST return HTTP 401
    try {
      const resp = await fetch('http://127.0.0.1:3000/api/parties/attachments/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partyId: 'pty_1', attachmentId: 'patt_1', roleId: 'employee' }),
      });
      assert.equal(resp.status, 401, `Expected HTTP 401 without token, got ${resp.status}`);
    } catch (err) {
      throw new Error(`Servidor HTTP em :3000 não respondeu em /api/parties/attachments/authorize: ${String(err)}`);
    }
  });

  // --- MANDATORY TEST 5: Address update applies to NEW contract while preserving ALREADY SIGNED contract ---
  await test('Cenário 5: Alteração de morada surge no novo contrato mantendo intacto o contrato já assinado', () => {
    const company = createDefaultPortugalCompany('uid_admin');
    const vehicle: Vehicle = {
      id: 'veh_01',
      plate: 'AA-10-BB',
      brand: 'Renault',
      model: 'Clio',
      year: 2024,
      fuelType: 'petrol',
      category: 'economy',
      status: 'available',
      currentKm: 12000,
      dailyRate: 40,
      ownerId: 'uid_admin',
    };

    const partyV1: Party = {
      id: 'pty_cli_addr',
      entityType: 'individual',
      profiles: ['client'],
      status: 'active',
      name: 'Maria Clara Sousa',
      taxId: '245678905',
      address: {
        street: 'Rua Antiga do Souto',
        number: '10',
        postalCode: '4700-329',
        city: 'Braga',
        country: 'PT',
      },
      phone: '+351 910 000 111',
      email: 'maria@exemplo.pt',
      linkedClientId: 'cli_maria',
      ownerId: 'uid_admin',
    };

    const template =
      'CONTRATO {{numero_contrato}}\nCliente: {{cliente}} | NIF: {{nif_cliente}} | Morada: {{morada_cliente}}';

    // 1. Contract #1 is signed with the OLD address -> immutable signedPartySnapshot & clauseBody frozen
    const signedSnapshot = buildPartySnapshot(partyV1, '2026-12-01T10:00:00.000Z');
    const signedContract: Partial<Contract> = {
      contractNumber: 'CT-2026-0001',
      clientName: partyV1.name,
      vehiclePlate: vehicle.plate,
      signedAt: '2026-12-01T10:00:00.000Z',
      signedPartySnapshot: signedSnapshot,
      clientAddressSnapshot: signedSnapshot.fullAddress,
      clientTaxIdSnapshot: signedSnapshot.taxId,
    };

    // 2. Party updates address to NEW address
    const partyV2: Party = {
      ...partyV1,
      address: {
        street: 'Avenida Nova da Boavista',
        number: '500',
        complement: '4º Esq',
        postalCode: '4100-120',
        city: 'Porto',
        country: 'PT',
      },
    };
    const updatedClient: Client = {
      id: 'cli_maria',
      partyId: partyV2.id,
      type: 'client',
      name: partyV2.name,
      nif: partyV2.taxId,
      email: partyV2.email || '',
      phone: partyV2.phone || '',
      address: formatStructuredAddress(partyV2.address),
      streetNumber: partyV2.address.number,
      addressComplement: partyV2.address.complement,
      postalCode: partyV2.address.postalCode,
      city: partyV2.address.city,
      country: partyV2.address.country,
      status: 'active',
      ownerId: 'uid_admin',
    };

    // Re-rendering the ALREADY SIGNED contract against the updatedClient MUST STILL display the OLD address!
    const signedContractRendered = interpolateContractBody(template, {
      company,
      contract: signedContract,
      vehicle,
      client: updatedClient,
      formatMoney: (v) => `€${v.toFixed(2)}`,
    });
    assert.ok(
      signedContractRendered.includes('Rua Antiga do Souto') && signedContractRendered.includes('4700-329'),
      `Signed contract lost original address! Got: ${signedContractRendered}`
    );
    assert.equal(signedContractRendered.includes('Avenida Nova da Boavista'), false);

    // Rendering a NEW contract uses the UPDATED address!
    const newContract: Partial<Contract> = {
      contractNumber: 'CT-2026-0002',
      clientName: updatedClient.name,
      vehiclePlate: vehicle.plate,
    };
    const newContractRendered = interpolateContractBody(template, {
      company,
      contract: newContract,
      vehicle,
      client: updatedClient,
      formatMoney: (v) => `€${v.toFixed(2)}`,
    });
    assert.ok(
      newContractRendered.includes('Avenida Nova da Boavista') && newContractRendered.includes('4100-120'),
      `New contract did not include updated address! Got: ${newContractRendered}`
    );
  });

  console.log(`\nResumo: ${passed} teste(s) passaram com sucesso.\n`);
}

run();
