import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Building2,
  Car,
  CheckCircle2,
  Contact,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FileText,
  GitMerge,
  History,
  IdCard,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { DriverFinancialHistoryTab } from '../components/DriverFinancialHistoryTab';
import { NationalitySelect, SmartIbanInput } from '../components/SmartIdentityInputs';
import { RgpdConsentBlock } from '../components/RgpdConsentBlock';
import { useErp } from '../context/ErpContext';
import { lookupPortuguesePostalCode } from '../lib/postalLookup';
import {
  EMPTY_RGPD_CONSENT,
  mergeRgpdStampIntoNotes,
  parseRgpdConsentFromNotes,
  stripRgpdStampFromNotes,
  type RgpdConsentState,
} from '../lib/rgpdConsent';
import {
  DRIVING_LICENSE_CATEGORIES,
  LegacyDuplicateGroup,
  docTypeAllowsNoExpiry,
  normalizeLicenseCategoriesArray,
  evaluatePartyCompliance,
  findDuplicatePartyByTaxId,
  formatStructuredAddress,
  matchesPartySearch,
  normalizeCountryCode,
  normalizeTaxId,
  validatePostalCode,
  validateTaxId,
} from '../lib/parties';
import {
  ClientIdDocumentType,
  Party,
  PartyDocumentStatus,
  PartyEntityType,
  PartyLicenseCategoryEntry,
  PartyPrivateAttachment,
  PartyProfileType,
  Supplier,
} from '../types/erp';

const ID_DOC_TYPES: Array<{ value: ClientIdDocumentType; label: string }> = [
  { value: 'CC', label: 'Cartão de Cidadão (CC)' },
  { value: 'Passaporte', label: 'Passaporte' },
  { value: 'Título de Residência', label: 'Título de Residência' },
  { value: 'BI', label: 'Bilhete de Identidade (BI)' },
  { value: 'Outro', label: 'Outro Documento' },
];

const SUPPLIER_CATEGORIES: Array<{ value: Supplier['category']; label: string }> = [
  { value: 'parts', label: 'Peças Automóvel' },
  { value: 'fuel', label: 'Combustível / Energia' },
  { value: 'workshop', label: 'Oficina / Manutenção' },
  { value: 'insurance', label: 'Seguros' },
  { value: 'tires', label: 'Pneus' },
  { value: 'services', label: 'Serviços Gerais' },
  { value: 'vehicles', label: 'Viaturas / Stand' },
  { value: 'general', label: 'Outro / Geral' },
];

function statusBadgeStyle(status: PartyDocumentStatus): { label: string; cls: string } {
  switch (status) {
    case 'valid':
      return {
        label: 'Válido',
        cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      };
    case 'expiring':
      return {
        label: 'A vencer',
        cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'expired':
      return {
        label: 'Vencido',
        cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      };
    default:
      return {
        label: 'Em falta',
        cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
      };
  }
}

async function compressFileToDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  if (!file.type.startsWith('image/')) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: String(reader.result || ''), mimeType: file.type || 'application/pdf' });
      reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
      reader.readAsDataURL(file);
    });
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1100;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: String(reader.result || ''), mimeType: file.type });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.72), mimeType: 'image/jpeg' });
      };
      img.onerror = () => resolve({ dataUrl: String(reader.result || ''), mimeType: file.type });
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.readAsDataURL(file);
  });
}

interface PartyFormState {
  entityType: PartyEntityType;
  profiles: PartyProfileType[];
  status: Party['status'];
  name: string;
  taxId: string;
  street: string;
  number: string;
  complement: string;
  postalCode: string;
  city: string;
  country: string;
  phone: string;
  whatsapp: string;
  email: string;
  primaryContactName: string;
  nationality: string;
  birthDate: string;
  iban: string;
  employerCompanyPartyId: string;
  // ID document
  idDocType: ClientIdDocumentType;
  idDocNumber: string;
  idDocIssuingCountry: string;
  idDocIssuingEntity: string;
  idDocIssueDate: string;
  idDocExpiryDate: string;
  idDocNoExpiry: boolean;
  // Driving license
  licNumber: string;
  licIssuingCountry: string;
  licIssueDate: string;
  licExpiryDate: string;
  licCategories: PartyLicenseCategoryEntry[];
  licRestrictions: string;
  // Supplier profile
  supplierCategory: Supplier['category'];
  supplierPaymentTerms: string;
  supplierRating: number;
  // Driver TVDE profile
  uberDriverId: string;
  boltDriverId: string;
  uberEatsDriverId: string;
  billingModel: 'fixed_weekly' | 'commission' | 'slot_fee' | 'hybrid';
  weeklyRentAmount: number;
  safCommissionPercent: number;
  notes: string;
}

function createEmptyForm(defaultCountry = 'PT'): PartyFormState {
  return {
    entityType: 'individual',
    profiles: ['client'],
    status: 'active',
    name: '',
    taxId: '',
    street: '',
    number: '',
    complement: '',
    postalCode: '',
    city: '',
    country: defaultCountry,
    phone: '',
    whatsapp: '',
    email: '',
    primaryContactName: '',
    nationality: defaultCountry === 'PT' ? 'Portuguesa' : 'Brasileira',
    birthDate: '',
    iban: '',
    employerCompanyPartyId: '',
    idDocType: 'CC',
    idDocNumber: '',
    idDocIssuingCountry: defaultCountry,
    idDocIssuingEntity: '',
    idDocIssueDate: '',
    idDocExpiryDate: '',
    idDocNoExpiry: false,
    licNumber: '',
    licIssuingCountry: defaultCountry,
    licIssueDate: '',
    licExpiryDate: '',
    licCategories: [{ category: 'B' }],
    licRestrictions: '',
    supplierCategory: 'services',
    supplierPaymentTerms: '30 dias',
    supplierRating: 4,
    uberDriverId: '',
    boltDriverId: '',
    uberEatsDriverId: '',
    billingModel: 'fixed_weekly',
    weeklyRentAmount: 0,
    safCommissionPercent: 0,
    notes: '',
  };
}

function partyToForm(party: Party, defaultCountry = 'PT'): PartyFormState {
  const normalizedCats = normalizeLicenseCategoriesArray(party.drivingLicense?.categories);
  const cats: PartyLicenseCategoryEntry[] =
    Array.isArray(party.drivingLicense?.categoriesDetailed) && party.drivingLicense.categoriesDetailed.length
      ? party.drivingLicense.categoriesDetailed
      : normalizedCats.length
        ? normalizedCats.map((c) => ({ category: c }))
        : [{ category: 'B' }];
  return {
    entityType: party.entityType,
    profiles: [...party.profiles],
    status: party.status,
    name: party.name || '',
    taxId: party.taxId || '',
    street: party.address?.street || '',
    number: party.address?.number || '',
    complement: party.address?.complement || '',
    postalCode: party.address?.postalCode || '',
    city: party.address?.city || '',
    country: normalizeCountryCode(party.address?.country || defaultCountry),
    phone: party.phone || '',
    whatsapp: party.whatsapp || '',
    email: party.email || '',
    primaryContactName: party.primaryContactName || '',
    nationality: party.nationality || '',
    birthDate: party.birthDate || '',
    iban: party.iban || '',
    employerCompanyPartyId: party.employerCompanyPartyId || '',
    idDocType: party.idDocument?.docType || 'CC',
    idDocNumber: party.idDocument?.number || '',
    idDocIssuingCountry: party.idDocument?.issuingCountry || defaultCountry,
    idDocIssuingEntity: party.idDocument?.issuingEntity || '',
    idDocIssueDate: party.idDocument?.issueDate || '',
    idDocExpiryDate: party.idDocument?.expiryDate || '',
    idDocNoExpiry: Boolean(party.idDocument?.noExpiry),
    licNumber: party.drivingLicense?.number || '',
    licIssuingCountry: party.drivingLicense?.issuingCountry || defaultCountry,
    licIssueDate: party.drivingLicense?.issueDate || '',
    licExpiryDate: party.drivingLicense?.expiryDate || '',
    licCategories: cats,
    licRestrictions: party.drivingLicense?.restrictions || '',
    supplierCategory: party.supplierProfile?.category || 'services',
    supplierPaymentTerms: party.supplierProfile?.paymentTerms || '30 dias',
    supplierRating: party.supplierProfile?.rating ?? 4,
    uberDriverId: party.driverProfile?.uberDriverId || '',
    boltDriverId: party.driverProfile?.boltDriverId || '',
    uberEatsDriverId: party.driverProfile?.uberEatsDriverId || '',
    billingModel:
      party.driverProfile?.billingModel === 'rent'
        ? 'fixed_weekly'
        : party.driverProfile?.billingModel === 'slot'
          ? 'slot_fee'
          : party.driverProfile?.billingModel || 'fixed_weekly',
    weeklyRentAmount: party.driverProfile?.weeklyRentAmount || 0,
    safCommissionPercent: party.driverProfile?.safCommissionPercent || 0,
    notes: stripRgpdStampFromNotes(party.notes),
  };
}

