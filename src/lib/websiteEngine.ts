import type {
  Contract,
  Vehicle,
  WebsiteConfig,
  WebsiteInquiry,
  WebsiteModality,
  WebsiteServiceItem,
  WebsiteVehicleListing,
} from '../types/erp.ts';

export const OFFICIAL_SAF_CONTACTS = {
  whatsappUrl: 'https://wa.link/6tzp9y',
  instagramUrl: 'https://www.instagram.com/safrentcarpt?knvt=dTV6dnY5cG9teGll&utm_source=qr',
  tiktokUrl: 'https://www.tiktok.com/@safrentcarpt?_r=1&_t=ZG-9CAS3O3iLHV',
  contactEmail: 'safrentcarpt@gmail.com',
  contactPhone: '+351 910 000 000',
  contactAddress: 'Braga, Portugal',
  openingHours: 'Segunda a Sábado · 09:00 – 19:00',
} as const;

export const WEBSITE_MODALITY_LABELS: Record<WebsiteModality, string> = {
  particular: 'Aluguer Particular',
  tvde: 'TVDE',
  slot: 'SLOT',
  uber_eats: 'Uber Eats',
  sale: 'Viaturas para Venda',
};

export const WEBSITE_INQUIRY_STATUS_LABELS: Record<WebsiteInquiry['status'], string> = {
  awaiting_confirmation: 'A aguardar confirmação',
  new: 'A aguardar confirmação',
  contacted: 'Em contacto',
  converted: 'Convertido em reserva',
  archived: 'Arquivado',
};

export const DEFAULT_WEBSITE_SERVICES: WebsiteServiceItem[] = [
  {
    id: 'particular',
    modality: 'particular',
    title: 'Aluguer Particular',
    subtitle: 'Mobilidade diária, fins de semana e deslocações empresariais em Braga',
    description:
      'Viaturas recentes, higienizadas e prontas a circular, com entrega rápida em Braga, seguro incluído e assistência em viagem.',
    highlights: [
      'Tarifas diárias, semanais e mensais transparentes',
      'Entrega e devolução rápidas em Braga',
      'Assistência em viagem e viaturas revistas na oficina SAF',
    ],
    ctaLabel: 'Ver viaturas particulares',
  },
  {
    id: 'tvde',
    modality: 'tvde',
    title: 'TVDE (Uber & Bolt)',
    subtitle: 'Soluções chave-na-mão para motoristas e operadores TVDE',
    description:
      'Viaturas licenciadas e preparadas para Uber e Bolt, com manutenção preventiva planeada, seguro TVDE e acompanhamento semanal transparente.',
    highlights: [
      'Viaturas económicas híbridas, elétricas e a gasóleo',
      'Seguro TVDE e manutenção preventiva incluídos',
      'Acompanhamento direto pela equipa SAF em Braga',
    ],
    ctaLabel: 'Ver frota TVDE',
  },
  {
    id: 'slot',
    modality: 'slot',
    title: 'SLOT',
    subtitle: 'Aluguer operacional e gestão dedicada para parceiros',
    description:
      'Regime SLOT flexível para motoristas profissionais e operadores que procuram previsibilidade de custos e suporte contínuo.',
    highlights: [
      'Condições claras e contrato formalizado no ERP SAF',
      'Acompanhamento operacional e documental contínuo',
      'Possibilidade de viatura de substituição conforme contrato',
    ],
    ctaLabel: 'Ver opções SLOT',
  },
  {
    id: 'uber_eats',
    modality: 'uber_eats',
    title: 'Uber Eats',
    subtitle: 'Viaturas práticas e económicas para entregas urbanas',
    description:
      'Opções ágeis e de baixo consumo pensadas para estafetas e parceiros de entregas em Braga e região do Minho.',
    highlights: [
      'Baixo consumo urbano e manutenção simples',
      'Planos semanais ajustados à atividade de entregas',
      'Suporte rápido em caso de revisão ou imprevisto',
    ],
    ctaLabel: 'Ver viaturas Uber Eats',
  },
  {
    id: 'sale',
    modality: 'sale',
    title: 'Viaturas para Venda',
    subtitle: 'Stand SAF com viaturas selecionadas e histórico acompanhado',
    description:
      'Viaturas cuidadosamente selecionadas e verificadas pela nossa equipa técnica, com garantia legal e total transparência comercial.',
    highlights: [
      'Revisão técnica completa antes da entrega',
      'Garantia legal e documentação tratada pela equipa SAF',
      'Atendimento personalizado em Braga ou por WhatsApp',
    ],
    ctaLabel: 'Ver viaturas para venda',
  },
];

