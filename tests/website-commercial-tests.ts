import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_WEBSITE_SERVICES,
  FORBIDDEN_PUBLIC_VEHICLE_KEYS,
  OFFICIAL_SAF_CONTACTS,
  WEBSITE_INQUIRY_STATUS_LABELS,
  buildPublicWebsiteCatalog,
  buildVehicleWhatsAppSuggestedMessage,
  formatPublicPriceDisplay,
  projectPublicVehicle,
  projectPublicWebsiteConfig,
  validatePublicAvailabilityRequest,
} from '../src/lib/websiteEngine.ts';
import { evaluateWebsiteServerPermission } from '../src/lib/websiteServerAuth.ts';
import type { Vehicle, WebsiteConfig, WebsiteVehicleListing } from '../src/types/erp.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

const sampleVehicleWithPrivateData: Vehicle = {
  id: 'veh_test_001',
  internalCode: 'VIA-0001',
  plate: 'AA-99-ZZ',
  plateCountry: 'PT',
  plateHistory: [{ plate: 'OLD-11-AA', country: 'DE', fromDate: '2024-01-10', changedBy: 'Admin' }],
  brand: 'Peugeot',
  model: '208',
  version: 'Allure Pack',
  year: 2024,
  color: 'Preto Perla',
  bodyType: 'hatchback',
  vin: 'VR3UHZKXZRT123456',
  category: 'Utilitário',
  fuelType: 'hybrid',
  hybridCombustionFuel: 'petrol',
  transmission: 'automatic',
  doors: 5,
  seats: 5,
  status: 'available',
  authorizedUses: ['private_rental', 'tvde', 'slot'],
  currentKm: 24850,
  initialKm: 1200,
  dailyRate: 42,
  weeklyRate: 250,
  monthlyRate: 850,
  purchasePrice: 18500,
  purchaseTotalAmount: 22755,
  purchaseInvoiceRef: 'FT-FORN-9981',
  supplier: 'Auto Fornecedor Privado Lda',
  supplierPartyId: 'pty_sup_99',
  financingEntity: 'Banco Confidencial SA',
  financingBalance: 9400,
  duaReference: 'DUA-SECRET-8821',
  insurancePolicyNumber: 'APOLICE-PRIV-4451',
  tvdeLicenseNumber: 'TVDE-IMT-7741',
  gpsLocation: {
    lat: 41.5454,
    lng: -8.4265,
    address: 'Rua Confidencial GPS 123, Braga',
    provider: 'Cartrack',
  },
  media: [
    { id: 'm1', kind: 'photo', url: 'https://cdn.safrentacar.pt/208-front.jpg', title: 'Frente', uploadedAt: '2026-01-01' },
    { id: 'm2', kind: 'photo', url: 'https://cdn.safrentacar.pt/208-private-damage.jpg', title: 'Dano interno privado', uploadedAt: '2026-01-01' },
  ],
  notes: 'Nota interna confidencial sobre cliente anterior João Silva NIF 123456789',
  ownerId: 'uid_owner_secret',
};

const sampleListingPublished: WebsiteVehicleListing = {
  vehicleId: 'veh_test_001',
  published: true,
  categories: ['particular', 'tvde', 'slot'],
  customTitle: 'Peugeot 208 Allure Híbrido',
  customDescription: 'Económico, caixa automática e pronto para circular em Braga.',
  publicPrice: 45,
  publicPriceUnit: 'dia',
  showMileage: false,
  displayOrder: 1,
  featured: true,
  publishedPhotoUrls: ['https://cdn.safrentacar.pt/208-front.jpg'],
  showAvailability: true,
};

console.log('\n=== SAF RENT A CAR | BRAGA — WEBSITE COMERCIAL TEST SUITE ===');

