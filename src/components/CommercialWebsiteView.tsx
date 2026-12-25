import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Fuel,
  Gauge,
  Instagram,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Phone,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import safBrandEmblemImg from '../assets/images/saf_brand_emblem_1797111068827.jpg';
import safShowroomHeroImg from '../assets/images/saf_showroom_hero_1797111067021.jpg';
import safFleetFallbackImg from '../assets/images/saf_tvde_fleet_1797166334203.jpg';
import safWebsiteHeroImg from '../assets/images/saf_website_hero_1797166332289.jpg';
import {
  DEFAULT_WEBSITE_SERVICES,
  OFFICIAL_SAF_CONTACTS,
  WEBSITE_MODALITY_LABELS,
  buildGeneralWhatsAppSuggestedMessage,
  buildVehicleWhatsAppSuggestedMessage,
  type PublicWebsiteConfig,
  type PublicWebsiteVehicle,
} from '../lib/websiteEngine';
import type { WebsiteModality } from '../types/erp';

export type WebsitePageId =
  | 'inicio'
  | 'particular'
  | 'tvde'
  | 'slot'
  | 'uber_eats'
  | 'venda'
  | 'sobre'
  | 'contactos';

export interface WebsiteAvailabilitySubmission {
  customerName: string;
  customerContact: string;
  modality: WebsiteModality;
  startDate?: string;
  endDate?: string;
  vehicleId?: string;
  vehicleLabel?: string;
  message?: string;
  consentGiven: boolean;
}

interface CommercialWebsiteViewProps {
  config: PublicWebsiteConfig;
  vehicles: PublicWebsiteVehicle[];
  isPreviewBannerVisible?: boolean;
  onSubmitAvailabilityRequest: (
    payload: WebsiteAvailabilitySubmission
  ) => Promise<{ ok: boolean; error?: string; statusLabel?: string }>;
  onNavigateToPortal?: () => void;
  onExitPreview?: () => void;
}

const NAV_PAGES: { id: WebsitePageId; label: string }[] = [
  { id: 'inicio', label: 'Início' },
  { id: 'particular', label: 'Aluguer Particular' },
  { id: 'tvde', label: 'TVDE' },
  { id: 'slot', label: 'SLOT' },
  { id: 'uber_eats', label: 'Uber Eats' },
  { id: 'venda', label: 'Seminovos' },
  { id: 'sobre', label: 'Sobre a SAF' },
  { id: 'contactos', label: 'Contactos' },
];

const PAGE_TO_MODALITY: Partial<Record<WebsitePageId, WebsiteModality>> = {
  particular: 'particular',
  tvde: 'tvde',
  slot: 'slot',
  uber_eats: 'uber_eats',
  venda: 'sale',
};

const MODALITY_TO_PAGE: Record<WebsiteModality, WebsitePageId> = {
  particular: 'particular',
  tvde: 'tvde',
  slot: 'slot',
  uber_eats: 'uber_eats',
  sale: 'venda',
};

const TikTokIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
  </svg>
);