export const FUEL_PUBLIC_LABELS: Record<Vehicle['fuelType'], string> = {
  petrol: 'Gasolina',
  diesel: 'Gasóleo',
  lpg: 'GPL',
  hybrid: 'Híbrido',
  plugin_hybrid: 'Híbrido Plug-in',
  electric: 'Elétrico',
  other: 'Outro',
};

export const TRANSMISSION_PUBLIC_LABELS: Record<NonNullable<Vehicle['transmission']>, string> = {
  manual: 'Manual',
  automatic: 'Automática',
  semi_automatic: 'Semiautomática',
};

/**
 * Strictly sanitized public projection of a vehicle listing.
 * NEVER includes: full plate, VIN, documents, GPS, customer data, or purchase price.
 */
export interface PublicWebsiteVehicle {
  id: string;
  title: string;
  brand: string;
  model: string;
  version?: string;
  year: number;
  fuelLabel: string;
  transmissionLabel: string;
  doors?: number;
  seats?: number;
  color?: string;
  categories: WebsiteModality[];
  description: string;
  priceAmount: number | null;
  priceUnit: 'dia' | 'semana' | 'mês' | 'venda' | null;
  priceDisplay: string;
  dailyPrice: number | null;
  weeklyPrice: number | null;
  monthlyPrice: number | null;
  salePrice: number | null;
  mileageKm: number | null;
  showMileage: boolean;
  photos: string[];
  displayOrder: number;
  featured: boolean;
  availabilityLabel: 'Disponível' | 'Sob consulta';
}

export interface PublicWebsiteConfig {
  isExternallyPublished: boolean;
  siteTitle: string;
  brandName: string;
  logoUrl?: string;
  heroImageUrl?: string;
  heroHeadline: string;
  heroSubheadline: string;
  aboutTitle: string;
  aboutBody: string;
  whatsappUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  openingHours: string;
  seoTitle: string;
  seoDescription: string;
  privacyPolicyText: string;
  consentBannerText: string;
  services: WebsiteServiceItem[];
  announcements: WebsiteConfig['announcements'];
}

/**
 * Forbidden private keys that must NEVER appear anywhere in public API payloads.
 */
export const FORBIDDEN_PUBLIC_VEHICLE_KEYS = [
  'plate',
  'plateHistory',
  'vin',
  'duaReference',
  'duaExpiry',
  'duaAttachmentId',
  'insurancePolicyNumber',
  'insuranceProvider',
  'insuranceExpiry',
  'insuranceAttachmentId',
  'iucAmount',
  'iucExpiry',
  'iucAttachmentId',
  'inspectionExpiry',
  'inspectionAttachmentId',
  'tvdeLicenseNumber',
  'tvdeLicenseExpiry',
  'tvdeAttachmentId',
  'gpsLocation',
  'purchasePrice',
  'purchaseCurrency',
  'purchaseVatRate',
  'purchaseVatAmount',
  'purchaseTotalAmount',
  'purchaseInvoiceRef',
  'purchaseAttachmentId',
  'purchasePaymentMethod',
  'purchasePaymentStatus',
  'purchasePaidAmount',
  'purchaseInstallmentsCount',
  'linkedPayableTransactionId',
  'purchaseExpenses',
  'supplier',
  'supplierPartyId',
  'financingEntity',
  'financingContractRef',
  'financingBalance',
  'monthlyInstallment',
  'depreciationAnnualPct',
  'clientId',
  'clientName',
  'ownerId',
  'mileageHistory',
  'externalRefs',
  'notes',
] as const;