export const PartiesModule: React.FC = () => {
  const {
    activeCompany,
    parties,
    legacyDuplicateGroups,
    contracts,
    invoices,
    transactions,
    purchaseOrders,
    supplierInvoices,
    driverAssignments,
    driverSettlements,
    auditLogs,
    hasPermission,
    saveParty,
    addProfileToExistingParty,
    mergeLegacyDuplicates,
    archiveParty,
    savePartyAttachment,
    openPartyAttachmentSecure,
    validatePartyDocument,
  } = useErp();

  const canCreate = hasPermission('parties', 'create');
  const canEdit = hasPermission('parties', 'edit');
  const canDelete = hasPermission('parties', 'delete');
  const canExport = hasPermission('parties', 'export');
  const canViewAttachments = hasPermission('parties', 'view_attachments');
  const canValidateDocs = hasPermission('parties', 'validate_documents');

  const alertDays = activeCompany.documentAlertDays?.length ? activeCompany.documentAlertDays : [30, 15, 7, 0];

  const [search, setSearch] = useState('');
  const [profileFilter, setProfileFilter] = useState<'all' | PartyProfileType>('all');
  const [entityFilter, setEntityFilter] = useState<'all' | PartyEntityType>('all');
  const [docStatusFilter, setDocStatusFilter] = useState<'all' | PartyDocumentStatus>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'general' | 'documents' | 'driver_ledger' | 'history' | 'audit'>('general');
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [form, setForm] = useState<PartyFormState>(() => createEmptyForm(activeCompany.country || 'PT'));
  const [rgpdConsent, setRgpdConsent] = useState<RgpdConsentState>({ ...EMPTY_RGPD_CONSENT });
  const [saving, setSaving] = useState(false);
  const [postalLookupMsg, setPostalLookupMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const [previewAttachment, setPreviewAttachment] = useState<PartyPrivateAttachment | null>(null);
  const [loadingAttachment, setLoadingAttachment] = useState(false);
  const [validatingDoc, setValidatingDoc] = useState<'id_document' | 'driving_license' | null>(null);
  const [validationNotes, setValidationNotes] = useState('');

  // Duplicate Merge Review Modal
  const [duplicatesModalOpen, setDuplicatesModalOpen] = useState(false);
  const [mergingKey, setMergingKey] = useState<string | null>(null);

  const companyParties = useMemo(
    () => parties.filter((p) => p.entityType === 'company' && p.status !== 'archived'),
    [parties]
  );

  // Live party compliance map
  const complianceMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluatePartyCompliance>>();
    for (const p of parties) {
      map.set(p.id, evaluatePartyCompliance(p, undefined, alertDays));
    }
    return map;
  }, [parties, alertDays]);

  const kpis = useMemo(() => {
    let clientsCount = 0;
    let suppliersCount = 0;
    let driversCount = 0;
    let alertDocsCount = 0;
    for (const p of parties) {
      if (p.profiles.includes('client')) clientsCount += 1;
      if (p.profiles.includes('supplier')) suppliersCount += 1;
      if (p.profiles.includes('driver')) driversCount += 1;
      const comp = complianceMap.get(p.id);
      if (
        p.entityType === 'individual' &&
        comp &&
        (comp.idDocument.status === 'expired' ||
          comp.idDocument.status === 'expiring' ||
          comp.drivingLicense.status === 'expired' ||
          comp.drivingLicense.status === 'expiring')
      ) {
        alertDocsCount += 1;
      }
    }
    return {
      total: parties.length,
      clientsCount,
      suppliersCount,
      driversCount,
      alertDocsCount,
      duplicatesCount: legacyDuplicateGroups.length,
    };
  }, [parties, complianceMap, legacyDuplicateGroups.length]);

  const filteredParties = useMemo(() => {
    return parties.filter((p) => {
      if (profileFilter !== 'all' && !p.profiles.includes(profileFilter)) return false;
      if (entityFilter !== 'all' && p.entityType !== entityFilter) return false;
      if (docStatusFilter !== 'all') {
        if (p.entityType !== 'individual') return false;
        const comp = complianceMap.get(p.id);
        if (!comp) return false;
        const matchesDoc =
          comp.idDocument.status === docStatusFilter || comp.drivingLicense.status === docStatusFilter;
        if (!matchesDoc) return false;
      }
      return matchesPartySearch(p, search);
    });
  }, [parties, profileFilter, entityFilter, docStatusFilter, search, complianceMap]);

  // Live validation & duplicate detection inside modal
  const taxValidation = useMemo(
    () => validateTaxId(form.taxId, form.country, form.entityType),
    [form.taxId, form.country, form.entityType]
  );

  const postalValidation = useMemo(
    () => validatePostalCode(form.postalCode, form.country),
    [form.postalCode, form.country]
  );

  const duplicateMatch = useMemo(() => {
    if (!form.taxId.trim()) return undefined;
    return findDuplicatePartyByTaxId(parties, form.country, form.taxId, editingParty?.id);
  }, [parties, form.country, form.taxId, editingParty?.id]);

  // Keep editingParty synced with live context updates (e.g., after attachment upload or validation)
  const liveEditingParty = useMemo(() => {
    if (!editingParty) return null;
    return (
      parties.find(
        (p) =>
          p.id === editingParty.id ||
          (editingParty.linkedClientId && p.linkedClientId === editingParty.linkedClientId) ||
          (editingParty.linkedSupplierId && p.linkedSupplierId === editingParty.linkedSupplierId)
      ) || editingParty
    );
  }, [editingParty, parties]);

  const associatedDriversForCompany = useMemo(() => {
    if (!liveEditingParty || liveEditingParty.entityType !== 'company') return [];
    return parties.filter(
      (p) => p.entityType === 'individual' && p.employerCompanyPartyId === liveEditingParty.id
    );
  }, [liveEditingParty, parties]);

  const openNewModal = (preset?: Partial<PartyFormState>) => {
    setEditingParty(null);
    setForm({ ...createEmptyForm(activeCompany.country || 'PT'), ...(preset || {}) });
    setRgpdConsent({ ...EMPTY_RGPD_CONSENT });
    setActiveTab('general');
    setFeedback(null);
    setPostalLookupMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (party: Party, initialTab: 'general' | 'documents' | 'driver_ledger' | 'history' | 'audit' = 'general') => {
    setEditingParty(party);
    setForm(partyToForm(party, activeCompany.country || 'PT'));
    setRgpdConsent(parseRgpdConsentFromNotes(party.notes));
    setActiveTab(initialTab);
    setFeedback(null);
    setPostalLookupMsg(null);
    setModalOpen(true);
  };

  const handleToggleProfile = (profile: PartyProfileType) => {
    if (form.entityType === 'company' && profile === 'driver') return;
    setForm((prev) => {
      const exists = prev.profiles.includes(profile);
      const next = exists ? prev.profiles.filter((p) => p !== profile) : [...prev.profiles, profile];
      return { ...prev, profiles: next };
    });
  };

  const handleEntityTypeChange = (nextType: PartyEntityType) => {
    setForm((prev) => {
      const nextProfiles =
        nextType === 'company'
          ? prev.profiles.filter((p) => p !== 'driver')
          : prev.profiles;
      return {
        ...prev,
        entityType: nextType,
        profiles: nextProfiles.length > 0 ? nextProfiles : ['client'],
      };
    });
  };

  const handleToggleLicenseCategory = (cat: string) => {
    setForm((prev) => {
      const exists = prev.licCategories.some((c) => c.category === cat);
      if (exists) {
        return { ...prev, licCategories: prev.licCategories.filter((c) => c.category !== cat) };
      }
      return {
        ...prev,
        licCategories: [...prev.licCategories, { category: cat, expiryDate: prev.licExpiryDate || '' }],
      };
    });
  };

  const handleCategoryExpiryChange = (cat: string, expiryDate: string) => {
    setForm((prev) => ({
      ...prev,
      licCategories: prev.licCategories.map((c) => (c.category === cat ? { ...c, expiryDate } : c)),
    }));
  };

  const handlePostalLookup = async () => {
    if (!form.postalCode.trim()) return;
    setPostalLookupMsg('A consultar código postal...');
    const res = await lookupPortuguesePostalCode(form.postalCode);
    if (res && (res.city || res.street)) {
      setForm((prev) => ({
        ...prev,
        street: prev.street || res.street || '',
        city: res.city || prev.city,
        country: 'PT',
      }));
      setPostalLookupMsg(`Encontrado: ${res.city || ''}${res.district ? ` (${res.district})` : ''}`);
    } else {
      setPostalLookupMsg('Não foi possível preencher automaticamente. Introduza a localidade manualmente.');
    }
  };

  const buildPartyPayloadFromForm = (): Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> => {
    const employer = companyParties.find((c) => c.id === form.employerCompanyPartyId);
    const hasIdData = Boolean(form.idDocNumber.trim() || form.idDocExpiryDate || form.idDocIssueDate || form.idDocNoExpiry);
    const hasLicData = Boolean(form.licNumber.trim() || form.licExpiryDate || form.licIssueDate);

    return {
      partyCode: liveEditingParty?.partyCode,
      entityType: form.entityType,
      profiles: form.profiles,
      status: form.status,
      name: form.name.trim(),
      taxId: normalizeTaxId(form.taxId),
      address: {
        street: form.street.trim(),
        number: form.number.trim() || undefined,
        complement: form.complement.trim() || undefined,
        postalCode: form.postalCode.trim(),
        city: form.city.trim(),
        country: normalizeCountryCode(form.country),
      },
      phone: form.phone.trim() || undefined,
      whatsapp: form.whatsapp.trim() || undefined,
      email: form.email.trim() || undefined,
      primaryContactName: form.primaryContactName.trim() || undefined,
      nationality: form.entityType === 'individual' ? form.nationality.trim() || undefined : undefined,
      birthDate: form.entityType === 'individual' ? form.birthDate.trim() || undefined : undefined,
      iban: form.iban.trim().toUpperCase() || undefined,
      employerCompanyPartyId: form.entityType === 'individual' && employer ? employer.id : undefined,
      employerCompanyName: form.entityType === 'individual' && employer ? employer.name : undefined,
      idDocument:
        form.entityType === 'individual' && (hasIdData || liveEditingParty?.idDocument)
          ? {
              ...(liveEditingParty?.idDocument || {}),
              docType: form.idDocType,
              number: form.idDocNumber.trim(),
              issuingCountry: form.idDocIssuingCountry.trim().toUpperCase() || 'PT',
              issuingEntity: form.idDocIssuingEntity.trim() || undefined,
              issueDate: form.idDocIssueDate.trim() || undefined,
              expiryDate: form.idDocNoExpiry ? undefined : form.idDocExpiryDate.trim() || undefined,
              noExpiry: docTypeAllowsNoExpiry(form.idDocType) ? form.idDocNoExpiry : false,
            }
          : undefined,
      drivingLicense:
        form.entityType === 'individual' && (hasLicData || liveEditingParty?.drivingLicense)
          ? {
              ...(liveEditingParty?.drivingLicense || {}),
              number: form.licNumber.trim(),
              issuingCountry: form.licIssuingCountry.trim().toUpperCase() || 'PT',
              issueDate: form.licIssueDate.trim() || undefined,
              expiryDate: form.licExpiryDate.trim() || undefined,
              categories: form.licCategories.map((c) => c.category),
              categoriesDetailed: form.licCategories,
              restrictions: form.licRestrictions.trim() || undefined,
            }
          : undefined,
      supplierProfile: form.profiles.includes('supplier')
        ? {
            category: form.supplierCategory,
            paymentTerms: form.supplierPaymentTerms.trim() || '30 dias',
            rating: form.supplierRating,
          }
        : undefined,
      driverProfile: form.profiles.includes('driver')
        ? {
            ...(liveEditingParty?.driverProfile || {}),
            uberDriverId: form.uberDriverId.trim() || undefined,
            boltDriverId: form.boltDriverId.trim() || undefined,
            uberEatsDriverId: form.uberEatsDriverId.trim() || undefined,
            billingModel:
              form.billingModel === 'fixed_weekly' || form.billingModel === 'slot_fee'
                ? 'rent'
                : form.billingModel,
            weeklyRentAmount: Number(form.weeklyRentAmount) || 0,
            safCommissionPercent: Number(form.safCommissionPercent) || 0,
          }
        : undefined,
      linkedClientId: liveEditingParty?.linkedClientId,
      linkedSupplierId: liveEditingParty?.linkedSupplierId,
      notes:
        mergeRgpdStampIntoNotes(
          form.notes,
          rgpdConsent,
          activeCompany,
          form.profiles
            .map((p) => (p === 'client' ? 'Cliente' : p === 'driver' ? 'Motorista' : 'Fornecedor'))
            .join('/') || 'Entidade'
        ).slice(0, 1780) || undefined,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!form.name.trim()) {
      setFeedback({ type: 'err', msg: 'Indique o nome completo ou denominação social.' });
      return;
    }
    if (form.profiles.length === 0) {
      setFeedback({ type: 'err', msg: 'Selecione pelo menos um perfil ativo.' });
      return;
    }
    if (form.taxId.trim() && !taxValidation.valid) {
      setFeedback({ type: 'err', msg: taxValidation.reason || 'NIF/NIPC inválido.' });
      return;
    }
    if (form.postalCode.trim() && !postalValidation.valid) {
      setFeedback({ type: 'err', msg: postalValidation.reason || 'Código postal inválido.' });
      return;
    }
    if (duplicateMatch) {
      setFeedback({
        type: 'err',
        msg: `Já existe uma ficha com este NIF/NIPC (${duplicateMatch.name}). Utilize o botão "Adicionar perfil à ficha existente" abaixo.`,
      });
      return;
    }

    setSaving(true);
    try {
      const payload = buildPartyPayloadFromForm();
      const savedId = await saveParty(payload, liveEditingParty?.id);
      const updated = parties.find((p) => p.id === savedId);
      if (updated) setEditingParty(updated);
      else if (!liveEditingParty) {
        setEditingParty({ ...payload, id: savedId, ownerId: '' });
      }
      setFeedback({
        type: 'ok',
        msg: 'Ficha guardada e sincronizada com Clientes, Fornecedores e Motoristas. Contratos já assinados e faturas emitidas mantêm os seus dados históricos intactos.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao guardar ficha.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddProfilesToDuplicate = async () => {
    if (!duplicateMatch) return;
    setSaving(true);
    setFeedback(null);
    try {
      const mergedProfiles = Array.from(new Set([...duplicateMatch.profiles, ...form.profiles])).filter((p) =>
        duplicateMatch.entityType === 'company' ? p !== 'driver' : true
      );
      let lastId = duplicateMatch.id;
      for (const prof of mergedProfiles) {
        if (!duplicateMatch.profiles.includes(prof)) {
          lastId = await addProfileToExistingParty(duplicateMatch.id, prof, {
            phone: duplicateMatch.phone || form.phone.trim() || undefined,
            email: duplicateMatch.email || form.email.trim() || undefined,
          });
        }
      }
      const nextTarget = parties.find((p) => p.id === lastId) || {
        ...duplicateMatch,
        profiles: mergedProfiles,
      };
      setEditingParty(nextTarget);
      setForm(partyToForm(nextTarget, activeCompany.country || 'PT'));
      setRgpdConsent(parseRgpdConsentFromNotes(nextTarget.notes));
      setFeedback({
        type: 'ok',
        msg: `Perfil adicionado à ficha existente "${duplicateMatch.name}" sem duplicar o NIF/NIPC.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Não foi possível adicionar o perfil à ficha existente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAttachment = async (
    documentKind: 'id_document' | 'driving_license',
    side: 'front' | 'back',
    file?: File
  ) => {
    if (!file || !liveEditingParty) {
      setFeedback({
        type: 'err',
        msg: 'Guarde primeiro a ficha principal antes de anexar imagens privadas dos documentos.',
      });
      return;
    }
    setFeedback(null);
    try {
      const { dataUrl, mimeType } = await compressFileToDataUrl(file);
      await savePartyAttachment({
        partyId: liveEditingParty.id,
        documentKind,
        side,
        fileName: file.name,
        mimeType,
        dataUrl,
      });
      setFeedback({
        type: 'ok',
        msg: `Anexo privado (${side === 'front' ? 'Frente' : 'Verso'}) carregado e protegido por controlo de permissões.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao carregar anexo privado.',
      });
    }
  };

  const handleOpenAttachment = async (attachmentId?: string) => {
    if (!attachmentId || !liveEditingParty) return;
    setFeedback(null);
    setLoadingAttachment(true);
    try {
      const att = await openPartyAttachmentSecure(liveEditingParty.id, attachmentId);
      setPreviewAttachment(att);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Acesso negado ao anexo privado.',
      });
    } finally {
      setLoadingAttachment(false);
    }
  };

  const handleValidateDocument = async (
    documentKind: 'id_document' | 'driving_license',
    validated: boolean
  ) => {
    if (!liveEditingParty) return;
    setValidatingDoc(documentKind);
    setFeedback(null);
    try {
      await validatePartyDocument(liveEditingParty.id, documentKind, validated, validationNotes);
      setValidationNotes('');
      setFeedback({
        type: 'ok',
        msg: `${documentKind === 'id_document' ? 'Documento de Identificação' : 'Carta de Condução'} ${
          validated ? 'validado' : 'marcado como não validado'
        } com registo de auditoria no servidor.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao validar documento.',
      });
    } finally {
      setValidatingDoc(null);
    }
  };

  const handleArchive = async (party: Party) => {
    if (!canDelete) return;
    try {
      await archiveParty(party.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao arquivar ficha.',
      });
    }
  };

  const handleExportCsv = () => {
    if (!canExport) return;
    const headers = [
      'Código',
      'Tipo',
      'Nome',
      'Perfis',
      'NIF/NIPC',
      'Morada',
      'Código Postal',
      'Localidade',
      'País',
      'Telefone',
      'Email',
      'Estado Doc ID',
      'Estado Carta',
    ];
    const rows = filteredParties.map((p) => {
      const comp = complianceMap.get(p.id);
      return [
        p.partyCode || p.id,
        p.entityType === 'company' ? 'Empresa' : 'Pessoa Singular',
        p.name,
        p.profiles.join('+'),
        p.taxId || '',
        formatStructuredAddress(p.address),
        p.address?.postalCode || '',
        p.address?.city || '',
        p.address?.country || 'PT',
        p.phone || '',
        p.email || '',
        p.entityType === 'individual' ? statusBadgeStyle(comp?.idDocument.status || 'missing').label : 'N/A',
        p.entityType === 'individual' ? statusBadgeStyle(comp?.drivingLicense.status || 'missing').label : 'N/A',
      ]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(';');
    });
    const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SAF_Pessoas_e_Empresas_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmLegacyMerge = async (group: LegacyDuplicateGroup) => {
    setMergingKey(group.key);
    try {
      const primaryClient = group.clients[0];
      const primarySupplier = group.suppliers[0];
      const primaryParty = group.parties[0];
      const profiles = new Set<PartyProfileType>();
      if (primaryParty) primaryParty.profiles.forEach((p) => profiles.add(p));
      if (primaryClient) {
        if (primaryClient.type === 'both') {
          profiles.add('client');
          profiles.add('driver');
        } else if (primaryClient.type === 'driver') {
          profiles.add('driver');
        } else {
          profiles.add('client');
        }
      }
      if (primarySupplier) profiles.add('supplier');

      const entityType: PartyEntityType =
        primaryParty?.entityType ||
        (primaryClient?.entityKind === 'company' ? 'company' : undefined) ||
        (/^(5|6|7|9)/.test(group.taxId) ? 'company' : 'individual');

      const mergedProfiles = Array.from(profiles).filter((p) => (entityType === 'company' ? p !== 'driver' : true));

      await mergeLegacyDuplicates(group, {
        partyCode: primaryParty?.partyCode || primaryClient?.clientCode || primarySupplier?.code,
        entityType,
        profiles: mergedProfiles.length > 0 ? mergedProfiles : ['client'],
        status: 'active',
        name: primaryParty?.name || primaryClient?.name || primarySupplier?.name || 'Entidade Unificada',
        taxId: group.taxId,
        address: {
          street: primaryParty?.address?.street || primaryClient?.address || primarySupplier?.address || '',
          number: primaryParty?.address?.number || primaryClient?.streetNumber || primarySupplier?.streetNumber,
          complement:
            primaryParty?.address?.complement || primaryClient?.addressComplement || primarySupplier?.addressComplement,
          postalCode: primaryParty?.address?.postalCode || primaryClient?.postalCode || primarySupplier?.postalCode || '',
          city: primaryParty?.address?.city || primaryClient?.city || primarySupplier?.city || '',
          country: group.country || 'PT',
        },
        phone: primaryParty?.phone || primaryClient?.phone || primarySupplier?.phone,
        whatsapp: primaryParty?.whatsapp || primaryClient?.whatsapp,
        email: primaryParty?.email || primaryClient?.email || primarySupplier?.email,
        primaryContactName:
          primaryParty?.primaryContactName || primaryClient?.primaryContactName || primarySupplier?.contactPerson,
        iban: primaryParty?.iban || primaryClient?.iban || primarySupplier?.iban,
        idDocument:
          primaryParty?.idDocument ||
          (primaryClient?.idDocument
            ? {
                docType: (primaryClient.idDocument.docType as 'CC' | 'Passaporte' | 'Título de Residência' | 'BI' | 'Outro') || 'CC',
                number: primaryClient.idDocument.number || '',
                issuingCountry: primaryClient.idDocument.issuingCountry || 'PT',
                issueDate: primaryClient.idDocument.issueDate,
                expiryDate: primaryClient.idDocument.expiryDate,
                noExpiry: (primaryClient.idDocument as { noExpiry?: boolean }).noExpiry,
              }
            : undefined),
        drivingLicense:
          primaryParty?.drivingLicense ||
          (primaryClient?.drivingLicense
            ? {
                number: primaryClient.drivingLicense.number || primaryClient.licenseNumber || '',
                issuingCountry: primaryClient.drivingLicense.issuingCountry || 'PT',
                issueDate: primaryClient.drivingLicense.issueDate,
                expiryDate: primaryClient.drivingLicense.expiryDate || primaryClient.licenseExpiry,
                categories: ['B'],
                categoriesDetailed: [{ category: 'B', expiryDate: primaryClient.drivingLicense.expiryDate || primaryClient.licenseExpiry }],
              }
            : undefined),
        supplierProfile: primarySupplier
          ? {
              category: primarySupplier.category,
              paymentTerms: primarySupplier.paymentTerms,
              rating: primarySupplier.rating,
            }
          : primaryParty?.supplierProfile,
        driverProfile: primaryParty?.driverProfile || (primaryClient?.tvdeProfile as Party['driverProfile']),
        linkedClientId: primaryClient?.id || primaryParty?.linkedClientId,
        linkedSupplierId: primarySupplier?.id || primaryParty?.linkedSupplierId,
        notes: [primaryParty?.notes, primaryClient?.notes, primarySupplier?.notes].filter(Boolean).join(' | ') || undefined,
      });
    } finally {
      setMergingKey(null);
    }
  };

  // Linked cross-module records for Tab 3 (Ligações & Histórico)
  const linkedSummary = useMemo(() => {
    if (!liveEditingParty) return null;
    const cid = liveEditingParty.linkedClientId;
    const sid = liveEditingParty.linkedSupplierId;
    const partyContracts = cid ? contracts.filter((c) => c.clientId === cid) : [];
    const partyInvoices = cid ? invoices.filter((i) => i.clientId === cid) : [];
    const partyTransactions = cid ? transactions.filter((t) => t.clientId === cid) : [];
    const partyOrders = sid ? purchaseOrders.filter((o) => o.supplierId === sid) : [];
    const partySupInvoices = sid ? supplierInvoices.filter((si) => si.supplierId === sid) : [];
    const partyAssignments = cid ? driverAssignments.filter((a) => a.driverId === cid) : [];
    const partySettlements = cid ? driverSettlements.filter((s) => s.driverId === cid) : [];
    const partyAudit = auditLogs.filter(
      (a) =>
        a.recordId === liveEditingParty.id ||
        (cid && a.recordId === cid) ||
        (sid && a.recordId === sid)
    );
    return {
      partyContracts,
      partyInvoices,
      partyTransactions,
      partyOrders,
      partySupInvoices,
      partyAssignments,
      partySettlements,
      partyAudit: partyAudit.slice(0, 20),
    };
  }, [
    liveEditingParty,
    contracts,
    invoices,
    transactions,
    purchaseOrders,
    supplierInvoices,
    driverAssignments,
    driverSettlements,
    auditLogs,
  ]);

  const liveCompliance = liveEditingParty
    ? evaluatePartyCompliance(liveEditingParty, undefined, alertDays)
    : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
              <Contact className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                Pessoas e Empresas
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Cadastro único integrado com Clientes, Fornecedores e Motoristas · Documentos & Validações RBAC
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {legacyDuplicateGroups.length > 0 && (
            <button
              onClick={() => setDuplicatesModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-semibold hover:bg-amber-500/25 transition"
            >
              <GitMerge className="w-4 h-4" />
              Rever Duplicados ({legacyDuplicateGroups.length})
            </button>
          )}
          {canExport && (
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          )}
          {canCreate && (
            <button
              onClick={() => openNewModal()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              Nova Ficha
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <button
          onClick={() => {
            setProfileFilter('all');
            setDocStatusFilter('all');
          }}
          className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/40 transition"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total Fichas</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.total}</p>
        </button>
        <button
          onClick={() => setProfileFilter(profileFilter === 'client' ? 'all' : 'client')}
          className={`text-left p-4 rounded-2xl border transition ${
            profileFilter === 'client'
              ? 'bg-sky-500/10 border-sky-500/40'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-sky-500/40'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">Clientes</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.clientsCount}</p>
        </button>
        <button
          onClick={() => setProfileFilter(profileFilter === 'supplier' ? 'all' : 'supplier')}
          className={`text-left p-4 rounded-2xl border transition ${
            profileFilter === 'supplier'
              ? 'bg-violet-500/10 border-violet-500/40'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-violet-500/40'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-400">
            Fornecedores
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.suppliersCount}</p>
        </button>
        <button
          onClick={() => setProfileFilter(profileFilter === 'driver' ? 'all' : 'driver')}
          className={`text-left p-4 rounded-2xl border transition ${
            profileFilter === 'driver'
              ? 'bg-emerald-500/10 border-emerald-500/40'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Motoristas
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.driversCount}</p>
        </button>
        <button
          onClick={() => setDocStatusFilter(docStatusFilter === 'expired' ? 'all' : 'expired')}
          className={`text-left p-4 rounded-2xl border transition ${
            docStatusFilter === 'expired'
              ? 'bg-rose-500/10 border-rose-500/40'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-rose-500/40'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            Alertas Docs
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.alertDocsCount}</p>
        </button>
        <button
          onClick={() => setDuplicatesModalOpen(true)}
          className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500/40 transition"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Duplicados
          </p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{kpis.duplicatesCount}</p>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por nome, NIF/NIPC, código postal (ex: 4700-001) ou telefone..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/50"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={profileFilter}
            onChange={(e) => setProfileFilter(e.target.value as 'all' | PartyProfileType)}
            className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="all">Todos os Perfis</option>
            <option value="client">Cliente</option>
            <option value="supplier">Fornecedor</option>
            <option value="driver">Motorista</option>
          </select>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value as 'all' | PartyEntityType)}
            className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="all">Singular e Empresa</option>
            <option value="individual">Pessoa Singular</option>
            <option value="company">Empresa</option>
          </select>
          <select
            value={docStatusFilter}
            onChange={(e) => setDocStatusFilter(e.target.value as 'all' | PartyDocumentStatus)}
            className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="all">Estado Documental: Todos</option>
            <option value="valid">Válido</option>
            <option value="expiring">A vencer ({alertDays.join('/')}d)</option>
            <option value="expired">Vencido</option>
            <option value="missing">Em falta</option>
          </select>
        </div>
      </div>

      {/* Directory Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-3">Entidade</th>
                <th className="px-4 py-3">Perfis Ativos</th>
                <th className="px-4 py-3">NIF / NIPC</th>
                <th className="px-4 py-3">Morada & CP</th>
                <th className="px-4 py-3">Contacto</th>
                <th className="px-4 py-3">Documentos (ID / Carta)</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
              {filteredParties.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                    Nenhuma ficha encontrada com os filtros atuais.
                  </td>
                </tr>
              ) : (
                filteredParties.map((party) => {
                  const comp = complianceMap.get(party.id);
                  const idBadge = statusBadgeStyle(comp?.idDocument.status || 'missing');
                  const licBadge = statusBadgeStyle(comp?.drivingLicense.status || 'missing');
                  const isSupplierOnly =
                    party.profiles.length === 1 && party.profiles[0] === 'supplier';
                  const taxCheck = party.taxId
                    ? validateTaxId(party.taxId, party.address?.country || 'PT', party.entityType)
                    : { valid: true };

                  return (
                    <tr
                      key={party.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              party.entityType === 'company'
                                ? 'bg-indigo-500/15 text-indigo-500'
                                : 'bg-amber-500/15 text-amber-500'
                            }`}
                          >
                            {party.entityType === 'company' ? (
                              <Building2 className="w-4 h-4" />
                            ) : (
                              <User className="w-4 h-4" />
                            )}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{party.name}</span>
                              {party.id.startsWith('legacy_') && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                  Legado
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                              <span>{party.partyCode || party.id.slice(0, 10)}</span>
                              <span>·</span>
                              <span>{party.entityType === 'company' ? 'Empresa' : 'Pessoa Singular'}</span>
                              {party.employerCompanyName && (
                                <>
                                  <span>·</span>
                                  <span className="text-indigo-500">{party.employerCompanyName}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1">
                          {party.profiles.includes('client') && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-500/15 text-sky-600 dark:text-sky-400">
                              Cliente
                            </span>
                          )}
                          {party.profiles.includes('supplier') && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-violet-500/15 text-violet-600 dark:text-violet-400">
                              Fornecedor
                            </span>
                          )}
                          {party.profiles.includes('driver') && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              Motorista
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <span>{party.taxId || '—'}</span>
                          {party.taxId &&
                            (taxCheck.valid ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                            ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 max-w-[230px]">
                        <div className="truncate">{formatStructuredAddress(party.address) || '—'}</div>
                        <div className="text-[11px] text-slate-400">
                          {[party.address?.postalCode, party.address?.city, party.address?.country]
                            .filter(Boolean)
                            .join(' · ') || 'Sem código postal'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                        <div>{party.phone || '—'}</div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[170px]">
                          {party.email || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {party.entityType === 'company' ? (
                          <span className="text-[11px] text-slate-400">N/A (Empresa)</span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <button
                              onClick={() => openEditModal(party, 'documents')}
                              className="inline-flex items-center gap-1.5 text-left"
                            >
                              <span className="text-[10px] font-semibold text-slate-400 w-9">ID:</span>
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${idBadge.cls}`}>
                                {idBadge.label}
                              </span>
                              {party.idDocument?.validation?.validated && (
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                              )}
                            </button>
                            <button
                              onClick={() => openEditModal(party, 'documents')}
                              className="inline-flex items-center gap-1.5 text-left"
                            >
                              <span className="text-[10px] font-semibold text-slate-400 w-9">Carta:</span>
                              {isSupplierOnly && !party.drivingLicense?.number ? (
                                <span className="text-[10px] text-slate-400">Não exigida (Fornecedor)</span>
                              ) : (
                                <>
                                  <span
                                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${licBadge.cls}`}
                                  >
                                    {licBadge.label}
                                  </span>
                                  {party.drivingLicense?.validation?.validated && (
                                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                                  )}
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openEditModal(party, 'general')}
                            className="p-2 rounded-lg text-slate-500 hover:text-amber-500 hover:bg-amber-500/10 transition"
                            title="Abrir ficha"
                          >
                            {canEdit ? <Edit3 className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                          {party.entityType === 'individual' && (
                            <button
                              onClick={() => openEditModal(party, 'documents')}
                              className="p-2 rounded-lg text-slate-500 hover:text-sky-500 hover:bg-sky-500/10 transition"
                              title="Documentos e Carta de Condução"
                            >
                              <IdCard className="w-4 h-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => handleArchive(party)}
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition"
                              title="Arquivar ficha"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Main Party Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {liveEditingParty ? liveEditingParty.name : 'Nova Ficha — Pessoas e Empresas'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {liveEditingParty
                    ? `${liveEditingParty.partyCode || liveEditingParty.id} · Alterações de morada aplicam-se a novos contratos/faturas preservando documentos já assinados.`
                    : 'Registo unificado com validação de NIF/NIPC, código postal e deteção de duplicados.'}
                </p>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto">
              <button
                onClick={() => setActiveTab('general')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                  activeTab === 'general'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Dados Gerais & Perfis
              </button>
              {form.entityType === 'individual' && (
                <button
                  onClick={() => setActiveTab('documents')}
                  className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                    activeTab === 'documents'
                      ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <IdCard className="w-3.5 h-3.5" />
                  Documentos (ID & Carta)
                </button>
              )}
              {liveEditingParty && (
                <>
                  {(liveEditingParty.profiles.includes('driver') || form.profiles.includes('driver')) && (
                    <button
                      onClick={() => setActiveTab('driver_ledger')}
                      className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                        activeTab === 'driver_ledger'
                          ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                          : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Receitas e Despesas
                    </button>
                  )}
                  <button
                    onClick={() => setActiveTab('history')}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                      activeTab === 'history'
                        ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    Ligações & Histórico
                  </button>
                  <button
                    onClick={() => setActiveTab('audit')}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                      activeTab === 'audit'
                        ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Histórico de alterações
                  </button>
                </>
              )}
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {feedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {feedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{feedback.msg}</span>
                </div>
              )}

              {/* TAB 1: GENERAL */}
              {activeTab === 'general' && (
                <form id="party-main-form" onSubmit={handleSave} className="space-y-5">
                  {/* Entity type & Active profiles */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                        Tipo de Entidade
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleEntityTypeChange('individual')}
                          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition ${
                            form.entityType === 'individual'
                              ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <User className="w-4 h-4" />
                          Pessoa Singular
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEntityTypeChange('company')}
                          className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition ${
                            form.entityType === 'company'
                              ? 'bg-indigo-500/15 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <Building2 className="w-4 h-4" />
                          Empresa
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                        Perfis Ativos nesta Ficha
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'client', label: 'Cliente', icon: UserCheck },
                            { id: 'supplier', label: 'Fornecedor', icon: Truck },
                            { id: 'driver', label: 'Motorista', icon: Car },
                          ] as const
                        ).map((prof) => {
                          const disabled = form.entityType === 'company' && prof.id === 'driver';
                          const active = form.profiles.includes(prof.id);
                          const Icon = prof.icon;
                          return (
                            <button
                              key={prof.id}
                              type="button"
                              disabled={disabled}
                              onClick={() => handleToggleProfile(prof.id)}
                              className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                                disabled
                                  ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400'
                                  : active
                                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              {prof.label}
                            </button>
                          );
                        })}
                      </div>
                      {form.entityType === 'company' && (
                        <p className="text-[11px] text-slate-400 mt-1.5">
                          Empresas podem ser Clientes e/ou Fornecedoras e ter motoristas individuais associados abaixo.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Name & NIF/NIPC */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        {form.entityType === 'company' ? 'Denominação Social *' : 'Nome Completo *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                        placeholder={form.entityType === 'company' ? 'Ex: Transportes do Minho, Lda.' : 'Ex: João Pedro Silva'}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        {form.entityType === 'company' ? 'NIPC (Empresa)' : 'NIF (Pessoa Singular)'}
                      </label>
                      <input
                        type="text"
                        value={form.taxId}
                        onChange={(e) => setForm((f) => ({ ...f, taxId: e.target.value }))}
                        placeholder={form.entityType === 'company' ? '509123456' : '245123456'}
                        className={`w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border text-sm font-mono text-slate-900 dark:text-white ${
                          form.taxId.trim()
                            ? taxValidation.valid
                              ? 'border-emerald-500/60'
                              : 'border-rose-500'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                      {form.taxId.trim() && (
                        <p
                          className={`text-[11px] mt-1 ${
                            taxValidation.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                          }`}
                        >
                          {taxValidation.valid
                            ? `✓ ${form.entityType === 'company' ? 'NIPC' : 'NIF'} válido`
                            : taxValidation.reason}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Live Duplicate Match Banner */}
                  {duplicateMatch && (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <p className="font-bold text-amber-800 dark:text-amber-200">
                            NIF/NIPC já registado em "{duplicateMatch.name}"
                          </p>
                          <p className="text-amber-700/80 dark:text-amber-300/80 mt-0.5">
                            Perfis atuais: {duplicateMatch.profiles.join(', ')}. Evite duplicar o cadastro adicionando o novo perfil diretamente à ficha existente.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleAddProfilesToDuplicate}
                        className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold whitespace-nowrap transition"
                      >
                        Adicionar perfil à ficha existente
                      </button>
                    </div>
                  )}

                  {/* Structured Address */}
                  <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Morada Estruturada
                      </h3>
                      {postalLookupMsg && <span className="text-[11px] text-amber-600 dark:text-amber-400">{postalLookupMsg}</span>}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                      <div className="md:col-span-3">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Morada (Rua / Avenida)</label>
                        <input
                          type="text"
                          value={form.street}
                          onChange={(e) => setForm((f) => ({ ...f, street: e.target.value }))}
                          placeholder="Rua da Liberdade"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Número</label>
                        <input
                          type="text"
                          value={form.number}
                          onChange={(e) => setForm((f) => ({ ...f, number: e.target.value }))}
                          placeholder="120"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Complemento</label>
                        <input
                          type="text"
                          value={form.complement}
                          onChange={(e) => setForm((f) => ({ ...f, complement: e.target.value }))}
                          placeholder="2º Esq. / Loja B"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Código Postal</label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={form.postalCode}
                            onChange={(e) => setForm((f) => ({ ...f, postalCode: e.target.value }))}
                            placeholder="4700-001"
                            className={`w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border text-sm font-mono text-slate-900 dark:text-white ${
                              form.postalCode.trim()
                                ? postalValidation.valid
                                  ? 'border-emerald-500/60'
                                  : 'border-rose-500'
                                : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                          {form.country === 'PT' && (
                            <button
                              type="button"
                              onClick={handlePostalLookup}
                              className="px-2.5 py-2 rounded-lg bg-slate-200 dark:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-500 hover:text-slate-950 transition"
                              title="Procurar localidade pelo Código Postal PT"
                            >
                              CTT
                            </button>
                          )}
                        </div>
                        {form.postalCode.trim() && !postalValidation.valid && (
                          <p className="text-[11px] text-rose-500 mt-1">{postalValidation.reason}</p>
                        )}
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">Localidade</label>
                        <input
                          type="text"
                          value={form.city}
                          onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                          placeholder="Braga"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-500 mb-1">País</label>
                        <select
                          value={form.country}
                          onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="PT">Portugal (PT)</option>
                          <option value="ES">Espanha (ES)</option>
                          <option value="FR">França (FR)</option>
                          <option value="BR">Brasil (BR)</option>
                          <option value="UK">Reino Unido (UK)</option>
                          <option value="DE">Alemanha (DE)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Contact Details */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Telefone
                      </label>
                      <input
                        type="text"
                        value={form.phone}
                        onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                        placeholder="+351 912 345 678"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                        placeholder="contacto@exemplo.pt"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Contacto Principal
                      </label>
                      <input
                        type="text"
                        value={form.primaryContactName}
                        onChange={(e) => setForm((f) => ({ ...f, primaryContactName: e.target.value }))}
                        placeholder="Nome do responsável"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <SmartIbanInput
                      label="IBAN Inteligente"
                      value={form.iban}
                      onChange={(iban) => setForm((f) => ({ ...f, iban }))}
                      placeholder="PT50 0000 0000 0000 0000 0000 0"
                    />
                  </div>

                  {/* Individual Extra Fields: Employer Company */}
                  {form.entityType === 'individual' && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <NationalitySelect
                        label="Nacionalidade"
                        value={form.nationality}
                        onChange={(nationality) => setForm((f) => ({ ...f, nationality }))}
                      />
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Data de Nascimento
                        </label>
                        <input
                          type="date"
                          value={form.birthDate}
                          onChange={(e) => setForm((f) => ({ ...f, birthDate: e.target.value }))}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Empresa Associada (se motorista de empresa)
                        </label>
                        <select
                          value={form.employerCompanyPartyId}
                          onChange={(e) => setForm((f) => ({ ...f, employerCompanyPartyId: e.target.value }))}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="">Independente / Sem empresa</option>
                          {companyParties.map((cp) => (
                            <option key={cp.id} value={cp.id}>
                              {cp.name} {cp.taxId ? `(${cp.taxId})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Company Associated Drivers */}
                  {form.entityType === 'company' && liveEditingParty && (
                    <div className="p-4 rounded-xl bg-indigo-500/5 border border-indigo-500/20 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                            Motoristas Associados a esta Empresa ({associatedDriversForCompany.length})
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Cada motorista tem a sua própria ficha individual com documento de identificação e carta de condução.
                          </p>
                        </div>
                        {canCreate && (
                          <button
                            type="button"
                            onClick={() =>
                              openNewModal({
                                entityType: 'individual',
                                profiles: ['driver'],
                                employerCompanyPartyId: liveEditingParty.id,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white text-xs font-semibold hover:bg-indigo-600 transition"
                          >
                            + Novo Motorista
                          </button>
                        )}
                      </div>
                      {associatedDriversForCompany.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {associatedDriversForCompany.map((drv) => {
                            const drvComp = complianceMap.get(drv.id);
                            const badge = statusBadgeStyle(drvComp?.drivingLicense.status || 'missing');
                            return (
                              <button
                                key={drv.id}
                                type="button"
                                onClick={() => openEditModal(drv, 'documents')}
                                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-left hover:border-indigo-500/50 transition"
                              >
                                <div>
                                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{drv.name}</p>
                                  <p className="text-[11px] text-slate-400">NIF: {drv.taxId || '—'}</p>
                                </div>
                                <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badge.cls}`}>
                                  Carta: {badge.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Supplier Profile Config */}
                  {form.profiles.includes('supplier') && (
                    <div className="p-4 rounded-xl bg-violet-500/5 border border-violet-500/20 grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-violet-700 dark:text-violet-300 mb-1">
                          Categoria de Fornecedor
                        </label>
                        <select
                          value={form.supplierCategory}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, supplierCategory: e.target.value as Supplier['category'] }))
                          }
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        >
                          {SUPPLIER_CATEGORIES.map((sc) => (
                            <option key={sc.value} value={sc.value}>
                              {sc.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-violet-700 dark:text-violet-300 mb-1">
                          Condições de Pagamento
                        </label>
                        <input
                          type="text"
                          value={form.supplierPaymentTerms}
                          onChange={(e) => setForm((f) => ({ ...f, supplierPaymentTerms: e.target.value }))}
                          placeholder="Pronto pagamento / 30 dias"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-violet-700 dark:text-violet-300 mb-1">
                          Avaliação (1 a 5)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={form.supplierRating}
                          onChange={(e) => setForm((f) => ({ ...f, supplierRating: Number(e.target.value) || 4 }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  )}

                  {/* Driver Profile Config */}
                  {form.profiles.includes('driver') && form.entityType === 'individual' && (
                    <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-3">
                      <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        Perfil Motorista TVDE / Plataformas
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">ID Motorista Uber</label>
                          <input
                            type="text"
                            value={form.uberDriverId}
                            onChange={(e) => setForm((f) => ({ ...f, uberDriverId: e.target.value }))}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">ID Motorista Bolt</label>
                          <input
                            type="text"
                            value={form.boltDriverId}
                            onChange={(e) => setForm((f) => ({ ...f, boltDriverId: e.target.value }))}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">ID Uber Eats</label>
                          <input
                            type="text"
                            value={form.uberEatsDriverId}
                            onChange={(e) => setForm((f) => ({ ...f, uberEatsDriverId: e.target.value }))}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Modelo TVDE</label>
                          <select
                            value={form.billingModel}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                billingModel: e.target.value as PartyFormState['billingModel'],
                              }))
                            }
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          >
                            <option value="fixed_weekly">Aluguer Semanal Fixo</option>
                            <option value="commission">Comissão (%)</option>
                            <option value="slot_fee">Taxa SLOT</option>
                            <option value="hybrid">Híbrido</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Aluguer Semanal (€)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={form.weeklyRentAmount}
                            onChange={(e) => setForm((f) => ({ ...f, weeklyRentAmount: Number(e.target.value) || 0 }))}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Comissão SAF (%)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={form.safCommissionPercent}
                            onChange={(e) => setForm((f) => ({ ...f, safCommissionPercent: Number(e.target.value) || 0 }))}
                            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Observações
                    </label>
                    <textarea
                      rows={2}
                      value={form.notes}
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <RgpdConsentBlock
                    value={rgpdConsent}
                    onChange={setRgpdConsent}
                    company={activeCompany}
                    subjectLabel={
                      form.profiles
                        .map((p) => (p === 'client' ? 'Cliente' : p === 'driver' ? 'Motorista' : 'Fornecedor'))
                        .join(' / ') || 'Cliente / Motorista / Fornecedor'
                    }
                    compact
                  />
                </form>
              )}

              {/* TAB 2: DOCUMENTS (INDIVIDUALS ONLY) */}
              {activeTab === 'documents' && form.entityType === 'individual' && (
                <div className="space-y-6">
                  {form.profiles.length === 1 && form.profiles[0] === 'supplier' && (
                    <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-700 dark:text-sky-300 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        Este registo tem apenas o perfil <strong>Fornecedor</strong>. A Carta de Condução não é obrigatória para operar como fornecedor.
                      </span>
                    </div>
                  )}

                  {/* ID Document Section */}
                  <div className="p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <IdCard className="w-5 h-5 text-amber-500" />
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            Documento de Identificação
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            Alertas configurados: {alertDays.join(', ')} dias antes da validade
                          </p>
                        </div>
                      </div>
                      {liveCompliance && (
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                              statusBadgeStyle(liveCompliance.idDocument.status).cls
                            }`}
                          >
                            {statusBadgeStyle(liveCompliance.idDocument.status).label}
                            {liveCompliance.idDocument.daysUntilExpiry !== undefined
                              ? ` (${liveCompliance.idDocument.daysUntilExpiry}d)`
                              : ''}
                          </span>
                          {liveEditingParty?.idDocument?.validation?.validated && (
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-semibold inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Validado
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Tipo de Documento</label>
                        <select
                          value={form.idDocType}
                          onChange={(e) => {
                            const nextType = e.target.value as ClientIdDocumentType;
                            setForm((f) => ({
                              ...f,
                              idDocType: nextType,
                              idDocNoExpiry: docTypeAllowsNoExpiry(nextType) ? f.idDocNoExpiry : false,
                            }));
                          }}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        >
                          {ID_DOC_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Número</label>
                        <input
                          type="text"
                          value={form.idDocNumber}
                          onChange={(e) => setForm((f) => ({ ...f, idDocNumber: e.target.value }))}
                          placeholder="12345678 9 ZX0"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">País Emissor</label>
                        <input
                          type="text"
                          value={form.idDocIssuingCountry}
                          onChange={(e) => setForm((f) => ({ ...f, idDocIssuingCountry: e.target.value }))}
                          placeholder="PT"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data de Emissão</label>
                        <input
                          type="date"
                          value={form.idDocIssueDate}
                          onChange={(e) => setForm((f) => ({ ...f, idDocIssueDate: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data de Validade</label>
                        <input
                          type="date"
                          disabled={form.idDocNoExpiry}
                          value={form.idDocNoExpiry ? '' : form.idDocExpiryDate}
                          onChange={(e) => setForm((f) => ({ ...f, idDocExpiryDate: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white disabled:opacity-50"
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <label
                          className={`inline-flex items-center gap-2 text-xs font-medium ${
                            docTypeAllowsNoExpiry(form.idDocType)
                              ? 'text-slate-700 dark:text-slate-200 cursor-pointer'
                              : 'text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!docTypeAllowsNoExpiry(form.idDocType)}
                            checked={form.idDocNoExpiry}
                            onChange={(e) => setForm((f) => ({ ...f, idDocNoExpiry: e.target.checked }))}
                            className="rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                          />
                          Sem data de validade
                        </label>
                      </div>
                    </div>

                    {/* Private Attachments (ID Document) */}
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {(canEdit || canCreate) && (
                          <>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-amber-500 transition">
                              <Upload className="w-3.5 h-3.5" />
                              Anexar Frente
                              <input
                                type="file"
                                accept="image/*,.pdf"
                                className="hidden"
                                onChange={(e) => handleUploadAttachment('id_document', 'front', e.target.files?.[0])}
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-amber-500 transition">
                              <Upload className="w-3.5 h-3.5" />
                              Anexar Verso
                              <input
                                type="file"
                                accept="image/*,.pdf"
                                className="hidden"
                                onChange={(e) => handleUploadAttachment('id_document', 'back', e.target.files?.[0])}
                              />
                            </label>
                          </>
                        )}
                        {canViewAttachments ? (
                          <>
                            {liveEditingParty?.idDocument?.frontAttachmentId && (
                              <button
                                type="button"
                                disabled={loadingAttachment}
                                onClick={() => handleOpenAttachment(liveEditingParty.idDocument?.frontAttachmentId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/25"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver Frente
                              </button>
                            )}
                            {liveEditingParty?.idDocument?.backAttachmentId && (
                              <button
                                type="button"
                                disabled={loadingAttachment}
                                onClick={() => handleOpenAttachment(liveEditingParty.idDocument?.backAttachmentId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/25"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver Verso
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[11px] font-medium text-slate-500">
                            <Lock className="w-3.5 h-3.5" />
                            Anexos privados restritos (requer permissão Ver Anexos)
                          </span>
                        )}
                      </div>

                      {/* Validation Action (ID) */}
                      <div className="flex items-center gap-2">
                        {liveEditingParty?.idDocument?.validation?.validatedBy && (
                          <span className="text-[11px] text-slate-500">
                            {liveEditingParty.idDocument.validation.validated ? 'Validado' : 'Revogado'} por{' '}
                            <strong>{liveEditingParty.idDocument.validation.validatedBy}</strong>
                          </span>
                        )}
                        {canValidateDocs && liveEditingParty && (
                          <button
                            type="button"
                            disabled={validatingDoc === 'id_document'}
                            onClick={() =>
                              handleValidateDocument(
                                'id_document',
                                !liveEditingParty.idDocument?.validation?.validated
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold transition"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            {liveEditingParty.idDocument?.validation?.validated
                              ? 'Revogar Validação'
                              : 'Validar Documento'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Driving License Section */}
                  <div className="p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Car className="w-5 h-5 text-emerald-500" />
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            Carta de Condução
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            Obrigatória e válida na data de entrega da viatura ou atribuição a motorista
                          </p>
                        </div>
                      </div>
                      {liveCompliance && (
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                              statusBadgeStyle(liveCompliance.drivingLicense.status).cls
                            }`}
                          >
                            {statusBadgeStyle(liveCompliance.drivingLicense.status).label}
                            {liveCompliance.drivingLicense.daysUntilExpiry !== undefined
                              ? ` (${liveCompliance.drivingLicense.daysUntilExpiry}d)`
                              : ''}
                          </span>
                          {liveEditingParty?.drivingLicense?.validation?.validated && (
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-semibold inline-flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Validada
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Número da Carta</label>
                        <input
                          type="text"
                          value={form.licNumber}
                          onChange={(e) => setForm((f) => ({ ...f, licNumber: e.target.value }))}
                          placeholder="BR-1234567"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">País Emissor</label>
                        <input
                          type="text"
                          value={form.licIssuingCountry}
                          onChange={(e) => setForm((f) => ({ ...f, licIssuingCountry: e.target.value }))}
                          placeholder="PT"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data de Emissão</label>
                        <input
                          type="date"
                          value={form.licIssueDate}
                          onChange={(e) => setForm((f) => ({ ...f, licIssueDate: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Data de Validade</label>
                        <input
                          type="date"
                          value={form.licExpiryDate}
                          onChange={(e) => setForm((f) => ({ ...f, licExpiryDate: e.target.value }))}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Categories & Per-category expiry */}
                    <div className="space-y-2.5">
                      <label className="block text-[11px] font-semibold text-slate-500">
                        Categorias Habilitadas e Validades por Categoria
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {DRIVING_LICENSE_CATEGORIES.map((cat) => {
                          const selected = form.licCategories.some((c) => c.category === cat);
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => handleToggleLicenseCategory(cat)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                                selected
                                  ? 'bg-emerald-500 text-white border-emerald-500'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500/50'
                              }`}
                            >
                              {cat}
                            </button>
                          );
                        })}
                      </div>
                      {form.licCategories.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                          {form.licCategories.map((entry) => (
                            <div
                              key={entry.category}
                              className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            >
                              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                Cat. {entry.category}
                              </span>
                              <input
                                type="date"
                                value={entry.expiryDate || ''}
                                onChange={(e) => handleCategoryExpiryChange(entry.category, e.target.value)}
                                className="mt-1 w-full text-xs bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Restrições / Códigos (ex: 01.01 óculos, 997 averbamento Grupo 2 TVDE)
                      </label>
                      <input
                        type="text"
                        value={form.licRestrictions}
                        onChange={(e) => setForm((f) => ({ ...f, licRestrictions: e.target.value }))}
                        placeholder="01.01, Grupo 2 TVDE"
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    {/* Private Attachments (Driving License) */}
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {(canEdit || canCreate) && (
                          <>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-emerald-500 transition">
                              <Upload className="w-3.5 h-3.5" />
                              Anexar Frente
                              <input
                                type="file"
                                accept="image/*,.pdf"
                                className="hidden"
                                onChange={(e) => handleUploadAttachment('driving_license', 'front', e.target.files?.[0])}
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-emerald-500 transition">
                              <Upload className="w-3.5 h-3.5" />
                              Anexar Verso
                              <input
                                type="file"
                                accept="image/*,.pdf"
                                className="hidden"
                                onChange={(e) => handleUploadAttachment('driving_license', 'back', e.target.files?.[0])}
                              />
                            </label>
                          </>
                        )}
                        {canViewAttachments ? (
                          <>
                            {liveEditingParty?.drivingLicense?.frontAttachmentId && (
                              <button
                                type="button"
                                disabled={loadingAttachment}
                                onClick={() => handleOpenAttachment(liveEditingParty.drivingLicense?.frontAttachmentId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver Frente
                              </button>
                            )}
                            {liveEditingParty?.drivingLicense?.backAttachmentId && (
                              <button
                                type="button"
                                disabled={loadingAttachment}
                                onClick={() => handleOpenAttachment(liveEditingParty.drivingLicense?.backAttachmentId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Ver Verso
                              </button>
                            )}
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-[11px] font-medium text-slate-500">
                            <Lock className="w-3.5 h-3.5" />
                            Anexos privados restritos (requer permissão Ver Anexos)
                          </span>
                        )}
                      </div>

                      {/* Validation Action (License) */}
                      <div className="flex items-center gap-2">
                        {liveEditingParty?.drivingLicense?.validation?.validatedBy && (
                          <span className="text-[11px] text-slate-500">
                            {liveEditingParty.drivingLicense.validation.validated ? 'Validada' : 'Revogada'} por{' '}
                            <strong>{liveEditingParty.drivingLicense.validation.validatedBy}</strong>
                          </span>
                        )}
                        {canValidateDocs && liveEditingParty && (
                          <button
                            type="button"
                            disabled={validatingDoc === 'driving_license'}
                            onClick={() =>
                              handleValidateDocument(
                                'driving_license',
                                !liveEditingParty.drivingLicense?.validation?.validated
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold transition"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            {liveEditingParty.drivingLicense?.validation?.validated
                              ? 'Revogar Validação'
                              : 'Validar Carta'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CROSS-MODULE LINKS & AUDIT HISTORY */}
              {activeTab === 'history' && liveEditingParty && linkedSummary && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500">Contratos</p>
                      <p className="text-xl font-bold text-slate-900 dark:text-white">
                        {linkedSummary.partyContracts.length}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500">Faturas Emitidas</p>
                      <p className="text-xl font-bold text-slate-900 dark:text-white">
                        {linkedSummary.partyInvoices.length}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500">Compras / Faturas Forn.</p>
                      <p className="text-xl font-bold text-slate-900 dark:text-white">
                        {linkedSummary.partyOrders.length + linkedSummary.partySupInvoices.length}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <p className="text-[11px] text-slate-500">Atribuições / Acertos TVDE</p>
                      <p className="text-xl font-bold text-slate-900 dark:text-white">
                        {linkedSummary.partyAssignments.length} / {linkedSummary.partySettlements.length}
                      </p>
                    </div>
                  </div>

                  {linkedSummary.partyContracts.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" />
                        Contratos Ligados a esta Ficha
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {linkedSummary.partyContracts.slice(0, 8).map((ct) => (
                          <div key={ct.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white dark:bg-slate-900">
                            <div>
                              <span className="font-bold text-slate-900 dark:text-white">{ct.contractNumber}</span>
                              <span className="text-slate-400 mx-2">·</span>
                              <span className="text-slate-600 dark:text-slate-300">{ct.vehiclePlate}</span>
                              <span className="text-slate-400 mx-2">·</span>
                              <span className="text-slate-500">
                                {ct.startDate} → {ct.endDate}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {ct.signedAt && (
                                <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">
                                  Assinado (Snapshot Imutável)
                                </span>
                              )}
                              <span className="font-semibold text-slate-700 dark:text-slate-200">{ct.status}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Auditoria de Alterações e Validações
                    </h4>
                    {linkedSummary.partyAudit.length === 0 ? (
                      <p className="text-xs text-slate-400">Sem registos de auditoria recentes para esta ficha.</p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {linkedSummary.partyAudit.map((log) => (
                          <div key={log.id} className="px-3.5 py-2.5 text-xs bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                            <div>
                              <p className="font-semibold text-slate-800 dark:text-slate-100">{log.recordLabel}</p>
                              {log.details && <p className="text-[11px] text-slate-500">{log.details}</p>}
                            </div>
                            <div className="text-right text-[11px] text-slate-400 shrink-0">
                              <p className="font-medium text-slate-600 dark:text-slate-300">{log.actorName}</p>
                              <p>{log.action}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'driver_ledger' && liveEditingParty && (
                <DriverFinancialHistoryTab
                  driverId={liveEditingParty.linkedClientId || liveEditingParty.id}
                  driverName={liveEditingParty.name}
                />
              )}

              {activeTab === 'audit' && liveEditingParty && (
                <RecordAuditHistoryTab
                  module={['parties', 'clients', 'purchasing', 'tvde']}
                  recordId={liveEditingParty.id}
                  recordLabel={liveEditingParty.name}
                  legacyMeta={{
                    updatedByName: liveEditingParty.updatedByName,
                    updatedBy: liveEditingParty.updatedBy,
                    updatedAt: liveEditingParty.updatedAt,
                    createdAt: liveEditingParty.createdAt,
                  }}
                />
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900/80">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Fechar
              </button>
              {(canEdit || canCreate) && activeTab !== 'history' && activeTab !== 'audit' && activeTab !== 'driver_ledger' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => handleSave(e as unknown as React.FormEvent)}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-sm transition disabled:opacity-60"
                >
                  {saving ? 'A guardar...' : liveEditingParty ? 'Guardar Alterações' : 'Criar Ficha Única'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Secure Attachment Preview Modal */}
      {previewAttachment && (
        <div className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{previewAttachment.fileName}</h3>
                <p className="text-[11px] text-slate-500">
                  Carregado por {previewAttachment.uploadedBy} em {previewAttachment.uploadedAt.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              <button
                onClick={() => setPreviewAttachment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 max-h-[75vh] overflow-auto flex items-center justify-center bg-slate-100 dark:bg-slate-950">
              {previewAttachment.mimeType.startsWith('image/') ? (
                <img
                  src={previewAttachment.dataUrl}
                  alt={previewAttachment.fileName}
                  className="max-w-full max-h-[68vh] rounded-lg object-contain"
                />
              ) : (
                <iframe
                  src={previewAttachment.dataUrl}
                  title={previewAttachment.fileName}
                  className="w-full h-[65vh] rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Legacy Duplicates Review & Merge Modal */}
      {duplicatesModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <GitMerge className="w-5 h-5 text-amber-500" />
                  Revisão de Duplicados nos Dados Antigos
                </h3>
                <p className="text-xs text-slate-500">
                  Reveja cada grupo com o mesmo país e NIF/NIPC antes de unificar. Contratos e histórico financeiro são preservados.
                </p>
              </div>
              <button
                onClick={() => setDuplicatesModalOpen(false)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {legacyDuplicateGroups.length === 0 ? (
                <div className="py-10 text-center text-sm text-emerald-600 dark:text-emerald-400 flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-8 h-8" />
                  <span>Não existem duplicados pendentes de revisão por NIF/NIPC.</span>
                </div>
              ) : (
                legacyDuplicateGroups.map((group) => (
                  <div
                    key={group.key}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400 font-mono">
                          {group.country} · NIF/NIPC {group.taxId}
                        </span>
                        <p className="text-[11px] text-slate-500">
                          {group.clients.length} cliente(s)/motorista(s) · {group.suppliers.length} fornecedor(es) ·{' '}
                          {group.parties.length} ficha(s)
                        </p>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={mergingKey === group.key}
                          onClick={() => handleConfirmLegacyMerge(group)}
                          className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition disabled:opacity-50"
                        >
                          {mergingKey === group.key ? 'A unificar...' : 'Aprovar e Unificar'}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {group.clients.map((c) => (
                        <div key={c.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <span className="text-[10px] font-bold uppercase text-sky-500">Cliente/Motorista</span>
                          <p className="font-semibold text-slate-900 dark:text-white">{c.name}</p>
                          <p className="text-[11px] text-slate-500">{c.address || 'Sem morada'} · {c.phone || '—'}</p>
                        </div>
                      ))}
                      {group.suppliers.map((s) => (
                        <div key={s.id} className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <span className="text-[10px] font-bold uppercase text-violet-500">Fornecedor</span>
                          <p className="font-semibold text-slate-900 dark:text-white">{s.name}</p>
                          <p className="text-[11px] text-slate-500">{s.address || 'Sem morada'} · {s.phone || '—'}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