export const CommercialWebsiteView: React.FC<CommercialWebsiteViewProps> = ({
  config,
  vehicles,
  isPreviewBannerVisible = false,
  onSubmitAvailabilityRequest,
  onNavigateToPortal,
  onExitPreview,
}) => {
  const [activePage, setActivePage] = useState<WebsitePageId>('inicio');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  // WhatsApp helper modal (with suggested brand/model message to copy)
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waSuggestedText, setWaSuggestedText] = useState('');
  const [waCopied, setWaCopied] = useState(false);

  // Availability / Quote form state (used both on vehicle detail and Contactos)
  const [reqName, setReqName] = useState('');
  const [reqContact, setReqContact] = useState('');
  const [reqModality, setReqModality] = useState<WebsiteModality>('particular');
  const [reqStartDate, setReqStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reqEndDate, setReqEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 4);
    return d.toISOString().slice(0, 10);
  });
  const [reqMessage, setReqMessage] = useState('');
  const [reqConsent, setReqConsent] = useState(true);
  const [reqBusy, setReqBusy] = useState(false);
  const [reqFeedback, setReqFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const whatsappUrl = config.whatsappUrl || OFFICIAL_SAF_CONTACTS.whatsappUrl;
  const instagramUrl = config.instagramUrl || OFFICIAL_SAF_CONTACTS.instagramUrl;
  const tiktokUrl = config.tiktokUrl || OFFICIAL_SAF_CONTACTS.tiktokUrl;
  const contactEmail = config.contactEmail || OFFICIAL_SAF_CONTACTS.contactEmail;
  const mailtoHref = `mailto:${contactEmail}`;

  const services = useMemo(
    () => (config.services && config.services.length > 0 ? config.services : DEFAULT_WEBSITE_SERVICES),
    [config.services]
  );

  const selectedVehicle = useMemo(
    () => (selectedVehicleId ? vehicles.find((v) => v.id === selectedVehicleId) || null : null),
    [selectedVehicleId, vehicles]
  );

  const featuredVehicles = useMemo(() => {
    const featured = vehicles.filter((v) => v.featured);
    return (featured.length > 0 ? featured : vehicles).slice(0, 6);
  }, [vehicles]);

  const activeModality = PAGE_TO_MODALITY[activePage];
  const modalityVehicles = useMemo(() => {
    if (!activeModality) return vehicles;
    return vehicles.filter((v) => v.categories.includes(activeModality));
  }, [vehicles, activeModality]);

  const activeService = useMemo(
    () => (activeModality ? services.find((s) => s.modality === activeModality) || null : null),
    [services, activeModality]
  );

  const goToPage = (page: WebsitePageId) => {
    setActivePage(page);
    setSelectedVehicleId(null);
    setMobileNavOpen(false);
    setReqFeedback(null);
    const mod = PAGE_TO_MODALITY[page];
    if (mod) setReqModality(mod);
  };

  const openVehicleDetail = (vehicle: PublicWebsiteVehicle) => {
    setSelectedVehicleId(vehicle.id);
    setActivePhotoIdx(0);
    setReqModality(vehicle.categories[0] || 'particular');
    setReqFeedback(null);
    setMobileNavOpen(false);
  };

  const openWhatsAppAssistant = (vehicle?: PublicWebsiteVehicle) => {
    const message = vehicle
      ? buildVehicleWhatsAppSuggestedMessage({
          brand: vehicle.brand,
          model: vehicle.model,
          year: vehicle.year,
          modality: vehicle.categories[0],
        })
      : buildGeneralWhatsAppSuggestedMessage();
    setWaSuggestedText(message);
    setWaCopied(false);
    setWaModalOpen(true);
  };

  const handleCopySuggestedMessage = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(waSuggestedText);
      }
      setWaCopied(true);
      setTimeout(() => setWaCopied(false), 2500);
    } catch {
      setWaCopied(true);
    }
  };

  const handleAvailabilitySubmit = async (e: React.FormEvent, vehicle?: PublicWebsiteVehicle) => {
    e.preventDefault();
    setReqFeedback(null);
    setReqBusy(true);
    try {
      const result = await onSubmitAvailabilityRequest({
        customerName: reqName.trim(),
        customerContact: reqContact.trim(),
        modality: reqModality,
        startDate: reqModality !== 'sale' ? reqStartDate : undefined,
        endDate: reqModality !== 'sale' ? reqEndDate : undefined,
        vehicleId: vehicle?.id,
        vehicleLabel: vehicle ? `${vehicle.brand} ${vehicle.model}` : undefined,
        message: reqMessage.trim() || undefined,
        consentGiven: reqConsent,
      });
      if (!result.ok) {
        setReqFeedback({
          ok: false,
          text: result.error || 'Não foi possível registar o pedido. Verifique os dados.',
        });
      } else {
        setReqName('');
        setReqContact('');
        setReqMessage('');
        setReqFeedback({
          ok: true,
          text: `Pedido enviado com sucesso · Estado: ${result.statusLabel || 'A aguardar confirmação'}. A equipa SAF Rent a Car Braga confirmará a disponibilidade em breve.`,
        });
      }
    } finally {
      setReqBusy(false);
    }
  };

  const renderVehicleCard = (vehicle: PublicWebsiteVehicle) => {
    const coverPhoto = vehicle.photos[0] || safFleetFallbackImg;
    return (
      <article
        key={vehicle.id}
        className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#C6A15B]/70"
      >
        <button
          type="button"
          onClick={() => openVehicleDetail(vehicle)}
          className="relative aspect-[4/3] w-full overflow-hidden bg-[#0A0A0B] text-left cursor-pointer"
        >
          <img
            src={coverPhoto}
            alt={`${vehicle.brand} ${vehicle.model}`}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent" />
          <span className="absolute bottom-3 left-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E5C687]">
            {vehicle.categories.map((c) => WEBSITE_MODALITY_LABELS[c]).join(' · ')}
          </span>
        </button>

        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                {vehicle.brand} · {vehicle.year}
              </p>
              <h3 className="mt-0.5 text-base font-semibold tracking-tight text-[#0A0A0B]">
                {vehicle.title}
              </h3>
            </div>
            <span className="shrink-0 text-[11px] font-medium text-zinc-500">
              {vehicle.availabilityLabel}
            </span>
          </div>

          <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 border-y border-zinc-100 py-3 text-xs text-zinc-600">
            <div className="inline-flex items-center gap-1.5">
              <Fuel className="h-3.5 w-3.5 text-[#9A7732]" />
              <span>{vehicle.fuelLabel}</span>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <Settings2 className="h-3.5 w-3.5 text-[#9A7732]" />
              <span>{vehicle.transmissionLabel}</span>
            </div>
            {vehicle.showMileage && vehicle.mileageKm !== null && (
              <div className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Gauge className="h-3.5 w-3.5 text-[#9A7732]" />
                <span>{vehicle.mileageKm.toLocaleString('pt-PT')} km</span>
              </div>
            )}
          </dl>

          <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-zinc-600">
            {vehicle.description}
          </p>

          <div className="mt-auto flex items-center justify-between gap-3 pt-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Valor indicativo
              </p>
              <p className="font-mono text-base font-bold text-[#0A0A0B] tabular-nums">
                {vehicle.priceDisplay}
              </p>
            </div>
            <button
              type="button"
              onClick={() => openVehicleDetail(vehicle)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0A0A0B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C6A15B] hover:text-[#0A0A0B] cursor-pointer"
            >
              Ver detalhes
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="relative min-h-[760px] bg-white text-[#0A0A0B] selection:bg-[#C6A15B]/30">
      {/* Optional Private Preview Strip */}
      {isPreviewBannerVisible && (
        <div className="border-b border-[#C6A15B]/30 bg-[#141417] px-4 py-2 text-xs text-zinc-200">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#C6A15B] shrink-0" />
              <span>
                <strong>Pré-visualização privada</strong> · {config.isExternallyPublished ? 'Publicação ativa' : 'Oculto ao público até autorização para publicação no ERP'}.
              </span>
            </div>
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="rounded border border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-[#C6A15B] hover:text-[#C6A15B] cursor-pointer"
              >
                Voltar ao Gestor ERP
              </button>
            )}
          </div>
        </div>
      )}

      {/* ==================== 3-ZONE TOP NAVIGATION BAR ==================== */}
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#0A0A0B] text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          {/* Zone 1: Brand Lockup (single clean wordmark) */}
          <button
            type="button"
            onClick={() => goToPage('inicio')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
          >
            <img
              src={config.logoUrl || safBrandEmblemImg}
              alt="SAF Rent a Car | Braga"
              className="h-9 w-9 rounded-lg border border-[#C6A15B]/40 object-cover bg-zinc-900"
            />
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">
              SAF Rent a Car
            </span>
          </button>

          {/* Zone 2: Desktop Navigation (all 8 pages, compact single-line) */}
          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-1 lg:flex"
          >
            {NAV_PAGES.map((item) => {
              const active = !selectedVehicle && activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => goToPage(item.id)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#C6A15B] text-[#0A0A0B] font-semibold'
                      : 'text-zinc-300 hover:text-[#C6A15B]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Action CTA + Mobile Drawer Trigger */}
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-[#0A0A0B] transition-colors hover:bg-[#d4b26e]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label="Abrir menu de navegação"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 text-zinc-200 hover:border-[#C6A15B] lg:hidden cursor-pointer"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Navigation Drawer */}
        {mobileNavOpen && (
          <div className="border-t border-zinc-800 bg-[#0A0A0B] px-4 py-3 lg:hidden">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {NAV_PAGES.map((item) => {
                const active = !selectedVehicle && activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goToPage(item.id)}
                    className={`rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C6A15B] text-[#0A0A0B] font-semibold'
                        : 'bg-zinc-900 text-zinc-200 hover:text-[#C6A15B]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* ==================== MAIN CONTENT ==================== */}
      <main>
        {/* ==================== VEHICLE DETAIL PAGE ==================== */}
        {selectedVehicle ? (
          <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-12">
            <button
              type="button"
              onClick={() => setSelectedVehicleId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-[#0A0A0B] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar ao catálogo
            </button>

            <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* Left: Photo Gallery (ONLY selected photos) */}
              <div className="space-y-3 lg:col-span-7">
                <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-zinc-200 bg-[#0A0A0B]">
                  <img
                    src={
                      selectedVehicle.photos[activePhotoIdx] ||
                      selectedVehicle.photos[0] ||
                      safFleetFallbackImg
                    }
                    alt={`${selectedVehicle.brand} ${selectedVehicle.model}`}
                    className="h-full w-full object-cover"
                  />
                </div>

                {selectedVehicle.photos.length > 1 && (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                    {selectedVehicle.photos.map((photoUrl, idx) => (
                      <button
                        key={`${photoUrl}-${idx}`}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        className={`aspect-[4/3] overflow-hidden rounded-lg border-2 cursor-pointer ${
                          activePhotoIdx === idx
                            ? 'border-[#C6A15B]'
                            : 'border-zinc-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={photoUrl}
                          alt={`${selectedVehicle.brand} ${selectedVehicle.model} foto ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}

                <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5">
                  <h2 className="text-sm font-semibold text-[#0A0A0B]">Sobre esta viatura</h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-700">
                    {selectedVehicle.description}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-200 pt-4 text-xs sm:grid-cols-4">
                    <div>
                      <span className="block text-zinc-500">Marca</span>
                      <strong className="text-[#0A0A0B]">{selectedVehicle.brand}</strong>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Modelo</span>
                      <strong className="text-[#0A0A0B]">{selectedVehicle.model}</strong>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Ano</span>
                      <strong className="font-mono text-[#0A0A0B] tabular-nums">{selectedVehicle.year}</strong>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Combustível</span>
                      <strong className="text-[#0A0A0B]">{selectedVehicle.fuelLabel}</strong>
                    </div>
                    <div>
                      <span className="block text-zinc-500">Caixa</span>
                      <strong className="text-[#0A0A0B]">{selectedVehicle.transmissionLabel}</strong>
                    </div>
                    {selectedVehicle.showMileage && selectedVehicle.mileageKm !== null && (
                      <div>
                        <span className="block text-zinc-500">Quilometragem</span>
                        <strong className="font-mono text-[#0A0A0B] tabular-nums">
                          {selectedVehicle.mileageKm.toLocaleString('pt-PT')} km
                        </strong>
                      </div>
                    )}
                    {selectedVehicle.doors && (
                      <div>
                        <span className="block text-zinc-500">Portas</span>
                        <strong className="font-mono text-[#0A0A0B]">{selectedVehicle.doors}</strong>
                      </div>
                    )}
                    {selectedVehicle.seats && (
                      <div>
                        <span className="block text-zinc-500">Lugares</span>
                        <strong className="font-mono text-[#0A0A0B]">{selectedVehicle.seats}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Contiguous Availability & WhatsApp Module */}
              <div className="space-y-5 lg:col-span-5">
                <div className="rounded-2xl border border-zinc-200 bg-white p-6">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9A7732]">
                    {selectedVehicle.categories.map((c) => WEBSITE_MODALITY_LABELS[c]).join(' · ')}
                  </p>
                  <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0A0A0B]">
                    {selectedVehicle.title}
                  </h1>
                  <div className="mt-4 flex items-baseline justify-between border-y border-zinc-100 py-4">
                    <div>
                      <span className="block text-[11px] uppercase tracking-wider text-zinc-500">
                        Preço público
                      </span>
                      <span className="font-mono text-2xl font-bold text-[#0A0A0B] tabular-nums">
                        {selectedVehicle.priceDisplay}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-[#9A7732]">
                      {selectedVehicle.availabilityLabel}
                    </span>
                  </div>

                  {/* Primary Action Buttons on Vehicle Page */}
                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <a
                      href="#form-disponibilidade"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0A0A0B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-zinc-800"
                    >
                      <Calendar className="h-3.5 w-3.5 text-[#C6A15B]" />
                      Pedir disponibilidade
                    </a>
                    <button
                      type="button"
                      onClick={() => openWhatsAppAssistant(selectedVehicle)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#C6A15B] px-4 py-2.5 text-xs font-semibold text-[#0A0A0B] hover:bg-[#d4b26e] cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Falar no WhatsApp
                    </button>
                  </div>

                  {/* Availability Request Form */}
                  <form
                    id="form-disponibilidade"
                    onSubmit={(e) => handleAvailabilitySubmit(e, selectedVehicle)}
                    className="mt-6 space-y-3 border-t border-zinc-200 pt-5"
                  >
                    <h2 className="text-sm font-semibold text-[#0A0A0B]">
                      Pedir disponibilidade desta viatura
                    </h2>
                    <p className="text-xs text-zinc-500">
                      O pedido fica registado junto da equipa SAF Rent a Car Braga com estado{' '}
                      <strong>A aguardar confirmação</strong> antes da reserva definitiva.
                    </p>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Nome completo *
                      </label>
                      <input
                        required
                        value={reqName}
                        onChange={(e) => setReqName(e.target.value)}
                        placeholder="Ex.: João Martins"
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Contacto (telemóvel ou e-mail) *
                      </label>
                      <input
                        required
                        value={reqContact}
                        onChange={(e) => setReqContact(e.target.value)}
                        placeholder="Ex.: +351 912 345 678 ou nome@email.pt"
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Modalidade *
                      </label>
                      <select
                        value={reqModality}
                        onChange={(e) => setReqModality(e.target.value as WebsiteModality)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      >
                        {selectedVehicle.categories.map((cat) => (
                          <option key={cat} value={cat}>
                            {WEBSITE_MODALITY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {reqModality !== 'sale' && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-700">
                            Data de início
                          </label>
                          <input
                            type="date"
                            value={reqStartDate}
                            onChange={(e) => setReqStartDate(e.target.value)}
                            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-700">
                            Data de devolução
                          </label>
                          <input
                            type="date"
                            value={reqEndDate}
                            onChange={(e) => setReqEndDate(e.target.value)}
                            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Observações (opcional)
                      </label>
                      <textarea
                        rows={2}
                        value={reqMessage}
                        onChange={(e) => setReqMessage(e.target.value)}
                        placeholder="Indique hora pretendida em Braga ou outras questões..."
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      />
                    </div>

                    <label className="flex items-start gap-2 text-[11px] text-zinc-600 cursor-pointer">
                      <input
                        type="checkbox"
                        required
                        checked={reqConsent}
                        onChange={(e) => setReqConsent(e.target.checked)}
                        className="mt-0.5 accent-[#C6A15B]"
                      />
                      <span>{config.consentBannerText}</span>
                    </label>

                    <button
                      type="submit"
                      disabled={reqBusy}
                      className="w-full rounded-lg bg-[#0A0A0B] py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C6A15B] hover:text-[#0A0A0B] disabled:opacity-50 cursor-pointer"
                    >
                      {reqBusy ? 'A registar pedido...' : 'Enviar pedido de disponibilidade'}
                    </button>

                    {reqFeedback && (
                      <div
                        className={`rounded-lg border px-3 py-2.5 text-xs ${
                          reqFeedback.ok
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-rose-300 bg-rose-50 text-rose-800'
                        }`}
                      >
                        {reqFeedback.text}
                      </div>
                    )}
                  </form>
                </div>
              </div>
            </div>
          </section>
        ) : activePage === 'inicio' ? (
          /* ==================== PAGE 1: INÍCIO ==================== */
          <div>
            {/* Editorial 16:9 Hero */}
            <section className="relative overflow-hidden bg-[#0A0A0B] text-white">
              <div className="absolute inset-0">
                <img
                  src={config.heroImageUrl || safWebsiteHeroImg}
                  alt="SAF Rent a Car Braga"
                  className="h-full w-full object-cover opacity-45"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#0A0A0B] via-[#0A0A0B]/80 to-[#0A0A0B]/35" />
              </div>

              <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:py-28">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C6A15B]">
                    SAF Rent a Car · Braga, Portugal
                  </p>
                  <h1 className="mt-3 text-[clamp(2.1rem,4.2vw,3.6rem)] font-bold leading-[1.08] tracking-tight text-white">
                    {config.heroHeadline || 'Aluguer e venda de viaturas em Braga'}
                  </h1>
                  <p className="mt-4 text-sm leading-relaxed text-zinc-200 sm:text-base">
                    {config.heroSubheadline}
                  </p>
                  <div className="mt-8 flex flex-wrap gap-3">
                    <a
                      href="#saf-viaturas-destaque"
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#C6A15B] px-5 py-3 text-xs font-bold text-[#0A0A0B] transition-colors hover:bg-[#d8b774] sm:text-sm"
                    >
                      <Car className="h-4 w-4" />
                      Ver viaturas
                    </a>
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-white/30 bg-white/10 px-5 py-3 text-xs font-semibold text-white backdrop-blur transition-colors hover:border-[#C6A15B] hover:text-[#C6A15B] sm:text-sm"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Pedir orçamento pelo WhatsApp
                    </a>
                  </div>
                </div>
              </div>
            </section>

            {/* Rental & Sales Modalities Showcase */}
            <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9A7732]">
                  Soluções em Braga
                </p>
                <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-[#0A0A0B] sm:text-3xl">
                  Modalidades de aluguer e stand de viaturas
                </h2>
                <p className="mt-2 text-sm text-zinc-600">
                  Escolha a modalidade ajustada à sua necessidade e consulte as viaturas disponíveis com acompanhamento direto da nossa equipa.
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-6">
                {services.map((service, index) => {
                  const targetPage = MODALITY_TO_PAGE[service.modality];
                  const countInModality = vehicles.filter((v) =>
                    v.categories.includes(service.modality)
                  ).length;
                  const spanClass = index < 2 ? 'md:col-span-3' : 'md:col-span-2';
                  return (
                    <div
                      key={service.id}
                      className={`${spanClass} flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 transition-colors hover:border-[#C6A15B]`}
                    >
                      <div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-[#9A7732]">
                            0{index + 1}.
                          </span>
                          <span className="text-zinc-500">
                            {countInModality}{' '}
                            {countInModality === 1 ? 'viatura publicada' : 'viaturas publicadas'}
                          </span>
                        </div>
                        <h3 className="mt-3 text-lg font-bold tracking-tight text-[#0A0A0B]">
                          {service.title}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                          {service.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => goToPage(targetPage)}
                        className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A0A0B] hover:text-[#9A7732] cursor-pointer"
                      >
                        {service.ctaLabel}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Featured Vehicles Selected by the Team in ERP */}
            <section
              id="saf-viaturas-destaque"
              className="border-t border-zinc-200 bg-zinc-50 py-14"
            >
              <div className="mx-auto max-w-7xl px-4 sm:px-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#9A7732]">
                      Catálogo selecionado
                    </p>
                    <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#0A0A0B] sm:text-3xl">
                      Viaturas em destaque
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => goToPage('particular')}
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0A0A0B] hover:border-[#C6A15B] cursor-pointer"
                    >
                      Aluguer Particular
                    </button>
                    <button
                      type="button"
                      onClick={() => goToPage('tvde')}
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0A0A0B] hover:border-[#C6A15B] cursor-pointer"
                    >
                      TVDE & SLOT
                    </button>
                    <button
                      type="button"
                      onClick={() => goToPage('venda')}
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0A0A0B] hover:border-[#C6A15B] cursor-pointer"
                    >
                      Viaturas para Venda
                    </button>
                  </div>
                </div>

                {featuredVehicles.length === 0 ? (
                  <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
                    <p className="text-sm font-semibold text-[#0A0A0B]">
                      Ainda não existem viaturas marcadas com “Mostrar no site”.
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Ative a opção “Mostrar no site” na ficha da viatura ou no menu Website do ERP para publicar anúncios aqui.
                    </p>
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0A0A0B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C6A15B] hover:text-[#0A0A0B]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Pedir orçamento pelo WhatsApp
                    </a>
                  </div>
                ) : (
                  <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {featuredVehicles.map(renderVehicleCard)}
                  </div>
                )}
              </div>
            </section>

            {/* Braga Trust & Direct Contact Band */}
            <section className="bg-[#0A0A0B] py-14 text-white">
              <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C6A15B]">
                    Atendimento direto em Braga
                  </p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                    Fale diretamente com a equipa SAF Rent a Car
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-zinc-300">
                    Confirmamos disponibilidade real em minutos, preparamos o contrato adaptado à sua modalidade e entregamos a viatura revista em Braga.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 lg:col-span-5 lg:justify-end">
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#C6A15B] px-5 py-3 text-xs font-bold text-[#0A0A0B] hover:bg-[#d8b774]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Pedir orçamento pelo WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => goToPage('contactos')}
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 px-5 py-3 text-xs font-semibold text-white hover:border-[#C6A15B] hover:text-[#C6A15B] cursor-pointer"
                  >
                    Ver contactos
                  </button>
                </div>
              </div>
            </section>
          </div>
        ) : activePage === 'sobre' ? (
          /* ==================== PAGE 7: SOBRE A SAF ==================== */
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-6">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9A7732]">
                  Braga, Portugal
                </p>
                <h1 className="text-3xl font-bold tracking-tight text-[#0A0A0B] sm:text-4xl">
                  {config.aboutTitle || 'Sobre a SAF Rent a Car'}
                </h1>
                <p className="text-sm leading-relaxed text-zinc-700 whitespace-pre-line">
                  {config.aboutBody}
                </p>
                <div className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2">
                  {[
                    'Frota acompanhada com manutenção preventiva rigorosa',
                    'Contratos claros para Aluguer Particular, TVDE, SLOT e Uber Eats',
                    'Viaturas selecionadas para venda com total transparência',
                    'Equipa dedicada em Braga com resposta rápida via WhatsApp',
                  ].map((item) => (
                    <div
                      key={item}
                      className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#9A7732]" />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-3 pt-3">
                  <button
                    type="button"
                    onClick={() => goToPage('particular')}
                    className="rounded-lg bg-[#0A0A0B] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#C6A15B] hover:text-[#0A0A0B] cursor-pointer"
                  >
                    Ver viaturas
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage('contactos')}
                    className="rounded-lg border border-zinc-300 px-5 py-2.5 text-xs font-semibold text-[#0A0A0B] hover:border-[#C6A15B] cursor-pointer"
                  >
                    Contactar equipa SAF
                  </button>
                </div>
              </div>
              <div className="lg:col-span-6">
                <div className="aspect-[16/11] overflow-hidden rounded-2xl border border-zinc-200 bg-[#0A0A0B]">
                  <img
                    src={safShowroomHeroImg}
                    alt="Showroom SAF Rent a Car Braga"
                    className="h-full w-full object-cover"
                  />
                </div>
              </div>
            </div>
          </section>
        ) : activePage === 'contactos' ? (
          /* ==================== PAGE 8: CONTACTOS ==================== */
          <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-16">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9A7732]">
                Contactos oficiais
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0B] sm:text-4xl">
                Contacte a SAF Rent a Car em Braga
              </h1>
              <p className="mt-2 text-sm text-zinc-600">
                Fale connosco diretamente pelo WhatsApp, acompanhe as novidades no Instagram e TikTok ou envie o seu pedido pelo formulário.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* Official Contacts & Social Channels */}
              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-2xl border border-zinc-200 bg-[#0A0A0B] p-6 text-white space-y-4">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-[#C6A15B]">
                    Canais oficiais SAF Rent a Car
                  </h2>

                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/10 p-4 transition-colors hover:bg-[#C6A15B]/20"
                  >
                    <div className="flex items-center gap-3">
                      <MessageCircle className="h-5 w-5 text-[#C6A15B]" />
                      <div>
                        <p className="text-xs font-semibold text-white">WhatsApp Oficial</p>
                        <p className="text-[11px] text-zinc-300">Resposta rápida para orçamentos e disponibilidade</p>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 text-[#C6A15B]" />
                  </a>

                  <a
                    href={mailtoHref}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 transition-colors hover:border-[#C6A15B]"
                  >
                    <div className="flex items-center gap-3">
                      <Mail className="h-5 w-5 text-[#C6A15B]" />
                      <div>
                        <p className="text-xs font-semibold text-white">E-mail</p>
                        <p className="font-mono text-xs text-zinc-300">{contactEmail}</p>
                      </div>
                    </div>
                    <ExternalLink className="h-4 w-4 text-zinc-400" />
                  </a>

                  <div className="grid grid-cols-2 gap-3">
                    <a
                      href={instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs font-semibold text-white transition-colors hover:border-[#C6A15B] hover:text-[#C6A15B]"
                    >
                      <Instagram className="h-4 w-4 text-[#C6A15B]" />
                      Instagram
                    </a>
                    <a
                      href={tiktokUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs font-semibold text-white transition-colors hover:border-[#C6A15B] hover:text-[#C6A15B]"
                    >
                      <TikTokIcon className="h-4 w-4 text-[#C6A15B]" />
                      TikTok
                    </a>
                  </div>

                  <div className="space-y-2 border-t border-zinc-800 pt-4 text-xs text-zinc-300">
                    <p className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[#C6A15B]" />
                      {config.contactAddress}
                    </p>
                    <p className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[#C6A15B]" />
                      {config.openingHours}
                    </p>
                    {config.contactPhone && (
                      <p className="flex items-center gap-2 font-mono">
                        <Phone className="h-4 w-4 text-[#C6A15B]" />
                        {config.contactPhone}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Direct Quote / Contact Form */}
              <div className="lg:col-span-7">
                <form
                  onSubmit={(e) => handleAvailabilitySubmit(e)}
                  className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6"
                >
                  <h2 className="text-base font-bold text-[#0A0A0B]">
                    Enviar pedido de orçamento ou disponibilidade
                  </h2>
                  <p className="text-xs text-zinc-500">
                    O pedido entra diretamente no ERP SAF com o estado <strong>A aguardar confirmação</strong>.
                  </p>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">Nome *</label>
                      <input
                        required
                        value={reqName}
                        onChange={(e) => setReqName(e.target.value)}
                        placeholder="O seu nome"
                        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Telemóvel ou E-mail *
                      </label>
                      <input
                        required
                        value={reqContact}
                        onChange={(e) => setReqContact(e.target.value)}
                        placeholder="+351 9XX XXX XXX ou e-mail"
                        className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700">
                        Modalidade *
                      </label>
                      <select
                        value={reqModality}
                        onChange={(e) => setReqModality(e.target.value as WebsiteModality)}
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                      >
                        <option value="particular">Aluguer Particular</option>
                        <option value="tvde">TVDE</option>
                        <option value="slot">SLOT</option>
                        <option value="uber_eats">Uber Eats</option>
                        <option value="sale">Viaturas para Venda</option>
                      </select>
                    </div>
                    {reqModality !== 'sale' && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-700">
                            Data pretendida (início)
                          </label>
                          <input
                            type="date"
                            value={reqStartDate}
                            onChange={(e) => setReqStartDate(e.target.value)}
                            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-zinc-700">
                            Data pretendida (fim)
                          </label>
                          <input
                            type="date"
                            value={reqEndDate}
                            onChange={(e) => setReqEndDate(e.target.value)}
                            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700">
                      Mensagem
                    </label>
                    <textarea
                      rows={3}
                      value={reqMessage}
                      onChange={(e) => setReqMessage(e.target.value)}
                      placeholder="Indique o tipo de viatura pretendida ou dúvidas sobre o serviço..."
                      className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#C6A15B] focus:outline-none"
                    />
                  </div>

                  <label className="flex items-start gap-2 text-xs text-zinc-600 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={reqConsent}
                      onChange={(e) => setReqConsent(e.target.checked)}
                      className="mt-0.5 accent-[#C6A15B]"
                    />
                    <span>{config.consentBannerText}</span>
                  </label>

                  <button
                    type="submit"
                    disabled={reqBusy}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0A0A0B] px-6 py-3 text-xs font-semibold text-white transition-colors hover:bg-[#C6A15B] hover:text-[#0A0A0B] disabled:opacity-50 cursor-pointer"
                  >
                    {reqBusy ? 'A enviar...' : 'Enviar pedido para a equipa SAF'}
                  </button>

                  {reqFeedback && (
                    <div
                      className={`rounded-lg border px-4 py-3 text-xs ${
                        reqFeedback.ok
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-rose-300 bg-rose-50 text-rose-800'
                      }`}
                    >
                      {reqFeedback.text}
                    </div>
                  )}
                </form>
              </div>
            </div>
          </section>
        ) : (
          /* ==================== PAGES 2–6: MODALITY CATALOG PAGES ==================== */
          <div>
            <section className="border-b border-zinc-800 bg-[#0A0A0B] py-12 text-white">
              <div className="mx-auto max-w-7xl px-4 sm:px-6">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C6A15B]">
                  SAF Rent a Car | Braga
                </p>
                <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
                  {activeService?.title || (activeModality ? WEBSITE_MODALITY_LABELS[activeModality] : 'Viaturas')}
                </h1>
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-300">
                  {activeService?.description}
                </p>
                {activeService && activeService.highlights.length > 0 && (
                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {activeService.highlights.map((hl) => (
                      <div
                        key={hl}
                        className="flex items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 text-xs text-zinc-200"
                      >
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C6A15B]" />
                        <span>{hl}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-zinc-600">
                  {modalityVehicles.length}{' '}
                  {modalityVehicles.length === 1 ? 'viatura disponível nesta modalidade' : 'viaturas disponíveis nesta modalidade'}
                </p>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9A7732] hover:text-[#0A0A0B]"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Pedir orçamento personalizado no WhatsApp
                </a>
              </div>

              {modalityVehicles.length === 0 ? (
                <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-10 text-center">
                  <p className="text-sm font-semibold text-[#0A0A0B]">
                    Atualmente não existem viaturas publicadas em {activeService?.title || 'esta modalidade'}.
                  </p>
                  <p className="mt-1.5 text-xs text-zinc-500">
                    Fale connosco pelo WhatsApp para confirmar próximas entradas em frota ou disponibilidade sob consulta.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-[#C6A15B] px-5 py-2.5 text-xs font-bold text-[#0A0A0B] hover:bg-[#d8b774]"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Pedir orçamento pelo WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => goToPage('contactos')}
                      className="rounded-lg border border-zinc-300 bg-white px-5 py-2.5 text-xs font-semibold text-[#0A0A0B] hover:border-[#C6A15B] cursor-pointer"
                    >
                      Enviar pedido de contacto
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {modalityVehicles.map(renderVehicleCard)}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {/* ==================== FOOTER (ALL PAGES) ==================== */}
      <footer className="border-t border-zinc-800 bg-[#0A0A0B] text-zinc-300">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="space-y-3 md:col-span-4">
              <div className="flex items-center gap-2.5">
                <img
                  src={config.logoUrl || safBrandEmblemImg}
                  alt="SAF Rent a Car | Braga"
                  className="h-9 w-9 rounded-lg border border-[#C6A15B]/40 object-cover"
                />
                <span className="text-sm font-bold text-white">SAF Rent a Car | Braga</span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-400">
                Aluguer particular, TVDE, SLOT, Uber Eats e viaturas para venda em Braga, Portugal.
              </p>
              <p className="text-xs text-zinc-400">
                {config.contactAddress} · {config.openingHours}
              </p>
            </div>

            <div className="md:col-span-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C6A15B]">
                Páginas
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-y-2 text-xs">
                {NAV_PAGES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goToPage(item.id)}
                    className="text-left text-zinc-300 hover:text-[#C6A15B] cursor-pointer"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C6A15B]">
                Redes Sociais & Contacto
              </h3>
              <div className="mt-3 space-y-2.5 text-xs">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-zinc-200 hover:text-[#C6A15B]"
                >
                  <MessageCircle className="h-4 w-4 text-[#C6A15B]" />
                  WhatsApp Oficial SAF
                </a>
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-zinc-200 hover:text-[#C6A15B]"
                >
                  <Instagram className="h-4 w-4 text-[#C6A15B]" />
                  Instagram (@safrentcarpt)
                </a>
                <a
                  href={tiktokUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-zinc-200 hover:text-[#C6A15B]"
                >
                  <TikTokIcon className="h-4 w-4 text-[#C6A15B]" />
                  TikTok (@safrentcarpt)
                </a>
                <a
                  href={mailtoHref}
                  className="flex items-center gap-2 font-mono text-zinc-200 hover:text-[#C6A15B]"
                >
                  <Mail className="h-4 w-4 text-[#C6A15B]" />
                  {contactEmail}
                </a>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-6 text-[11px] text-zinc-500">
            <span>© {new Date().getFullYear()} SAF Rent a Car | Braga · Sidnei Faria Unipessoal Lda.</span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(true)}
                className="hover:text-[#C6A15B] cursor-pointer"
              >
                Privacidade & RGPD
              </button>
              {onNavigateToPortal && (
                <button
                  type="button"
                  onClick={onNavigateToPortal}
                  className="hover:text-[#C6A15B] cursor-pointer"
                >
                  Área do Cliente
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* ==================== FLOATING WHATSAPP BUTTON (ALL PAGES) ==================== */}
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Pedir orçamento pelo WhatsApp SAF Rent a Car Braga"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-[#C6A15B] bg-[#0A0A0B] px-4 py-3 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-105 hover:bg-[#C6A15B] hover:text-[#0A0A0B]"
      >
        <MessageCircle className="h-4 w-4 text-[#C6A15B] group-hover:text-[#0A0A0B]" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>

      {/* ==================== WHATSAPP SUGGESTED MESSAGE MODAL ==================== */}
      {waModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0A0A0B] p-6 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C6A15B]">
                  Falar no WhatsApp
                </p>
                <h3 className="mt-1 text-base font-bold">Mensagem sugerida para copiar</h3>
              </div>
              <button
                type="button"
                onClick={() => setWaModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-zinc-400">
              Copie a mensagem abaixo com a marca e o modelo da viatura e abra o WhatsApp oficial da SAF Rent a Car Braga.
            </p>

            <textarea
              readOnly
              rows={3}
              value={waSuggestedText}
              className="mt-3 w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-100 focus:outline-none"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopySuggestedMessage}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-white hover:border-[#C6A15B] cursor-pointer"
              >
                {waCopied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {waCopied ? 'Mensagem copiada' : 'Copiar mensagem'}
              </button>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2.5 text-xs font-bold text-[#0A0A0B] hover:bg-[#d8b774]"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Abrir WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ==================== PRIVACY / RGPD MODAL ==================== */}
      {showPrivacyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 text-[#0A0A0B] shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Política de Privacidade & RGPD</h3>
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="rounded-lg p-1 text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-zinc-700 whitespace-pre-line">
              {config.privacyPolicyText}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="rounded-lg bg-[#0A0A0B] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