export function isValidWebsiteUrl(url: string | undefined): boolean {
  if (!url || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isValidWebsiteEmail(email: string | undefined): boolean {
  if (!email || !email.trim()) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function sanitizeSafePhotoUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return true;
  return isValidWebsiteUrl(trimmed);
}

export function formatPublicPriceDisplay(listing: WebsiteVehicleListing): {
  priceAmount: number | null;
  priceUnit: 'dia' | 'semana' | 'mês' | 'venda' | null;
  priceDisplay: string;
} {
  // Explicit publicPrice overrides if provided (> 0)
  if (typeof listing.publicPrice === 'number' && listing.publicPrice > 0) {
    const unit =
      listing.publicPriceUnit ||
      (listing.categories.includes('sale') && listing.categories.length === 1
        ? 'venda'
        : listing.categories.includes('tvde') ||
            listing.categories.includes('slot') ||
            listing.categories.includes('uber_eats')
          ? 'semana'
          : 'dia');
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: unit === 'venda' ? 0 : 2,
    }).format(listing.publicPrice);
    if (unit === 'venda') {
      return { priceAmount: listing.publicPrice, priceUnit: 'venda', priceDisplay: formatted };
    }
    return {
      priceAmount: listing.publicPrice,
      priceUnit: unit,
      priceDisplay: `Desde ${formatted}/${unit}`,
    };
  }

  const daily = typeof listing.dailyPrice === 'number' && listing.dailyPrice > 0 ? listing.dailyPrice : null;
  const weekly = typeof listing.weeklyPrice === 'number' && listing.weeklyPrice > 0 ? listing.weeklyPrice : null;
  const monthly = typeof listing.monthlyPrice === 'number' && listing.monthlyPrice > 0 ? listing.monthlyPrice : null;
  const sale = typeof listing.salePrice === 'number' && listing.salePrice > 0 ? listing.salePrice : null;

  if (listing.categories.includes('sale') && sale) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(sale);
    return { priceAmount: sale, priceUnit: 'venda', priceDisplay: formatted };
  }
  if (daily && listing.categories.includes('particular')) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
    }).format(daily);
    return { priceAmount: daily, priceUnit: 'dia', priceDisplay: `Desde ${formatted}/dia` };
  }
  if (weekly) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
    }).format(weekly);
    return { priceAmount: weekly, priceUnit: 'semana', priceDisplay: `Desde ${formatted}/semana` };
  }
  if (monthly) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
    }).format(monthly);
    return { priceAmount: monthly, priceUnit: 'mês', priceDisplay: `Desde ${formatted}/mês` };
  }
  if (daily) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
    }).format(daily);
    return { priceAmount: daily, priceUnit: 'dia', priceDisplay: `Desde ${formatted}/dia` };
  }
  if (sale) {
    const formatted = new Intl.NumberFormat('pt-PT', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(sale);
    return { priceAmount: sale, priceUnit: 'venda', priceDisplay: formatted };
  }

  return { priceAmount: null, priceUnit: null, priceDisplay: 'Sob consulta' };
}

export function buildVehicleWhatsAppSuggestedMessage(params: {
  brand: string;
  model: string;
  year?: number;
  modality?: WebsiteModality;
}): string {
  const modalityText = params.modality ? ` (${WEBSITE_MODALITY_LABELS[params.modality]})` : '';
  const yearText = params.year ? ` (${params.year})` : '';
  return `Olá SAF Rent a Car Braga! Gostaria de saber a disponibilidade e condições para a viatura ${params.brand} ${params.model}${yearText}${modalityText}.`;
}

export function buildGeneralWhatsAppSuggestedMessage(): string {
  return 'Olá SAF Rent a Car Braga! Gostaria de pedir um orçamento para aluguer ou compra de viatura.';
}

export function mapModalityToInquiryType(modality: WebsiteModality): WebsiteInquiry['inquiryType'] {
  switch (modality) {
    case 'tvde':
      return 'booking_tvde';
    case 'slot':
      return 'booking_slot';
    case 'uber_eats':
      return 'booking_uber_eats';
    case 'sale':
      return 'vehicle_purchase';
    case 'particular':
    default:
      return 'booking_particular';
  }
}