runTest('1. Official links (WhatsApp, Instagram, TikTok, mailto) & copyable vehicle WhatsApp message', () => {
  assert.equal(OFFICIAL_SAF_CONTACTS.whatsappUrl, 'https://wa.link/6tzp9y');
  assert.equal(
    OFFICIAL_SAF_CONTACTS.instagramUrl,
    'https://www.instagram.com/safrentcarpt?knvt=dTV6dnY5cG9teGll&utm_source=qr'
  );
  assert.equal(
    OFFICIAL_SAF_CONTACTS.tiktokUrl,
    'https://www.tiktok.com/@safrentcarpt?_r=1&_t=ZG-9CAS3O3iLHV'
  );
  assert.equal(OFFICIAL_SAF_CONTACTS.contactEmail, 'safrentcarpt@gmail.com');

  const cfg = projectPublicWebsiteConfig({
    id: 'web_co_pt',
    isExternallyPublished: false,
    siteTitle: 'SAF Rent a Car | Braga',
    heroHeadline: 'Aluguer e venda de viaturas em Braga',
    heroSubheadline: 'Aluguer e venda em Braga.',
    aboutTitle: 'Sobre a SAF',
    aboutBody: 'Operação em Braga.',
    whatsappNumber: '+351 910 000 000',
    contactEmail: OFFICIAL_SAF_CONTACTS.contactEmail,
    contactPhone: '+351 253 000 000',
    seoTitle: 'SAF Rent a Car | Braga',
    seoDescription: 'Braga',
    seoKeywords: 'braga',
    privacyPolicyText: 'RGPD',
    consentBannerText: 'Consentimento',
    listings: [],
    announcements: [],
    ownerId: 'uid_owner_secret',
  } as WebsiteConfig);

  assert.equal(cfg.whatsappUrl, 'https://wa.link/6tzp9y');
  assert.equal(
    cfg.instagramUrl,
    'https://www.instagram.com/safrentcarpt?knvt=dTV6dnY5cG9teGll&utm_source=qr'
  );
  assert.equal(
    cfg.tiktokUrl,
    'https://www.tiktok.com/@safrentcarpt?_r=1&_t=ZG-9CAS3O3iLHV'
  );
  assert.equal(cfg.contactEmail, 'safrentcarpt@gmail.com');
  assert.equal('ownerId' in cfg, false, 'Public config must strip internal ownerId');

  const msg = buildVehicleWhatsAppSuggestedMessage({
    brand: 'Peugeot',
    model: '208',
    year: 2024,
    modality: 'tvde',
  });
  assert.ok(msg.includes('Peugeot 208'), 'Suggested WhatsApp message must include brand and model');
  assert.ok(msg.includes('TVDE'), 'Suggested WhatsApp message should include modality');
});

runTest('2. All 8 pages, required homepage headline/CTAs, floating WhatsApp & mobile responsiveness present in UI', () => {
  const viewPath = path.resolve(process.cwd(), 'src/components/CommercialWebsiteView.tsx');
  const src = fs.readFileSync(viewPath, 'utf8');

  const requiredPages = [
    'Início',
    'Aluguer Particular',
    'TVDE',
    'SLOT',
    'Uber Eats',
    'Viaturas para Venda',
    'Sobre a SAF',
    'Contactos',
  ];
  for (const pageLabel of requiredPages) {
    assert.ok(src.includes(pageLabel), `Missing required website page: ${pageLabel}`);
  }

  assert.ok(src.includes('Aluguer e venda de viaturas em Braga'), 'Missing required hero title');
  assert.ok(src.includes('Ver viaturas'), 'Missing primary CTA "Ver viaturas"');
  assert.ok(
    src.includes('Pedir orçamento pelo WhatsApp'),
    'Missing primary CTA "Pedir orçamento pelo WhatsApp"'
  );
  assert.ok(src.includes('Pedir disponibilidade'), 'Missing vehicle CTA "Pedir disponibilidade"');
  assert.ok(src.includes('Falar no WhatsApp'), 'Missing vehicle CTA "Falar no WhatsApp"');
  assert.ok(src.includes('mailto:'), 'Missing mailto: link for official email');
  assert.ok(src.includes('fixed bottom-5 right-5'), 'Missing floating WhatsApp button');
  assert.ok(src.includes('mobileNavOpen') && src.includes('lg:hidden'), 'Missing mobile drawer responsiveness');
  assert.equal(DEFAULT_WEBSITE_SERVICES.length, 5, 'All 5 modalities must have default service copy');
});

