import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Inbox,
  Instagram,
  Layers,
  Lock,
  Mail,
  Megaphone,
  MessageCircle,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
} from 'lucide-react';
import safFleetFallbackImg from '../assets/images/saf_tvde_fleet_1797166334203.jpg';
import {
  CommercialWebsiteView,
  type WebsiteAvailabilitySubmission,
} from '../components/CommercialWebsiteView';
import { useErp } from '../context/ErpContext';
import { compressImageToDataUrl } from '../lib/validators';
import {
  DEFAULT_WEBSITE_SERVICES,
  OFFICIAL_SAF_CONTACTS,
  WEBSITE_INQUIRY_STATUS_LABELS,
  WEBSITE_MODALITY_LABELS,
  buildPublicWebsiteCatalog,
  formatPublicPriceDisplay,
  isValidWebsiteEmail,
  isValidWebsiteUrl,
  mapModalityToInquiryType,
  projectPublicWebsiteConfig,
  validatePublicAvailabilityRequest,
} from '../lib/websiteEngine';
import type {
  WebsiteAnnouncement,
  WebsiteInquiry,
  WebsiteModality,
  WebsiteServiceItem,
  WebsiteVehicleListing,
} from '../types/erp';

const MODALITIES_ORDER: WebsiteModality[] = ['particular', 'tvde', 'slot', 'uber_eats', 'sale'];