export function mapInquiryTypeToModality(inquiryType: WebsiteInquiry['inquiryType']): WebsiteModality {
  switch (inquiryType) {
    case 'booking_tvde':
      return 'tvde';
    case 'booking_slot':
      return 'slot';
    case 'booking_uber_eats':
      return 'uber_eats';
    case 'vehicle_purchase':
      return 'sale';
    case 'booking_particular':
    default:
      return 'particular';
  }
}

/**
 * Projects a single ERP Vehicle + WebsiteVehicleListing into a strictly sanitized public object.
 * Returns null if the vehicle is not published (`published !== true`) or is soft-deleted.
 */
export function projectPublicVehicle(
  vehicle: Vehicle,
  listing: WebsiteVehicleListing | undefined,
  contracts: Pick<Contract, 'vehicleId' | 'status'>[] = []
): PublicWebsiteVehicle | null {
  if (!listing || !listing.published) return null;
  if (vehicle.deletedAt) return null;

  // Only selected photos are published (never private attachments or unselected media)
  const selectedPhotos = (listing.publishedPhotoUrls || []).filter((url) => sanitizeSafePhotoUrl(url));

  const priceInfo = formatPublicPriceDisplay(listing);
  const showMileage = Boolean(listing.showMileage);
  const mileageKm =
    showMileage && typeof vehicle.currentKm === 'number' && Number.isFinite(vehicle.currentKm)
      ? Math.max(0, Math.round(vehicle.currentKm))
      : null;

  const hasActiveContract = contracts.some(
    (c) => c.vehicleId === vehicle.id && (c.status === 'active' || c.status === 'reserved')
  );
  const isAvailableNow =
    (vehicle.status === 'available' || vehicle.status === 'for_sale') && !hasActiveContract;

  const categories: WebsiteModality[] =
    Array.isArray(listing.categories) && listing.categories.length > 0
      ? listing.categories
      : vehicle.status === 'for_sale'
        ? ['sale']
        : ['particular'];

  const title = (listing.customTitle || `${vehicle.brand} ${vehicle.model}`).trim();
  const transmissionLabel = vehicle.transmission
    ? TRANSMISSION_PUBLIC_LABELS[vehicle.transmission] || 'Manual'
    : 'Manual';
  const description = (
    listing.customDescription ||
    `${vehicle.brand} ${vehicle.model} de ${vehicle.year}, motorização ${FUEL_PUBLIC_LABELS[vehicle.fuelType] || vehicle.fuelType} e caixa ${transmissionLabel}. Preparada e acompanhada pela equipa SAF Rent a Car em Braga.`
  ).trim();

  return {
    id: vehicle.id,
    title,
    brand: vehicle.brand,
    model: vehicle.model,
    version: vehicle.version || undefined,
    year: vehicle.year,
    fuelLabel: FUEL_PUBLIC_LABELS[vehicle.fuelType] || 'Outro',
    transmissionLabel,
    doors: typeof vehicle.doors === 'number' && vehicle.doors > 0 ? vehicle.doors : undefined,
    seats: typeof vehicle.seats === 'number' && vehicle.seats > 0 ? vehicle.seats : undefined,
    color: vehicle.color || undefined,
    categories,
    description,
    priceAmount: priceInfo.priceAmount,
    priceUnit: priceInfo.priceUnit,
    priceDisplay: priceInfo.priceDisplay,
    dailyPrice: typeof listing.dailyPrice === 'number' && listing.dailyPrice > 0 ? listing.dailyPrice : null,
    weeklyPrice: typeof listing.weeklyPrice === 'number' && listing.weeklyPrice > 0 ? listing.weeklyPrice : null,
    monthlyPrice: typeof listing.monthlyPrice === 'number' && listing.monthlyPrice > 0 ? listing.monthlyPrice : null,
    salePrice: typeof listing.salePrice === 'number' && listing.salePrice > 0 ? listing.salePrice : null,
    mileageKm,
    showMileage,
    photos: selectedPhotos,
    displayOrder: typeof listing.displayOrder === 'number' ? listing.displayOrder : 999,
    featured: Boolean(listing.featured),
    availabilityLabel:
      listing.showAvailability === false
        ? 'Sob consulta'
        : isAvailableNow
          ? 'Disponível'
          : 'Sob consulta',
  };
}