runTest('3. Public catalog shows only selected photos, respects mileage toggle, and displays "Sob consulta" when price is blank', () => {
  const projected = projectPublicVehicle(sampleVehicleWithPrivateData, sampleListingPublished);
  assert.ok(projected, 'Published vehicle must be projected');
  assert.deepEqual(projected.photos, ['https://cdn.safrentacar.pt/208-front.jpg']);
  assert.equal(projected.mileageKm, null, 'Mileage must be hidden when showMileage is false');
  assert.ok(projected.priceDisplay.includes('45'), 'Public price should be formatted');

  const blankPriceListing: WebsiteVehicleListing = {
    ...sampleListingPublished,
    publicPrice: undefined,
    dailyPrice: undefined,
    weeklyPrice: undefined,
    monthlyPrice: undefined,
    salePrice: undefined,
    showMileage: true,
  };
  const blankPriceInfo = formatPublicPriceDisplay(blankPriceListing);
  assert.equal(blankPriceInfo.priceDisplay, 'Sob consulta');

  const projectedWithKm = projectPublicVehicle(sampleVehicleWithPrivateData, blankPriceListing);
  assert.ok(projectedWithKm);
  assert.equal(projectedWithKm.priceDisplay, 'Sob consulta');
  assert.equal(projectedWithKm.mileageKm, 24850, 'Mileage must appear when showMileage is authorized');
});

runTest('4. Disabling "Mostrar no site" removes the listing immediately from public catalog & single-vehicle lookup', () => {
  const activeCatalog = buildPublicWebsiteCatalog(
    [sampleVehicleWithPrivateData],
    [sampleListingPublished]
  );
  assert.equal(activeCatalog.length, 1);

  const disabledListing: WebsiteVehicleListing = {
    ...sampleListingPublished,
    published: false,
  };
  const hiddenCatalog = buildPublicWebsiteCatalog(
    [sampleVehicleWithPrivateData],
    [disabledListing]
  );
  assert.equal(hiddenCatalog.length, 0, 'Unpublished vehicle must disappear from public catalog');
  assert.equal(
    projectPublicVehicle(sampleVehicleWithPrivateData, disabledListing),
    null,
    'Unpublished vehicle must return null'
  );
});

runTest('5. Strict privacy protection: public API projection NEVER leaks full plate, VIN, docs, GPS, client data, or purchase price', () => {
  const catalog = buildPublicWebsiteCatalog(
    [sampleVehicleWithPrivateData],
    [sampleListingPublished]
  );
  assert.equal(catalog.length, 1);
  const pub = catalog[0] as unknown as Record<string, unknown>;

  for (const forbiddenKey of FORBIDDEN_PUBLIC_VEHICLE_KEYS) {
    assert.equal(
      forbiddenKey in pub,
      false,
      `Forbidden private key leaked in public vehicle object: ${forbiddenKey}`
    );
  }

  const serialized = JSON.stringify(catalog);
  const forbiddenValues = [
    'AA-99-ZZ',
    'OLD-11-AA',
    'VR3UHZKXZRT123456',
    'DUA-SECRET-8821',
    'APOLICE-PRIV-4451',
    'TVDE-IMT-7741',
    'Rua Confidencial GPS 123',
    '41.5454',
    '18500',
    '22755',
    'FT-FORN-9981',
    'Auto Fornecedor Privado',
    'Banco Confidencial',
    'João Silva',
    '123456789',
    '208-private-damage.jpg',
    'uid_owner_secret',
  ];
  for (const secret of forbiddenValues) {
    assert.equal(
      serialized.includes(secret),
      false,
      `Private fleet value leaked in public API payload: ${secret}`
    );
  }
});