export const WebsiteModule: React.FC<{ onNavigateToPortal?: () => void }> = ({
  onNavigateToPortal,
}) => {
  const {
    activeCompany,
    vehicles,
    contracts,
    websiteConfig,
    websiteInquiries,
    userProfile,
    currentRole,
    customRoles,
    hasPermission,
    getIdToken,
    saveWebsiteConfig,
    saveWebsiteInquiry,
    convertWebsiteInquiryToReservation,
  } = useErp();

  const canEdit = hasPermission('website', 'edit');
  const canPublish = hasPermission('website', 'approve');

  const [viewMode, setViewMode] = useState<'admin' | 'preview' | 'inquiries'>('admin');
  const [adminSubTab, setAdminSubTab] = useState<
    'listings' | 'content' | 'contacts' | 'services' | 'seo_ads'
  >('listings');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const [saving, setSaving] = useState(false);
  const [syncingRequests, setSyncingRequests] = useState(false);
  const [savedToast, setSavedToast] = useState<{ ok: boolean; msg: string } | null>(null);
  const [leadFeedback, setLeadFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const buildDraftFromConfig = () => ({
    isExternallyPublished: Boolean(websiteConfig.isExternallyPublished),
    siteTitle: websiteConfig.siteTitle || 'SAF Rent a Car | Braga',
    logoUrl: websiteConfig.logoUrl || '',
    heroImageUrl: websiteConfig.heroImageUrl || '',
    heroHeadline: websiteConfig.heroHeadline || 'Aluguer e venda de viaturas em Braga',
    heroSubheadline: websiteConfig.heroSubheadline || '',
    aboutTitle: websiteConfig.aboutTitle || 'Sobre a SAF Rent a Car',
    aboutBody: websiteConfig.aboutBody || '',
    whatsappNumber: websiteConfig.whatsappNumber || OFFICIAL_SAF_CONTACTS.contactPhone,
    whatsappUrl: websiteConfig.whatsappUrl || OFFICIAL_SAF_CONTACTS.whatsappUrl,
    instagramUrl: websiteConfig.instagramUrl || OFFICIAL_SAF_CONTACTS.instagramUrl,
    tiktokUrl: websiteConfig.tiktokUrl || OFFICIAL_SAF_CONTACTS.tiktokUrl,
    contactEmail: websiteConfig.contactEmail || OFFICIAL_SAF_CONTACTS.contactEmail,
    contactPhone: websiteConfig.contactPhone || OFFICIAL_SAF_CONTACTS.contactPhone,
    contactAddress: websiteConfig.contactAddress || OFFICIAL_SAF_CONTACTS.contactAddress,
    openingHours: websiteConfig.openingHours || OFFICIAL_SAF_CONTACTS.openingHours,
    seoTitle: websiteConfig.seoTitle || 'SAF Rent a Car | Braga — Aluguer e venda de viaturas em Braga',
    seoDescription: websiteConfig.seoDescription || '',
    seoKeywords: websiteConfig.seoKeywords || '',
    privacyPolicyText: websiteConfig.privacyPolicyText || '',
    consentBannerText: websiteConfig.consentBannerText || '',
    services:
      websiteConfig.services && websiteConfig.services.length > 0
        ? websiteConfig.services
        : DEFAULT_WEBSITE_SERVICES,
    listings: websiteConfig.listings || [],
    announcements: websiteConfig.announcements || [],
  });

  const [draft, setDraft] = useState(buildDraftFromConfig);

  useEffect(() => {
    setDraft(buildDraftFromConfig());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [websiteConfig]);

  // Announcement creation state
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annCategory, setAnnCategory] = useState<WebsiteAnnouncement['category']>('promo');

  const getListingForVehicle = (vehicleId: string): WebsiteVehicleListing => {
    const existing = draft.listings.find((l) => l.vehicleId === vehicleId);
    if (existing) {
      return {
        ...existing,
        categories: existing.categories?.length ? existing.categories : ['particular'],
        publishedPhotoUrls: existing.publishedPhotoUrls || [],
        displayOrder: existing.displayOrder ?? 10,
      };
    }
    const v = vehicles.find((item) => item.id === vehicleId);
    return {
      vehicleId,
      published: false,
      categories: v?.status === 'for_sale' ? ['sale'] : ['particular'],
      customTitle: v ? `${v.brand} ${v.model}${v.version ? ` ${v.version}` : ''}`.trim() : '',
      customDescription: '',
      publicPrice: undefined,
      publicPriceUnit: v?.status === 'for_sale' ? 'venda' : 'dia',
      dailyPrice: undefined,
      weeklyPrice: undefined,
      monthlyPrice: undefined,
      salePrice: undefined,
      showMileage: false,
      displayOrder: 10,
      featured: false,
      publishedPhotoUrls: [],
      showAvailability: true,
    };
  };

  const updateVehicleListing = (vehicleId: string, patch: Partial<WebsiteVehicleListing>) => {
    setDraft((prev) => {
      const current = getListingForVehicle(vehicleId);
      const updated = { ...current, ...patch };
      const exists = prev.listings.some((l) => l.vehicleId === vehicleId);
      return {
        ...prev,
        listings: exists
          ? prev.listings.map((l) => (l.vehicleId === vehicleId ? updated : l))
          : [...prev.listings, updated],
      };
    });
  };

  const toggleCategory = (vehicleId: string, cat: WebsiteModality) => {
    const cur = getListingForVehicle(vehicleId);
    const has = cur.categories.includes(cat);
    const next = has ? cur.categories.filter((c) => c !== cat) : [...cur.categories, cat];
    updateVehicleListing(vehicleId, { categories: next.length > 0 ? next : ['particular'] });
  };

  const togglePublishedPhoto = (vehicleId: string, photoUrl: string) => {
    const cur = getListingForVehicle(vehicleId);
    const existingUrls = cur.publishedPhotoUrls || [];
    const selected = existingUrls.includes(photoUrl);
    updateVehicleListing(vehicleId, {
      publishedPhotoUrls: selected
        ? existingUrls.filter((u) => u !== photoUrl)
        : [...existingUrls, photoUrl],
    });
  };

  const updateServiceItem = (serviceId: string, patch: Partial<WebsiteServiceItem>) => {
    setDraft((prev) => ({
      ...prev,
      services: prev.services.map((s) => (s.id === serviceId ? { ...s, ...patch } : s)),
    }));
  };

  const handleUploadBrandImage = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'heroImageUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, field === 'logoUrl' ? 420 : 1280, 0.82);
      setDraft((prev) => ({ ...prev, [field]: compressed }));
    } catch {
      setSavedToast({ ok: false, msg: 'Não foi possível processar a imagem selecionada.' });
    }
    e.target.value = '';
  };

  const handleSaveConfig = async (overridePublish?: boolean) => {
    setSaving(true);
    setSavedToast(null);
    try {
      if (!isValidWebsiteUrl(draft.whatsappUrl)) {
        setSavedToast({ ok: false, msg: 'O link oficial do WhatsApp deve começar por https://.' });
        return;
      }
      if (!isValidWebsiteUrl(draft.instagramUrl)) {
        setSavedToast({ ok: false, msg: 'O link oficial do Instagram deve começar por https://.' });
        return;
      }
      if (!isValidWebsiteUrl(draft.tiktokUrl)) {
        setSavedToast({ ok: false, msg: 'O link oficial do TikTok deve começar por https://.' });
        return;
      }
      if (!isValidWebsiteEmail(draft.contactEmail)) {
        setSavedToast({ ok: false, msg: 'Indique um endereço de e-mail comercial válido.' });
        return;
      }

      const nextPublished =
        overridePublish !== undefined ? overridePublish : draft.isExternallyPublished;

      await saveWebsiteConfig({
        ...draft,
        isExternallyPublished: nextPublished,
      });

      setDraft((prev) => ({ ...prev, isExternallyPublished: nextPublished }));
      setSavedToast({
        ok: true,
        msg: nextPublished
          ? 'Alterações guardadas e sincronizadas · Website PUBLICADO externamente.'
          : 'Alterações guardadas e sincronizadas · Website mantido em PRÉ-VISUALIZAÇÃO PRIVADA.',
      });
    } catch (err) {
      setSavedToast({
        ok: false,
        msg:
          err instanceof Error
            ? err.message
            : 'Erro ao guardar configuração do Website (verifique permissões).',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddAnnouncement = () => {
    if (!annTitle.trim() || !annBody.trim()) return;
    const item: WebsiteAnnouncement = {
      id: `ann_${Date.now().toString(36)}`,
      title: annTitle.trim(),
      body: annBody.trim(),
      category: annCategory,
      active: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setDraft((prev) => ({ ...prev, announcements: [item, ...prev.announcements] }));
    setAnnTitle('');
    setAnnBody('');
  };

  // Strictly sanitized public preview projections (identical to public API output!)
  const publicPreviewConfig = useMemo(
    () =>
      projectPublicWebsiteConfig(
        {
          ...websiteConfig,
          ...draft,
        },
        `${activeCompany.tradeName || 'SAF Rent a Car'} | ${activeCompany.city || 'Braga'}`
      ),
    [websiteConfig, draft, activeCompany.tradeName, activeCompany.city]
  );

  const publicPreviewVehicles = useMemo(
    () => buildPublicWebsiteCatalog(vehicles, draft.listings, contracts),
    [vehicles, draft.listings, contracts]
  );

  const handlePreviewAvailabilitySubmit = async (
    payload: WebsiteAvailabilitySubmission
  ): Promise<{ ok: boolean; error?: string; statusLabel?: string }> => {
    const validation = validatePublicAvailabilityRequest(payload);
    if (!validation.valid || !validation.normalized) {
      return { ok: false, error: validation.error || 'Verifique os campos obrigatórios.' };
    }
    const n = validation.normalized;
    const linkedVehicle = n.vehicleId ? vehicles.find((v) => v.id === n.vehicleId) : undefined;
    await saveWebsiteInquiry({
      inquiryType: mapModalityToInquiryType(n.modality),
      modality: n.modality,
      customerName: n.customerName,
      customerContact: n.customerContact,
      customerEmail: n.customerEmail,
      customerPhone: n.customerPhone,
      vehicleId: n.vehicleId,
      vehiclePlate: linkedVehicle?.plate,
      vehicleLabel:
        n.vehicleLabel || (linkedVehicle ? `${linkedVehicle.brand} ${linkedVehicle.model}` : undefined),
      startDate: n.startDate,
      endDate: n.endDate,
      message: n.message,
      consentGiven: true,
      consentTimestamp: new Date().toISOString(),
      status: 'awaiting_confirmation',
    });
    return { ok: true, statusLabel: 'A aguardar confirmação' };
  };

  const handlePullServerRequests = async () => {
    setSyncingRequests(true);
    setLeadFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setLeadFeedback({ ok: false, msg: 'Sessão não autenticada.' });
        return;
      }
      const resp = await fetch('/api/website/requests/list', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          roleId: userProfile?.role || currentRole.id,
          active: userProfile?.active ?? true,
          customRoles,
        }),
      });
      const json = (await resp.json()) as {
        requests?: Array<{
          id: string;
          inquiryType: WebsiteInquiry['inquiryType'];
          modality: WebsiteModality;
          customerName: string;
          customerContact: string;
          customerEmail: string;
          customerPhone: string;
          vehicleId?: string;
          vehicleLabel?: string;
          startDate?: string;
          endDate?: string;
          message?: string;
          consentTimestamp: string;
        }>;
        reason?: string;
        error?: string;
      };
      if (!resp.ok) {
        setLeadFeedback({
          ok: false,
          msg: json.reason || json.error || 'Sem permissão no servidor para sincronizar pedidos.',
        });
        return;
      }

      const incoming = json.requests || [];
      let importedCount = 0;
      for (const reqItem of incoming) {
        const alreadyExists = websiteInquiries.some(
          (w) =>
            w.consentTimestamp === reqItem.consentTimestamp &&
            w.customerName === reqItem.customerName
        );
        if (alreadyExists) continue;
        const veh = reqItem.vehicleId ? vehicles.find((v) => v.id === reqItem.vehicleId) : undefined;
        await saveWebsiteInquiry({
          inquiryType: reqItem.inquiryType,
          modality: reqItem.modality,
          customerName: reqItem.customerName,
          customerContact: reqItem.customerContact,
          customerEmail: reqItem.customerEmail,
          customerPhone: reqItem.customerPhone,
          vehicleId: reqItem.vehicleId,
          vehiclePlate: veh?.plate,
          vehicleLabel: reqItem.vehicleLabel || (veh ? `${veh.brand} ${veh.model}` : undefined),
          startDate: reqItem.startDate,
          endDate: reqItem.endDate,
          message: reqItem.message,
          consentGiven: true,
          consentTimestamp: reqItem.consentTimestamp,
          status: 'awaiting_confirmation',
        });
        importedCount += 1;
      }
      setLeadFeedback({
        ok: true,
        msg:
          importedCount > 0
            ? `${importedCount} novo(s) pedido(s) do website importado(s) para o ERP.`
            : 'Todos os pedidos do website já estão sincronizados no ERP.',
      });
    } catch (err) {
      setLeadFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Falha ao sincronizar pedidos do website.',
      });
    } finally {
      setSyncingRequests(false);
    }
  };

  const pendingConfirmationCount = websiteInquiries.filter(
    (inq) => inq.status === 'awaiting_confirmation' || inq.status === 'new'
  ).length;

  return (
    <div className="space-y-6">
      {/* Top Bar: Publication Status & View Switcher */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${
              draft.isExternallyPublished
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
            }`}
          >
            {draft.isExternallyPublished ? <Globe className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Website — SAF Rent a Car | Braga
              </h2>
              <span
                className={`text-[11px] font-semibold uppercase tracking-wider ${
                  draft.isExternallyPublished
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {draft.isExternallyPublished ? '· Publicado' : '· Pré-visualização privada'}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              {draft.isExternallyPublished
                ? 'O website comercial e o catálogo sanitizado estão publicados para o público.'
                : 'Mantido em pré-visualização privada até autorização expressa para publicação.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('admin')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'admin'
                ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
            }`}
          >
            <Settings className="h-3.5 w-3.5" /> Gestor Website
          </button>
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'preview'
                ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
            }`}
          >
            <Eye className="h-3.5 w-3.5" /> Pré-visualização Privada
          </button>
          <button
            type="button"
            onClick={() => setViewMode('inquiries')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
              viewMode === 'inquiries'
                ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" /> Pedidos ({websiteInquiries.length}
            {pendingConfirmationCount > 0 ? ` · ${pendingConfirmationCount} por confirmar` : ''})
          </button>
        </div>
      </div>

      {savedToast && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            savedToast.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
          }`}
        >
          {savedToast.msg}
        </div>
      )}

      {/* ==================== ADMIN CMS MODE ==================== */}
      {viewMode === 'admin' && (
        <div className="space-y-5">
          {/* Private Preview & Publication Control Strip */}
          <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/50 dark:bg-amber-950/20">
            <div className="flex items-start gap-2.5 text-xs text-zinc-700 dark:text-zinc-300">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Controlo de Pré-visualização Privada & Publicação (Validado no Servidor)
                </div>
                <p className="mt-0.5">
                  O website mantém-se em <strong>pré-visualização privada</strong> até autorização expressa. A rota pública <code>/site</code> e a API pública <code>/api/public/website/*</code> só expõem dados sanitizados das viaturas com “Mostrar no site” ativo.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canPublish && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveConfig(!draft.isExternallyPublished)}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer ${
                    draft.isExternallyPublished
                      ? 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-zinc-900 dark:text-rose-300'
                      : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-emerald-600 dark:hover:bg-emerald-700'
                  }`}
                >
                  {draft.isExternallyPublished
                    ? 'Voltar a Pré-visualização Privada'
                    : 'Autorizar Publicação'}
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveConfig()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b59049] cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'A guardar...' : 'Guardar Alterações'}
                </button>
              )}
            </div>
          </div>

          {/* Admin Sub-tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            {(
              [
                ['listings', `Anúncios de Viaturas (${publicPreviewVehicles.length} no site)`],
                ['content', 'Textos, Logótipo & Imagens'],
                ['contacts', 'Contactos & Redes Sociais'],
                ['services', 'Serviços & Modalidades'],
                ['seo_ads', 'SEO, RGPD & Campanhas'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAdminSubTab(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  adminSubTab === key
                    ? 'bg-zinc-950 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                    : 'bg-zinc-100 text-zinc-600 hover:text-zinc-950 dark:bg-zinc-900 dark:text-zinc-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* SUB-TAB 1: VEHICLE LISTINGS */}
          {adminSubTab === 'listings' && (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Catálogo Ligado à Frota ({publicPreviewVehicles.length} anúncios publicados)
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Deixe o preço em branco para apresentar <strong>“Sob consulta”</strong>. Apenas as fotos selecionadas são publicadas; matrícula completa, VIN, documentos, GPS, clientes e valor de compra nunca são expostos.
                  </p>
                </div>
              </div>

              {vehicles.length === 0 ? (
                <p className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-xs text-zinc-500 dark:border-zinc-700">
                  Registe viaturas no módulo Frota para configurá-las e publicá-las no website.
                </p>
              ) : (
                <div className="space-y-3">
                  {vehicles.map((v) => {
                    const l = getListingForVehicle(v.id);
                    const pricePreview = formatPublicPriceDisplay(l).priceDisplay;
                    const vehiclePhotos = (v.media || []).filter((m) => m.kind === 'photo');
                    return (
                      <div
                        key={v.id}
                        className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
                      >
                        <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-12">
                          <div className="flex items-center gap-3 lg:col-span-3">
                            <input
                              type="checkbox"
                              disabled={!canEdit}
                              checked={l.published}
                              onChange={(e) =>
                                updateVehicleListing(v.id, { published: e.target.checked })
                              }
                              className="h-4 w-4 accent-[#C6A15B]"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[#C6A15B]">
                                  {v.plate}
                                </span>
                                <span className="text-[10px] uppercase text-zinc-400">
                                  {l.published ? 'No site' : 'Oculto'}
                                </span>
                              </div>
                              <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {v.brand} {v.model} ({v.year})
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                Exibição pública: <strong>{pricePreview}</strong>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1.5 lg:col-span-4">
                            {MODALITIES_ORDER.map((catKey) => {
                              const active = l.categories.includes(catKey);
                              return (
                                <button
                                  key={catKey}
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => toggleCategory(v.id, catKey)}
                                  className={`rounded px-2 py-1 text-[11px] font-medium cursor-pointer ${
                                    active
                                      ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                                      : 'border border-zinc-200 text-zinc-500 dark:border-zinc-700'
                                  }`}
                                >
                                  {WEBSITE_MODALITY_LABELS[catKey]}
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-3 gap-2 lg:col-span-5">
                            <div>
                              <label className="block text-[10px] text-zinc-500">
                                Preço público (€)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                disabled={!canEdit}
                                value={l.publicPrice ?? ''}
                                placeholder="Sob consulta"
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  updateVehicleListing(v.id, {
                                    publicPrice: raw === '' ? undefined : Math.max(0, Number(raw)),
                                    dailyPrice: undefined,
                                    weeklyPrice: undefined,
                                    monthlyPrice: undefined,
                                    salePrice: undefined,
                                  });
                                }}
                                className="w-full rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-zinc-500">Unidade</label>
                              <select
                                disabled={!canEdit}
                                value={l.publicPriceUnit || 'dia'}
                                onChange={(e) =>
                                  updateVehicleListing(v.id, {
                                    publicPriceUnit: e.target
                                      .value as WebsiteVehicleListing['publicPriceUnit'],
                                  })
                                }
                                className="w-full rounded border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                              >
                                <option value="dia">/dia</option>
                                <option value="semana">/semana</option>
                                <option value="mês">/mês</option>
                                <option value="venda">venda</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-zinc-500">Ordem</label>
                              <input
                                type="number"
                                min={1}
                                disabled={!canEdit}
                                value={l.displayOrder ?? 10}
                                onChange={(e) =>
                                  updateVehicleListing(v.id, {
                                    displayOrder: Math.max(1, Number(e.target.value) || 1),
                                  })
                                }
                                className="w-full rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 border-t border-zinc-100 pt-3 lg:grid-cols-12 dark:border-zinc-800">
                          <div className="lg:col-span-6">
                            <input
                              disabled={!canEdit}
                              value={l.customDescription || ''}
                              onChange={(e) =>
                                updateVehicleListing(v.id, { customDescription: e.target.value })
                              }
                              placeholder="Descrição pública do anúncio..."
                              className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-4 lg:col-span-6">
                            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!canEdit}
                                checked={Boolean(l.showMileage)}
                                onChange={(e) =>
                                  updateVehicleListing(v.id, { showMileage: e.target.checked })
                                }
                                className="accent-[#C6A15B]"
                              />
                              Mostrar km ({v.currentKm.toLocaleString('pt-PT')} km)
                            </label>
                            <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!canEdit}
                                checked={Boolean(l.featured)}
                                onChange={(e) =>
                                  updateVehicleListing(v.id, { featured: e.target.checked })
                                }
                                className="accent-[#C6A15B]"
                              />
                              Destaque no Início
                            </label>
                            <span className="text-[11px] text-zinc-500">
                              Fotos publicadas: {(l.publishedPhotoUrls || []).length}/{vehiclePhotos.length}
                            </span>
                          </div>
                        </div>

                        {vehiclePhotos.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {vehiclePhotos.map((ph) => {
                              const selected = (l.publishedPhotoUrls || []).includes(ph.url);
                              return (
                                <button
                                  key={ph.id}
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => togglePublishedPhoto(v.id, ph.url)}
                                  className={`relative h-14 w-20 overflow-hidden rounded-lg border-2 cursor-pointer ${
                                    selected
                                      ? 'border-[#C6A15B]'
                                      : 'border-zinc-200 opacity-50 hover:opacity-100 dark:border-zinc-700'
                                  }`}
                                  title={selected ? 'Foto publicada (clique para ocultar)' : 'Foto privada (clique para publicar)'}
                                >
                                  <img
                                    src={ph.url}
                                    alt={ph.title || 'Foto'}
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 2: TEXTS, LOGO & IMAGES */}
          {adminSubTab === 'content' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Textos Principais & Identidade
                </h3>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Nome do Website</label>
                  <input
                    disabled={!canEdit}
                    value={draft.siteTitle}
                    onChange={(e) => setDraft({ ...draft, siteTitle: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">
                    Título Principal da Página Inicial
                  </label>
                  <input
                    disabled={!canEdit}
                    value={draft.heroHeadline}
                    onChange={(e) => setDraft({ ...draft, heroHeadline: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Subtítulo Inicial</label>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={draft.heroSubheadline}
                    onChange={(e) => setDraft({ ...draft, heroSubheadline: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Título “Sobre a SAF”</label>
                  <input
                    disabled={!canEdit}
                    value={draft.aboutTitle}
                    onChange={(e) => setDraft({ ...draft, aboutTitle: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Texto “Sobre a SAF”</label>
                  <textarea
                    rows={4}
                    disabled={!canEdit}
                    value={draft.aboutBody}
                    onChange={(e) => setDraft({ ...draft, aboutBody: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-[#C6A15B]" />
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Logótipo Configurável & Imagem de Capa
                  </h3>
                </div>

                <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Logótipo da SAF Rent a Car
                    </span>
                    {canEdit && (
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:border-[#C6A15B] cursor-pointer dark:border-zinc-700">
                        <Upload className="h-3.5 w-3.5" /> Carregar logótipo
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleUploadBrandImage(e, 'logoUrl')}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                  <input
                    disabled={!canEdit}
                    value={draft.logoUrl}
                    onChange={(e) => setDraft({ ...draft, logoUrl: e.target.value })}
                    placeholder="URL ou imagem carregada..."
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>

                <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Imagem Principal (Hero Início)
                    </span>
                    {canEdit && (
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:border-[#C6A15B] cursor-pointer dark:border-zinc-700">
                        <Upload className="h-3.5 w-3.5" /> Carregar capa
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => handleUploadBrandImage(e, 'heroImageUrl')}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                  <input
                    disabled={!canEdit}
                    value={draft.heroImageUrl}
                    onChange={(e) => setDraft({ ...draft, heroImageUrl: e.target.value })}
                    placeholder="URL ou imagem carregada..."
                    className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  <div className="aspect-[16/7] overflow-hidden rounded-lg bg-zinc-950">
                    <img
                      src={draft.heroImageUrl || safFleetFallbackImg}
                      alt="Pré-visualização capa"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 3: OFFICIAL CONTACTS & SOCIAL LINKS */}
          {adminSubTab === 'contacts' && (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Contactos e Redes Sociais Oficiais (Editáveis)
                </h3>
                <p className="text-xs text-zinc-500">
                  O botão flutuante de WhatsApp aparece em todas as páginas do site; Instagram, TikTok e E-mail surgem no rodapé e na página Contactos.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    <MessageCircle className="h-3.5 w-3.5 text-[#C6A15B]" />
                    Link Oficial WhatsApp
                  </label>
                  <input
                    disabled={!canEdit}
                    value={draft.whatsappUrl}
                    onChange={(e) => setDraft({ ...draft, whatsappUrl: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    <Mail className="h-3.5 w-3.5 text-[#C6A15B]" />
                    E-mail Oficial (mailto:)
                  </label>
                  <input
                    disabled={!canEdit}
                    type="email"
                    value={draft.contactEmail}
                    onChange={(e) => setDraft({ ...draft, contactEmail: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    <Instagram className="h-3.5 w-3.5 text-[#C6A15B]" />
                    Link Oficial Instagram
                  </label>
                  <input
                    disabled={!canEdit}
                    value={draft.instagramUrl}
                    onChange={(e) => setDraft({ ...draft, instagramUrl: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    <Globe className="h-3.5 w-3.5 text-[#C6A15B]" />
                    Link Oficial TikTok
                  </label>
                  <input
                    disabled={!canEdit}
                    value={draft.tiktokUrl}
                    onChange={(e) => setDraft({ ...draft, tiktokUrl: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Telefone de Atendimento</label>
                  <input
                    disabled={!canEdit}
                    value={draft.contactPhone}
                    onChange={(e) => setDraft({ ...draft, contactPhone: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">Localização / Morada</label>
                  <input
                    disabled={!canEdit}
                    value={draft.contactAddress}
                    onChange={(e) => setDraft({ ...draft, contactAddress: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs text-zinc-500">Horário de Atendimento</label>
                  <input
                    disabled={!canEdit}
                    value={draft.openingHours}
                    onChange={(e) => setDraft({ ...draft, openingHours: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>
            </div>
          )}

          {/* SUB-TAB 4: SERVICES / MODALITIES */}
          {adminSubTab === 'services' && (
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#C6A15B]" />
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Páginas de Serviços e Modalidades
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {draft.services.map((svc) => (
                  <div
                    key={svc.id}
                    className="space-y-2.5 rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#C6A15B]">
                      Modalidade: {WEBSITE_MODALITY_LABELS[svc.modality]}
                    </div>
                    <input
                      disabled={!canEdit}
                      value={svc.title}
                      onChange={(e) => updateServiceItem(svc.id, { title: e.target.value })}
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <textarea
                      rows={3}
                      disabled={!canEdit}
                      value={svc.description}
                      onChange={(e) => updateServiceItem(svc.id, { description: e.target.value })}
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <input
                      disabled={!canEdit}
                      value={svc.ctaLabel}
                      onChange={(e) => updateServiceItem(svc.id, { ctaLabel: e.target.value })}
                      placeholder="Texto do botão"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SUB-TAB 5: SEO, RGPD & ANNOUNCEMENTS */}
          {adminSubTab === 'seo_ads' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  SEO & Política de Privacidade (RGPD)
                </h3>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">SEO Title</label>
                  <input
                    disabled={!canEdit}
                    value={draft.seoTitle}
                    onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">SEO Meta Description</label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={draft.seoDescription}
                    onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">
                    Texto de Consentimento nos Formulários
                  </label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={draft.consentBannerText}
                    onChange={(e) => setDraft({ ...draft, consentBannerText: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">
                    Política de Privacidade & RGPD
                  </label>
                  <textarea
                    rows={4}
                    disabled={!canEdit}
                    value={draft.privacyPolicyText}
                    onChange={(e) => setDraft({ ...draft, privacyPolicyText: e.target.value })}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-[#C6A15B]" />
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Campanhas & Destaques ({draft.announcements.length})
                  </h3>
                </div>
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      disabled={!canEdit}
                      value={annTitle}
                      onChange={(e) => setAnnTitle(e.target.value)}
                      placeholder="Título da campanha..."
                      className="col-span-2 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <select
                      disabled={!canEdit}
                      value={annCategory}
                      onChange={(e) =>
                        setAnnCategory(e.target.value as WebsiteAnnouncement['category'])
                      }
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      <option value="promo">Promoção</option>
                      <option value="tvde">Frota TVDE</option>
                      <option value="fleet">Novidade Frota</option>
                      <option value="news">Notícia</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder="Descrição da campanha..."
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleAddAnnouncement}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar Campanha
                    </button>
                  )}
                </div>
                <div className="space-y-2 pt-2">
                  {draft.announcements.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800"
                    >
                      <div>
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {a.title}
                        </div>
                        <p className="text-zinc-500">{a.body}</p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              announcements: prev.announcements.filter((x) => x.id !== a.id),
                            }))
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== PRIVATE WEBSITE PREVIEW ==================== */}
      {viewMode === 'preview' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70">
            <span className="text-zinc-600 dark:text-zinc-300">
              Testar adaptação em computador, tablet e telemóvel:
            </span>
            <div className="flex items-center gap-1.5">
              {(
                [
                  ['desktop', 'Computador', Monitor],
                  ['tablet', 'Tablet', Tablet],
                  ['mobile', 'Telemóvel', Smartphone],
                ] as const
              ).map(([vp, label, Icon]) => (
                <button
                  key={vp}
                  type="button"
                  onClick={() => setPreviewViewport(vp)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    previewViewport === vp
                      ? 'bg-zinc-950 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                      : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`mx-auto overflow-hidden rounded-2xl border border-zinc-300 bg-white shadow-sm transition-all dark:border-zinc-700 ${
              previewViewport === 'mobile'
                ? 'max-w-[390px]'
                : previewViewport === 'tablet'
                  ? 'max-w-[820px]'
                  : 'w-full'
            }`}
          >
            <CommercialWebsiteView
              config={publicPreviewConfig}
              vehicles={publicPreviewVehicles}
              isPreviewBannerVisible
              onSubmitAvailabilityRequest={handlePreviewAvailabilitySubmit}
              onNavigateToPortal={onNavigateToPortal}
              onExitPreview={() => setViewMode('admin')}
            />
          </div>
        </div>
      )}

      {/* ==================== INCOMING REQUESTS / LEADS ==================== */}
      {viewMode === 'inquiries' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Pedidos Recebidos pelo Website ({websiteInquiries.length})
              </h3>
              <p className="text-xs text-zinc-500">
                Todos os pedidos chegam ligados à viatura com estado{' '}
                <strong>“A aguardar confirmação”</strong>. Confirme a disponibilidade antes de criar a reserva definitiva.
              </p>
            </div>
            <button
              type="button"
              disabled={syncingRequests}
              onClick={handlePullServerRequests}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:border-[#C6A15B] dark:border-zinc-700 dark:text-zinc-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingRequests ? 'animate-spin' : ''}`} />
              Sincronizar pedidos da API
            </button>
          </div>

          {leadFeedback && (
            <div
              className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
                leadFeedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
              }`}
            >
              {leadFeedback.msg}
            </div>
          )}

          {websiteInquiries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50">
              Ainda não foram recebidos pedidos de disponibilidade ou orçamento pelo website.
            </div>
          ) : (
            <div className="space-y-3">
              {websiteInquiries.map((inq) => {
                const statusLabel =
                  WEBSITE_INQUIRY_STATUS_LABELS[inq.status] || 'A aguardar confirmação';
                const linkedVeh = inq.vehicleId
                  ? vehicles.find((v) => v.id === inq.vehicleId)
                  : undefined;
                return (
                  <div
                    key={inq.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center dark:border-zinc-800 dark:bg-zinc-900/70"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {inq.customerName}
                        </span>
                        <span className="text-[11px] font-semibold text-[#9A7732] dark:text-[#C6A15B]">
                          · {inq.modality ? WEBSITE_MODALITY_LABELS[inq.modality] : inq.inquiryType}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            inq.status === 'converted'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : inq.status === 'archived'
                                ? 'text-zinc-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          · {statusLabel}
                        </span>
                      </div>
                      <div className="text-zinc-500">
                        Contacto: <strong>{inq.customerContact || inq.customerPhone || inq.customerEmail}</strong>
                        {inq.vehicleLabel || linkedVeh ? (
                          <>
                            {' '}
                            · Viatura:{' '}
                            <strong>
                              {inq.vehicleLabel ||
                                `${linkedVeh?.brand || ''} ${linkedVeh?.model || ''}`.trim()}
                            </strong>
                            {linkedVeh?.plate && (
                              <span className="ml-1 font-mono text-[#C6A15B]">
                                ({linkedVeh.plate})
                              </span>
                            )}
                          </>
                        ) : null}
                      </div>
                      {inq.startDate && (
                        <div className="text-zinc-500">
                          Datas pretendidas: {inq.startDate} → {inq.endDate || '—'}
                        </div>
                      )}
                      {inq.message && (
                        <p className="text-zinc-600 dark:text-zinc-300">“{inq.message}”</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canEdit && inq.status !== 'converted' && (
                        <button
                          type="button"
                          disabled={convertingId === inq.id}
                          onClick={async () => {
                            setConvertingId(inq.id);
                            setLeadFeedback(null);
                            try {
                              const res = await convertWebsiteInquiryToReservation(inq.id);
                              setLeadFeedback({ ok: res.ok, msg: res.message });
                            } finally {
                              setConvertingId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#b59049] disabled:opacity-50 cursor-pointer"
                        >
                          <ArrowRightCircle className="h-3.5 w-3.5" />
                          {convertingId === inq.id
                            ? 'A confirmar...'
                            : inq.inquiryType === 'vehicle_purchase'
                              ? 'Confirmar & Criar Proposta'
                              : 'Confirmar & Criar Reserva'}
                        </button>
                      )}
                      {canEdit && (
                        <select
                          value={inq.status}
                          onChange={(e) => {
                            const {
                              id: _id,
                              ownerId: _ownerId,
                              createdAt: _c,
                              updatedAt: _u,
                              ...rest
                            } = inq;
                            saveWebsiteInquiry(
                              {
                                ...rest,
                                status: e.target.value as WebsiteInquiry['status'],
                              },
                              inq.id
                            );
                          }}
                          className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          <option value="awaiting_confirmation">A aguardar confirmação</option>
                          <option value="contacted">Em contacto</option>
                          <option value="converted">Convertido</option>
                          <option value="archived">Arquivado</option>
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
            <ShieldCheck className="h-4 w-4 text-[#C6A15B]" />
            <span>
              Cada pedido preserva a data/hora de consentimento RGPD e só cria reserva após confirmação humana de disponibilidade.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