/**
 * Builds the ordered, strictly sanitized public vehicle catalog.
 */
export function buildPublicWebsiteCatalog(
  vehicles: Vehicle[],
  listings: WebsiteVehicleListing[],
  contracts: Pick<Contract, 'vehicleId' | 'status'>[] = [],
  modalityFilter?: WebsiteModality | 'all'
): PublicWebsiteVehicle[] {
  const byId = new Map<string, WebsiteVehicleListing>();
  for (const l of listings || []) {
    byId.set(l.vehicleId, l);
  }

  const out: PublicWebsiteVehicle[] = [];
  for (const v of vehicles || []) {
    const projected = projectPublicVehicle(v, byId.get(v.id), contracts);
    if (!projected) continue;
    if (modalityFilter && modalityFilter !== 'all' && !projected.categories.includes(modalityFilter)) {
      continue;
    }
    out.push(projected);
  }

  return out.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return a.title.localeCompare(b.title, 'pt-PT');
  });
}

/**
 * Sanitizes WebsiteConfig for public exposure (strips internal ERP owner/audit fields).
 */
export function projectPublicWebsiteConfig(
  config: WebsiteConfig,
  brandName = 'SAF Rent a Car | Braga'
): PublicWebsiteConfig {
  const whatsappUrl = isValidWebsiteUrl(config.whatsappUrl)
    ? config.whatsappUrl!.trim()
    : OFFICIAL_SAF_CONTACTS.whatsappUrl;
  const instagramUrl = isValidWebsiteUrl(config.instagramUrl)
    ? config.instagramUrl!.trim()
    : OFFICIAL_SAF_CONTACTS.instagramUrl;
  const tiktokUrl = isValidWebsiteUrl(config.tiktokUrl)
    ? config.tiktokUrl!.trim()
    : OFFICIAL_SAF_CONTACTS.tiktokUrl;
  const contactEmail = isValidWebsiteEmail(config.contactEmail)
    ? config.contactEmail.trim()
    : OFFICIAL_SAF_CONTACTS.contactEmail;

  return {
    isExternallyPublished: Boolean(config.isExternallyPublished),
    siteTitle: config.siteTitle || 'SAF Rent a Car | Braga',
    brandName,
    logoUrl: config.logoUrl && sanitizeSafePhotoUrl(config.logoUrl) ? config.logoUrl : undefined,
    heroImageUrl:
      config.heroImageUrl && sanitizeSafePhotoUrl(config.heroImageUrl) ? config.heroImageUrl : undefined,
    heroHeadline: config.heroHeadline || 'Aluguer e venda de viaturas em Braga',
    heroSubheadline:
      config.heroSubheadline ||
      'Aluguer particular, frota TVDE, soluções SLOT, Uber Eats e viaturas selecionadas para venda em Braga, com atendimento direto da equipa SAF.',
    aboutTitle: config.aboutTitle || 'Sobre a SAF Rent a Car',
    aboutBody:
      config.aboutBody ||
      'A SAF Rent a Car opera em Braga com foco na transparência, frota acompanhada em oficina própria e atendimento próximo para clientes particulares, motoristas TVDE, parceiros SLOT, estafetas Uber Eats e compradores de viaturas selecionadas.',
    whatsappUrl,
    instagramUrl,
    tiktokUrl,
    contactEmail,
    contactPhone: config.contactPhone || OFFICIAL_SAF_CONTACTS.contactPhone,
    contactAddress: config.contactAddress || OFFICIAL_SAF_CONTACTS.contactAddress,
    openingHours: config.openingHours || OFFICIAL_SAF_CONTACTS.openingHours,
    seoTitle: config.seoTitle || 'SAF Rent a Car | Braga — Aluguer e venda de viaturas em Braga',
    seoDescription:
      config.seoDescription ||
      'Aluguer particular, TVDE, SLOT, Uber Eats e viaturas para venda em Braga. Peça disponibilidade ou fale connosco pelo WhatsApp.',
    privacyPolicyText:
      config.privacyPolicyText ||
      'A SAF Rent a Car (Sidnei Faria Unipessoal Lda.) trata os seus dados pessoais em conformidade com o RGPD (UE 2016/679) exclusivamente para resposta ao seu pedido de disponibilidade ou orçamento.',
    consentBannerText:
      config.consentBannerText ||
      'Os seus dados serão utilizados apenas para responder ao seu pedido de disponibilidade ou orçamento.',
    services:
      Array.isArray(config.services) && config.services.length > 0
        ? config.services
        : DEFAULT_WEBSITE_SERVICES,
    announcements: (config.announcements || []).filter((a) => a.active),
  };
}