runTest('6. Availability request submits to ERP linked to vehicle with status "A aguardar confirmação"', () => {
  const res = validatePublicAvailabilityRequest({
    customerName: 'Mariana Costa',
    customerContact: '+351 912 345 678',
    modality: 'slot',
    startDate: '2026-12-20',
    endDate: '2026-12-27',
    vehicleId: 'veh_test_001',
    vehicleLabel: 'Peugeot 208',
    consentGiven: true,
  });

  assert.equal(res.valid, true);
  assert.ok(res.normalized);
  assert.equal(res.normalized.status, 'awaiting_confirmation');
  assert.equal(WEBSITE_INQUIRY_STATUS_LABELS[res.normalized.status], 'A aguardar confirmação');
  assert.equal(res.normalized.inquiryType, 'booking_slot');
  assert.equal(res.normalized.vehicleId, 'veh_test_001');

  const invalidDates = validatePublicAvailabilityRequest({
    customerName: 'Mariana Costa',
    customerContact: '+351 912 345 678',
    modality: 'particular',
    startDate: '2026-12-27',
    endDate: '2026-12-20',
    consentGiven: true,
  });
  assert.equal(invalidDates.valid, false, 'End date earlier than start date must be rejected');

  const missingConsent = validatePublicAvailabilityRequest({
    customerName: 'Mariana Costa',
    customerContact: 'mariana@exemplo.pt',
    modality: 'particular',
    consentGiven: false,
  });
  assert.equal(missingConsent.valid, false, 'Missing RGPD consent must be rejected');
});

runTest('7. Server-side RBAC enforcement for Website management and publication authorization', () => {
  const unauth = evaluateWebsiteServerPermission({
    actorUid: undefined,
    action: 'edit_content',
  });
  assert.equal(unauth.allowed, false);
  assert.equal(unauth.statusCode, 401);

  const adminPublish = evaluateWebsiteServerPermission({
    actorUid: 'uid_admin',
    roleId: 'admin',
    action: 'publish_website',
  });
  assert.equal(adminPublish.allowed, true);
  assert.equal(adminPublish.statusCode, 200);

  const managerPublish = evaluateWebsiteServerPermission({
    actorUid: 'uid_mgr',
    roleId: 'manager',
    action: 'publish_website',
  });
  assert.equal(managerPublish.allowed, true);

  const commercialEdit = evaluateWebsiteServerPermission({
    actorUid: 'uid_com',
    roleId: 'commercial',
    action: 'edit_listings',
  });
  assert.equal(commercialEdit.allowed, true);

  const commercialPublish = evaluateWebsiteServerPermission({
    actorUid: 'uid_com',
    roleId: 'commercial',
    action: 'publish_website',
  });
  assert.equal(commercialPublish.allowed, false, 'Commercial role cannot authorize external publication');
  assert.equal(commercialPublish.statusCode, 403);

  const consultaEdit = evaluateWebsiteServerPermission({
    actorUid: 'uid_cons',
    roleId: 'consulta',
    action: 'edit_content',
  });
  assert.equal(consultaEdit.allowed, false);
  assert.equal(consultaEdit.statusCode, 403);

  const inactiveAdmin = evaluateWebsiteServerPermission({
    actorUid: 'uid_dead',
    roleId: 'admin',
    active: false,
    action: 'edit_content',
  });
  assert.equal(inactiveAdmin.allowed, false);
  assert.equal(inactiveAdmin.statusCode, 403);
});

console.log('\nALL 7/7 WEBSITE COMERCIAL SAF RENT A CAR BRAGA TESTS PASSED!\n');