/**
 * Validates an incoming public availability/quote request before saving to ERP.
 */
export function validatePublicAvailabilityRequest(input: {
  customerName?: string;
  customerContact?: string;
  customerEmail?: string;
  customerPhone?: string;
  modality?: WebsiteModality;
  startDate?: string;
  endDate?: string;
  vehicleId?: string;
  vehicleLabel?: string;
  message?: string;
  consentGiven?: boolean;
}): {
  valid: boolean;
  error?: string;
  normalized?: {
    customerName: string;
    customerContact: string;
    customerEmail: string;
    customerPhone: string;
    modality: WebsiteModality;
    inquiryType: WebsiteInquiry['inquiryType'];
    startDate?: string;
    endDate?: string;
    vehicleId?: string;
    vehicleLabel?: string;
    message?: string;
    status: 'awaiting_confirmation';
  };
} {
  const name = String(input.customerName || '').trim();
  if (name.length < 2 || name.length > 160) {
    return { valid: false, error: 'Indique o seu nome completo (mínimo 2 caracteres).' };
  }

  const rawContact = String(input.customerContact || '').trim();
  const rawEmail = String(input.customerEmail || '').trim();
  const rawPhone = String(input.customerPhone || '').trim();
  const effectiveContact = rawContact || rawPhone || rawEmail;

  if (effectiveContact.length < 5 || effectiveContact.length > 180) {
    return { valid: false, error: 'Indique um contacto válido (telemóvel ou e-mail).' };
  }

  const isEmailContact = isValidWebsiteEmail(effectiveContact);
  const customerEmail = isValidWebsiteEmail(rawEmail)
    ? rawEmail
    : isEmailContact
      ? effectiveContact
      : OFFICIAL_SAF_CONTACTS.contactEmail;
  const customerPhone =
    rawPhone.length >= 5
      ? rawPhone.slice(0, 40)
      : !isEmailContact
        ? effectiveContact.slice(0, 40)
        : 'Contacto por e-mail';

  const validModalities: WebsiteModality[] = ['particular', 'tvde', 'slot', 'uber_eats', 'sale'];
  const modality: WebsiteModality =
    input.modality && validModalities.includes(input.modality) ? input.modality : 'particular';

  const startDate = input.startDate ? String(input.startDate).trim().slice(0, 24) : undefined;
  const endDate = input.endDate ? String(input.endDate).trim().slice(0, 24) : undefined;

  if (startDate && endDate && endDate < startDate) {
    return { valid: false, error: 'A data de devolução deve ser igual ou posterior à data de início.' };
  }

  if (input.consentGiven === false) {
    return { valid: false, error: 'É necessário aceitar o tratamento de dados para enviar o pedido.' };
  }

  return {
    valid: true,
    normalized: {
      customerName: name,
      customerContact: effectiveContact,
      customerEmail,
      customerPhone,
      modality,
      inquiryType: mapModalityToInquiryType(modality),
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      vehicleId: input.vehicleId ? String(input.vehicleId).trim().slice(0, 128) : undefined,
      vehicleLabel: input.vehicleLabel ? String(input.vehicleLabel).trim().slice(0, 160) : undefined,
      message: input.message ? String(input.message).trim().slice(0, 1500) : undefined,
      status: 'awaiting_confirmation',
    },
  };
}
