import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Ban,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Columns2,
  CreditCard,
  Download,
  FileCheck2,
  FileEdit,
  FilePlus2,
  FileText,
  History,
  Lock,
  PenTool,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Video,
} from 'lucide-react';
import { DataTable, ColumnDef } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { SignaturePad } from '../components/SignaturePad';
import { RgpdConsentBlock } from '../components/RgpdConsentBlock';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import {
  LEGAL_VALIDATION_NOTICE,
  interpolateContractBody,
} from '../lib/contractTemplates';
import {
  EMPTY_RGPD_CONSENT,
  buildContractRgpdClause,
  mergeRgpdStampIntoNotes,
  parseRgpdConsentFromNotes,
  stripRgpdStampFromNotes,
  type RgpdConsentState,
} from '../lib/rgpdConsent';
import {
  RENTAL_MODALITIES,
  TEMPLATE_MINUTA_NOTICE,
  buildContractPdfPayload,
  buildSignedContractSnapshot,
  computeRentalPricingAndSchedule,
  computeWeeklyRenewalSchedule,
  evaluateModalityDeliveryReadiness,
  formatIsoPt,
  getCompatibleTemplatesForModality,
  getDefaultTemplateForModality,
  getManagedContractTemplates,
  reconcileTemplateForModality,
  validateContractBeforeGeneration,
} from '../lib/contractsEngine';
import { computeWeeklyDriverSettlementFromRecords } from '../lib/fleetConnectorsEngine';
import { exportContractPDF } from '../lib/exportUtils';
import { isSafeImageSrc } from '../lib/rbac';
import { formatVehicleFuelDisplay } from '../lib/vehicles';
import {
  BillingCycle,
  Client,
  Contract,
  ContractAddendum,
  ContractAdditionalDriver,
  ContractExtraItem,
  ContractStatus,
  ContractSubstitution,
  ContractType,
  DepositStatus,
  ModuleId,
  Party,
  SignatureClassification,
} from '../types/erp';

interface ContractsModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const CONTRACT_TYPE_LABELS: Record<ContractType, string> = {
  rental: 'Aluguer Particular',
  tvde: 'Aluguer TVDE',
  uber_eats: 'Aluguer Uber Eats',
  slot: 'Aluguer SLOT',
  rent_to_own: 'Aluguer c/ Opção de Compra',
  leasing: 'Longa Duração / Leasing',
  comodato: 'Comodato',
  service_agreement: 'Prestação de Serviços',
  tvde_work: 'Trabalho Motorista TVDE',
  sale_warranty: 'Venda c/ Garantia Legal',
  sale_b2b: 'Venda Entre Profissionais',
  sale_commercial_warranty: 'Venda c/ Garantia Comercial',
  pro_resale: 'Repasse Profissional',
  sale_damaged: 'Venda Viatura Avariada',
  trade_in: 'Retoma de Viatura',
  installment_sale: 'Pagamento em Prestações',
  sale_promise: 'Promessa Compra e Venda',
  handover_term: 'Termo Entrega/Devolução',
};

const QUICK_EXTRAS: Array<{ name: string; category: 'service' | 'insurance'; amount: number }> = [
  { name: 'Seguro Super CDW (Redução Franquia)', category: 'insurance', amount: 45 },
  { name: 'Seguro Quebra Isolada de Vidros & Pneus', category: 'insurance', amount: 25 },
  { name: 'Dispositivo Via Verde / Portagens', category: 'service', amount: 15 },
  { name: 'Cadeira de Criança / Isofix', category: 'service', amount: 20 },
  { name: 'Taxa Condutor Adicional', category: 'service', amount: 25 },
  { name: 'Entrega / Recolha Aeroporto', category: 'service', amount: 35 },
];

const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (baseIso: string, days: number) => {
  const d = new Date(`${baseIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return todayIso();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const diffDaysInclusive = (startIso: string, endIso: string): number => {
  const s = new Date(`${startIso}T12:00:00`).getTime();
  const e = new Date(`${endIso}T12:00:00`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.max(1, Math.round((e - s) / 86400000));
};

type FormTab =
  | 'modality'
  | 'parties'
  | 'vehicle'
  | 'financial'
  | 'template'
  | 'substitution'
  | 'inspections'
  | 'settlement'
  | 'audit';

export const ContractsModule: React.FC<ContractsModuleProps> = ({
  initialFilter,
  highlightId,
  onNavigateModule,
}) => {
  const {
    contracts,
    groupContracts,
    vehicles,
    clients,
    groupClients,
    parties,
    groupParties,
    inspections,
    maintenances,
    fleetCardAssignments,
    groupFleetCardAssignments,
    driverSettlements,
    groupIntegrationRecords,
    groupDriverAssignments,
    groupTrafficFinesTolls,
    groupTransactions,
    activeCompany,
    visibleCompanies,
    userProfile,
    language,
    hasPermission,
    getIdToken,
    getNextAutoNumber,
    findContractOverlap,
    checkVehicleInsuranceCoverage,
    checkDriverDocumentsForHandover,
    authorizeInspectionServerAction,
    saveClient,
    saveParty,
    saveContract,
    toggleArchiveContract,
    saveFleetCardAssignment,
    saveDriverSettlement,
    updateIntegrationRecord,
    confirmRentalContract,
    deleteContract,
  } = useErp();

  const t = translations[language];
  const cur = activeCompany.currency || 'EUR';
  const fmtMoney = (v: number) => formatCurrency(v, language, cur);

  const canCreate = hasPermission('contracts', 'create');
  const canEdit = hasPermission('contracts', 'edit');
  const canDelete = hasPermission('contracts', 'delete');
  const canCancel = hasPermission('contracts', 'cancel');
  const canSign = hasPermission('contracts', 'sign');
  const canApplyDiscounts = hasPermission('contracts', 'apply_discounts');
  const canEditPrices = hasPermission('contracts', 'edit_prices');
  const canRefundDeposit = hasPermission('contracts', 'authorize_deposit_refund');

  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'editor'>('list');
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter?.status || 'all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  // Calendar state
  const [calendarStart, setCalendarStart] = useState<string>(todayIso());
  const [calendarSpan, setCalendarSpan] = useState<14 | 30>(14);
  const [calendarSearch, setCalendarSearch] = useState('');

  // Managed versioned contract templates (Particular, TVDE, SLOT + 14 outros + personalizados)
  const managedTemplates = useMemo(
    () => getManagedContractTemplates(activeCompany.contractTemplates || []),
    [activeCompany.contractTemplates]
  );

  // Booking / Rental 5-step Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [formTab, setFormTab] = useState<FormTab>('modality');
  const [editing, setEditing] = useState<Contract | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [templateSwitchNotice, setTemplateSwitchNotice] = useState<string | null>(null);
  const [autoPostFinance, setAutoPostFinance] = useState(true);
  const [showOtherModalities, setShowOtherModalities] = useState(false);

  // Core Booking Form State
  const [contractNumber, setContractNumber] = useState('');
  const [templateId, setTemplateId] = useState(
    getDefaultTemplateForModality(managedTemplates, 'rental')?.id || ''
  );
  const [vehicleId, setVehicleId] = useState('');
  const [vehiclePlateSearch, setVehiclePlateSearch] = useState('');
  const [clientId, setClientId] = useState('');
  const [partyId, setPartyId] = useState('');
  const [contractingOperatorPartyId, setContractingOperatorPartyId] = useState('');
  const [contractingOperatorName, setContractingOperatorName] = useState('');
  const [contractingOperatorTaxId, setContractingOperatorTaxId] = useState('');
  const [primaryDriverPartyId, setPrimaryDriverPartyId] = useState('');
  const [primaryDriverName, setPrimaryDriverName] = useState('');
  const [primaryDriverLicense, setPrimaryDriverLicense] = useState('');
  const [responsibleDriverPartyId, setResponsibleDriverPartyId] = useState('');
  const [responsibleDriverName, setResponsibleDriverName] = useState('');
  const [responsibleDriverLicense, setResponsibleDriverLicense] = useState('');
  const [responsibleDriverTvdeCert, setResponsibleDriverTvdeCert] = useState('');
  const [additionalDrivers, setAdditionalDrivers] = useState<ContractAdditionalDriver[]>([]);
  const [driverWillDrive, setDriverWillDrive] = useState(true);
  const [requiredLicenseCategory, setRequiredLicenseCategory] = useState('B');
  const [type, setType] = useState<ContractType>('rental');
  const [status, setStatus] = useState<ContractStatus>('reserved');
  const [startDate, setStartDate] = useState(todayIso());
  const [startTime, setStartTime] = useState('09:00');
  const [endDate, setEndDate] = useState(addDaysIso(todayIso(), 7));
  const [endTime, setEndTime] = useState('18:00');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('daily');
  const [installmentsCount, setInstallmentsCount] = useState<number>(1);
  const [rateAmount, setRateAmount] = useState(45);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [vatRate, setVatRate] = useState(activeCompany.taxRate ?? 23);
  const [amountPaid, setAmountPaid] = useState(0);
  const [depositAmount, setDepositAmount] = useState(
    activeCompany.depositConfig?.defaultRentalDeposit ?? 300
  );
  const [depositStatus, setDepositStatus] = useState<DepositStatus>('pending');
  const [franchiseAmount, setFranchiseAmount] = useState(500);
  const [paymentTerms, setPaymentTerms] = useState('Pronto pagamento na entrega');
  const [kmPolicy, setKmPolicy] = useState<'limited' | 'unlimited'>('limited');
  const [includedKm, setIncludedKm] = useState(activeCompany.rentalRules?.includedDailyKm ?? 200);
  const [extraKmRate, setExtraKmRate] = useState(activeCompany.rentalRules?.extraKmRate ?? 0.25);
  const [fuelPolicy, setFuelPolicy] = useState(
    activeCompany.rentalRules?.fuelPolicy || 'Cheio / Cheio'
  );
  const [fuelCardProvider, setFuelCardProvider] = useState<'prio' | 'galp'>('prio');
  const [fuelCardNumber, setFuelCardNumber] = useState('');
  const [electricCardNumber, setElectricCardNumber] = useState('');
  const [pickupLocation, setPickupLocation] = useState(activeCompany.city || 'Braga');
  const [returnLocation, setReturnLocation] = useState(activeCompany.city || 'Braga');
  const [autoRenew, setAutoRenew] = useState(false);
  const [autoRenewDays, setAutoRenewDays] = useState(7);
  const [indefiniteDuration, setIndefiniteDuration] = useState(false);
  const [customNextClosingDate, setCustomNextClosingDate] = useState('');
  const [customNextDueDate, setCustomNextDueDate] = useState('');
  // Inline editable Client/Driver snapshot fields (auto-saved back to Client & Party)
  const [clientTaxIdInput, setClientTaxIdInput] = useState('');
  const [clientLicenseInput, setClientLicenseInput] = useState('');
  const [clientIdDocInput, setClientIdDocInput] = useState('');
  const [clientAddressInput, setClientAddressInput] = useState('');
  const [clientPhoneInput, setClientPhoneInput] = useState('');
  const [clientEmailInput, setClientEmailInput] = useState('');
  const [clientIbanInput, setClientIbanInput] = useState('');
  const [clientProfileSaving, setClientProfileSaving] = useState(false);
  const [clientProfileSyncMsg, setClientProfileSyncMsg] = useState<string | null>(null);
  // Embedded Weekly Driver Closing (Fechamento Motorista) state inside Contract
  const [closingWeekStart, setClosingWeekStart] = useState<string>(() =>
    computeWeeklyRenewalSchedule(todayIso(), 'weekly').currentCycleStart
  );
  const [closingWeekEnd, setClosingWeekEnd] = useState<string>(() =>
    computeWeeklyRenewalSchedule(todayIso(), 'weekly').currentCycleEnd
  );
  const [closingSaving, setClosingSaving] = useState(false);
  const [closingMsg, setClosingMsg] = useState<string | null>(null);
  const [assigningIntegrationId, setAssigningIntegrationId] = useState<string | null>(null);
  const [startKm, setStartKm] = useState(0);
  const [endKm, setEndKm] = useState<string>('');
  const [extraDriverName, setExtraDriverName] = useState('');
  const [extraDriverNif, setExtraDriverNif] = useState('');
  const [extraDriverLicense, setExtraDriverLicense] = useState('');
  const [extraDriverPhone, setExtraDriverPhone] = useState('');
  const [additionalItems, setAdditionalItems] = useState<ContractExtraItem[]>([]);
  const [customExtraName, setCustomExtraName] = useState('');
  const [customExtraCategory, setCustomExtraCategory] = useState<'service' | 'insurance'>('service');
  const [customExtraAmount, setCustomExtraAmount] = useState(0);
  const [sourceReservationId, setSourceReservationId] = useState<string | undefined>(undefined);
  const [parentContractId, setParentContractId] = useState<string | undefined>(undefined);
  const [parentContractNumber, setParentContractNumber] = useState<string | undefined>(undefined);
  const [relationKind, setRelationKind] = useState<'addendum' | 'renewal' | undefined>(undefined);

  // Closing / Extra charges
  const [extraHoursCharge, setExtraHoursCharge] = useState(0);
  const [extraKmCharge, setExtraKmCharge] = useState(0);
  const [missingFuelCharge, setMissingFuelCharge] = useState(0);
  const [damagesCharge, setDamagesCharge] = useState(0);
  const [cleaningCharge, setCleaningCharge] = useState(0);
  const [tollsCharge, setTollsCharge] = useState(0);
  const [substitutions, setSubstitutions] = useState<ContractSubstitution[]>([]);
  const [notes, setNotes] = useState('');
  const [contractRgpdConsent, setContractRgpdConsent] = useState<RgpdConsentState>({
    ...EMPTY_RGPD_CONSENT,
  });

  // Substitution inline form inside modal
  const [subVehicleId, setSubVehicleId] = useState('');
  const [subReason, setSubReason] = useState('');
  const [subKmPrev, setSubKmPrev] = useState<string>('');
  const [subKmNew, setSubKmNew] = useState<string>('');

  // Contract Editor & Digital Signature state (Section 10)
  const [selectedContractId, setSelectedContractId] = useState<string>('');
  const [editorTemplateId, setEditorTemplateId] = useState<string>(
    managedTemplates[0]?.id || ''
  );
  const [editorBody, setEditorBody] = useState<string>('');
  const [editorRgpdConsent, setEditorRgpdConsent] = useState<RgpdConsentState>({
    ...EMPTY_RGPD_CONSENT,
  });
  const [editorSigType, setEditorSigType] = useState<SignatureClassification>('drawn_simple');
  const [editorClientSig, setEditorClientSig] = useState<string>('');
  const [editorCompanySig, setEditorCompanySig] = useState<string>('');
  const [editorSignedByName, setEditorSignedByName] = useState<string>('');
  const [qesProvider, setQesProvider] = useState<string>('');
  const [qesCertRef, setQesCertRef] = useState<string>('');
  const [qesSignerEmail, setQesSignerEmail] = useState<string>('');
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorNotice, setEditorNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Addendum / Renew / Cancel modals
  const [addendumOpen, setAddendumOpen] = useState(false);
  const [adTitle, setAdTitle] = useState('');
  const [adBody, setAdBody] = useState('');
  const [adDelta, setAdDelta] = useState(0);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewTarget, setRenewTarget] = useState<Contract | null>(null);
  const [renewNewEndDate, setRenewNewEndDate] = useState('');
  const [renewNote, setRenewNote] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Contract | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    if (initialFilter?.status) setStatusFilter(initialFilter.status);
  }, [initialFilter]);

  useEffect(() => {
    if (highlightId && contracts.some((c) => c.id === highlightId)) {
      setSelectedContractId(highlightId);
    }
  }, [highlightId, contracts]);

  // Compatible active templates strictly filtered by the selected modality
  const compatibleTemplatesForForm = useMemo(
    () => getCompatibleTemplatesForModality(managedTemplates, type),
    [managedTemplates, type]
  );

  const selectedFormTemplate = useMemo(
    () =>
      compatibleTemplatesForForm.find((t) => t.id === templateId) ||
      managedTemplates.find((t) => t.id === templateId),
    [compatibleTemplatesForForm, managedTemplates, templateId]
  );

  // All accessible clients & parties across the group (active company first)
  const allAccessibleClients = useMemo(() => {
    const map = new Map<string, Client>();
    for (const c of clients) map.set(c.id, c);
    for (const c of groupClients) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [clients, groupClients]);

  const allAccessibleParties = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of parties) map.set(p.id, p);
    for (const p of groupParties) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values());
  }, [parties, groupParties]);

  // Unified resolver that ALWAYS finds both Client and Party (even across linkedClientId, partyId, or normalized name)
  const resolveClientAndParty = useCallback(
    (cid?: string, pid?: string, fallbackName?: string): { client?: Client; party?: Party } => {
      let cli = cid ? allAccessibleClients.find((c) => c.id === cid || c.partyId === cid) : undefined;
      let pty =
        (pid ? allAccessibleParties.find((p) => p.id === pid) : undefined) ||
        (cid
          ? allAccessibleParties.find(
              (p) =>
                p.id === cid ||
                p.linkedClientId === cid ||
                (p.mergedLegacyIds && p.mergedLegacyIds.includes(cid))
            )
          : undefined);
      if (!cli && pty?.linkedClientId) {
        cli = allAccessibleClients.find((c) => c.id === pty!.linkedClientId);
      }
      if (!pty && cli?.partyId) {
        pty = allAccessibleParties.find((p) => p.id === cli!.partyId);
      }
      const normName = (s?: string) =>
        (s || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase();
      const targetName = normName(pty?.name || cli?.name || fallbackName);
      if (targetName) {
        if (!pty) {
          pty = allAccessibleParties.find((p) => normName(p.name) === targetName);
        }
        if (!cli) {
          cli = allAccessibleClients.find((c) => normName(c.name) === targetName);
        }
      }
      return { client: cli, party: pty };
    },
    [allAccessibleClients, allAccessibleParties]
  );

  // Unified client / party options (Cadastro Único + legacy clients, merging Party & Client fields!)
  const unifiedClientOptions = useMemo(() => {
    const map = new Map<
      string,
      {
        clientId: string;
        partyId?: string;
        name: string;
        taxId: string;
        entityType: 'individual' | 'company';
        licenseNumber?: string;
        licenseExpiry?: string;
        idDocumentNumber?: string;
        tvdeCert?: string;
        phone?: string;
        email?: string;
        fullAddress?: string;
        iban?: string;
        isDriver?: boolean;
      }
    >();
    const formatPartyAddr = (p?: Party) =>
      p?.address
        ? [
            [p.address.street, p.address.number, p.address.complement].filter(Boolean).join(', '),
            [p.address.postalCode, p.address.city].filter(Boolean).join(' '),
          ]
            .filter(Boolean)
            .join(', ')
        : '';
    const formatClientAddr = (c?: Client) =>
      c
        ? [
            [c.address, c.streetNumber, c.addressComplement].filter(Boolean).join(', '),
            [c.postalCode, c.city].filter(Boolean).join(' '),
          ]
            .filter(Boolean)
            .join(', ')
        : '';

    for (const p of allAccessibleParties) {
      if (p.status === 'archived') continue;
      if (!p.profiles.includes('client') && !p.profiles.includes('driver')) continue;
      const cid = p.linkedClientId || p.id;
      const linkedCli = allAccessibleClients.find((c) => c.id === cid || c.partyId === p.id);
      map.set(cid, {
        clientId: cid,
        partyId: p.id,
        name: p.name || linkedCli?.name || '',
        taxId: p.taxId || linkedCli?.nif || linkedCli?.cpfCnpj || '',
        entityType: p.entityType,
        licenseNumber:
          p.drivingLicense?.number || linkedCli?.drivingLicense?.number || linkedCli?.licenseNumber,
        licenseExpiry:
          p.drivingLicense?.expiryDate || linkedCli?.drivingLicense?.expiryDate || linkedCli?.licenseExpiry,
        idDocumentNumber: p.idDocument?.number || linkedCli?.idDocument?.number,
        tvdeCert:
          p.driverProfile?.tvdeCertificateNumber ||
          p.tvdeProfile?.tvdeCertificateNumber ||
          linkedCli?.tvdeProfile?.tvdeCertificateNumber,
        phone: p.phone || p.whatsapp || linkedCli?.phone || linkedCli?.whatsapp,
        email: p.email || linkedCli?.email,
        fullAddress: formatPartyAddr(p) || formatClientAddr(linkedCli),
        iban: p.iban || linkedCli?.iban,
        isDriver: p.profiles.includes('driver') || linkedCli?.type === 'driver' || linkedCli?.type === 'both',
      });
    }
    for (const c of allAccessibleClients) {
      if (!map.has(c.id)) {
        const linkedPty = allAccessibleParties.find(
          (p) => p.id === c.partyId || p.linkedClientId === c.id
        );
        map.set(c.id, {
          clientId: c.id,
          partyId: linkedPty?.id || c.partyId,
          name: c.name,
          taxId: c.nif || c.cpfCnpj || linkedPty?.taxId || '',
          entityType: c.entityKind || linkedPty?.entityType || 'individual',
          licenseNumber:
            c.drivingLicense?.number || c.licenseNumber || linkedPty?.drivingLicense?.number,
          licenseExpiry:
            c.drivingLicense?.expiryDate || c.licenseExpiry || linkedPty?.drivingLicense?.expiryDate,
          idDocumentNumber: c.idDocument?.number || linkedPty?.idDocument?.number,
          tvdeCert:
            c.tvdeProfile?.tvdeCertificateNumber ||
            linkedPty?.driverProfile?.tvdeCertificateNumber ||
            linkedPty?.tvdeProfile?.tvdeCertificateNumber,
          phone: c.phone || c.whatsapp || linkedPty?.phone || linkedPty?.whatsapp,
          email: c.email || linkedPty?.email,
          fullAddress: formatClientAddr(c) || formatPartyAddr(linkedPty),
          iban: c.iban || linkedPty?.iban,
          isDriver: c.type === 'driver' || c.type === 'both' || Boolean(linkedPty?.profiles.includes('driver')),
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [allAccessibleParties, allAccessibleClients]);

  const driverPartyOptions = useMemo(() => {
    const items: Array<{ id: string; name: string; taxId?: string; licenseNumber?: string; tvdeCert?: string; isDriver: boolean }> = [];
    const seen = new Set<string>();
    for (const p of allAccessibleParties) {
      if (p.status === 'archived' || p.entityType !== 'individual') continue;
      const linkedCli = allAccessibleClients.find((c) => c.id === p.linkedClientId || c.partyId === p.id);
      seen.add(p.id);
      if (linkedCli) seen.add(linkedCli.id);
      items.push({
        id: p.id,
        name: p.name,
        taxId: p.taxId || linkedCli?.nif || linkedCli?.cpfCnpj,
        licenseNumber: p.drivingLicense?.number || linkedCli?.drivingLicense?.number || linkedCli?.licenseNumber,
        tvdeCert:
          p.driverProfile?.tvdeCertificateNumber ||
          p.tvdeProfile?.tvdeCertificateNumber ||
          linkedCli?.tvdeProfile?.tvdeCertificateNumber,
        isDriver: p.profiles.includes('driver') || linkedCli?.type === 'driver' || linkedCli?.type === 'both',
      });
    }
    for (const c of allAccessibleClients) {
      if (seen.has(c.id) || c.entityKind === 'company') continue;
      items.push({
        id: c.id,
        name: c.name,
        taxId: c.nif || c.cpfCnpj,
        licenseNumber: c.drivingLicense?.number || c.licenseNumber,
        tvdeCert: c.tvdeProfile?.tvdeCertificateNumber,
        isDriver: c.type === 'driver' || c.type === 'both',
      });
    }
    return items.sort((a, b) => Number(b.isDriver) - Number(a.isDriver) || a.name.localeCompare(b.name));
  }, [allAccessibleParties, allAccessibleClients]);

  const operatorPartyOptions = useMemo(
    () =>
      allAccessibleParties
        .filter((p) => p.status !== 'archived')
        .sort((a, b) => Number(b.entityType === 'company') - Number(a.entityType === 'company') || a.name.localeCompare(b.name)),
    [allAccessibleParties]
  );

  const selectedClientSummary = useMemo(
    () => unifiedClientOptions.find((o) => o.clientId === clientId),
    [unifiedClientOptions, clientId]
  );

  const renewalSchedule = useMemo(
    () =>
      computeWeeklyRenewalSchedule(startDate, billingCycle, new Date(), {
        nextClosingDate: customNextClosingDate || undefined,
        nextDueDate: customNextDueDate || undefined,
      }),
    [startDate, billingCycle, customNextClosingDate, customNextDueDate]
  );

  // Automatic financial & installment schedule calculations (separating rental value, deposit & initial total)
  const pricing = useMemo(() => {
    const closingCharges =
      (Number(extraHoursCharge) || 0) +
      (Number(extraKmCharge) || 0) +
      (Number(missingFuelCharge) || 0) +
      (Number(damagesCharge) || 0) +
      (Number(cleaningCharge) || 0) +
      (Number(tollsCharge) || 0);
    return computeRentalPricingAndSchedule({
      startDate,
      endDate: indefiniteDuration ? renewalSchedule.nextClosingDate : endDate,
      billingCycle,
      rateAmount: Number(rateAmount) || 0,
      discountAmount: Number(discountAmount) || 0,
      additionalItems,
      closingCharges,
      vatRate: Number(vatRate) || 0,
      depositAmount: Number(depositAmount) || 0,
      alreadyPaid: Number(amountPaid) || 0,
      installmentsCount,
      indefiniteDuration,
    });
  }, [
    startDate,
    endDate,
    indefiniteDuration,
    renewalSchedule.nextClosingDate,
    billingCycle,
    rateAmount,
    discountAmount,
    additionalItems,
    extraHoursCharge,
    extraKmCharge,
    missingFuelCharge,
    damagesCharge,
    cleaningCharge,
    tollsCharge,
    vatRate,
    depositAmount,
    amountPaid,
    installmentsCount,
  ]);

  const calc = useMemo(
    () => ({
      dailyCount: pricing.dailyCount,
      baseSubtotal: pricing.baseSubtotal,
      extrasTotal: pricing.extrasTotal,
      closingCharges: pricing.closingCharges,
      subtotalBeforeVat: pricing.subtotalBeforeVat,
      vatAmount: pricing.vatAmount,
      totalValue: pricing.rentalTotal,
      amountPending: pricing.remainingRentalDue,
      initialTotalDue: pricing.initialTotalDue,
      paymentSchedule: pricing.paymentSchedule,
    }),
    [pricing]
  );

  // Live required-field validation before generating document / signature
  const formValidation = useMemo(() => {
    const veh = vehicles.find((v) => v.id === vehicleId);
    const { client: cli, party: pty } = resolveClientAndParty(clientId, partyId);
    const { party: respParty } = resolveClientAndParty(responsibleDriverPartyId, responsibleDriverPartyId);
    const effectiveTax = clientTaxIdInput.trim() || pty?.taxId || cli?.nif || cli?.cpfCnpj || '';
    const effectiveAddr = clientAddressInput.trim() || undefined;
    return validateContractBeforeGeneration({
      company: activeCompany,
      contract: {
        contractNumber,
        type,
        vehicleId,
        vehiclePlate: veh?.plate || '',
        clientId,
        partyId: pty?.id || partyId,
        clientName: pty?.name || cli?.name || '',
        clientTaxIdSnapshot: effectiveTax || undefined,
        clientAddressSnapshot: effectiveAddr,
        startDate,
        startTime,
        endDate: indefiniteDuration ? renewalSchedule.nextClosingDate : endDate,
        endTime,
        indefiniteDuration,
        totalValue: calc.totalValue,
        depositAmount: Number(depositAmount) || 0,
        franchiseAmount: Number(franchiseAmount) || 0,
        fuelPolicy,
        pickupLocation,
        returnLocation,
        driverWillDrive,
        primaryDriverName,
        primaryDriverLicense: primaryDriverLicense || clientLicenseInput.trim() || undefined,
        responsibleDriverName,
        responsibleDriverLicense: responsibleDriverLicense || clientLicenseInput.trim() || undefined,
      },
      template: selectedFormTemplate,
      vehicle: veh,
      client: cli,
      party: pty,
      responsibleDriverParty: respParty,
    });
  }, [
    activeCompany,
    vehicles,
    resolveClientAndParty,
    vehicleId,
    clientId,
    partyId,
    responsibleDriverPartyId,
    clientTaxIdInput,
    clientAddressInput,
    clientLicenseInput,
    contractNumber,
    type,
    startDate,
    startTime,
    endDate,
    endTime,
    indefiniteDuration,
    renewalSchedule.nextClosingDate,
    calc.totalValue,
    depositAmount,
    franchiseAmount,
    fuelPolicy,
    pickupLocation,
    returnLocation,
    driverWillDrive,
    primaryDriverName,
    primaryDriverLicense,
    responsibleDriverName,
    responsibleDriverLicense,
    selectedFormTemplate,
  ]);

  // Live preview body for Step 5
  const wizardPreviewBody = useMemo(() => {
    if (!selectedFormTemplate) return '';
    const veh = vehicles.find((v) => v.id === vehicleId);
    const { client: cli, party: pty } = resolveClientAndParty(clientId, partyId);
    const partyAddr = pty?.address
      ? [pty.address.street, pty.address.number, pty.address.postalCode, pty.address.city]
          .filter(Boolean)
          .join(', ')
      : '';
    const cliAddr = cli
      ? [cli.address, cli.streetNumber, cli.postalCode, cli.city].filter(Boolean).join(', ')
      : '';
    const effTax = clientTaxIdInput.trim() || pty?.taxId || cli?.nif || cli?.cpfCnpj;
    const effAddr = clientAddressInput.trim() || partyAddr || cliAddr || undefined;
    const effLic =
      clientLicenseInput.trim() ||
      primaryDriverLicense ||
      pty?.drivingLicense?.number ||
      cli?.drivingLicense?.number ||
      cli?.licenseNumber;
    const mergedClient: Client | undefined = cli
      ? {
          ...cli,
          nif: effTax || cli.nif,
          phone: clientPhoneInput.trim() || cli.phone,
          email: clientEmailInput.trim() || cli.email,
          iban: clientIbanInput.trim() || cli.iban,
          idDocument: clientIdDocInput.trim()
            ? { ...(cli.idDocument || {}), number: clientIdDocInput.trim() }
            : cli.idDocument,
        }
      : undefined;
    const mergedParty: Party | undefined = pty
      ? {
          ...pty,
          taxId: effTax || pty.taxId,
          phone: clientPhoneInput.trim() || pty.phone,
          email: clientEmailInput.trim() || pty.email,
          iban: clientIbanInput.trim() || pty.iban,
          idDocument: clientIdDocInput.trim()
            ? {
                docType: 'CC' as const,
                issuingCountry: activeCompany.country === 'BR' ? 'Brasil' : 'Portugal',
                ...(pty.idDocument || {}),
                number: clientIdDocInput.trim(),
              }
            : pty.idDocument,
        }
      : undefined;
    return interpolateContractBody(selectedFormTemplate.body, {
      company: activeCompany,
      contract: {
        contractNumber: contractNumber || 'A GERAR',
        templateName: selectedFormTemplate.name,
        templateVersion: selectedFormTemplate.version,
        type,
        vehicleId,
        vehiclePlate: veh?.plate || '',
        clientId,
        clientName: pty?.name || cli?.name || '',
        clientTaxIdSnapshot: effTax,
        clientAddressSnapshot: effAddr,
        startDate,
        startTime,
        endDate: indefiniteDuration ? renewalSchedule.nextClosingDate : endDate,
        endTime,
        indefiniteDuration,
        nextClosingDate: renewalSchedule.nextClosingDate,
        nextDueDate: renewalSchedule.nextDueDate,
        nextCycleStart: renewalSchedule.nextCycleStart,
        nextCycleEnd: renewalSchedule.nextCycleEnd,
        dailyCount: calc.dailyCount,
        billingCycle,
        rateAmount,
        discountAmount,
        extrasTotal: calc.extrasTotal,
        vatRate,
        vatAmount: calc.vatAmount,
        totalValue: calc.totalValue,
        initialTotalDue: calc.initialTotalDue,
        amountPaid,
        amountPending: calc.amountPending,
        depositAmount,
        franchiseAmount,
        paymentTerms,
        paymentSchedule: calc.paymentSchedule,
        kmPolicy,
        includedKm,
        extraKmRate,
        fuelPolicy,
        fuelCardProvider,
        fuelCardNumber,
        electricCardNumber,
        pickupLocation,
        returnLocation,
        autoRenew,
        autoRenewDays,
        startKm,
        endKm: endKm !== '' ? Number(endKm) : undefined,
        contractingOperatorName: contractingOperatorName || pty?.name || cli?.name,
        contractingOperatorTaxId: contractingOperatorTaxId || effTax,
        primaryDriverName: primaryDriverName || pty?.name || cli?.name,
        primaryDriverLicense: effLic,
        responsibleDriverName,
        responsibleDriverLicense: responsibleDriverLicense || effLic,
        responsibleDriverTvdeCert:
          responsibleDriverTvdeCert ||
          pty?.driverProfile?.tvdeCertificateNumber ||
          pty?.tvdeProfile?.tvdeCertificateNumber ||
          cli?.tvdeProfile?.tvdeCertificateNumber,
        additionalDrivers,
        extraDriver: extraDriverName.trim()
          ? { name: extraDriverName.trim(), nif: extraDriverNif.trim(), licenseNumber: extraDriverLicense.trim() }
          : undefined,
        notes: mergeRgpdStampIntoNotes(notes, contractRgpdConsent, activeCompany, 'Locatário / Contrato'),
      },
      vehicle: veh,
      client: mergedClient,
      party: mergedParty,
      formatMoney: fmtMoney,
    });
  }, [
    selectedFormTemplate,
    vehicles,
    resolveClientAndParty,
    activeCompany,
    vehicleId,
    clientId,
    partyId,
    clientTaxIdInput,
    clientAddressInput,
    clientLicenseInput,
    clientIdDocInput,
    clientPhoneInput,
    clientEmailInput,
    clientIbanInput,
    contractNumber,
    type,
    startDate,
    startTime,
    endDate,
    endTime,
    indefiniteDuration,
    renewalSchedule,
    calc,
    billingCycle,
    rateAmount,
    discountAmount,
    vatRate,
    amountPaid,
    depositAmount,
    franchiseAmount,
    paymentTerms,
    kmPolicy,
    includedKm,
    extraKmRate,
    fuelPolicy,
    fuelCardProvider,
    fuelCardNumber,
    electricCardNumber,
    pickupLocation,
    returnLocation,
    notes,
    contractRgpdConsent,
    autoRenew,
    autoRenewDays,
    startKm,
    endKm,
    contractingOperatorName,
    contractingOperatorTaxId,
    primaryDriverName,
    primaryDriverLicense,
    responsibleDriverName,
    responsibleDriverLicense,
    responsibleDriverTvdeCert,
    additionalDrivers,
    extraDriverName,
    extraDriverNif,
    extraDriverLicense,
    fmtMoney,
  ]);

  // Real-time overlap conflict check (date + time)
  const overlapConflict = useMemo(() => {
    const effectiveEnd = indefiniteDuration
      ? renewalSchedule.nextClosingDate >= startDate
        ? renewalSchedule.nextClosingDate
        : addDaysIso(startDate, 7)
      : endDate;
    if (!vehicleId || !startDate || !effectiveEnd) return undefined;
    if (status === 'cancelled' || status === 'completed' || status === 'draft') return undefined;
    return findContractOverlap(vehicleId, startDate, effectiveEnd, editing?.id, startTime, endTime);
  }, [vehicleId, startDate, endDate, indefiniteDuration, renewalSchedule.nextClosingDate, startTime, endTime, status, editing?.id, findContractOverlap]);

  const filteredContracts = useMemo(() => {
    return contracts.filter((c) => {
      if (!showArchived && c.archived) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      return true;
    });
  }, [contracts, showArchived, statusFilter, typeFilter]);

  const kpis = useMemo(() => {
    const nonArchived = contracts.filter((c) => !c.archived);
    const reservedCount = nonArchived.filter((c) => c.status === 'reserved').length;
    const activeCount = nonArchived.filter((c) => c.status === 'active').length;
    const activeRevenue = nonArchived
      .filter((c) => c.status === 'active' || c.status === 'reserved')
      .reduce((acc, c) => acc + (c.totalValue || 0), 0);
    const depositsHeld = nonArchived
      .filter((c) => c.depositStatus === 'held' && c.status !== 'cancelled')
      .reduce((acc, c) => acc + (c.depositAmount || 0), 0);
    const totalPending = nonArchived
      .filter((c) => c.status !== 'cancelled')
      .reduce((acc, c) => acc + (c.amountPending ?? Math.max(0, c.totalValue - (c.amountPaid || 0))), 0);
    return { reservedCount, activeCount, activeRevenue, depositsHeld, totalPending };
  }, [contracts]);

  const hydrateClientInlineInputs = (
    opt?: {
      taxId?: string;
      licenseNumber?: string;
      idDocumentNumber?: string;
      fullAddress?: string;
      phone?: string;
      email?: string;
      iban?: string;
    },
    fallbackContract?: Partial<Contract>
  ) => {
    setClientTaxIdInput(opt?.taxId || fallbackContract?.clientTaxIdSnapshot || '');
    setClientLicenseInput(
      opt?.licenseNumber ||
        fallbackContract?.responsibleDriverLicense ||
        fallbackContract?.primaryDriverLicense ||
        ''
    );
    setClientIdDocInput(opt?.idDocumentNumber || '');
    setClientAddressInput(opt?.fullAddress || fallbackContract?.clientAddressSnapshot || '');
    setClientPhoneInput(opt?.phone || '');
    setClientEmailInput(opt?.email || '');
    setClientIbanInput(opt?.iban || '');
    setClientProfileSyncMsg(null);
  };

  const persistClientInlineEdits = async (showFeedback = false): Promise<boolean> => {
    if (!clientId) return false;
    const { client: cli, party: pty } = resolveClientAndParty(clientId, partyId);
    const nextTax = clientTaxIdInput.trim();
    const nextLic = clientLicenseInput.trim();
    const nextDoc = clientIdDocInput.trim();
    const nextAddr = clientAddressInput.trim();
    const nextPhone = clientPhoneInput.trim();
    const nextEmail = clientEmailInput.trim();
    const nextIban = clientIbanInput.trim().toUpperCase();

    const changed =
      (nextTax && nextTax !== (cli?.nif || cli?.cpfCnpj || pty?.taxId || '')) ||
      (nextLic && nextLic !== (cli?.drivingLicense?.number || cli?.licenseNumber || pty?.drivingLicense?.number || '')) ||
      (nextDoc && nextDoc !== (cli?.idDocument?.number || pty?.idDocument?.number || '')) ||
      (nextAddr && nextAddr !== (cli?.address || pty?.address?.street || '')) ||
      (nextPhone && nextPhone !== (cli?.phone || pty?.phone || '')) ||
      (nextEmail && nextEmail !== (cli?.email || pty?.email || '')) ||
      (nextIban && nextIban !== (cli?.iban || pty?.iban || ''));

    if (!changed && !showFeedback) return false;

    setClientProfileSaving(true);
    try {
      if (cli) {
        const { id: cId, ownerId: _o, createdAt: _c, updatedAt: _u, ...cliRest } = cli;
        await saveClient(
          {
            ...cliRest,
            nif: nextTax || cli.nif,
            licenseNumber: nextLic || cli.licenseNumber,
            drivingLicense: nextLic
              ? { ...(cli.drivingLicense || {}), number: nextLic }
              : cli.drivingLicense,
            idDocument: nextDoc
              ? { ...(cli.idDocument || {}), number: nextDoc }
              : cli.idDocument,
            address: nextAddr || cli.address,
            phone: nextPhone || cli.phone,
            email: nextEmail || cli.email,
            iban: nextIban || cli.iban,
          },
          cId
        );
      } else if (pty) {
        const { id: pId, ownerId: _o, createdAt: _c, updatedAt: _u, ...ptyRest } = pty;
        await saveParty(
          {
            ...ptyRest,
            taxId: nextTax || pty.taxId,
            drivingLicense: nextLic
              ? {
                  issuingCountry: activeCompany.country === 'BR' ? 'Brasil' : 'Portugal',
                  categories: ['B'],
                  ...(pty.drivingLicense || {}),
                  number: nextLic,
                }
              : pty.drivingLicense,
            idDocument: nextDoc
              ? {
                  docType: 'CC' as const,
                  issuingCountry: activeCompany.country === 'BR' ? 'Brasil' : 'Portugal',
                  ...(pty.idDocument || {}),
                  number: nextDoc,
                }
              : pty.idDocument,
            address: nextAddr
              ? { ...(pty.address || {}), street: nextAddr }
              : pty.address,
            phone: nextPhone || pty.phone,
            email: nextEmail || pty.email,
            iban: nextIban || pty.iban,
          },
          pId
        );
      }
      if (nextTax) setContractingOperatorTaxId(nextTax);
      if (nextLic) {
        setPrimaryDriverLicense(nextLic);
        setResponsibleDriverLicense(nextLic);
      }
      if (showFeedback) {
        setClientProfileSyncMsg('NIF e dados do cliente guardados automaticamente na ficha (Clientes & Pessoas).');
      }
      return true;
    } catch (err) {
      if (showFeedback) {
        setClientProfileSyncMsg(
          err instanceof Error ? `Erro ao guardar ficha: ${err.message}` : 'Erro ao guardar ficha do cliente.'
        );
      }
      return false;
    } finally {
      setClientProfileSaving(false);
    }
  };

  const handleSelectClientFromUnified = (selectedCid: string) => {
    setClientId(selectedCid);
    const opt = unifiedClientOptions.find((o) => o.clientId === selectedCid);
    setPartyId(opt?.partyId || '');
    hydrateClientInlineInputs(opt);
    if (opt) {
      setPrimaryDriverPartyId(opt.partyId || '');
      setPrimaryDriverName(opt.name);
      setPrimaryDriverLicense(opt.licenseNumber || '');
      setContractingOperatorPartyId(opt.partyId || '');
      setContractingOperatorName(opt.name);
      setContractingOperatorTaxId(opt.taxId || '');
      if (opt.entityType === 'individual') {
        setResponsibleDriverPartyId(opt.partyId || opt.clientId);
        setResponsibleDriverName(opt.name);
        setResponsibleDriverLicense(opt.licenseNumber || '');
        setResponsibleDriverTvdeCert(opt.tvdeCert || '');
      }
    }
  };

  const handleSelectResponsibleDriver = (selectedId: string) => {
    setResponsibleDriverPartyId(selectedId);
    const opt = driverPartyOptions.find((x) => x.id === selectedId);
    if (opt) {
      setResponsibleDriverName(opt.name);
      setResponsibleDriverLicense(opt.licenseNumber || '');
      setResponsibleDriverTvdeCert(opt.tvdeCert || '');
    }
  };

  const handleSelectOperatorParty = (selectedPartyId: string) => {
    setContractingOperatorPartyId(selectedPartyId);
    const p = allAccessibleParties.find((x) => x.id === selectedPartyId);
    if (p) {
      setContractingOperatorName(p.name);
      setContractingOperatorTaxId(p.taxId || '');
    }
  };

  const addAdditionalDriverRow = () => {
    if (!extraDriverName.trim()) return;
    setAdditionalDrivers((prev) => [
      ...prev,
      {
        id: `drv_${Date.now().toString(36)}`,
        name: extraDriverName.trim(),
        taxId: extraDriverNif.trim() || undefined,
        licenseNumber: extraDriverLicense.trim() || undefined,
        phone: extraDriverPhone.trim() || undefined,
      },
    ]);
    setExtraDriverName('');
    setExtraDriverNif('');
    setExtraDriverLicense('');
    setExtraDriverPhone('');
  };

  const openCreateModal = (prefillVehicleId?: string, prefillStartDate?: string) => {
    const start = prefillStartDate || todayIso();
    const chosenVehicle =
      vehicles.find((v) => v.id === prefillVehicleId) ||
      vehicles.find((v) => v.status === 'available') ||
      vehicles[0];
    const defaultOpt = unifiedClientOptions[0];
    const defaultTpl = getDefaultTemplateForModality(managedTemplates, 'rental');

    setEditing(null);
    setFormTab('modality');
    setFormError(null);
    setTemplateSwitchNotice(null);
    setShowOtherModalities(false);
    setContractNumber(getNextAutoNumber('contract'));
    setType('rental');
    setTemplateId(defaultTpl?.id || '');
    setStatus('reserved');
    setVehicleId(chosenVehicle?.id || '');
    setVehiclePlateSearch('');
    setClientId(defaultOpt?.clientId || '');
    setPartyId(defaultOpt?.partyId || '');
    hydrateClientInlineInputs(defaultOpt);
    setContractingOperatorPartyId('');
    setContractingOperatorName('');
    setContractingOperatorTaxId('');
    setPrimaryDriverPartyId(defaultOpt?.partyId || '');
    setPrimaryDriverName(defaultOpt?.name || '');
    setPrimaryDriverLicense(defaultOpt?.licenseNumber || '');
    setResponsibleDriverPartyId('');
    setResponsibleDriverName('');
    setResponsibleDriverLicense('');
    setResponsibleDriverTvdeCert('');
    setAdditionalDrivers([]);
    setStartDate(start);
    setStartTime('09:00');
    setEndDate(addDaysIso(start, 7));
    setEndTime('18:00');
    setBillingCycle('daily');
    setInstallmentsCount(1);
    setRateAmount(chosenVehicle?.dailyRate || 45);
    setDiscountAmount(0);
    setVatRate(activeCompany.taxRate ?? 23);
    setAmountPaid(0);
    setDepositAmount(activeCompany.depositConfig?.defaultRentalDeposit ?? 300);
    setDepositStatus('pending');
    setFranchiseAmount(500);
    setPaymentTerms('Pronto pagamento na entrega');
    setKmPolicy('limited');
    setIncludedKm(activeCompany.rentalRules?.includedDailyKm ?? 200);
    setExtraKmRate(activeCompany.rentalRules?.extraKmRate ?? 0.25);
    setFuelPolicy(activeCompany.rentalRules?.fuelPolicy || 'Cheio / Cheio');
    setFuelCardProvider('prio');
    setFuelCardNumber('');
    setElectricCardNumber('');
    setPickupLocation(activeCompany.city || 'Braga');
    setReturnLocation(activeCompany.city || 'Braga');
    setAutoRenew(false);
    setAutoRenewDays(7);
    setIndefiniteDuration(false);
    setCustomNextClosingDate('');
    setCustomNextDueDate('');
    setStartKm(chosenVehicle?.currentKm || 0);
    setEndKm('');
    setExtraDriverName('');
    setExtraDriverNif('');
    setExtraDriverLicense('');
    setExtraDriverPhone('');
    setAdditionalItems([]);
    setExtraHoursCharge(0);
    setExtraKmCharge(0);
    setMissingFuelCharge(0);
    setDamagesCharge(0);
    setCleaningCharge(0);
    setTollsCharge(0);
    setSubstitutions([]);
    setSubVehicleId('');
    setSubReason('');
    setSubKmPrev('');
    setSubKmNew('');
    setNotes('');
    setContractRgpdConsent({ ...EMPTY_RGPD_CONSENT });
    setSourceReservationId(undefined);
    setParentContractId(undefined);
    setParentContractNumber(undefined);
    setRelationKind(undefined);
    setDriverWillDrive(true);
    setRequiredLicenseCategory('B');
    setAutoPostFinance(true);
    setModalOpen(true);
  };

  const openEditModal = (ct: Contract, initialTab: FormTab = 'modality') => {
    setEditing(ct);
    setFormTab(initialTab);
    setFormError(null);
    setTemplateSwitchNotice(null);
    setShowOtherModalities(ct.type !== 'rental' && ct.type !== 'tvde' && ct.type !== 'slot');
    setContractNumber(ct.contractNumber);
    const fallbackTpl = getDefaultTemplateForModality(managedTemplates, ct.type);
    setTemplateId(ct.templateId || fallbackTpl?.id || '');
    setVehicleId(ct.vehicleId);
    setVehiclePlateSearch('');
    const resolvedEdit = resolveClientAndParty(ct.clientId, ct.partyId, ct.clientName);
    const editOpt = unifiedClientOptions.find((o) => o.clientId === ct.clientId);
    setClientId(ct.clientId);
    setPartyId(ct.partyId || resolvedEdit.party?.id || editOpt?.partyId || '');
    hydrateClientInlineInputs(editOpt, ct);
    setClosingMsg(null);
    const editSchedule = computeWeeklyRenewalSchedule(ct.startDate, 'weekly', new Date(), {
      nextClosingDate: ct.nextClosingDate,
      nextDueDate: ct.nextDueDate,
    });
    setClosingWeekStart(editSchedule.currentCycleStart);
    setClosingWeekEnd(editSchedule.currentCycleEnd);
    setContractingOperatorPartyId(ct.contractingOperatorPartyId || resolvedEdit.party?.id || '');
    setContractingOperatorName(ct.contractingOperatorName || resolvedEdit.party?.name || resolvedEdit.client?.name || ct.clientName || '');
    setContractingOperatorTaxId(
      ct.contractingOperatorTaxId ||
        ct.clientTaxIdSnapshot ||
        resolvedEdit.party?.taxId ||
        resolvedEdit.client?.nif ||
        resolvedEdit.client?.cpfCnpj ||
        ''
    );
    setPrimaryDriverPartyId(ct.primaryDriverPartyId || resolvedEdit.party?.id || '');
    setPrimaryDriverName(ct.primaryDriverName || ct.clientName);
    setPrimaryDriverLicense(
      ct.primaryDriverLicense ||
        resolvedEdit.party?.drivingLicense?.number ||
        resolvedEdit.client?.drivingLicense?.number ||
        resolvedEdit.client?.licenseNumber ||
        ''
    );
    setResponsibleDriverPartyId(ct.responsibleDriverPartyId || resolvedEdit.party?.id || ct.clientId || '');
    setResponsibleDriverName(ct.responsibleDriverName || ct.clientName || '');
    setResponsibleDriverLicense(
      ct.responsibleDriverLicense ||
        ct.primaryDriverLicense ||
        resolvedEdit.party?.drivingLicense?.number ||
        resolvedEdit.client?.drivingLicense?.number ||
        resolvedEdit.client?.licenseNumber ||
        ''
    );
    setResponsibleDriverTvdeCert(
      ct.responsibleDriverTvdeCert ||
        resolvedEdit.party?.driverProfile?.tvdeCertificateNumber ||
        resolvedEdit.party?.tvdeProfile?.tvdeCertificateNumber ||
        resolvedEdit.client?.tvdeProfile?.tvdeCertificateNumber ||
        ''
    );
    setAdditionalDrivers(
      ct.additionalDrivers && ct.additionalDrivers.length > 0
        ? ct.additionalDrivers
        : ct.extraDriver?.name
          ? [
              {
                id: 'drv_legacy',
                name: ct.extraDriver.name,
                taxId: ct.extraDriver.nif,
                licenseNumber: ct.extraDriver.licenseNumber,
                phone: ct.extraDriver.phone,
              },
            ]
          : []
    );
    setType(ct.type);
    setStatus(ct.status);
    setStartDate(ct.startDate);
    setStartTime(ct.startTime || '09:00');
    setEndDate(ct.endDate);
    setEndTime(ct.endTime || '18:00');
    setBillingCycle(ct.billingCycle);
    setInstallmentsCount(ct.paymentSchedule?.length || 1);
    setRateAmount(ct.rateAmount);
    setDiscountAmount(ct.discountAmount || 0);
    setVatRate(ct.vatRate ?? activeCompany.taxRate ?? 23);
    setAmountPaid(ct.amountPaid || 0);
    setDepositAmount(ct.depositAmount || 0);
    setDepositStatus(ct.depositStatus);
    setFranchiseAmount(ct.franchiseAmount || 0);
    setPaymentTerms(ct.paymentTerms || 'Pronto pagamento na entrega');
    setKmPolicy(ct.kmPolicy || 'limited');
    setIncludedKm(ct.includedKm ?? activeCompany.rentalRules?.includedDailyKm ?? 200);
    setExtraKmRate(ct.extraKmRate ?? activeCompany.rentalRules?.extraKmRate ?? 0.25);
    setFuelPolicy(ct.fuelPolicy || activeCompany.rentalRules?.fuelPolicy || 'Cheio / Cheio');
    const existingFuelCard = groupFleetCardAssignments.find(
      (a) =>
        !a.deletedAt &&
        a.active &&
        (a.provider === 'prio' || a.provider === 'galp') &&
        (a.contractId === ct.id || a.driverId === ct.clientId)
    );
    const existingElectricCard = groupFleetCardAssignments.find(
      (a) =>
        !a.deletedAt &&
        a.active &&
        a.provider === 'prio_electric' &&
        (a.contractId === ct.id || a.driverId === ct.clientId)
    );
    setFuelCardProvider(
      ct.fuelCardProvider || (existingFuelCard?.provider === 'galp' ? 'galp' : 'prio')
    );
    setFuelCardNumber(ct.fuelCardNumber || existingFuelCard?.cardOrIdentifier || '');
    setElectricCardNumber(ct.electricCardNumber || existingElectricCard?.cardOrIdentifier || '');
    setPickupLocation(ct.pickupLocation || activeCompany.city || 'Braga');
    setReturnLocation(ct.returnLocation || activeCompany.city || 'Braga');
    setAutoRenew(Boolean(ct.autoRenew || ct.indefiniteDuration));
    setAutoRenewDays(ct.autoRenewDays || 7);
    const inferredIndefinite =
      ct.indefiniteDuration !== undefined
        ? Boolean(ct.indefiniteDuration)
        : (ct.type === 'tvde' || ct.type === 'slot') && (!ct.endDate || ct.endDate <= ct.startDate || Boolean(ct.autoRenew));
    setIndefiniteDuration(inferredIndefinite);
    setCustomNextClosingDate(ct.nextClosingDate || '');
    setCustomNextDueDate(ct.nextDueDate || '');
    setStartKm(ct.startKm || 0);
    setEndKm(ct.endKm !== undefined ? String(ct.endKm) : '');
    setExtraDriverName('');
    setExtraDriverNif('');
    setExtraDriverLicense('');
    setExtraDriverPhone('');
    setAdditionalItems(ct.additionalItems || []);
    setExtraHoursCharge(ct.extraHoursCharge || 0);
    setExtraKmCharge(ct.extraKmCharge || 0);
    setMissingFuelCharge(ct.missingFuelCharge || 0);
    setDamagesCharge(ct.damagesCharge || 0);
    setCleaningCharge(ct.cleaningCharge || 0);
    setTollsCharge(ct.tollsCharge || 0);
    setSubstitutions(ct.substitutions || []);
    setSubVehicleId('');
    setSubReason('');
    setSubKmPrev('');
    setSubKmNew('');
    setNotes(stripRgpdStampFromNotes(ct.notes));
    setContractRgpdConsent(parseRgpdConsentFromNotes(ct.notes));
    setSourceReservationId(ct.sourceReservationId);
    setParentContractId(ct.parentContractId);
    setParentContractNumber(ct.parentContractNumber);
    setRelationKind(ct.relationKind);
    setDriverWillDrive(ct.driverWillDrive !== false);
    setRequiredLicenseCategory(ct.requiredLicenseCategory || 'B');
    setAutoPostFinance(!ct.financeConfirmationKey);
    setModalOpen(true);
  };

  // Convert reservation into active rental reusing already-recorded payments without duplicating charges
  const openConvertReservationModal = (reservation: Contract) => {
    openEditModal(reservation, 'template');
    setStatus('active');
    setSourceReservationId(reservation.id);
    setAutoPostFinance(true);
  };

  // Create linked Renewal contract referencing original signed contract (preserves signed original untouched)
  const openLinkedRenewalWizard = (original: Contract) => {
    const nextStart = addDaysIso(original.endDate, 1);
    const nextEnd = addDaysIso(nextStart, original.autoRenewDays || Math.max(1, original.dailyCount || 7));
    openEditModal(original, 'vehicle');
    setEditing(null);
    setContractNumber(`${original.contractNumber}-REN`);
    setStatus('reserved');
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setAmountPaid(0);
    setDepositStatus(original.depositStatus === 'held' ? 'held' : 'pending');
    setParentContractId(original.id);
    setParentContractNumber(original.contractNumber);
    setRelationKind('renewal');
    setAutoPostFinance(true);
  };

  const handleVehicleChange = (newVehicleId: string) => {
    setVehicleId(newVehicleId);
    const v = vehicles.find((item) => item.id === newVehicleId);
    if (!v) return;
    setStartKm(v.currentKm || 0);
    if (billingCycle === 'daily' && v.dailyRate) setRateAmount(v.dailyRate);
    if (billingCycle === 'weekly' && v.weeklyRate) setRateAmount(v.weeklyRate);
    if (billingCycle === 'monthly' && v.monthlyRate) setRateAmount(v.monthlyRate);
  };

  const handleCycleChange = (newCycle: BillingCycle) => {
    setBillingCycle(newCycle);
    const v = vehicles.find((item) => item.id === vehicleId);
    if (!v) return;
    if (newCycle === 'daily' && v.dailyRate) setRateAmount(v.dailyRate);
    if (newCycle === 'weekly' && v.weeklyRate) setRateAmount(v.weeklyRate);
    if (newCycle === 'monthly' && v.monthlyRate) setRateAmount(v.monthlyRate);
  };

  const handleTypeChange = (newType: ContractType) => {
    setType(newType);
    const check = reconcileTemplateForModality({
      templates: managedTemplates,
      modality: newType,
      currentTemplateId: templateId,
    });
    if (!check.isCurrentCompatible) {
      setTemplateId(check.suggestedTemplate?.id || '');
      setTemplateSwitchNotice(
        check.suggestedTemplate
          ? `Modalidade alterada: lista de modelos atualizada. Sugerido o modelo padrão "${check.suggestedTemplate.name}" (v${check.suggestedTemplate.version}).`
          : check.warning || 'Selecione um modelo compatível com esta modalidade.'
      );
    } else {
      setTemplateSwitchNotice(null);
    }
    if (newType === 'tvde' || newType === 'slot' || newType === 'uber_eats') {
      setDepositAmount(activeCompany.depositConfig?.defaultTvdeDeposit ?? 0);
      setFranchiseAmount(1200);
      setBillingCycle('weekly');
      setIndefiniteDuration(true);
      setAutoRenew(true);
      setAutoRenewDays(7);
      const v = vehicles.find((item) => item.id === vehicleId);
      if (v?.weeklyRate) setRateAmount(v.weeklyRate);
    } else if (newType === 'rental') {
      setDepositAmount(activeCompany.depositConfig?.defaultRentalDeposit ?? 300);
      setBillingCycle('daily');
      setIndefiniteDuration(false);
      const v = vehicles.find((item) => item.id === vehicleId);
      if (v?.dailyRate) setRateAmount(v.dailyRate);
    }
  };

  const addExtraItem = (name: string, category: 'service' | 'insurance', amount: number) => {
    if (!name.trim()) return;
    setAdditionalItems((prev) => [
      ...prev,
      { id: `ex_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, name: name.trim(), category, amount: Number(amount) || 0 },
    ]);
  };

  const handleApplySubstitution = () => {
    if (!subVehicleId || !subReason.trim()) {
      setFormError('Selecione a viatura de substituição e indique o motivo.');
      return;
    }
    const prevVeh = vehicles.find((v) => v.id === vehicleId);
    const nextVeh = vehicles.find((v) => v.id === subVehicleId);
    if (!prevVeh || !nextVeh) return;

    const overlap = findContractOverlap(nextVeh.id, startDate, endDate, editing?.id, startTime, endTime);
    if (overlap) {
      setFormError(
        `A viatura de substituição ${nextVeh.plate} já está ocupada pelo contrato ${overlap.contractNumber} (${overlap.startDate} → ${overlap.endDate}).`
      );
      return;
    }

    const record: ContractSubstitution = {
      id: `sub_${Date.now()}`,
      date: todayIso(),
      previousVehicleId: prevVeh.id,
      previousVehiclePlate: prevVeh.plate,
      newVehicleId: nextVeh.id,
      newVehiclePlate: nextVeh.plate,
      reason: subReason.trim(),
      kmPrevious: subKmPrev ? Number(subKmPrev) : prevVeh.currentKm,
      kmNew: subKmNew ? Number(subKmNew) : nextVeh.currentKm,
    };
    setSubstitutions((prev) => [record, ...prev]);
    setVehicleId(nextVeh.id);
    setSubVehicleId('');
    setSubReason('');
    setSubKmPrev('');
    setSubKmNew('');
    setFormError(null);
  };

  const submitRentalForm = async (mode: 'draft' | 'confirm' | 'confirm_and_sign') => {
    setFormError(null);
    if (!vehicleId || !clientId) {
      setFormError('Selecione a viatura e o cliente antes de guardar.');
      return;
    }
    const targetStatus: ContractStatus =
      mode === 'draft' ? 'draft' : status === 'draft' ? 'reserved' : status;

    if (mode !== 'draft') {
      if (!selectedFormTemplate || selectedFormTemplate.type !== type || selectedFormTemplate.status !== 'active') {
        setFormError('Selecione um modelo de contrato ativo compatível com a modalidade escolhida (Etapa 5).');
        setFormTab('template');
        return;
      }
      if (!formValidation.valid) {
        setFormError(`Campos obrigatórios em falta: ${formValidation.missingFields.join('; ')}.`);
        setFormTab('template');
        return;
      }
    }

    const effectiveEndDate = indefiniteDuration
      ? renewalSchedule.nextClosingDate >= startDate
        ? renewalSchedule.nextClosingDate
        : addDaysIso(startDate, 7)
      : endDate;

    if (targetStatus !== 'draft' && targetStatus !== 'cancelled' && targetStatus !== 'completed') {
      const conflict = findContractOverlap(vehicleId, startDate, effectiveEndDate, editing?.id, startTime, endTime);
      if (conflict) {
        setFormError(
          `Conflito de agenda bloqueado: a viatura já possui o contrato ${conflict.contractNumber} (${conflict.startDate} ${conflict.startTime || ''} → ${conflict.indefiniteDuration ? 'INDETERMINADO' : conflict.endDate} ${conflict.endTime || ''}).`
        );
        setFormTab('vehicle');
        return;
      }
    }
    if (depositStatus === 'returned' && !canRefundDeposit && editing?.depositStatus !== 'returned') {
      setFormError('O seu perfil não tem permissão para autorizar devolução de caução.');
      return;
    }

    const veh = vehicles.find((v) => v.id === vehicleId);
    const cliOpt = unifiedClientOptions.find((o) => o.clientId === clientId);
    const { client: cli, party: pty } = resolveClientAndParty(clientId, partyId || cliOpt?.partyId, cliOpt?.name);
    if (!veh || (!cli && !pty && !cliOpt)) return;

    // Auto-persist any NIF / Carta / Morada / Telefone / IBAN filled inline back to Client & Party!
    await persistClientInlineEdits(false);

    const chosenTpl = selectedFormTemplate || getDefaultTemplateForModality(managedTemplates, type);
    const resolvedClientName = pty?.name || cli?.name || cliOpt?.name || 'Cliente';
    const resolvedTaxId =
      clientTaxIdInput.trim() || pty?.taxId || cli?.nif || cli?.cpfCnpj || cliOpt?.taxId || undefined;
    const resolvedAddress = clientAddressInput.trim() || cliOpt?.fullAddress || undefined;
    const resolvedLicense =
      clientLicenseInput.trim() ||
      pty?.drivingLicense?.number ||
      cli?.drivingLicense?.number ||
      cli?.licenseNumber ||
      cliOpt?.licenseNumber;
    const resolvedTvdeCert =
      pty?.driverProfile?.tvdeCertificateNumber ||
      pty?.tvdeProfile?.tvdeCertificateNumber ||
      cli?.tvdeProfile?.tvdeCertificateNumber ||
      cliOpt?.tvdeCert;
    const nextVersion = editing ? (editing.version || 1) + 1 : 1;
    const firstAdditional = additionalDrivers[0];

    const basePayload: Omit<Contract, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
      contractNumber: contractNumber.trim() || getNextAutoNumber('contract'),
      templateId: chosenTpl?.id,
      templateName: chosenTpl?.name,
      templateVersion: chosenTpl?.version || 1,
      vehicleId: veh.id,
      vehiclePlate: veh.plate,
      clientId,
      partyId: partyId || pty?.id || cliOpt?.partyId || undefined,
      clientName: resolvedClientName,
      clientTaxIdSnapshot: resolvedTaxId,
      clientAddressSnapshot: resolvedAddress,
      type,
      startDate,
      startTime,
      endDate: effectiveEndDate,
      endTime,
      indefiniteDuration,
      nextClosingDate:
        indefiniteDuration || autoRenew || Boolean(customNextClosingDate)
          ? renewalSchedule.nextClosingDate
          : undefined,
      nextDueDate:
        indefiniteDuration || autoRenew || Boolean(customNextClosingDate) || Boolean(customNextDueDate)
          ? renewalSchedule.nextDueDate
          : undefined,
      nextCycleStart:
        indefiniteDuration || autoRenew || Boolean(customNextClosingDate)
          ? renewalSchedule.nextCycleStart
          : undefined,
      nextCycleEnd:
        indefiniteDuration || autoRenew || Boolean(customNextClosingDate)
          ? renewalSchedule.nextCycleEnd
          : undefined,
      closingWeekday:
        indefiniteDuration || autoRenew || Boolean(customNextClosingDate)
          ? renewalSchedule.closingWeekday
          : undefined,
      billingCycle,
      dailyCount: calc.dailyCount,
      rateAmount: Number(rateAmount) || 0,
      discountAmount: canApplyDiscounts ? Number(discountAmount) || 0 : editing?.discountAmount || 0,
      extrasTotal: calc.extrasTotal,
      vatRate: Number(vatRate) || 0,
      vatAmount: calc.vatAmount,
      subtotalBeforeVat: calc.subtotalBeforeVat,
      totalValue: calc.totalValue,
      initialTotalDue: calc.initialTotalDue,
      amountPaid: Number(amountPaid) || 0,
      amountPending: calc.amountPending,
      depositAmount: Number(depositAmount) || 0,
      depositStatus,
      franchiseAmount: Number(franchiseAmount) || 0,
      paymentTerms: paymentTerms.trim(),
      paymentSchedule: calc.paymentSchedule,
      kmPolicy,
      includedKm: kmPolicy === 'limited' ? Number(includedKm) || 0 : undefined,
      extraKmRate: kmPolicy === 'limited' ? Number(extraKmRate) || 0 : undefined,
      fuelPolicy: fuelPolicy.trim(),
      fuelCardProvider: fuelCardNumber.trim() ? fuelCardProvider : undefined,
      fuelCardNumber: fuelCardNumber.trim() || undefined,
      electricCardNumber: electricCardNumber.trim() || undefined,
      pickupLocation: pickupLocation.trim(),
      returnLocation: returnLocation.trim(),
      autoRenew: indefiniteDuration ? true : autoRenew,
      autoRenewDays: indefiniteDuration || autoRenew ? Number(autoRenewDays) || 7 : undefined,
      contractingOperatorPartyId: contractingOperatorPartyId || undefined,
      contractingOperatorName: contractingOperatorName.trim() || resolvedClientName,
      contractingOperatorTaxId: contractingOperatorTaxId.trim() || resolvedTaxId,
      primaryDriverPartyId: primaryDriverPartyId || undefined,
      primaryDriverName: primaryDriverName.trim() || resolvedClientName,
      primaryDriverLicense: primaryDriverLicense.trim() || resolvedLicense || undefined,
      responsibleDriverPartyId: responsibleDriverPartyId || undefined,
      responsibleDriverName: responsibleDriverName.trim() || undefined,
      responsibleDriverLicense: responsibleDriverLicense.trim() || resolvedLicense || undefined,
      responsibleDriverTvdeCert: responsibleDriverTvdeCert.trim() || resolvedTvdeCert || undefined,
      additionalDrivers: additionalDrivers.length > 0 ? additionalDrivers : undefined,
      extraDriver: firstAdditional
        ? {
            name: firstAdditional.name,
            nif: firstAdditional.taxId,
            licenseNumber: firstAdditional.licenseNumber,
            phone: firstAdditional.phone,
          }
        : undefined,
      additionalItems,
      extraHoursCharge: Number(extraHoursCharge) || 0,
      extraKmCharge: Number(extraKmCharge) || 0,
      missingFuelCharge: Number(missingFuelCharge) || 0,
      damagesCharge: Number(damagesCharge) || 0,
      cleaningCharge: Number(cleaningCharge) || 0,
      tollsCharge: Number(tollsCharge) || 0,
      substitutions,
      startKm: Number(startKm) || 0,
      endKm: endKm !== '' ? Number(endKm) : undefined,
      kmDriven:
        endKm !== '' && Number(endKm) >= (Number(startKm) || 0)
          ? Number(endKm) - (Number(startKm) || 0)
          : undefined,
      clauseBody: editing?.signedAt && editing.clauseBody ? editing.clauseBody : wizardPreviewBody,
      signedTemplateId: editing?.signedTemplateId,
      signedTemplateName: editing?.signedTemplateName,
      signedTemplateVersion: editing?.signedTemplateVersion,
      signedClauseBody: editing?.signedClauseBody,
      signedDocumentHash: editing?.signedDocumentHash,
      signatureType: editing?.signatureType || 'drawn_simple',
      qualifiedSignatureMeta: editing?.qualifiedSignatureMeta,
      clientSignatureUrl: editing?.clientSignatureUrl,
      companySignatureUrl: editing?.companySignatureUrl || activeCompany.signatureUrl,
      signedAt: editing?.signedAt,
      signedByClientName: editing?.signedByClientName,
      parentContractId: parentContractId || editing?.parentContractId,
      parentContractNumber: parentContractNumber || editing?.parentContractNumber,
      relationKind: relationKind || editing?.relationKind,
      sourceReservationId: sourceReservationId || editing?.sourceReservationId,
      confirmedAt: editing?.confirmedAt,
      financeConfirmationKey: editing?.financeConfirmationKey,
      generatedReceivableIds: editing?.generatedReceivableIds,
      generatedDepositId: editing?.generatedDepositId,
      version: nextVersion,
      versionHistory: [
        ...(editing?.versionHistory || []),
        {
          version: nextVersion,
          savedAt: new Date().toISOString(),
          savedBy: userProfile?.displayName || 'Utilizador',
          summary:
            mode === 'draft'
              ? 'Guardado como rascunho de locação'
              : editing
                ? 'Atualização de locação / condições financeiras'
                : `Nova locação (${CONTRACT_TYPE_LABELS[type] || type}) · Modelo ${chosenTpl?.name || 'Padrão'} v${chosenTpl?.version || 1}`,
          totalValue: calc.totalValue,
        },
      ],
      addenda: editing?.addenda || [],
      archived: editing?.archived || false,
      cancellationReason: editing?.cancellationReason,
      cancelledAt: editing?.cancelledAt,
      cancelledBy: editing?.cancelledBy,
      driverWillDrive,
      requiredLicenseCategory,
      signedPartySnapshot: editing?.signedPartySnapshot,
      signedVehicleSnapshot: editing?.signedVehicleSnapshot,
      status: targetStatus,
      notes:
        mergeRgpdStampIntoNotes(notes, contractRgpdConsent, activeCompany, 'Locatário / Contrato').slice(0, 1480) ||
        undefined,
    };

    setSaving(true);
    try {
      const savedId = await saveContract(
        basePayload,
        editing?.id,
        mode !== 'draft' && autoPostFinance
      );

      // Sync fuel & electric fleet cards directly to the DRIVER + CONTRACT (never locked to vehicle plate)
      if (savedId && clientId) {
        const driverObj = clients.find((c) => c.id === clientId);
        const resolvedDriverName =
          responsibleDriverName.trim() || primaryDriverName.trim() || driverObj?.name || basePayload.clientName;
        const cardStartDt = `${startDate}T${startTime || '00:00'}`;
        const cardEndDt =
          targetStatus === 'completed' || targetStatus === 'cancelled'
            ? `${endDate}T${endTime || '23:59'}`
            : undefined;
        const cardActive = targetStatus !== 'completed' && targetStatus !== 'cancelled';

        const syncCardForDriver = async (
          provider: 'prio' | 'galp' | 'prio_electric',
          rawCard: string
        ) => {
          const code = rawCard.trim();
          if (!code) return;
          const existingMatch = groupFleetCardAssignments.find(
            (a) =>
              !a.deletedAt &&
              a.cardOrIdentifier.trim().toLowerCase() === code.toLowerCase() &&
              (a.provider === provider ||
                (provider === 'prio_electric' && a.provider === 'prio_electric'))
          );
          await saveFleetCardAssignment(
            {
              companyId: existingMatch?.companyId,
              provider,
              cardOrIdentifier: code,
              label: existingMatch?.label,
              vehicleId: undefined,
              vehiclePlate: undefined,
              driverId: clientId,
              driverName: resolvedDriverName,
              contractId: savedId,
              contractNumber: basePayload.contractNumber,
              startDateTime: existingMatch?.startDateTime || cardStartDt,
              endDateTime: cardEndDt,
              active: cardActive,
              notes: `Anexado ao contrato ${basePayload.contractNumber} (vínculo direto no motorista)`,
            },
            existingMatch?.id
          );
        };

        if (fuelCardNumber.trim()) {
          await syncCardForDriver(fuelCardProvider, fuelCardNumber);
        }
        if (electricCardNumber.trim()) {
          await syncCardForDriver('prio_electric', electricCardNumber);
        }
      }

      setModalOpen(false);
      if (mode === 'confirm_and_sign' && savedId) {
        setSelectedContractId(savedId);
        setEditorTemplateId(chosenTpl?.id || '');
        setEditorBody(wizardPreviewBody);
        setEditorRgpdConsent(contractRgpdConsent);
        setViewMode('editor');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao guardar locação.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRentalForm('confirm');
  };

  // --- SECTION 10: EDITOR & DIGITAL SIGNATURE HELPERS ---
  const selectedContract = useMemo(
    () => contracts.find((c) => c.id === selectedContractId) || contracts[0] || null,
    [contracts, selectedContractId]
  );

  const compatibleTemplatesForSelected = useMemo(() => {
    if (!selectedContract) return managedTemplates.filter((m) => m.status === 'active');
    const compat = getCompatibleTemplatesForModality(managedTemplates, selectedContract.type);
    return compat.length > 0 ? compat : managedTemplates.filter((m) => m.status === 'active');
  }, [managedTemplates, selectedContract]);

  const loadContractIntoEditor = (ct: Contract) => {
    setSelectedContractId(ct.id);
    const isSigned = Boolean(ct.signedAt);
    const tpl =
      managedTemplates.find((x) => x.id === (isSigned ? ct.signedTemplateId || ct.templateId : ct.templateId)) ||
      getDefaultTemplateForModality(managedTemplates, ct.type) ||
      managedTemplates[0];
    setEditorTemplateId(tpl?.id || '');
    const veh = vehicles.find((v) => v.id === ct.vehicleId);
    const { client: cli, party: pty } = resolveClientAndParty(ct.clientId, ct.partyId, ct.clientName);
    setEditorBody(
      isSigned
        ? ct.signedClauseBody || ct.clauseBody || ''
        : ct.clauseBody ||
            (tpl
              ? interpolateContractBody(tpl.body, {
                  company: activeCompany,
                  contract: { ...ct, templateName: tpl.name, templateVersion: tpl.version },
                  vehicle: veh,
                  client: cli,
                  party: pty,
                  formatMoney: fmtMoney,
                })
              : '')
    );
    setEditorSigType(ct.signatureType || 'drawn_simple');
    setEditorRgpdConsent(parseRgpdConsentFromNotes(ct.notes));
    setEditorClientSig(ct.clientSignatureUrl || '');
    setEditorCompanySig(ct.companySignatureUrl || activeCompany.signatureUrl || '');
    setEditorSignedByName(ct.signedByClientName || ct.clientName);
    setQesProvider(ct.qualifiedSignatureMeta?.providerName || '');
    setQesCertRef(ct.qualifiedSignatureMeta?.certificateRef || '');
    setQesSignerEmail(ct.qualifiedSignatureMeta?.signerEmail || pty?.email || cli?.email || '');
    setEditorNotice(null);
    setViewMode('editor');
  };

  const handleEditorRgpdChange = (nextConsent: RgpdConsentState) => {
    setEditorRgpdConsent(nextConsent);
    if (selectedContract?.signedAt) return;
    const nextClause = buildContractRgpdClause(activeCompany, nextConsent);
    const marker = 'CLÁUSULA DE PROTEÇÃO DE DADOS (RGPD)';
    setEditorBody((prev) => {
      const idx = prev.indexOf(marker);
      if (idx >= 0) {
        return `${prev.slice(0, idx).trimEnd()}\n\n${nextClause}`;
      }
      return prev ? `${prev.trimEnd()}\n\n${nextClause}` : nextClause;
    });
  };

  useEffect(() => {
    if (viewMode === 'editor' && selectedContract && !editorBody) {
      loadContractIntoEditor(selectedContract);
    }
  }, [viewMode, selectedContract?.id]);

  const handleAutoFillEditorTemplate = (targetTplId?: string) => {
    if (!selectedContract) return;
    if (selectedContract.signedAt) {
      setEditorNotice({
        kind: 'err',
        text: 'Este contrato já se encontra assinado e congelado. Para alterações posteriores, crie um Aditamento ou uma Renovação Ligada.',
      });
      return;
    }
    const idToUse = targetTplId || editorTemplateId;
    const tpl =
      managedTemplates.find((x) => x.id === idToUse) ||
      getDefaultTemplateForModality(managedTemplates, selectedContract.type) ||
      managedTemplates[0];
    if (!tpl) return;
    const veh = vehicles.find((v) => v.id === selectedContract.vehicleId);
    const { client: cli, party: pty } = resolveClientAndParty(
      selectedContract.clientId,
      selectedContract.partyId,
      selectedContract.clientName
    );
    const filled = interpolateContractBody(tpl.body, {
      company: activeCompany,
      contract: { ...selectedContract, templateName: tpl.name, templateVersion: tpl.version },
      vehicle: veh,
      client: cli,
      party: pty,
      formatMoney: fmtMoney,
    });
    setEditorTemplateId(tpl.id);
    setEditorBody(filled);
    setEditorNotice({
      kind: 'ok',
      text: `Campos automáticos preenchidos com o modelo "${tpl.name}" (v${tpl.version}).`,
    });
  };

  const handleSaveEditorDocument = async () => {
    if (!selectedContract) return;
    if (selectedContract.signedAt) {
      setEditorNotice({
        kind: 'err',
        text: 'Contrato já assinado é imutável: o texto, o modelo e a versão assinada não podem ser alterados. Utilize "Novo Aditamento" ou "Nova Renovação Ligada".',
      });
      return;
    }
    if (editorSigType === 'qualified_electronic' && (!qesProvider.trim() || !qesCertRef.trim())) {
      setEditorNotice({
        kind: 'err',
        text: 'Para Assinatura Eletrónica Qualificada (eIDAS), indique o fornecedor certificado e a referência do certificado/envelope.',
      });
      return;
    }

    const chosenTpl =
      managedTemplates.find((x) => x.id === editorTemplateId) ||
      getDefaultTemplateForModality(managedTemplates, selectedContract.type) ||
      managedTemplates[0];

    setEditorSaving(true);
    setEditorNotice(null);
    try {
      const nextVersion = (selectedContract.version || 1) + 1;
      const isSignedNow =
        (editorSigType === 'drawn_simple' && Boolean(editorClientSig)) ||
        (editorSigType === 'qualified_electronic' && Boolean(qesCertRef.trim()));
      const signedTimestamp = isSignedNow ? new Date().toISOString() : undefined;

      const veh = vehicles.find((v) => v.id === selectedContract.vehicleId);
      const { client: cli, party: pty } = resolveClientAndParty(
        selectedContract.clientId,
        selectedContract.partyId,
        selectedContract.clientName
      );

      // Freeze exact template id/name/version + body + integrity hash on signature
      const frozenSignSnap =
        isSignedNow && chosenTpl
          ? buildSignedContractSnapshot({
              company: activeCompany,
              contract: selectedContract,
              template: chosenTpl,
              vehicle: veh,
              client: cli,
              party: pty,
              formatMoney: fmtMoney,
              customClauseBody: editorBody,
            })
          : undefined;

      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = selectedContract;
      await saveContract(
        {
          ...rest,
          templateId: chosenTpl?.id || editorTemplateId,
          templateName: chosenTpl?.name || selectedContract.templateName,
          templateVersion: chosenTpl?.version || selectedContract.templateVersion || 1,
          clauseBody: editorBody,
          notes:
            mergeRgpdStampIntoNotes(
              selectedContract.notes,
              editorRgpdConsent,
              activeCompany,
              'Locatário / Contrato'
            ).slice(0, 1480) || undefined,
          ...(frozenSignSnap || {}),
          signatureType: editorSigType,
          qualifiedSignatureMeta:
            editorSigType === 'qualified_electronic'
              ? {
                  providerName: qesProvider.trim(),
                  certificateRef: qesCertRef.trim(),
                  signerEmail: qesSignerEmail.trim() || undefined,
                  signedAt: signedTimestamp,
                }
              : undefined,
          clientSignatureUrl: editorClientSig || undefined,
          companySignatureUrl: editorCompanySig || undefined,
          signedAt: signedTimestamp,
          signedByClientName: editorSignedByName.trim() || selectedContract.clientName,
          version: nextVersion,
          versionHistory: [
            ...(selectedContract.versionHistory || []),
            {
              version: nextVersion,
              savedAt: new Date().toISOString(),
              savedBy: userProfile?.displayName || 'Utilizador',
              summary: isSignedNow
                ? `Contrato assinado e congelado (${chosenTpl?.name || 'Modelo'} v${chosenTpl?.version || 1} · ${editorSigType === 'qualified_electronic' ? 'Qualificada eIDAS' : 'Desenhada Simples'})`
                : `Edição de cláusulas (${chosenTpl?.name || 'Modelo'} v${chosenTpl?.version || 1})`,
              totalValue: selectedContract.totalValue,
              clauseBody: editorBody.slice(0, 600),
            },
          ],
        },
        id,
        false
      );
      setEditorNotice({
        kind: 'ok',
        text: isSignedNow
          ? `Contrato v${nextVersion} assinado e protegido contra alterações posteriores (selo ${frozenSignSnap?.signedDocumentHash || 'OK'}).`
          : `Contrato v${nextVersion} guardado com sucesso.`,
      });
    } catch (err) {
      setEditorNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar documento contratual.',
      });
    } finally {
      setEditorSaving(false);
    }
  };

  const handleExportOfficialContractPDF = (ct: Contract, customBody?: string) => {
    const liveTpl =
      managedTemplates.find((x) => x.id === (ct.signedTemplateId || ct.templateId || editorTemplateId)) ||
      getDefaultTemplateForModality(managedTemplates, ct.type);
    const veh = vehicles.find((v) => v.id === ct.vehicleId);
    const { client: cli, party: pty } = resolveClientAndParty(ct.clientId, ct.partyId, ct.clientName);

    const effectiveContract: Contract =
      ct.signedAt
        ? ct
        : {
            ...ct,
            clauseBody: customBody || ct.clauseBody,
            signatureType:
              ct.id === selectedContract?.id && viewMode === 'editor'
                ? editorSigType
                : ct.signatureType || 'drawn_simple',
            clientSignatureUrl:
              ct.id === selectedContract?.id && viewMode === 'editor'
                ? editorClientSig || ct.clientSignatureUrl
                : ct.clientSignatureUrl,
            companySignatureUrl:
              (ct.id === selectedContract?.id && viewMode === 'editor'
                ? editorCompanySig || ct.companySignatureUrl
                : ct.companySignatureUrl) || activeCompany.signatureUrl,
          };

    const payload = buildContractPdfPayload({
      company: activeCompany,
      contract: effectiveContract,
      liveTemplate: liveTpl,
      vehicle: veh,
      client: cli,
      party: pty,
      formatMoney: fmtMoney,
    });

    exportContractPDF(`contrato_${ct.contractNumber}_v${ct.version || 1}`, payload);
  };

  const handleIdempotentConfirm = async (ct: Contract) => {
    try {
      const res = await confirmRentalContract(ct.id);
      setEditorNotice({
        kind: 'ok',
        text:
          res.createdReceivables > 0 || res.depositCreated
            ? `Locação ${ct.contractNumber} confirmada: ${res.createdReceivables} parcela(s) a receber${res.depositCreated ? ' + caução separada' : ''} gerada(s).`
            : `Locação ${ct.contractNumber} já confirmada (nenhum lançamento financeiro duplicado).`,
      });
    } catch (err) {
      setEditorNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao confirmar locação.',
      });
    }
  };

  const handleAddAddendum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContract || !adTitle.trim() || !adBody.trim()) return;
    const count = (selectedContract.addenda?.length || 0) + 1;
    const newAd: ContractAddendum = {
      id: `ad_${Date.now()}`,
      number: `AD-${String(count).padStart(2, '0')}`,
      date: todayIso(),
      title: adTitle.trim(),
      body: adBody.trim(),
      valueDelta: Number(adDelta) || 0,
      createdBy: userProfile?.displayName || 'Utilizador',
    };
    const nextVersion = (selectedContract.version || 1) + 1;
    const nextTotal = Math.max(0, Math.round((selectedContract.totalValue + newAd.valueDelta) * 100) / 100);
    const nextPending = Math.max(0, Math.round((nextTotal - (selectedContract.amountPaid || 0)) * 100) / 100);
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = selectedContract;
    await saveContract(
      {
        ...rest,
        totalValue: nextTotal,
        amountPending: nextPending,
        addenda: [...(selectedContract.addenda || []), newAd],
        version: nextVersion,
        versionHistory: [
          ...(selectedContract.versionHistory || []),
          {
            version: nextVersion,
            savedAt: new Date().toISOString(),
            savedBy: userProfile?.displayName || 'Utilizador',
            summary: `Aditamento ${newAd.number}: ${newAd.title} (${newAd.valueDelta >= 0 ? '+' : ''}${fmtMoney(newAd.valueDelta)})`,
            totalValue: nextTotal,
          },
        ],
      },
      id,
      false
    );
    setAdTitle('');
    setAdBody('');
    setAdDelta(0);
    setAddendumOpen(false);
    setEditorNotice({ kind: 'ok', text: `Aditamento ${newAd.number} adicionado com sucesso (contrato original preservado).` });
  };

  const openRenewModal = (ct: Contract) => {
    // Signed contracts should create a linked renewal contract to keep the signed original intact
    if (ct.signedAt) {
      openLinkedRenewalWizard(ct);
      return;
    }
    setRenewTarget(ct);
    setRenewNewEndDate(addDaysIso(ct.endDate, ct.autoRenewDays || 7));
    setRenewNote('Renovação contratual acordada entre as partes.');
    setRenewOpen(true);
  };

  const handleConfirmRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewTarget || !renewNewEndDate || renewNewEndDate <= renewTarget.endDate) return;
    const overlap = findContractOverlap(
      renewTarget.vehicleId,
      renewTarget.startDate,
      renewNewEndDate,
      renewTarget.id,
      renewTarget.startTime,
      renewTarget.endTime
    );
    if (overlap) {
      setEditorNotice({
        kind: 'err',
        text: `Renovação bloqueada: sobreposição com contrato ${overlap.contractNumber} (${overlap.startDate} → ${overlap.endDate}).`,
      });
      setRenewOpen(false);
      return;
    }
    const newDays = diffDaysInclusive(renewTarget.startDate, renewNewEndDate);
    const nextVersion = (renewTarget.version || 1) + 1;
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = renewTarget;
    await saveContract(
      {
        ...rest,
        endDate: renewNewEndDate,
        dailyCount: newDays,
        status: renewTarget.status === 'completed' ? 'active' : renewTarget.status,
        version: nextVersion,
        versionHistory: [
          ...(renewTarget.versionHistory || []),
          {
            version: nextVersion,
            savedAt: new Date().toISOString(),
            savedBy: userProfile?.displayName || 'Utilizador',
            summary: `Renovação de contrato até ${renewNewEndDate}. ${renewNote}`.trim(),
            totalValue: renewTarget.totalValue,
          },
        ],
      },
      id,
      false
    );
    setRenewOpen(false);
    setEditorNotice({ kind: 'ok', text: `Contrato ${renewTarget.contractNumber} renovado até ${renewNewEndDate}.` });
  };

  const handleToggleArchive = async (ct: Contract) => {
    await toggleArchiveContract(ct.id, !ct.archived);
  };

  const openCancelModal = (ct: Contract) => {
    setCancelTarget(ct);
    setCancelReason('');
    setCancelError(null);
    setCancelOpen(true);
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 5) {
      setCancelError('A justificação de cancelamento é obrigatória (mínimo 5 caracteres).');
      return;
    }
    try {
      const nextVersion = (cancelTarget.version || 1) + 1;
      const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = cancelTarget;
      await saveContract(
        {
          ...rest,
          status: 'cancelled',
          cancellationReason: cancelReason.trim(),
          cancelledAt: new Date().toISOString(),
          cancelledBy: userProfile?.displayName || 'Utilizador',
          version: nextVersion,
          versionHistory: [
            ...(cancelTarget.versionHistory || []),
            {
              version: nextVersion,
              savedAt: new Date().toISOString(),
              savedBy: userProfile?.displayName || 'Utilizador',
              summary: `Cancelamento justificado: ${cancelReason.trim()}`,
              totalValue: cancelTarget.totalValue,
            },
          ],
        },
        id,
        false
      );
      setCancelOpen(false);
      setCancelTarget(null);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Sem permissão para cancelar contrato.');
    }
  };

  // --- CALENDAR GRID COMPUTATION ---
  const calendarDays = useMemo(() => {
    const arr: string[] = [];
    for (let i = 0; i < calendarSpan; i++) {
      arr.push(addDaysIso(calendarStart, i));
    }
    return arr;
  }, [calendarStart, calendarSpan]);

  const calendarVehicles = useMemo(() => {
    const q = calendarSearch.trim().toLowerCase();
    return vehicles
      .filter((v) => v.status !== 'sold' && v.status !== 'inactive')
      .filter((v) => !q || `${v.plate} ${v.brand} ${v.model}`.toLowerCase().includes(q));
  }, [vehicles, calendarSearch]);

  // --- DATA TABLE COLUMNS ---
  const columns: ColumnDef<Contract>[] = useMemo(
    () => [
      {
        key: 'contractNumber',
        label: 'N.º Contrato & Modelo',
        sortValue: (c) => c.contractNumber,
        exportValue: (c) => c.contractNumber,
        render: (c) => {
          const tplName = c.signedTemplateName || c.templateName;
          const tplVer = c.signedTemplateVersion || c.templateVersion;
          return (
            <div>
              <p className="font-mono font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5 flex-wrap">
                <span>{c.contractNumber}</span>
                <span className="text-[10px] text-zinc-400">v{c.version || 1}</span>
                {c.parentContractNumber && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    {c.relationKind === 'addendum' ? 'Adit.' : 'Renov.'} {c.parentContractNumber}
                  </span>
                )}
                {c.archived && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                    Arquivado
                  </span>
                )}
              </p>
              <p className="text-[11px] text-zinc-500">
                {CONTRACT_TYPE_LABELS[c.type] || c.type}
                {tplName ? ` · ${tplName} (v${tplVer || 1})` : ''}
              </p>
            </div>
          );
        },
      },
      {
        key: 'vehiclePlate',
        label: 'Viatura',
        sortValue: (c) => c.vehiclePlate,
        exportValue: (c) => c.vehiclePlate,
        render: (c) => (
          <div>
            <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">{c.vehiclePlate}</span>
            {c.substitutions && c.substitutions.length > 0 && (
              <p className="text-[10px] text-[#9A7732] dark:text-[#D4AF37]">
                {c.substitutions.length} substituição(ões)
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'clientName',
        label: 'Cliente / Condutor',
        sortValue: (c) => c.clientName,
        exportValue: (c) => c.clientName,
        render: (c) => (
          <div>
            <p className="font-medium text-zinc-900 dark:text-zinc-100">{c.clientName}</p>
            {c.responsibleDriverName && (c.type === 'tvde' || c.type === 'slot') && (
              <p className="text-[11px] text-indigo-600 dark:text-indigo-400">
                Motorista: {c.responsibleDriverName}
              </p>
            )}
            {c.additionalDrivers && c.additionalDrivers.length > 0 ? (
              <p className="text-[11px] text-zinc-500">
                +{c.additionalDrivers.length} condutor(es) adicional(is)
              </p>
            ) : c.extraDriver?.name ? (
              <p className="text-[11px] text-zinc-500">+ Condutor: {c.extraDriver.name}</p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'period',
        label: 'Período / Renovação',
        sortValue: (c) => c.startDate,
        exportValue: (c) =>
          c.indefiniteDuration
            ? `${c.startDate} → INDETERMINADO (Próx. Fecho ${formatIsoPt(c.nextClosingDate || c.endDate)})`
            : `${c.startDate} ${c.startTime || ''} → ${c.endDate} ${c.endTime || ''}`,
        render: (c) => {
          const sched = c.indefiniteDuration
            ? computeWeeklyRenewalSchedule(c.startDate, c.billingCycle)
            : null;
          return (
            <div>
              <p className="font-mono text-xs text-zinc-800 dark:text-zinc-200">
                {formatIsoPt(c.startDate)} {c.startTime || ''} →{' '}
                {c.indefiniteDuration ? (
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">INDETERMINADO</span>
                ) : (
                  `${formatIsoPt(c.endDate)} ${c.endTime || ''}`
                )}
              </p>
              <p className="text-[11px] text-zinc-500">
                {c.indefiniteDuration && sched ? (
                  <>
                    Semanal Auto · Próx. Fecho{' '}
                    <span className="font-mono text-zinc-700 dark:text-zinc-300">
                      {formatIsoPt(c.nextClosingDate || sched.nextClosingDate)} ({sched.closingWeekdayLabel})
                    </span>
                  </>
                ) : (
                  <>
                    {c.dailyCount || diffDaysInclusive(c.startDate, c.endDate)} dias ·{' '}
                    {c.autoRenew ? 'Renov. Auto' : c.billingCycle}
                  </>
                )}
              </p>
            </div>
          );
        },
      },
      {
        key: 'totalValue',
        label: 'Locação (c/ IVA)',
        align: 'right',
        sortValue: (c) => c.totalValue,
        exportValue: (c) => c.totalValue,
        render: (c) => (
          <div className="text-right">
            <p className="font-mono font-semibold text-zinc-950 dark:text-white">{fmtMoney(c.totalValue)}</p>
            {(c.amountPending ?? 0) > 0 && (
              <p className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                Pend.: {fmtMoney(c.amountPending || 0)}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'depositAmount',
        label: 'Caução (Separada)',
        align: 'right',
        sortValue: (c) => c.depositAmount,
        exportValue: (c) => c.depositAmount,
        render: (c) => (
          <div className="text-right">
            <p className="font-mono text-xs text-zinc-700 dark:text-zinc-300">{fmtMoney(c.depositAmount)}</p>
            <p className="text-[10px] uppercase text-zinc-500">{c.depositStatus}</p>
          </div>
        ),
      },
      {
        key: 'signature',
        label: 'Assinatura',
        sortValue: (c) => (c.signedAt ? '1' : '0'),
        exportValue: (c) => (c.signedAt ? `${c.signatureType || 'drawn_simple'} (${c.signedAt})` : 'Pendente'),
        render: (c) =>
          c.signedAt ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Lock className="w-3.5 h-3.5" />
              {c.signatureType === 'qualified_electronic' ? 'Qualificada' : 'Assinado'}
            </span>
          ) : (
            <span className="text-xs text-zinc-400">Pendente</span>
          ),
      },
      {
        key: 'status',
        label: 'Estado',
        sortValue: (c) => c.status,
        exportValue: (c) => c.status,
        render: (c) => {
          const map: Record<ContractStatus, { label: string; cls: string }> = {
            draft: { label: 'Rascunho', cls: 'text-zinc-500 dark:text-zinc-400' },
            reserved: { label: 'Reservado', cls: 'text-amber-600 dark:text-amber-400' },
            active: { label: 'Ativo', cls: 'text-emerald-600 dark:text-emerald-400' },
            completed: { label: 'Concluído', cls: 'text-zinc-500 dark:text-zinc-400' },
            cancelled: { label: 'Cancelado', cls: 'text-red-600 dark:text-red-400' },
          };
          const item = map[c.status] || map.reserved;
          return <span className={`text-xs font-semibold ${item.cls}`}>{item.label}</span>;
        },
      },
    ],
    [language, cur]
  );

  return (
    <div className="space-y-6">
      {/* Header + 3-View Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold tracking-tight text-zinc-950 dark:text-white">
            Locações e Contratos
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Fluxo guiado Particular, TVDE e SLOT, modelos versionados por modalidade, proteção pós-assinatura e ligação automática a Frota, Checklists e Financeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-1">
            {[
              { id: 'list' as const, label: 'Locações & Contratos', icon: FileCheck2 },
              { id: 'calendar' as const, label: 'Calendário Frota', icon: Calendar },
              { id: 'editor' as const, label: 'Pré-visualização & Assinatura', icon: PenTool },
            ].map((item) => {
              const Icon = item.icon;
              const active = viewMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewMode(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova locação
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Reservas Agendadas</p>
          <p className="text-xl font-mono font-bold text-amber-600 dark:text-amber-400 mt-1">
            {kpis.reservedCount}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Locações Ativas</p>
          <p className="text-xl font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1">
            {kpis.activeCount}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Receita Contratada</p>
          <p className="text-xl font-mono font-bold text-zinc-950 dark:text-white mt-1">
            {fmtMoney(kpis.activeRevenue)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Cauções Retidas (Separadas)</p>
          <p className="text-xl font-mono font-bold text-[#9A7732] dark:text-[#D4AF37] mt-1">
            {fmtMoney(kpis.depositsHeld)}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Saldo Pendente</p>
          <p className="text-xl font-mono font-bold text-red-600 dark:text-red-400 mt-1">
            {fmtMoney(kpis.totalPending)}
          </p>
        </div>
      </div>

      {/* VIEW 1: VISUAL FLEET AVAILABILITY CALENDAR */}
      {viewMode === 'calendar' && (
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCalendarStart(addDaysIso(calendarStart, -calendarSpan))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer"
                aria-label="Período anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCalendarStart(todayIso())}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() => setCalendarStart(addDaysIso(calendarStart, calendarSpan))}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer"
                aria-label="Período seguinte"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-300 ml-1">
                {calendarDays[0]} → {calendarDays[calendarDays.length - 1]}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={calendarSearch}
                onChange={(e) => setCalendarSearch(e.target.value)}
                placeholder="Filtrar matrícula ou modelo..."
                className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 focus:outline-none focus:border-[#C6A15B]"
              />
              <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                {([14, 30] as const).map((span) => (
                  <button
                    key={span}
                    type="button"
                    onClick={() => setCalendarSpan(span)}
                    className={`px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      calendarSpan === span
                        ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {span} dias
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="px-4 py-2 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-4 text-[11px] text-zinc-600 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Aluguer Ativo
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-amber-500 inline-block" /> Reservada
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-indigo-600 inline-block" /> TVDE / SLOT / Uber Eats
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-red-600 inline-block" /> Manutenção
            </span>
            <span className="ml-auto text-[#9A7732] dark:text-[#D4AF37]">
              Clique num dia livre para criar reserva imediata
            </span>
          </div>

          <div className="overflow-x-auto">
            {calendarVehicles.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                Nenhuma viatura operacional registada. Cadastre viaturas no módulo Frota para visualizar o calendário.
              </div>
            ) : (
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900">
                    <th className="sticky left-0 z-10 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-left font-semibold min-w-[180px] border-r border-zinc-200 dark:border-zinc-800">
                      Viatura
                    </th>
                    {calendarDays.map((day) => {
                      const dObj = new Date(`${day}T12:00:00`);
                      const isToday = day === todayIso();
                      const isWeekend = dObj.getDay() === 0 || dObj.getDay() === 6;
                      return (
                        <th
                          key={day}
                          className={`px-1 py-2 text-center font-mono min-w-[44px] border-r border-zinc-100 dark:border-zinc-900 ${
                            isToday
                              ? 'bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] font-bold'
                              : isWeekend
                                ? 'bg-zinc-100/70 dark:bg-zinc-900/80 text-zinc-500'
                                : 'text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          <div className="text-[10px]">{day.slice(8, 10)}</div>
                          <div className="text-[9px] opacity-70">{day.slice(5, 7)}</div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {calendarVehicles.map((v) => {
                    const vContracts = contracts.filter(
                      (c) => c.vehicleId === v.id && (c.status === 'active' || c.status === 'reserved')
                    );
                    const vMaints = maintenances.filter(
                      (m) => m.vehicleId === v.id && m.status !== 'completed'
                    );
                    return (
                      <tr key={v.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                        <td className="sticky left-0 z-10 bg-white dark:bg-zinc-950 px-3 py-2 border-r border-zinc-200 dark:border-zinc-800">
                          <p className="font-mono font-bold text-zinc-950 dark:text-white">{v.plate}</p>
                          <p className="text-[11px] text-zinc-500 truncate max-w-[165px]">
                            {v.brand} {v.model}
                          </p>
                        </td>
                        {calendarDays.map((day) => {
                          const ct = vContracts.find((c) => day >= c.startDate && day <= c.endDate);
                          const mt = !ct
                            ? vMaints.find(
                                (m) => day >= m.entryDate && (!m.exitDate || day <= m.exitDate)
                              )
                            : undefined;

                          if (ct) {
                            const isTvde =
                              ct.type === 'tvde' || ct.type === 'uber_eats' || ct.type === 'slot';
                            const bg =
                              ct.status === 'reserved'
                                ? 'bg-amber-500 text-zinc-950'
                                : isTvde
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-emerald-600 text-white';
                            const isStart = day === ct.startDate || day === calendarDays[0];
                            return (
                              <td
                                key={day}
                                onClick={() => openEditModal(ct)}
                                title={`${ct.contractNumber} · ${ct.clientName} (${ct.startDate} → ${ct.endDate})`}
                                className="p-0.5 border-r border-zinc-100 dark:border-zinc-900 cursor-pointer"
                              >
                                <div
                                  className={`h-7 rounded-sm px-1 flex items-center text-[10px] font-semibold truncate ${bg}`}
                                >
                                  {isStart ? ct.clientName.split(' ')[0] : ''}
                                </div>
                              </td>
                            );
                          }

                          if (mt) {
                            return (
                              <td
                                key={day}
                                title={`Manutenção: ${mt.description}`}
                                className="p-0.5 border-r border-zinc-100 dark:border-zinc-900"
                              >
                                <div className="h-7 rounded-sm bg-red-600/85 text-white text-[9px] flex items-center justify-center font-semibold">
                                  OF
                                </div>
                              </td>
                            );
                          }

                          return (
                            <td
                              key={day}
                              onClick={() => canCreate && openCreateModal(v.id, day)}
                              title={`Disponível em ${day} — clique para reservar`}
                              className={`p-0.5 border-r border-zinc-100 dark:border-zinc-900 ${
                                canCreate
                                  ? 'cursor-pointer hover:bg-[#C6A15B]/20 transition-colors'
                                  : ''
                              }`}
                            >
                              <div className="h-7" />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: RESERVATIONS & CONTRACTS TABLE */}
      {viewMode === 'list' && (
        <DataTable
          tableId="contracts_v10"
          title="Reservas, Alugueres e Contratos"
          data={filteredContracts}
          columns={columns}
          highlightId={highlightId}
          searchKeys={(c) =>
            `${c.contractNumber} ${c.vehiclePlate} ${c.clientName} ${CONTRACT_TYPE_LABELS[c.type] || ''} ${c.pickupLocation || ''}`
          }
          filterBar={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">Todos os Estados</option>
                <option value="draft">Rascunho</option>
                <option value="reserved">Reservado</option>
                <option value="active">Ativo</option>
                <option value="completed">Concluído</option>
                <option value="cancelled">Cancelado</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">Todas as Modalidades</option>
                {(Object.entries(CONTRACT_TYPE_LABELS) as [ContractType, string][]).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer ml-1">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                  className="accent-[#C6A15B]"
                />
                Mostrar arquivados
              </label>
            </div>
          }
          rowActions={(ct) => (
            <div className="flex items-center justify-end gap-1">
              {canEdit && (ct.status === 'draft' || (ct.status === 'reserved' && !ct.financeConfirmationKey)) && (
                <button
                  type="button"
                  onClick={() => handleIdempotentConfirm(ct)}
                  title="Confirmar Locação e Gerar Financeiro (Sem Duplicar)"
                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/15 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
              )}
              {canEdit && ct.status === 'reserved' && (
                <button
                  type="button"
                  onClick={() => openConvertReservationModal(ct)}
                  title="Converter Reserva em Locação Ativa (Reutilizar Pagamentos)"
                  className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-500/15 cursor-pointer"
                >
                  <Car className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => loadContractIntoEditor(ct)}
                title="Pré-visualizar, Assinar ou Ver Versão Congelada"
                className="p-1.5 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/15 cursor-pointer"
              >
                <PenTool className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openEditModal(ct, 'inspections')}
                title="Vistorias e Anexos (Entrega, Devolução & Comparação)"
                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/15 cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
              </button>
              {(ct.type === 'tvde' || ct.type === 'slot' || ct.type === 'uber_eats') && (
                <button
                  type="button"
                  onClick={() => openEditModal(ct, 'settlement')}
                  title="Fechamento Semanal Individual do Motorista"
                  className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-500/15 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleExportOfficialContractPDF(ct)}
                title="Emissão Contrato (PDF Oficial)"
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              {canEdit && ct.status !== 'cancelled' && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditModal(ct, 'substitution')}
                    title="Substituir Viatura"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-indigo-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openRenewModal(ct)}
                    title={ct.signedAt ? 'Criar Renovação Ligada (Preserva Original Assinado)' : 'Renovar Contrato'}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-emerald-600 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(ct)}
                    title="Editar Locação / Financeiro"
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => handleToggleArchive(ct)}
                  title={ct.archived ? 'Desarquivar' : 'Arquivar'}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  {ct.archived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                </button>
              )}
              {canCancel && ct.status !== 'cancelled' && (
                <button
                  type="button"
                  onClick={() => openCancelModal(ct)}
                  title="Cancelar com Justificação Obrigatória"
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-amber-600 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deleteContract(ct.id)}
                  title={t.delete}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* VIEW 3: CONTRACT PREVIEW, IMMUTABLE POST-SIGNATURE & OPERATIONAL CHECKLIST LINK */}
      {viewMode === 'editor' && (
        <div className="space-y-4">
          {contracts.length === 0 ? (
            <div className="p-10 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-center space-y-3">
              <p className="text-sm text-zinc-500">
                Ainda não existem locações ou contratos registados para pré-visualizar ou assinar.
              </p>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  className="px-4 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Criar Primeira Locação
                </button>
              )}
            </div>
          ) : selectedContract ? (
            (() => {
              const isSignedLocked = Boolean(selectedContract.signedAt);
              const activeEditorTpl =
                managedTemplates.find((m) => m.id === (isSignedLocked ? selectedContract.signedTemplateId || selectedContract.templateId : editorTemplateId)) ||
                getDefaultTemplateForModality(managedTemplates, selectedContract.type);
              const shownTemplateName = isSignedLocked
                ? selectedContract.signedTemplateName || selectedContract.templateName || activeEditorTpl?.name || 'Modelo SAF'
                : activeEditorTpl?.name || selectedContract.templateName || 'Modelo SAF';
              const shownTemplateVersion = isSignedLocked
                ? selectedContract.signedTemplateVersion || selectedContract.templateVersion || 1
                : activeEditorTpl?.version || selectedContract.templateVersion || 1;

              const deliveryCheck = inspections.find(
                (ins) => ins.contractId === selectedContract.id && ins.inspectionType === 'delivery'
              );
              const returnCheck = inspections.find(
                (ins) => ins.contractId === selectedContract.id && ins.inspectionType === 'return'
              );
              const reqUsage =
                selectedContract.type === 'tvde' || selectedContract.type === 'slot'
                  ? 'tvde'
                  : selectedContract.type === 'uber_eats'
                    ? 'uber_eats'
                    : 'rent_a_car';
              const insCov = checkVehicleInsuranceCoverage(
                selectedContract.vehicleId,
                reqUsage,
                selectedContract.startDate
              );
              const driverRefId =
                selectedContract.responsibleDriverPartyId ||
                selectedContract.primaryDriverPartyId ||
                selectedContract.partyId ||
                selectedContract.clientId;
              const driverParty = parties.find(
                (p) => p.id === driverRefId || p.linkedClientId === selectedContract.clientId
              );
              const docCheck = checkDriverDocumentsForHandover(driverRefId, {
                operation: 'delivery',
                operationDate: selectedContract.startDate,
                rentalEndDate: selectedContract.endDate,
                driverWillDrive: selectedContract.driverWillDrive !== false,
                requiredCategory: selectedContract.requiredLicenseCategory || 'B',
              });
              const readiness = evaluateModalityDeliveryReadiness({
                contract: selectedContract,
                driverParty,
                insuranceValid: insCov.valid,
                insuranceReason: insCov.reason,
                driverDocsAllowed: docCheck.allowed,
                driverDocsReasons: docCheck.blockingReasons,
                hasDeliveryChecklist: Boolean(deliveryCheck),
              });

              return (
                <>
                  {/* Selector & Toolbar */}
                  <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div>
                        <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-0.5">
                          Contrato Selecionado
                        </label>
                        <select
                          value={selectedContract.id}
                          onChange={(e) => {
                            const found = contracts.find((c) => c.id === e.target.value);
                            if (found) loadContractIntoEditor(found);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                        >
                          {contracts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.contractNumber} · {c.clientName} ({c.vehiclePlate}) — v{c.version || 1}
                              {c.signedAt ? ' [ASSINADO]' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-0.5">
                          Modelo da Modalidade ({CONTRACT_TYPE_LABELS[selectedContract.type] || selectedContract.type})
                        </label>
                        <select
                          value={editorTemplateId}
                          disabled={isSignedLocked}
                          onChange={(e) => setEditorTemplateId(e.target.value)}
                          className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 max-w-[300px] disabled:opacity-60"
                        >
                          {compatibleTemplatesForSelected.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.name} (v{tpl.version}){tpl.isDefault ? ' ★ Padrão' : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {!isSignedLocked && (
                        <button
                          type="button"
                          onClick={() => handleAutoFillEditorTemplate(editorTemplateId)}
                          className="mt-4 px-3 py-1.5 rounded-lg border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] text-xs font-semibold hover:bg-[#C6A15B]/10 cursor-pointer"
                        >
                          Aplicar Modelo & Auto-Preencher
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setAddendumOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                          Novo Aditamento ({selectedContract.addenda?.length || 0})
                        </button>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openRenewModal(selectedContract)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {isSignedLocked ? 'Nova Renovação Ligada' : 'Renovar'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleExportOfficialContractPDF(selectedContract, editorBody)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Gerar PDF Oficial
                      </button>
                      {(canEdit || canSign) && !isSignedLocked && (
                        <button
                          type="button"
                          disabled={editorSaving}
                          onClick={handleSaveEditorDocument}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold hover:bg-[#b5914d] disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {editorSaving ? 'A guardar...' : 'Guardar Versão & Assinar'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isSignedLocked && (
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5">
                      <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <div>
                        <p className="font-semibold">
                          Contrato Assinado e Congelado — Modelo &ldquo;{shownTemplateName}&rdquo; (v{shownTemplateVersion})
                          {selectedContract.signedDocumentHash ? ` · Selo ${selectedContract.signedDocumentHash}` : ''}
                        </p>
                        <p className="mt-0.5">
                          Assinado em {new Date(selectedContract.signedAt!).toLocaleString('pt-PT')}. Alterações futuras no modelo de contrato não modificam este contrato nem o seu PDF. Para alterações posteriores, registe um <strong>Aditamento</strong> ou crie uma <strong>Renovação Ligada</strong>.
                        </p>
                      </div>
                    </div>
                  )}

                  {editorNotice && (
                    <div
                      className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                        editorNotice.kind === 'ok'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {editorNotice.kind === 'ok' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{editorNotice.text}</span>
                    </div>
                  )}

                  {/* Mandatory Legal Validation Notice */}
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <p>{TEMPLATE_MINUTA_NOTICE} {LEGAL_VALIDATION_NOTICE}</p>
                  </div>

                  {selectedContract.status === 'cancelled' && selectedContract.cancellationReason && (
                    <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
                      <strong>Contrato Cancelado</strong> em{' '}
                      {selectedContract.cancelledAt
                        ? new Date(selectedContract.cancelledAt).toLocaleString('pt-PT')
                        : '—'}{' '}
                      por {selectedContract.cancelledBy || '—'}. Justificação:{' '}
                      {selectedContract.cancellationReason}
                    </div>
                  )}

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                    {/* Left 7 Cols: Corporate Header + Rich Clause Preview/Editor */}
                    <div className="xl:col-span-7 space-y-4">
                      <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                        {/* Corporate Preview Band showing Template Name & Version */}
                        <div className="p-4 bg-[#0A0A0B] text-white flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {activeCompany.logoUrl && isSafeImageSrc(activeCompany.logoUrl) && (
                              <img
                                src={activeCompany.logoUrl}
                                alt={activeCompany.tradeName}
                                className="w-10 h-10 rounded-lg object-cover border border-[#C6A15B]/50 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-display font-bold text-[#D4AF37] truncate">
                                {activeCompany.tradeName}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                Modelo: {shownTemplateName} (v{shownTemplateVersion})
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-xs font-bold">{selectedContract.contractNumber}</p>
                            <p className="text-[11px] text-[#C6A15B]">
                              Registo v{selectedContract.version || 1} · {selectedContract.vehiclePlate}
                            </p>
                          </div>
                        </div>

                        <div className="p-4">
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-2">
                            {isSignedLocked
                              ? 'Documento Contratual Assinado (Somente Leitura)'
                              : 'Cláusulas Contratuais (editável antes da assinatura)'}
                          </label>
                          <textarea
                            rows={22}
                            readOnly={isSignedLocked}
                            value={editorBody}
                            onChange={(e) => !isSignedLocked && setEditorBody(e.target.value)}
                            className="w-full p-3.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono text-xs leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#C6A15B] read-only:opacity-85"
                          />
                        </div>
                      </div>

                      {/* Addenda List */}
                      {(selectedContract.addenda || []).length > 0 && (
                        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                            Aditamentos Registados ({selectedContract.addenda?.length})
                          </h3>
                          {selectedContract.addenda?.map((ad) => (
                            <div
                              key={ad.id}
                              className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-zinc-950 dark:text-white">
                                  {ad.number} — {ad.title}
                                </span>
                                <span className="font-mono text-[#9A7732] dark:text-[#D4AF37]">
                                  {ad.valueDelta >= 0 ? '+' : ''}
                                  {fmtMoney(ad.valueDelta)} · {ad.date}
                                </span>
                              </div>
                              <p className="text-zinc-600 dark:text-zinc-400 mt-1 whitespace-pre-wrap">
                                {ad.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right 5 Cols: Delivery/Return Operational Link + Digital Signature + Version History */}
                    <div className="xl:col-span-5 space-y-4">
                      {/* Operational Delivery & Return Checklist / Deposit Panel */}
                      <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                            Entrega, Devolução & Caução
                          </h3>
                          <span
                            className={`text-[11px] font-semibold ${
                              readiness.ready
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {readiness.ready ? 'Apto p/ Entrega' : 'Bloqueios Pendentes'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                            <p className="text-zinc-500">Seguro</p>
                            <p className={`font-semibold mt-0.5 ${readiness.insuranceValid ? 'text-emerald-600' : 'text-red-500'}`}>
                              {readiness.insuranceValid ? 'Válido' : 'Inválido'}
                            </p>
                          </div>
                          <div className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                            <p className="text-zinc-500">Docs Condutor</p>
                            <p className={`font-semibold mt-0.5 ${readiness.driverDocsValid ? 'text-emerald-600' : 'text-red-500'}`}>
                              {readiness.driverDocsValid ? 'Conformes' : 'Pendentes'}
                            </p>
                          </div>
                          <div className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                            <p className="text-zinc-500">Checklists</p>
                            <p className="font-semibold mt-0.5 text-zinc-900 dark:text-white">
                              {deliveryCheck ? 'Saída OK' : 'Sem Saída'} / {returnCheck ? 'Devol. OK' : 'Pendente'}
                            </p>
                          </div>
                        </div>
                        {readiness.blockers.length > 0 && (
                          <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-700 dark:text-red-300 space-y-0.5">
                            {readiness.blockers.map((b, i) => (
                              <p key={i}>• {b}</p>
                            ))}
                          </div>
                        )}
                        {readiness.warnings.length > 0 && (
                          <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 space-y-0.5">
                            {readiness.warnings.map((w, i) => (
                              <p key={i}>• {w}</p>
                            ))}
                          </div>
                        )}
                        {deliveryCheck && returnCheck && (
                          <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] space-y-1">
                            <p className="font-semibold text-zinc-900 dark:text-white">
                              Comparação Entrega vs. Devolução
                            </p>
                            <p className="text-zinc-600 dark:text-zinc-400">
                              KM: {deliveryCheck.odometerKm} → {returnCheck.odometerKm} (+
                              {Math.max(0, returnCheck.odometerKm - deliveryCheck.odometerKm)} km) · Combustível:{' '}
                              {deliveryCheck.fuelLevelPct}% → {returnCheck.fuelLevelPct}% · Novos danos:{' '}
                              {Math.max(0, (returnCheck.damageMarkers?.length || 0) - (deliveryCheck.damageMarkers?.length || 0))}
                            </p>
                            <p className="text-zinc-600 dark:text-zinc-400">
                              Caução ({fmtMoney(selectedContract.depositAmount)}):{' '}
                              <strong className="uppercase">{selectedContract.depositStatus}</strong>
                              {canRefundDeposit ? ' · Autorização de devolução disponível' : ''}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-zinc-950 dark:text-white">
                            Assinatura Digital do Contrato
                          </h3>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            Compatível com computador, tablet e telemóvel. Após assinatura, o texto e versão do modelo ficam congelados.
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={isSignedLocked}
                            onClick={() => setEditorSigType('drawn_simple')}
                            className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                              editorSigType === 'drawn_simple'
                                ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                              Assinatura Desenhada Simples
                            </p>
                            <p className="text-[11px] text-zinc-500 mt-0.5">
                              Recolha tátil em telemóvel, tablet ou computador.
                            </p>
                          </button>

                          <button
                            type="button"
                            disabled={isSignedLocked}
                            onClick={() => setEditorSigType('qualified_electronic')}
                            className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                              editorSigType === 'qualified_electronic'
                                ? 'border-[#C6A15B] bg-[#C6A15B]/10'
                                : 'border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                              Assinatura Eletrónica Qualificada
                            </p>
                            <p className="text-[11px] text-zinc-500 mt-0.5">
                              Registo de certificado digital qualificado (CMD / eIDAS).
                            </p>
                          </button>
                        </div>

                        {editorSigType === 'qualified_electronic' ? (
                          <div className="p-3.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                            <p className="text-[11px] text-[#9A7732] dark:text-[#D4AF37] font-medium">
                              Metadados de Fornecedor Certificado (eIDAS / QTSP)
                            </p>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                                Entidade Certificadora / Fornecedor *
                              </label>
                              <input
                                type="text"
                                disabled={isSignedLocked}
                                value={qesProvider}
                                onChange={(e) => setQesProvider(e.target.value)}
                                placeholder="Ex.: Chave Móvel Digital (AMA), Multicert"
                                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                                Referência do Certificado / ID Envelope *
                              </label>
                              <input
                                type="text"
                                disabled={isSignedLocked}
                                value={qesCertRef}
                                onChange={(e) => setQesCertRef(e.target.value)}
                                placeholder="Ex.: CMD-PT-2026-984312"
                                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                                E-mail do Signatário Verificado
                              </label>
                              <input
                                type="email"
                                disabled={isSignedLocked}
                                value={qesSignerEmail}
                                onChange={(e) => setQesSignerEmail(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div>
                              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                                Nome Completo do Signatário (2.º Outorgante)
                              </label>
                              <input
                                type="text"
                                disabled={isSignedLocked}
                                value={editorSignedByName}
                                onChange={(e) => setEditorSignedByName(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                              />
                            </div>
                            <RgpdConsentBlock
                              value={editorRgpdConsent}
                              onChange={handleEditorRgpdChange}
                              company={activeCompany}
                              subjectLabel="Locatário / Motorista (Contrato de Locação)"
                              disabled={isSignedLocked || (!canSign && !canEdit)}
                              compact
                              requiredHint={!isSignedLocked}
                            />
                            <SignaturePad
                              label="Assinatura do Cliente / Motorista"
                              subtitle="Compatível com computador, tablet e telemóvel"
                              value={editorClientSig}
                              onChange={setEditorClientSig}
                              disabled={isSignedLocked || (!canSign && !canEdit)}
                              height={135}
                            />
                            <SignaturePad
                              label={`Assinatura da Empresa (${activeCompany.tradeName})`}
                              subtitle="Pré-preenchida pela assinatura da empresa ou recolhida no ato"
                              value={editorCompanySig}
                              onChange={setEditorCompanySig}
                              disabled={isSignedLocked || (!canSign && !canEdit)}
                              height={115}
                            />
                          </div>
                        )}
                      </div>

                      {/* Version Control History */}
                      <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5 text-[#C6A15B]" />
                          Controlo de Versões & Histórico ({selectedContract.versionHistory?.length || 0})
                        </h3>
                        {(selectedContract.versionHistory || []).length === 0 ? (
                          <p className="text-xs text-zinc-500">Sem histórico anterior registado.</p>
                        ) : (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {[...(selectedContract.versionHistory || [])].reverse().map((vh) => (
                              <div
                                key={`${vh.version}_${vh.savedAt}`}
                                className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-bold text-[#9A7732] dark:text-[#D4AF37]">
                                    v{vh.version}
                                  </span>
                                  <span className="text-[11px] text-zinc-500">
                                    {new Date(vh.savedAt).toLocaleString('pt-PT')}
                                  </span>
                                </div>
                                <p className="text-zinc-800 dark:text-zinc-200 mt-0.5">{vh.summary}</p>
                                <p className="text-[11px] text-zinc-500 mt-0.5">
                                  Por {vh.savedBy} · Valor: {fmtMoney(vh.totalValue)}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              );
            })()
          ) : null}
        </div>
      )}

      {/* 5-STEP GUIDED "NOVA LOCAÇÃO" MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? `Editar Locação ${editing.contractNumber}`
            : parentContractNumber
              ? `Nova Renovação Ligada (${parentContractNumber})`
              : 'Nova locação'
        }
        subtitle="Etapas: 1) Modalidade · 2) Cliente & Condutores · 3) Viatura & Agenda · 4) Tarifas & Caução · 5) Modelo & Pré-visualização"
        size="xl"
      >
        <form onSubmit={handleSaveBooking} className="space-y-4">
          {/* Stepper Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-3">
            {[
              { id: 'modality' as const, label: '1. Modalidade', icon: FileCheck2 },
              { id: 'parties' as const, label: '2. Cliente & Condutores', icon: UserPlus },
              { id: 'vehicle' as const, label: '3. Viatura & Datas', icon: Car },
              { id: 'financial' as const, label: '4. Tarifas, Caução & Parcelas', icon: Clock },
              { id: 'template' as const, label: '5. Modelo & Pré-visualização', icon: FileText },
              ...(editing
                ? [
                    { id: 'substitution' as const, label: '6. Substituição & Notas', icon: Repeat },
                    { id: 'inspections' as const, label: '7. Vistorias e Anexos', icon: ClipboardCheck },
                    { id: 'settlement' as const, label: '8. Fechamento Motorista', icon: CreditCard },
                    { id: 'audit' as const, label: 'Histórico de alterações', icon: History },
                  ]
                : []),
            ].map((tb) => {
              const Icon = tb.icon;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setFormTab(tb.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    formTab === tb.id
                      ? 'bg-zinc-950 text-[#D4AF37] dark:bg-[#C6A15B] dark:text-zinc-950'
                      : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tb.label}
                </button>
              );
            })}
          </div>

          {overlapConflict && (
            <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Conflito de Agenda (Data e Hora)</p>
                <p>
                  A viatura selecionada já está ocupada pelo contrato{' '}
                  <strong>{overlapConflict.contractNumber}</strong> ({overlapConflict.clientName}) entre{' '}
                  {overlapConflict.startDate} {overlapConflict.startTime || ''} e{' '}
                  {overlapConflict.endDate} {overlapConflict.endTime || ''}.
                </p>
              </div>
            </div>
          )}

          {templateSwitchNotice && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{templateSwitchNotice}</p>
            </div>
          )}

          {formError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400 flex flex-wrap items-center justify-between gap-2">
              <span>{formError}</span>
              {formError.includes('NIF') && formTab !== 'parties' && (
                <button
                  type="button"
                  onClick={() => setFormTab('parties')}
                  className="px-2.5 py-1 rounded-md bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 cursor-pointer shrink-0"
                >
                  Preencher NIF agora →
                </button>
              )}
            </div>
          )}

          {/* STEP 1: MODALITY */}
          {formTab === 'modality' && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 mb-2">
                  Escolha a Modalidade da Locação
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {RENTAL_MODALITIES.map((mod) => {
                    const active = type === mod.id;
                    const count = getCompatibleTemplatesForModality(managedTemplates, mod.id).length;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => handleTypeChange(mod.id)}
                        className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#C6A15B] bg-[#C6A15B]/10 ring-1 ring-[#C6A15B]'
                            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-zinc-950 dark:text-white">
                            {mod.label}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400">
                            {count} modelo(s)
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 mt-1.5">{mod.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setShowOtherModalities((v) => !v)}
                  className="text-xs text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
                >
                  {showOtherModalities
                    ? 'Ocultar outras modalidades contratuais SAF'
                    : 'Mostrar outras modalidades SAF (Uber Eats, Leasing, Compra/Venda, Comodato...)'}
                </button>
              </div>

              {showOtherModalities && (
                <div>
                  <label className="block text-xs font-medium mb-1">Outra Modalidade Contratual</label>
                  <select
                    value={type}
                    onChange={(e) => handleTypeChange(e.target.value as ContractType)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    {(Object.entries(CONTRACT_TYPE_LABELS) as [ContractType, string][]).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div>
                  <label className="block text-xs font-medium mb-1">N.º Contrato</label>
                  <input
                    type="text"
                    required
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Estado Inicial</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ContractStatus)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="draft">Rascunho (Não ocupa agenda)</option>
                    <option value="reserved">Reservado</option>
                    <option value="active">Ativo (Em Entrega / Curso)</option>
                    <option value="completed">Concluído (Devolvido)</option>
                    <option value="cancelled">Cancelado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Modelo Sugerido p/ Modalidade</label>
                  <div className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 truncate">
                    {selectedFormTemplate
                      ? `${selectedFormTemplate.name} (v${selectedFormTemplate.version})`
                      : 'Definir na Etapa 5'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: CLIENT, OPERATOR & DRIVERS (CADASTRO ÚNICO) */}
          {formTab === 'parties' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Cliente Contratante (Cadastro Único — Particular ou Empresa) *
                  </label>
                  <select
                    required
                    value={clientId}
                    onChange={(e) => handleSelectClientFromUnified(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Selecionar cliente no cadastro único...</option>
                    {unifiedClientOptions.map((opt) => (
                      <option key={opt.clientId} value={opt.clientId}>
                        {opt.name} {opt.taxId ? `(${opt.taxId})` : ''} ·{' '}
                        {opt.entityType === 'company' ? 'Empresa' : 'Particular'}
                      </option>
                    ))}
                  </select>
                </div>

                {(type === 'tvde' || type === 'slot') ? (
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Empresa ou Operador Contratante ({type.toUpperCase()})
                    </label>
                    <select
                      value={contractingOperatorPartyId}
                      onChange={(e) => handleSelectOperatorParty(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="">Usar o cliente contratante selecionado</option>
                      {operatorPartyOptions.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.taxId || 's/ NIF'}) · {p.entityType === 'company' ? 'Empresa/Operador' : 'ENI'}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer py-2">
                      <input
                        type="checkbox"
                        checked={driverWillDrive}
                        onChange={(e) => setDriverWillDrive(e.target.checked)}
                        className="accent-[#C6A15B]"
                      />
                      O cliente titular será o condutor principal da viatura
                    </label>
                  </div>
                )}
              </div>

              {selectedClientSummary && (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-300">
                        Dados da Ficha do Motorista / Locatário (Edição Rápida + Gravação Automática)
                      </span>
                      <p className="text-[11px] text-zinc-500">
                        Se preencher ou corrigir o NIF, Carta ou Morada aqui, o sistema grava automaticamente na ficha do cliente e no contrato/PDF.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={clientProfileSaving}
                      onClick={() => persistClientInlineEdits(true)}
                      className="px-3 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-[11px] font-semibold hover:bg-[#b5914d] disabled:opacity-50 cursor-pointer"
                    >
                      {clientProfileSaving ? 'A guardar...' : 'Guardar NIF / Dados na Ficha'}
                    </button>
                  </div>

                  {clientProfileSyncMsg && (
                    <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {clientProfileSyncMsg}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        NIF / NIPC * {!clientTaxIdInput.trim() && <span className="text-red-500">(em falta)</span>}
                      </label>
                      <input
                        type="text"
                        value={clientTaxIdInput}
                        onChange={(e) => {
                          setClientTaxIdInput(e.target.value);
                          setContractingOperatorTaxId(e.target.value);
                        }}
                        placeholder="Ex: 262437074"
                        className={`w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border ${
                          !clientTaxIdInput.trim()
                            ? 'border-amber-500 ring-1 ring-amber-500/40'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        Carta de Condução
                      </label>
                      <input
                        type="text"
                        value={clientLicenseInput}
                        onChange={(e) => {
                          setClientLicenseInput(e.target.value);
                          setPrimaryDriverLicense(e.target.value);
                          setResponsibleDriverLicense(e.target.value);
                        }}
                        placeholder="Ex: BR4984599"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        Doc. Identificação (BI/CC/CR)
                      </label>
                      <input
                        type="text"
                        value={clientIdDocInput}
                        onChange={(e) => setClientIdDocInput(e.target.value)}
                        placeholder="Ex: 146146522ZW9"
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        Telemóvel
                      </label>
                      <input
                        type="text"
                        value={clientPhoneInput}
                        onChange={(e) => setClientPhoneInput(e.target.value)}
                        placeholder="Ex: 917798234"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        Morada Completa
                      </label>
                      <input
                        type="text"
                        value={clientAddressInput}
                        onChange={(e) => setClientAddressInput(e.target.value)}
                        placeholder="Rua, n.º, código postal, localidade"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        E-mail
                      </label>
                      <input
                        type="email"
                        value={clientEmailInput}
                        onChange={(e) => setClientEmailInput(e.target.value)}
                        placeholder="email@exemplo.com"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-zinc-500 mb-1">
                        IBAN (Pagamentos TVDE)
                      </label>
                      <input
                        type="text"
                        value={clientIbanInput}
                        onChange={(e) => setClientIbanInput(e.target.value.toUpperCase())}
                        placeholder="PT50..."
                        className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(type === 'tvde' || type === 'slot') ? (
                <div className="p-3.5 rounded-xl bg-indigo-500/5 border border-indigo-500/25 space-y-3">
                  <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    Motorista Responsável ({type.toUpperCase()}) — Obrigatório
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-2">
                      <label className="block text-[11px] text-zinc-500 mb-1">Selecionar Motorista (Cadastro Único)</label>
                      <select
                        value={responsibleDriverPartyId}
                        onChange={(e) => handleSelectResponsibleDriver(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      >
                        <option value="">Selecionar motorista registado...</option>
                        {driverPartyOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.taxId ? `(${p.taxId})` : ''} {p.licenseNumber ? `· Carta ${p.licenseNumber}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Nome do Motorista *</label>
                      <input
                        type="text"
                        value={responsibleDriverName}
                        onChange={(e) => setResponsibleDriverName(e.target.value)}
                        placeholder="Nome completo"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">N.º Carta / CMTVDE</label>
                      <input
                        type="text"
                        value={responsibleDriverLicense}
                        onChange={(e) => setResponsibleDriverLicense(e.target.value)}
                        placeholder="N.º carta de condução"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Certificado TVDE (CMTVDE)</label>
                      <input
                        type="text"
                        value={responsibleDriverTvdeCert}
                        onChange={(e) => setResponsibleDriverTvdeCert(e.target.value)}
                        placeholder="Opcional / preenchido da ficha"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Operador Contratante (Nome)</label>
                      <input
                        type="text"
                        value={contractingOperatorName}
                        onChange={(e) => setContractingOperatorName(e.target.value)}
                        placeholder="Denominação empresa / operador"
                        className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">NIPC / NIF Operador</label>
                      <input
                        type="text"
                        value={contractingOperatorTaxId}
                        onChange={(e) => setContractingOperatorTaxId(e.target.value)}
                        placeholder="NIF/NIPC"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                      Condutor Principal
                    </p>
                    <div className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-zinc-500">Categoria exigida:</span>
                      <select
                        value={requiredLicenseCategory}
                        onChange={(e) => setRequiredLicenseCategory(e.target.value)}
                        className="px-2 py-1 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
                      >
                        {['B', 'BE', 'A', 'A1', 'A2', 'C', 'C1', 'D', 'D1'].map((cat) => (
                          <option key={cat} value={cat}>
                            Cat. {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="Nome do condutor principal"
                      value={primaryDriverName}
                      onChange={(e) => setPrimaryDriverName(e.target.value)}
                      className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                    <input
                      type="text"
                      placeholder="N.º Carta de Condução do condutor principal"
                      value={primaryDriverLicense}
                      onChange={(e) => setPrimaryDriverLicense(e.target.value)}
                      className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                  </div>
                </div>
              )}

              {/* Additional Drivers */}
              <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Condutores Adicionais ({additionalDrivers.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2">
                  <input
                    type="text"
                    placeholder="Nome completo"
                    value={extraDriverName}
                    onChange={(e) => setExtraDriverName(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <input
                    type="text"
                    placeholder="NIF"
                    value={extraDriverNif}
                    onChange={(e) => setExtraDriverNif(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <input
                    type="text"
                    placeholder="N.º Carta Condução"
                    value={extraDriverLicense}
                    onChange={(e) => setExtraDriverLicense(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <input
                    type="text"
                    placeholder="Telefone"
                    value={extraDriverPhone}
                    onChange={(e) => setExtraDriverPhone(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={addAdditionalDriverRow}
                    className="px-3 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] text-xs font-semibold cursor-pointer"
                  >
                    + Adicionar
                  </button>
                </div>
                {additionalDrivers.length > 0 && (
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                    {additionalDrivers.map((d) => (
                      <div key={d.id} className="px-3 py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-medium">{d.name}</span>
                          {d.licenseNumber && (
                            <span className="ml-2 font-mono text-[11px] text-zinc-500">Carta {d.licenseNumber}</span>
                          )}
                          {d.taxId && <span className="ml-2 text-[11px] text-zinc-500">NIF {d.taxId}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setAdditionalDrivers((prev) => prev.filter((x) => x.id !== d.id))
                          }
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Fleet Cards Attached to Contract (Bound to Driver, NOT by License Plate) */}
              <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/15 border border-amber-200 dark:border-amber-800/60 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#C6A15B] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-zinc-950 dark:text-white">
                        Cartões Frota Anexados ao Contrato (Combustão &amp; Elétrico)
                      </p>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Os cartões ficam vinculados diretamente ao <strong>motorista neste contrato</strong> (não por matrícula). A Via Verde continua associada à viatura.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Fornecedor Combustão
                    </label>
                    <select
                      value={fuelCardProvider}
                      onChange={(e) => setFuelCardProvider(e.target.value as 'prio' | 'galp')}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="prio">PRIO Frota (Combustível)</option>
                      <option value="galp">Galp Frota (Combustível)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Nº Cartão Combustão (PRIO / Galp)
                    </label>
                    <input
                      type="text"
                      list="contract-fuel-card-suggestions"
                      value={fuelCardNumber}
                      onChange={(e) => setFuelCardNumber(e.target.value)}
                      placeholder="Ex: ptgalp7082... ou PRIO-..."
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                    <datalist id="contract-fuel-card-suggestions">
                      {groupFleetCardAssignments
                        .filter((a) => !a.deletedAt && (a.provider === 'prio' || a.provider === 'galp'))
                        .map((a) => {
                          const compName = visibleCompanies.find((c) => c.id === a.companyId)?.tradeName;
                          return (
                            <option key={a.id} value={a.cardOrIdentifier}>
                              {a.label ? `${a.label} · ` : ''}
                              {a.driverName || 'Sem motorista'}
                              {compName ? ` (${compName})` : ''}
                            </option>
                          );
                        })}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Nº Cartão Elétrico (PRIO Electric)
                    </label>
                    <input
                      type="text"
                      list="contract-ev-card-suggestions"
                      value={electricCardNumber}
                      onChange={(e) => setElectricCardNumber(e.target.value)}
                      placeholder="Ex: PTPRI06087131..."
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                    <datalist id="contract-ev-card-suggestions">
                      {groupFleetCardAssignments
                        .filter((a) => !a.deletedAt && a.provider === 'prio_electric')
                        .map((a) => {
                          const compName = visibleCompanies.find((c) => c.id === a.companyId)?.tradeName;
                          return (
                            <option key={a.id} value={a.cardOrIdentifier}>
                              {a.label ? `${a.label} · ` : ''}
                              {a.driverName || 'Sem motorista'}
                              {compName ? ` (${compName})` : ''}
                            </option>
                          );
                        })}
                    </datalist>
                  </div>
                </div>
              </div>

              {/* Driver Docs Readiness Check */}
              {clientId && (() => {
                const checkId = responsibleDriverPartyId || primaryDriverPartyId || partyId || clientId;
                const docCheck = checkDriverDocumentsForHandover(checkId, {
                  operation: status === 'active' ? 'delivery' : 'reservation',
                  operationDate: startDate,
                  rentalEndDate: endDate,
                  driverWillDrive,
                  requiredCategory: requiredLicenseCategory,
                });
                if (docCheck.allowed && docCheck.warnings.length === 0) return null;
                return (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                      !docCheck.allowed
                        ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        {!docCheck.allowed
                          ? 'BLOQUEIO DE ENTREGA — Documentação do Condutor'
                          : 'Aviso Documental do Condutor'}
                      </p>
                      {docCheck.blockingReasons.map((r: string, i: number) => (
                        <p key={`b-${i}`}>{r}</p>
                      ))}
                      {docCheck.warnings.map((w: string, i: number) => (
                        <p key={`w-${i}`}>{w}</p>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* STEP 3: VEHICLE BY PLATE & DATE/TIME AVAILABILITY */}
          {formTab === 'vehicle' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Pesquisar por Matrícula</label>
                  <input
                    type="text"
                    value={vehiclePlateSearch}
                    onChange={(e) => setVehiclePlateSearch(e.target.value)}
                    placeholder="Ex.: AA-00-BB ou modelo..."
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium mb-1">Viatura (Matrícula) *</label>
                  <select
                    required
                    value={vehicleId}
                    onChange={(e) => handleVehicleChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Selecionar viatura pela matrícula...</option>
                    {vehicles
                      .filter((v) => {
                        const q = vehiclePlateSearch.trim().toLowerCase();
                        return !q || `${v.plate} ${v.brand} ${v.model}`.toLowerCase().includes(q);
                      })
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} — {v.brand} {v.model} ({v.status}) · {fmtMoney(v.dailyRate)}/dia
                        </option>
                      ))}
                  </select>
                  {(() => {
                    const snap = editing?.signedVehicleSnapshot || editing?.vehicleSnapshot;
                    const liveVeh = vehicles.find((v) => v.id === vehicleId);
                    const display = snap || liveVeh;
                    if (!display) return null;
                    return (
                      <p className="text-[11px] text-zinc-500 mt-1">
                        Selecionada: <strong className="font-mono text-zinc-800 dark:text-zinc-200">{display.plate}</strong> · {display.brand} {display.model} · {formatVehicleFuelDisplay(display.fuelType, display.hybridCombustionFuel)}
                      </p>
                    );
                  })()}
                </div>
              </div>

              {/* Prazo Indeterminado + Data de Fechamento & Renovação (TVDE / Frota) */}
              <div className="p-3.5 rounded-xl bg-indigo-500/5 border border-indigo-500/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={indefiniteDuration}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIndefiniteDuration(checked);
                        if (checked) {
                          setAutoRenew(true);
                          setAutoRenewDays(billingCycle === 'monthly' ? 30 : 7);
                          if (billingCycle === 'daily') setBillingCycle('weekly');
                        }
                      }}
                      className="accent-[#C6A15B]"
                    />
                    Prazo Indeterminado (Contrato Aberto c/ Renovação e Fechamento Semanal Automático)
                  </label>
                  <div className="flex items-center gap-2">
                    {(customNextClosingDate || customNextDueDate) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomNextClosingDate('');
                          setCustomNextDueDate('');
                        }}
                        className="px-2 py-0.5 rounded-md border border-indigo-500/30 bg-white dark:bg-zinc-950 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:border-indigo-500 cursor-pointer"
                        title="Repor data automática (Domingo da semana atual)"
                      >
                        Repor Auto
                      </button>
                    )}
                    <span className="text-[11px] font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                      {indefiniteDuration ? 'DATA RETORNO: INDETERMINADO' : 'PRAZO FIXO'}
                    </span>
                  </div>
                </div>

                {(indefiniteDuration ||
                  autoRenew ||
                  type === 'tvde' ||
                  type === 'slot' ||
                  type === 'uber_eats' ||
                  Boolean(customNextClosingDate)) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs pt-1">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-indigo-500/20">
                      <label className="block text-[10px] uppercase text-zinc-500 mb-1">
                        Periodicidade Fechamento
                      </label>
                      <select
                        value={billingCycle}
                        onChange={(e) => {
                          const nextCycle = e.target.value as BillingCycle;
                          handleCycleChange(nextCycle);
                          setAutoRenewDays(nextCycle === 'monthly' ? 30 : nextCycle === 'daily' ? 1 : 7);
                        }}
                        className="w-full px-2 py-1 text-xs font-semibold rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white"
                      >
                        <option value="weekly">SEMANAL</option>
                        <option value="monthly">MENSAL</option>
                        <option value="daily">DIÁRIO</option>
                      </select>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-indigo-500/20">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-[10px] uppercase text-zinc-500">Data de Fechamento</label>
                        <span className="text-[10px] font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                          ({renewalSchedule.closingWeekdayLabel})
                        </span>
                      </div>
                      <input
                        type="date"
                        value={customNextClosingDate || renewalSchedule.nextClosingDate}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          const prevClosing = customNextClosingDate || renewalSchedule.nextClosingDate;
                          setCustomNextClosingDate(nextVal);
                          if (!customNextDueDate || customNextDueDate === prevClosing) {
                            setCustomNextDueDate(nextVal);
                          }
                          if (nextVal) {
                            setClosingWeekEnd(nextVal);
                            setClosingWeekStart(addDaysIso(nextVal, -6));
                          }
                        }}
                        className="w-full px-2 py-1 text-xs font-mono font-semibold rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white"
                      />
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-indigo-500/20">
                      <label className="block text-[10px] uppercase text-zinc-500 mb-1">
                        Próximo Vencimento
                      </label>
                      <input
                        type="date"
                        value={customNextDueDate || renewalSchedule.nextDueDate}
                        onChange={(e) => setCustomNextDueDate(e.target.value)}
                        className="w-full px-2 py-1 text-xs font-mono font-semibold rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white"
                      />
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-indigo-500/20 flex flex-col justify-between">
                      <span className="block text-[10px] uppercase text-zinc-500">Próximo Ciclo Período</span>
                      <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 mt-1">
                        {renewalSchedule.formattedNextCycleRange}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Data de Entrega *</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Hora de Entrega *</label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Data de Devolução {indefiniteDuration ? '(Indeterminado)' : '*'}
                  </label>
                  {indefiniteDuration ? (
                    <div className="w-full px-3 py-2 text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-300 rounded-lg bg-indigo-500/10 border border-indigo-500/25">
                      INDETERMINADO
                    </div>
                  ) : (
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Hora de Devolução {indefiniteDuration ? '(Opcional)' : '*'}
                  </label>
                  <input
                    type="time"
                    disabled={indefiniteDuration}
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-50"
                  />
                </div>
              </div>

              {/* Calendar availability summary for selected vehicle */}
              {vehicleId && (() => {
                const upcoming = contracts
                  .filter(
                    (c) =>
                      c.vehicleId === vehicleId &&
                      c.id !== editing?.id &&
                      (c.status === 'active' || c.status === 'reserved')
                  )
                  .sort((a, b) => a.startDate.localeCompare(b.startDate))
                  .slice(0, 4);
                return (
                  <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                        Disponibilidade no Calendário ({calc.dailyCount} dia(s))
                      </span>
                      <span
                        className={`font-semibold ${
                          overlapConflict
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {overlapConflict ? 'Ocupada no período' : 'Livre no período escolhido'}
                      </span>
                    </div>
                    {upcoming.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {upcoming.map((u) => (
                          <span
                            key={u.id}
                            className="px-2 py-0.5 rounded bg-zinc-200/70 dark:bg-zinc-800 font-mono text-[10px]"
                          >
                            {u.contractNumber}: {u.startDate} {u.startTime || ''} → {u.endDate} {u.endTime || ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Insurance validation for chosen modality */}
              {vehicleId &&
                ['rental', 'tvde', 'uber_eats', 'slot', 'rent_to_own', 'leasing', 'comodato'].includes(type) && (() => {
                  const reqUsage =
                    type === 'tvde' || type === 'slot'
                      ? 'tvde'
                      : type === 'uber_eats'
                        ? 'uber_eats'
                        : 'rent_a_car';
                  const cov = checkVehicleInsuranceCoverage(vehicleId, reqUsage, startDate);
                  return (
                    <div
                      className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                        cov.valid
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {cov.valid ? (
                        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-semibold">
                          {cov.valid
                            ? `Seguro válido para ${reqUsage.toUpperCase()} (${cov.policy?.policyNumber} · Carta Verde até ${cov.policy?.greenCardExpiryDate})`
                            : 'BLOQUEIO DE ENTREGA — Cobertura de Seguro Inválida'}
                        </p>
                        {!cov.valid && <p className="mt-0.5">{cov.reason}</p>}
                      </div>
                    </div>
                  );
                })()}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Local de Entrega</label>
                  <input
                    type="text"
                    value={pickupLocation}
                    onChange={(e) => setPickupLocation(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Local de Devolução</label>
                  <input
                    type="text"
                    value={returnLocation}
                    onChange={(e) => setReturnLocation(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">KM Saída</label>
                  <input
                    type="number"
                    min={0}
                    value={startKm}
                    onChange={(e) => setStartKm(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">KM Devolução</label>
                  <input
                    type="number"
                    min={0}
                    value={endKm}
                    onChange={(e) => setEndKm(e.target.value)}
                    placeholder="Na devolução"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoRenew}
                    onChange={(e) => setAutoRenew(e.target.checked)}
                    className="accent-[#C6A15B]"
                  />
                  Renovação Automática
                </label>
                {autoRenew && (
                  <input
                    type="number"
                    min={1}
                    value={autoRenewDays}
                    onChange={(e) => setAutoRenewDays(Number(e.target.value))}
                    className="w-20 px-2 py-1.5 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                )}
              </div>
            </div>
          )}

          {/* STEP 4: RATES, EXTRAS, VAT, DEPOSIT, FRANCHISE, KM/FUEL & PAYMENT SCHEDULE */}
          {formTab === 'financial' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Ciclo Tarifa</label>
                  <select
                    value={billingCycle}
                    onChange={(e) => handleCycleChange(e.target.value as BillingCycle)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="daily">Diária</option>
                    <option value="weekly">Semanal</option>
                    <option value="monthly">Mensal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tarifa ({billingCycle})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    disabled={!canEditPrices && Boolean(editing)}
                    value={rateAmount}
                    onChange={(e) => setRateAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Desconto ({cur})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    disabled={!canApplyDiscounts}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">IVA (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">N.º Parcelas</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={installmentsCount}
                    onChange={(e) => setInstallmentsCount(Math.max(1, Number(e.target.value)))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>

              {/* KM & Fuel Policies */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Limite de KM</label>
                  <select
                    value={kmPolicy}
                    onChange={(e) => setKmPolicy(e.target.value as 'limited' | 'unlimited')}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="limited">Limitada</option>
                    <option value="unlimited">Ilimitada</option>
                  </select>
                </div>
                {kmPolicy === 'limited' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium mb-1">KM Incluídos / Dia</label>
                      <input
                        type="number"
                        min={0}
                        value={includedKm}
                        onChange={(e) => setIncludedKm(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">KM Extra ({cur})</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={extraKmRate}
                        onChange={(e) => setExtraKmRate(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Combustível</label>
                  <select
                    value={fuelPolicy}
                    onChange={(e) => setFuelPolicy(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="Cheio / Cheio">Cheio / Cheio</option>
                    <option value="Igual / Igual">Igual / Igual</option>
                    <option value="Pré-pago (Depósito Completo)">Pré-pago</option>
                    <option value="Elétrico (Mínimo 80% Bateria)">Elétrico (≥80%)</option>
                  </select>
                </div>
              </div>

              {/* Extras */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Extras & Seguros Adicionais ({additionalItems.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_EXTRAS.map((q) => (
                    <button
                      key={q.name}
                      type="button"
                      onClick={() => addExtraItem(q.name, q.category, q.amount)}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] text-[11px] cursor-pointer"
                    >
                      + {q.name} ({fmtMoney(q.amount)})
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    placeholder="Extra personalizado..."
                    value={customExtraName}
                    onChange={(e) => setCustomExtraName(e.target.value)}
                    className="sm:col-span-6 px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <select
                    value={customExtraCategory}
                    onChange={(e) => setCustomExtraCategory(e.target.value as 'service' | 'insurance')}
                    className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="service">Serviço</option>
                    <option value="insurance">Seguro</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={customExtraAmount}
                    onChange={(e) => setCustomExtraAmount(Number(e.target.value))}
                    className="sm:col-span-2 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      addExtraItem(customExtraName, customExtraCategory, customExtraAmount);
                      setCustomExtraName('');
                      setCustomExtraAmount(0);
                    }}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] text-xs font-semibold cursor-pointer"
                  >
                    Adicionar
                  </button>
                </div>
                {additionalItems.length > 0 && (
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                    {additionalItems.map((it) => (
                      <div key={it.id} className="px-3 py-1.5 flex items-center justify-between text-xs">
                        <span>{it.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold">{fmtMoney(it.amount)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAdditionalItems((prev) => prev.filter((x) => x.id !== it.id))
                            }
                            className="text-zinc-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Deposit (Strictly Separate from Revenue) + Franchise + Amount Paid */}
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                    Caução Reembolsável ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-amber-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                    Estado da Caução
                  </label>
                  <select
                    value={depositStatus}
                    onChange={(e) => setDepositStatus(e.target.value as DepositStatus)}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-amber-500/30"
                  >
                    <option value="pending">Pendente</option>
                    <option value="held">Retida (Garantia)</option>
                    <option value="returned" disabled={!canRefundDeposit}>
                      Devolvida {!canRefundDeposit ? '(Sem Permissão)' : ''}
                    </option>
                    <option value="deducted">Deduzida</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                    Franquia ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={franchiseAmount}
                    onChange={(e) => setFranchiseAmount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-amber-500/30"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                    Já Pago / Sinal ({cur})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={amountPaid}
                    onChange={(e) => setAmountPaid(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-amber-500/30"
                  />
                </div>
              </div>

              {/* 4 Separate Financial Summary Cards */}
              <div className="p-4 rounded-xl bg-zinc-950 text-white grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-zinc-400 text-[10px] uppercase">1. Valor da Locação (c/ IVA)</p>
                  <p className="font-mono font-bold text-base text-[#D4AF37] mt-0.5">
                    {fmtMoney(calc.totalValue)}
                  </p>
                  <p className="text-[10px] text-zinc-400">
                    Base {fmtMoney(calc.subtotalBeforeVat)} + IVA {fmtMoney(calc.vatAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400 text-[10px] uppercase">2. Caução (Separada)</p>
                  <p className="font-mono font-bold text-base text-amber-300 mt-0.5">
                    {fmtMoney(depositAmount)}
                  </p>
                  <p className="text-[10px] text-zinc-400">Não conta como receita</p>
                </div>
                <div>
                  <p className="text-zinc-400 text-[10px] uppercase">3. Total Inicial na Entrega</p>
                  <p className="font-mono font-bold text-base text-emerald-400 mt-0.5">
                    {fmtMoney(calc.initialTotalDue)}
                  </p>
                  <p className="text-[10px] text-zinc-400">1.ª parcela + caução</p>
                </div>
                <div>
                  <p className="text-zinc-400 text-[10px] uppercase">4. Saldo Locação Pendente</p>
                  <p className="font-mono font-bold text-base text-white mt-0.5">
                    {fmtMoney(calc.amountPending)}
                  </p>
                  <p className="text-[10px] text-zinc-400">{calc.paymentSchedule.length} parcela(s) acordada(s)</p>
                </div>
              </div>

              {/* Agreed Installments / Due Dates Schedule */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                <div className="px-3 py-2 bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                  <span className="font-semibold">Parcelas e Vencimentos Acordados</span>
                  <input
                    type="text"
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    placeholder="Condições de pagamento"
                    className="px-2 py-1 text-[11px] rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 w-56"
                  />
                </div>
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs max-h-40 overflow-y-auto">
                  {calc.paymentSchedule.map((p) => (
                    <div key={p.id} className="px-3 py-1.5 flex items-center justify-between">
                      <span>{p.label}</span>
                      <span className="font-mono text-zinc-500">Venc.: {p.dueDate}</span>
                      <span className="font-mono font-semibold">{fmtMoney(p.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {editing && (
                <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Encargos de Devolução / Fecho
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                    {[
                      { label: 'Horas Extras', val: extraHoursCharge, set: setExtraHoursCharge },
                      { label: 'KM Exced.', val: extraKmCharge, set: setExtraKmCharge },
                      { label: 'Combustível', val: missingFuelCharge, set: setMissingFuelCharge },
                      { label: 'Danos', val: damagesCharge, set: setDamagesCharge },
                      { label: 'Limpeza', val: cleaningCharge, set: setCleaningCharge },
                      { label: 'Portagens', val: tollsCharge, set: setTollsCharge },
                    ].map((item) => (
                      <div key={item.label}>
                        <label className="block text-[10px] text-zinc-500 mb-0.5">{item.label}</label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={item.val}
                          onChange={(e) => item.set(Number(e.target.value))}
                          className="w-full px-2 py-1 text-xs font-mono rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPostFinance}
                  onChange={(e) => setAutoPostFinance(e.target.checked)}
                  className="accent-[#C6A15B]"
                />
                Ao confirmar, gerar automaticamente contas a receber (parcelas) e caução separada de forma idempotente (sem duplicações)
              </label>
            </div>
          )}

          {/* STEP 5: MANDATORY CONTRACT TEMPLATE SELECTION & LIVE PREVIEW */}
          {formTab === 'template' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Modelo de contrato * (filtrado pela modalidade {CONTRACT_TYPE_LABELS[type] || type})
                  </label>
                  <select
                    required
                    value={templateId}
                    onChange={(e) => {
                      setTemplateId(e.target.value);
                      setTemplateSwitchNotice(null);
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Selecionar modelo ativo...</option>
                    {compatibleTemplatesForForm.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} (v{tpl.version}){tpl.isDefault ? ' ★ Padrão' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    {compatibleTemplatesForForm.length} modelo(s) ativo(s) compatível(is). Pode gerir ou importar novos modelos em Configurações → Modelos de contrato.
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1">
                  <p className="font-semibold text-zinc-900 dark:text-white">
                    {selectedFormTemplate
                      ? `${selectedFormTemplate.name} · Versão v${selectedFormTemplate.version}`
                      : 'Nenhum modelo selecionado'}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {selectedFormTemplate?.isDraftMinuta
                      ? TEMPLATE_MINUTA_NOTICE
                      : 'Modelo empresarial SAF pronto para geração e assinatura.'}
                  </p>
                </div>
              </div>

              {/* Live Required-Fields Validation */}
              {!formValidation.valid ? (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-xs text-red-700 dark:text-red-300 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Campos obrigatórios em falta para gerar o documento:
                  </p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {formValidation.missingFields.map((mf, i) => (
                      <li key={i}>{mf}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Todos os campos obrigatórios para o modelo &ldquo;{selectedFormTemplate?.name}&rdquo; (v
                    {selectedFormTemplate?.version}) estão preenchidos e prontos para emissão.
                  </span>
                </div>
              )}

              {formValidation.warnings.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 space-y-0.5">
                  {formValidation.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {/* Live Document Preview showing Template Name & Version */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-zinc-950 text-white flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#D4AF37]">
                    Pré-visualização · {selectedFormTemplate?.name || 'Selecione um modelo'} (v
                    {selectedFormTemplate?.version || 1})
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {contractNumber} · {fmtMoney(calc.totalValue)} + Caução {fmtMoney(depositAmount)}
                  </span>
                </div>
                <pre className="p-3.5 text-[11px] font-mono leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200">
                  {wizardPreviewBody || 'Selecione um modelo de contrato compatível acima para pré-visualizar o documento preenchido.'}
                </pre>
              </div>
            </div>
          )}

          {/* STEP 6: VEHICLE SUBSTITUTION & NOTES (EDIT MODE) */}
          {formTab === 'substitution' && (
            <div className="space-y-4">
              {editing && (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <h4 className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5 text-[#C6A15B]" />
                    Substituir Viatura em Curso
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={subVehicleId}
                      onChange={(e) => setSubVehicleId(e.target.value)}
                      className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="">Escolher viatura de substituição...</option>
                      {vehicles
                        .filter((v) => v.id !== vehicleId && v.status !== 'sold' && v.status !== 'inactive')
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.plate} — {v.brand} {v.model} ({v.status})
                          </option>
                        ))}
                    </select>
                    <input
                      type="text"
                      placeholder="Motivo (ex.: avaria, revisão programada, sinistro)"
                      value={subReason}
                      onChange={(e) => setSubReason(e.target.value)}
                      className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                    <input
                      type="number"
                      placeholder="KM saída viatura anterior"
                      value={subKmPrev}
                      onChange={(e) => setSubKmPrev(e.target.value)}
                      className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                    <input
                      type="number"
                      placeholder="KM entrega nova viatura"
                      value={subKmNew}
                      onChange={(e) => setSubKmNew(e.target.value)}
                      className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleApplySubstitution}
                    className="px-3 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] text-xs font-semibold cursor-pointer"
                  >
                    Registar Substituição de Viatura
                  </button>
                </div>
              )}

              {substitutions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
                    Histórico de Substituições ({substitutions.length})
                  </p>
                  {substitutions.map((s) => (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs flex items-center justify-between"
                    >
                      <div>
                        <span className="font-mono font-semibold">
                          {s.previousVehiclePlate} → {s.newVehiclePlate}
                        </span>
                        <span className="text-zinc-500 ml-2">{s.reason}</span>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-400">{s.date}</span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Observações Internas / Cláusulas Especiais</label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <RgpdConsentBlock
                value={contractRgpdConsent}
                onChange={setContractRgpdConsent}
                company={activeCompany}
                subjectLabel="Locatário / Motorista (Contrato de Locação)"
                compact
              />
            </div>
          )}

          {/* TAB 7: VISTORIAS E ANEXOS (CHECKLIST INTELIGENTE DENTRO DO CONTRATO) */}
          {formTab === 'inspections' && editing && (() => {
            const contractInspections = inspections
              .filter((i) => i.contractId === editing.id)
              .sort((a, b) => (b.dateTime || '').localeCompare(a.dateTime || ''));
            const distinctPlates = Array.from(
              new Set([
                editing.vehiclePlate,
                ...substitutions.flatMap((s) => [s.previousVehiclePlate, s.newVehiclePlate]),
                ...contractInspections.map((i) => i.vehiclePlate),
              ].filter(Boolean))
            );
            const launchChecklist = (
              action: 'new_delivery' | 'new_return' | 'compare' | 'open_id',
              opts?: { vehicleId?: string; substitutionLeg?: string; inspectionId?: string }
            ) => {
              setModalOpen(false);
              onNavigateModule?.('inspections', {
                action,
                contractId: editing.id,
                vehicleId: opts?.vehicleId || editing.vehicleId,
                ...(opts?.substitutionLeg ? { substitutionLeg: opts.substitutionLeg } : {}),
                ...(opts?.inspectionId ? { inspectionId: opts.inspectionId } : {}),
              });
            };
            const openAuthorizedContractVideo = async (insId: string, mediaKey?: string, fallbackUrl?: string) => {
              const gate = await authorizeInspectionServerAction('view', insId);
              if (!gate.allowed) {
                setFormError(gate.reason || 'Acesso negado para consultar vídeos de vistoria.');
                return;
              }
              if (mediaKey) {
                const token = await getIdToken();
                const resp = await fetch(
                  `/api/inspections/media/${encodeURIComponent(mediaKey)}?roleId=${encodeURIComponent(userProfile?.role || 'employee')}`,
                  { headers: token ? { Authorization: `Bearer ${token}` } : {} }
                );
                if (!resp.ok) {
                  setFormError(`Acesso negado (${resp.status}) ao vídeo de vistoria.`);
                  return;
                }
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${mediaKey}.mp4`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 5000);
              } else if (fallbackUrl) {
                launchChecklist('open_id', { inspectionId: insId });
              }
            };
            return (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-zinc-950 dark:text-white">
                        Vistorias e Anexos — Contrato {editing.contractNumber} ({CONTRACT_TYPE_LABELS[editing.type] || editing.type})
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Preenche automaticamente contrato, matrícula ({editing.vehiclePlate}), cliente ({editing.clientName}) e condutor.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => launchChecklist('new_delivery')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Iniciar entrega
                      </button>
                      <button
                        type="button"
                        onClick={() => launchChecklist('new_return')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Iniciar devolução
                      </button>
                      <button
                        type="button"
                        onClick={() => launchChecklist('compare')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] text-xs font-semibold cursor-pointer"
                      >
                        <Columns2 className="w-3.5 h-3.5" /> Comparar vistorias
                      </button>
                    </div>
                  </div>

                  {/* Multi-plate substitution quick checklists */}
                  {substitutions.length > 0 && (
                    <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                      <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        Troca de Viatura Detetada — Mantém as vistorias das {distinctPlates.length} matrículas ({distinctPlates.join(', ')}) neste contrato:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {substitutions.map((s) => (
                          <React.Fragment key={s.id}>
                            <button
                              type="button"
                              onClick={() =>
                                launchChecklist('new_return', {
                                  vehicleId: s.previousVehicleId,
                                  substitutionLeg: 'return_original',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-[11px] font-medium hover:border-[#C6A15B] cursor-pointer"
                            >
                              Devolução 1.ª Viatura ({s.previousVehiclePlate})
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                launchChecklist('new_delivery', {
                                  vehicleId: s.newVehicleId,
                                  substitutionLeg: 'delivery_replacement',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg border border-indigo-400/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium hover:bg-indigo-500/10 cursor-pointer"
                            >
                              Entrega Substituta ({s.newVehiclePlate})
                            </button>
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Saved Inspection Reports & Videos inside Contract */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Relatórios, Fotos e Vídeos Guardados no Contrato ({contractInspections.length})
                  </p>
                  {contractInspections.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-5 text-center border border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl">
                      Ainda não existem vistorias registadas para este contrato. Utilize os botões acima para iniciar a entrega ou devolução.
                    </p>
                  ) : (
                    contractInspections.map((ins) => {
                      const allVideos = [
                        ...(ins.walkaroundVideos || []),
                        ...(ins.damageMarkers || []).flatMap((d) =>
                          (d.media || []).filter((m) => m.kind === 'video')
                        ),
                      ];
                      return (
                        <div
                          key={ins.id}
                          className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 space-y-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-zinc-950 dark:text-white">
                                {ins.inspectionNumber} v{ins.version || 1}
                              </span>
                              <span
                                className={`ml-2 font-semibold ${
                                  ins.inspectionType === 'delivery'
                                    ? 'text-emerald-600'
                                    : 'text-[#9A7732] dark:text-[#D4AF37]'
                                }`}
                              >
                                {ins.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'}
                              </span>
                              <span className="ml-2 font-mono text-zinc-500">
                                {ins.vehiclePlate}
                              </span>
                              {ins.signedAt && (
                                <span className="ml-2 text-[10px] text-emerald-600 font-semibold">
                                  ✓ Assinada
                                </span>
                              )}
                              {ins.supersededById && (
                                <span className="ml-2 text-[10px] text-zinc-400">
                                  (Versão anterior preservada)
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => launchChecklist('open_id', { inspectionId: ins.id })}
                              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-[11px] font-semibold cursor-pointer"
                            >
                              Abrir Relatório / PDF
                            </button>
                          </div>
                          <div className="text-[11px] text-zinc-500 flex flex-wrap gap-3">
                            <span>Data: {ins.dateTime?.replace('T', ' ')}</span>
                            <span>Odómetro: {ins.odometerKm.toLocaleString('pt-PT')} km</span>
                            {ins.kmDriven !== undefined && (
                              <span className="font-semibold text-emerald-600">
                                Percorridos: +{ins.kmDriven.toLocaleString('pt-PT')} km
                              </span>
                            )}
                            <span>Combustível: {ins.fuelLevelPct}%</span>
                            <span>Fotos: {ins.viewPhotos?.length || 0}</span>
                            <span>Danos: {ins.damageMarkers?.length || 0}</span>
                          </div>
                          {allVideos.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-900">
                              <span className="text-[10px] font-semibold text-zinc-500 flex items-center gap-1">
                                <Video className="w-3 h-3" /> Vídeos ({allVideos.length}):
                              </span>
                              {allVideos.map((vid) => (
                                <button
                                  key={vid.id}
                                  type="button"
                                  onClick={() =>
                                    openAuthorizedContractVideo(ins.id, vid.mediaKey, vid.dataUrl)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-900 hover:text-[#C6A15B] text-[10px] font-medium cursor-pointer"
                                >
                                  <Play className="w-2.5 h-2.5" /> {vid.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}

          {/* TAB 8: FECHAMENTO MOTORISTA (AUTOMATIC WEEKLY CLOSING INSIDE CONTRACT) */}
          {formTab === 'settlement' && editing && (() => {
            const { client: resolvedCli } = resolveClientAndParty(editing.clientId, editing.partyId, editing.clientName);
            const liveVeh = vehicles.find((v) => v.id === (vehicleId || editing.vehicleId));
            const livePlate = liveVeh?.plate || editing.vehiclePlate;
            const weekEnd =
              closingWeekEnd && closingWeekEnd >= closingWeekStart
                ? closingWeekEnd
                : addDaysIso(closingWeekStart, 6);
            const syntheticDriver: Client = resolvedCli
              ? {
                  ...resolvedCli,
                  tvdeProfile: {
                    ...(resolvedCli.tvdeProfile || {}),
                    currentVehicleId: liveVeh?.id || resolvedCli.tvdeProfile?.currentVehicleId || editing.vehicleId,
                    currentVehiclePlate: livePlate || resolvedCli.tvdeProfile?.currentVehiclePlate,
                  },
                }
              : {
                  id: editing.clientId,
                  name: editing.responsibleDriverName || editing.clientName,
                  type: 'driver',
                  status: 'active',
                  nif: editing.clientTaxIdSnapshot,
                  tvdeProfile: {
                    weeklyRent: editing.rateAmount,
                    currentVehicleId: liveVeh?.id || editing.vehicleId,
                    currentVehiclePlate: livePlate,
                  },
                  ownerId: editing.ownerId,
                };

            // Combine all group contracts + live form edits (plate, PRIO card, EV card, rate) so closing reflects changes immediately
            const liveEditedContract: Contract = {
              ...editing,
              vehicleId: liveVeh?.id || editing.vehicleId,
              vehiclePlate: livePlate,
              startDate: startDate || editing.startDate,
              endDate: endDate || editing.endDate,
              indefiniteDuration,
              rateAmount: Number(rateAmount || editing.rateAmount) || 0,
              fuelCardNumber: fuelCardNumber.trim() || editing.fuelCardNumber,
              electricCardNumber: electricCardNumber.trim() || editing.electricCardNumber,
            };
            const effectiveGroupContracts: Contract[] = [
              liveEditedContract,
              ...(groupContracts.length > 0 ? groupContracts : contracts).filter((c) => c.id !== editing.id),
            ];

            const liveSettlement = computeWeeklyDriverSettlementFromRecords({
              driver: syntheticDriver,
              periodStart: closingWeekStart,
              periodEnd: weekEnd,
              records: groupIntegrationRecords,
              contracts: effectiveGroupContracts,
              driverAssignments: groupDriverAssignments,
              fleetCardAssignments: groupFleetCardAssignments,
              trafficFinesTolls: groupTrafficFinesTolls,
              transactions: groupTransactions,
              weeklyRentOverride:
                editing.type === 'slot'
                  ? undefined
                  : billingCycle === 'weekly'
                    ? Number(rateAmount || editing.rateAmount) || 0
                    : undefined,
              fleetDefaults: {
                vatPct:
                  activeCompany.rentalRules?.tvdeDefaultVatPct !== undefined
                    ? Math.max(0, Number(activeCompany.rentalRules.tvdeDefaultVatPct) || 0)
                    : activeCompany.country === 'BR'
                      ? 0
                      : 6,
                tenantFeePct: Number(activeCompany.rentalRules?.tvdeDefaultTenantFeePct) || 0,
                slotWeeklyFee: Number(activeCompany.rentalRules?.tvdeDefaultSlotWeeklyFee) || 0,
              },
            });

            const pulledExpenseRecords = liveSettlement.attributedMovements
              .filter((r) => ['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform))
              .sort((a, b) => (a.occurredAt || a.recordDate || '').localeCompare(b.occurredAt || b.recordDate || ''));

            const existingSavedForWeek = driverSettlements.find(
              (s) =>
                !s.deletedAt &&
                s.driverId === syntheticDriver.id &&
                s.periodStart === closingWeekStart &&
                s.periodEnd === weekEnd
            );
            const recentSaved = driverSettlements
              .filter((s) => !s.deletedAt && s.driverId === syntheticDriver.id)
              .sort((a, b) => b.periodStart.localeCompare(a.periodStart))
              .slice(0, 6);

            const handleAssignPendingRecord = async (recId: string) => {
              setAssigningIntegrationId(recId);
              setClosingMsg(null);
              try {
                const targetRec = groupIntegrationRecords.find((item) => item.id === recId);
                const isTvdeEarnings =
                  targetRec && ['uber', 'bolt', 'uber_eats'].includes(targetRec.platform);
                await updateIntegrationRecord(
                  recId,
                  isTvdeEarnings
                    ? {
                        matchedDriverId: syntheticDriver.id,
                        driverName: syntheticDriver.name,
                        attributionStatus: 'manual_override',
                        matchStatus: 'matched',
                        attributionReason: `Associado manualmente ao motorista ${syntheticDriver.name} no fechamento do contrato ${editing.contractNumber}.`,
                      }
                    : {
                        matchedDriverId: syntheticDriver.id,
                        driverName: syntheticDriver.name,
                        matchedContractId: editing.id,
                        matchedContractNumber: editing.contractNumber,
                        matchedVehicleId: liveVeh?.id || editing.vehicleId,
                        vehiclePlate: livePlate,
                        attributionStatus: 'manual_override',
                        matchStatus: 'matched',
                        attributionReason: `Associado manualmente no fechamento do contrato ${editing.contractNumber}.`,
                      }
                );
                setClosingMsg('Movimento associado ao motorista e somado no fechamento.');
              } catch (err) {
                setClosingMsg(
                  err instanceof Error ? `Erro ao associar movimento: ${err.message}` : 'Erro ao associar movimento.'
                );
              } finally {
                setAssigningIntegrationId(null);
              }
            };

            const handleGenerateWeeklyClosing = async () => {
              setClosingSaving(true);
              setClosingMsg(null);
              try {
                const fuelTotal = Math.round(
                  (liveSettlement.prioFuelDriverCost + liveSettlement.prioElectricDriverCost) * 100
                ) / 100;
                const adminTaxTotal = Math.round(
                  (liveSettlement.vatAmount + liveSettlement.tenantAdminFeeAmount) * 100
                ) / 100;
                await saveDriverSettlement(
                  {
                    driverId: syntheticDriver.id,
                    driverName: syntheticDriver.name,
                    vehicleId: liveVeh?.id || editing.vehicleId,
                    vehiclePlate: livePlate,
                    periodStart: closingWeekStart,
                    periodEnd: weekEnd,
                    billingModel: syntheticDriver.tvdeProfile?.billingModel || 'rent',
                    uberGross: liveSettlement.uberNet,
                    boltGross: liveSettlement.boltNet,
                    uberEatsGross: liveSettlement.uberEatsNet,
                    totalGross: liveSettlement.totalPlatformRevenue,
                    platformFeesTotal: liveSettlement.platformFeesInformational,
                    platformCommissionAlreadyDeducted: liveSettlement.platformCommissionAlreadyDeducted,
                    netPlatformRevenue: liveSettlement.totalPlatformRevenue,
                    commissionPct: syntheticDriver.tvdeProfile?.commissionPct ?? 100,
                    companyPct: syntheticDriver.tvdeProfile?.companyPct ?? 0,
                    driverShare: liveSettlement.totalPlatformRevenue,
                    companyShare: liveSettlement.safCommissionAmount,
                    weeklyRent: liveSettlement.weeklyRent + liveSettlement.slotWeeklyFee,
                    fuelPrioCost: liveSettlement.prioFuelDriverCost,
                    electricChargingCost: liveSettlement.prioElectricDriverCost,
                    fuelCost: fuelTotal,
                    viaVerdeCost: liveSettlement.viaVerdeDriverCost,
                    tollsCost: liveSettlement.viaVerdeDriverCost,
                    advances: liveSettlement.advances,
                    approvedFinesCost: liveSettlement.approvedFinesCost,
                    adminFeeAmount: adminTaxTotal,
                    otherDebits: liveSettlement.otherDriverExpensesTotal,
                    discounts: liveSettlement.discounts,
                    paymentsMade: existingSavedForWeek?.paymentsMade || 0,
                    netSettlement: liveSettlement.finalBalance,
                    previousBalance: existingSavedForWeek?.previousBalance || 0,
                    newBalance: liveSettlement.finalBalance,
                    status: existingSavedForWeek?.status || 'open',
                    settlementAccountType: liveSettlement.settlementAccountType,
                    safBorneExpensesTotal: liveSettlement.safBorneExpensesTotal,
                    driverRechargedExpensesTotal: liveSettlement.driverRechargedExpensesTotal,
                    notes: `Fechamento semanal automático gerado a partir do contrato ${editing.contractNumber} (${livePlate}).`,
                  },
                  existingSavedForWeek?.id,
                  false
                );
                setClosingMsg(
                  existingSavedForWeek
                    ? `Fechamento do período ${formatIsoPt(closingWeekStart)} a ${formatIsoPt(weekEnd)} atualizado com sucesso!`
                    : `Fechamento (${formatIsoPt(closingWeekStart)} a ${formatIsoPt(weekEnd)}) gerado e guardado com sucesso!`
                );
              } catch (err) {
                setClosingMsg(
                  err instanceof Error ? `Erro ao gerar fechamento: ${err.message}` : 'Erro ao gerar fechamento semanal.'
                );
              } finally {
                setClosingSaving(false);
              }
            };

            return (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-zinc-950 dark:text-white">
                        Fechamento Individual — {syntheticDriver.name} ({livePlate})
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Contrato {editing.contractNumber} · Periodicidade {billingCycle === 'weekly' ? 'SEMANAL' : billingCycle === 'monthly' ? 'MENSAL' : 'DIÁRIO'} · Próximo fechamento: {renewalSchedule.formattedNextClosing} ({renewalSchedule.closingWeekdayLabel})
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                        <span>
                          Matrículas:{' '}
                          <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                            {liveSettlement.resolvedPlates.length > 0 ? liveSettlement.resolvedPlates.join(', ') : livePlate || '—'}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Cartões / Via Verde:{' '}
                          <strong className="font-mono text-zinc-900 dark:text-zinc-200">
                            {liveSettlement.resolvedCardCodes.length > 0
                              ? liveSettlement.resolvedCardCodes.join(', ')
                              : 'Nenhum cartão vinculado'}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {/* Direct editable Date Range + Week Arrows */}
                    <div className="flex flex-wrap items-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const nextStart = addDaysIso(closingWeekStart, -7);
                          setClosingWeekStart(nextStart);
                          setClosingWeekEnd(addDaysIso(nextStart, 6));
                        }}
                        className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
                        title="Semana anterior"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <div>
                        <label className="block text-[10px] uppercase text-zinc-500 mb-0.5">Data Início</label>
                        <input
                          type="date"
                          value={closingWeekStart}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            setClosingWeekStart(val);
                            setClosingWeekEnd(addDaysIso(val, 6));
                          }}
                          className="px-2 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-zinc-500 mb-0.5">Data Fechamento</label>
                        <input
                          type="date"
                          value={weekEnd}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) return;
                            setClosingWeekEnd(val);
                            if (val < closingWeekStart) {
                              setClosingWeekStart(addDaysIso(val, -6));
                            }
                          }}
                          className="px-2 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-indigo-400/60 dark:border-indigo-500/50 font-mono text-xs font-semibold"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextStart = addDaysIso(closingWeekStart, 7);
                          setClosingWeekStart(nextStart);
                          setClosingWeekEnd(addDaysIso(nextStart, 6));
                        }}
                        className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
                        title="Semana seguinte"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setClosingWeekStart(renewalSchedule.currentCycleStart);
                          setClosingWeekEnd(renewalSchedule.nextClosingDate);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px] font-medium hover:border-[#C6A15B] cursor-pointer"
                        title="Usar a data de fechamento definida no contrato"
                      >
                        Ciclo Contrato
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">Uber (+)</span>
                      <span className="font-mono font-bold text-emerald-600">{fmtMoney(liveSettlement.uberNet)}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">Bolt (+)</span>
                      <span className="font-mono font-bold text-emerald-600">{fmtMoney(liveSettlement.boltNet)}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">Aluguer Contrato (-)</span>
                      <span className="font-mono font-bold text-zinc-900 dark:text-white">
                        {fmtMoney(liveSettlement.weeklyRent + liveSettlement.slotWeeklyFee)}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">Tx Adm / IVA (-)</span>
                      <span className="font-mono font-bold text-zinc-900 dark:text-white">
                        {fmtMoney(liveSettlement.vatAmount + liveSettlement.tenantAdminFeeAmount)}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-amber-300/60 dark:border-amber-700/50">
                      <span className="block text-[10px] uppercase text-zinc-500">Cartão PRIO Frota (-)</span>
                      <span className="font-mono font-bold text-amber-600">
                        {fmtMoney(liveSettlement.prioFuelDriverCost)}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">PRIO Elétrico (-)</span>
                      <span className="font-mono font-bold text-amber-600">
                        {fmtMoney(liveSettlement.prioElectricDriverCost)}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-amber-300/60 dark:border-amber-700/50">
                      <span className="block text-[10px] uppercase text-zinc-500">Via Verde / Portagens (-)</span>
                      <span className="font-mono font-bold text-amber-600">{fmtMoney(liveSettlement.viaVerdeDriverCost)}</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <span className="block text-[10px] uppercase text-zinc-500">Multas / Outros (-)</span>
                      <span className="font-mono font-bold text-red-600">
                        {fmtMoney(liveSettlement.approvedFinesCost + liveSettlement.otherDriverExpensesTotal)}
                      </span>
                    </div>
                    <div className="sm:col-span-2 p-2.5 rounded-lg bg-zinc-950 dark:bg-zinc-900 border border-[#C6A15B]/50 flex items-center justify-between">
                      <span className="text-[10px] uppercase text-[#C6A15B] font-semibold">
                        {liveSettlement.finalBalance >= 0 ? 'Saldo a Pagar ao Motorista' : 'Saldo a Receber do Motorista'}
                      </span>
                      <span
                        className={`font-mono font-bold text-sm ${
                          liveSettlement.finalBalance >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {fmtMoney(liveSettlement.finalBalance)}
                      </span>
                    </div>
                  </div>

                  {/* Pulled PRIO Frota & Via Verde movements detail */}
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                      Movimentos PRIO Frota &amp; Via Verde puxados neste período ({pulledExpenseRecords.length})
                    </p>
                    {pulledExpenseRecords.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">
                        Sem movimentos PRIO Frota ou Via Verde atribuídos entre {formatIsoPt(closingWeekStart)} e {formatIsoPt(weekEnd)}.
                      </p>
                    ) : (
                      <div className="max-h-40 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-[11px]">
                        {pulledExpenseRecords.map((rec) => (
                          <div key={rec.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                            <div className="min-w-0 truncate">
                              <span className="font-mono text-zinc-500 mr-2">
                                {formatIsoPt((rec.occurredAt || rec.recordDate || '').slice(0, 10))}
                              </span>
                              <span className="font-semibold text-zinc-900 dark:text-white mr-2">
                                {rec.platform === 'via_verde'
                                  ? 'Via Verde'
                                  : rec.platform === 'prio_electric'
                                    ? 'PRIO Elétrico'
                                    : rec.platform === 'galp'
                                      ? 'Galp Frota'
                                      : 'PRIO Frota'}
                              </span>
                              <span className="font-mono text-zinc-500">
                                {rec.cardOrIdentifier || rec.vehiclePlate || '—'}
                              </span>
                              {rec.stationOrLocation && (
                                <span className="ml-2 text-zinc-500">· {rec.stationOrLocation}</span>
                              )}
                            </div>
                            <span className="font-mono font-semibold text-amber-600 shrink-0">
                              {fmtMoney(Math.abs(Number(rec.netAmount || rec.grossAmount) || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Unattributed movements detected for this plate/card with 1-click associate */}
                  {liveSettlement.unattributedMovements.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                      <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                        {liveSettlement.unattributedMovements.length} movimento(s) por atribuir detetado(s) para esta viatura/cartão:
                      </p>
                      <div className="max-h-32 overflow-y-auto divide-y divide-amber-500/20 text-[11px]">
                        {liveSettlement.unattributedMovements.map((u) => (
                          <div key={u.id} className="py-1 flex items-center justify-between gap-2">
                            <div className="min-w-0 truncate text-amber-900 dark:text-amber-100">
                              <span className="font-mono mr-2">{formatIsoPt((u.recordDate || '').slice(0, 10))}</span>
                              <strong className="mr-2">{u.platform.toUpperCase()}</strong>
                              <span className="font-mono">{u.cardOrIdentifier || u.vehiclePlate || '—'}</span>
                              {u.stationOrLocation && <span className="ml-1.5">· {u.stationOrLocation}</span>}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-semibold">
                                {fmtMoney(Math.abs(Number(u.netAmount || u.grossAmount) || 0))}
                              </span>
                              <button
                                type="button"
                                disabled={assigningIntegrationId === u.id}
                                onClick={() => handleAssignPendingRecord(u.id)}
                                className="px-2 py-0.5 rounded bg-zinc-950 text-[#D4AF37] text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {assigningIntegrationId === u.id ? '...' : 'Associar'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {closingMsg && (
                    <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
                      {closingMsg}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={closingSaving}
                      onClick={handleGenerateWeeklyClosing}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold hover:bg-[#b5914d] disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {closingSaving
                        ? 'A gerar fechamento...'
                        : existingSavedForWeek
                          ? 'Atualizar Fechamento deste Período'
                          : 'Gerar / Guardar Fechamento'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportOfficialContractPDF(editing)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] dark:bg-zinc-800 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Emissão Contrato (PDF)
                    </button>
                    {onNavigateModule && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalOpen(false);
                          onNavigateModule('tvde', { tab: 'settlements', driverId: syntheticDriver.id });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium hover:border-[#C6A15B] cursor-pointer"
                      >
                        Abrir nos Acertos TVDE
                      </button>
                    )}
                  </div>
                </div>

                {recentSaved.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                      Histórico de Fechamentos Guardados ({recentSaved.length})
                    </p>
                    <div className="divide-y divide-zinc-200 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-white dark:bg-zinc-950 text-xs">
                      {recentSaved.map((s) => (
                        <div key={s.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-semibold text-zinc-900 dark:text-white">
                              {formatIsoPt(s.periodStart)} → {formatIsoPt(s.periodEnd)}
                            </span>
                            <span className="ml-2 text-[11px] text-zinc-500">
                              Uber {fmtMoney(s.uberGross)} · Bolt {fmtMoney(s.boltGross)} · PRIO {fmtMoney(s.fuelCost || 0)} · VV {fmtMoney(s.viaVerdeCost || 0)}
                            </span>
                          </div>
                          <span
                            className={`font-mono font-bold ${
                              s.netSettlement >= 0 ? 'text-emerald-600' : 'text-red-500'
                            }`}
                          >
                            {fmtMoney(s.netSettlement)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {formTab === 'audit' && editing && (
            <RecordAuditHistoryTab
              module="contracts"
              recordId={editing.id}
              recordLabel={`${editing.contractNumber} — ${editing.clientName}`}
              vehiclePlate={editing.vehiclePlate}
              contractNumber={editing.contractNumber}
              legacyMeta={{
                updatedByName: editing.updatedByName,
                updatedBy: editing.updatedBy,
                updatedAt: editing.updatedAt,
                createdAt: editing.createdAt,
              }}
            />
          )}

          {/* Guided Stepper Footer Buttons */}
          <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium cursor-pointer"
              >
                {t.cancel}
              </button>
              {formTab !== 'modality' && (
                <button
                  type="button"
                  onClick={() => {
                    const order: FormTab[] = [
                      'modality',
                      'parties',
                      'vehicle',
                      'financial',
                      'template',
                      'substitution',
                      'inspections',
                      'settlement',
                      'audit',
                    ];
                    const idx = order.indexOf(formTab);
                    if (idx > 0) setFormTab(order[idx - 1]);
                  }}
                  className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium cursor-pointer"
                >
                  ← Anterior
                </button>
              )}
              {formTab !== 'template' &&
                formTab !== 'substitution' &&
                formTab !== 'inspections' &&
                formTab !== 'settlement' &&
                formTab !== 'audit' && (
                <button
                  type="button"
                  onClick={() => {
                    const order: FormTab[] = ['modality', 'parties', 'vehicle', 'financial', 'template'];
                    const idx = order.indexOf(formTab);
                    if (idx >= 0 && idx < order.length - 1) setFormTab(order[idx + 1]);
                  }}
                  className="px-3 py-2 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Seguinte →
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => submitRentalForm('draft')}
                className="px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Guardar Rascunho
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(overlapConflict)}
                className="px-4 py-2 rounded-lg bg-zinc-950 text-[#D4AF37] text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'A guardar...' : editing ? 'Guardar Alterações' : 'Confirmar Locação'}
              </button>
              <button
                type="button"
                disabled={saving || Boolean(overlapConflict)}
                onClick={() => submitRentalForm('confirm_and_sign')}
                className="px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#b5914d] text-zinc-950 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Confirmar & Abrir Assinatura / PDF
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* ADDENDUM MODAL */}
      <Modal
        open={addendumOpen}
        onClose={() => setAddendumOpen(false)}
        title="Novo Aditamento Contratual"
        subtitle={selectedContract ? `Contrato ${selectedContract.contractNumber}` : undefined}
        size="md"
      >
        <form onSubmit={handleAddAddendum} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Título do Aditamento *</label>
            <input
              type="text"
              required
              value={adTitle}
              onChange={(e) => setAdTitle(e.target.value)}
              placeholder="Ex.: Alteração de viatura / Acréscimo de quilometragem"
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Ajuste Financeiro ({cur})</label>
            <input
              type="number"
              step="0.01"
              value={adDelta}
              onChange={(e) => setAdDelta(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Texto / Cláusulas do Aditamento *</label>
            <textarea
              rows={5}
              required
              value={adBody}
              onChange={(e) => setAdBody(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddendumOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              Registar Aditamento
            </button>
          </div>
        </form>
      </Modal>

      {/* RENEW CONTRACT MODAL */}
      <Modal
        open={renewOpen}
        onClose={() => setRenewOpen(false)}
        title="Renovar Contrato"
        subtitle={renewTarget ? `${renewTarget.contractNumber} · Término atual: ${renewTarget.endDate}` : undefined}
        size="md"
      >
        <form onSubmit={handleConfirmRenew} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Nova Data de Término *</label>
            <input
              type="date"
              required
              min={renewTarget ? addDaysIso(renewTarget.endDate, 1) : undefined}
              value={renewNewEndDate}
              onChange={(e) => setRenewNewEndDate(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nota de Renovação</label>
            <input
              type="text"
              value={renewNote}
              onChange={(e) => setRenewNote(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRenewOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-[#C6A15B] text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              Confirmar Renovação
            </button>
          </div>
        </form>
      </Modal>

      {/* MANDATORY JUSTIFICATION CANCELLATION MODAL */}
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancelar Contrato (Justificação Obrigatória)"
        subtitle={cancelTarget ? `${cancelTarget.contractNumber} — ${cancelTarget.clientName}` : undefined}
        size="md"
      >
        <form onSubmit={handleConfirmCancel} className="space-y-3">
          {cancelError && (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
              {cancelError}
            </div>
          )}
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            O cancelamento ficará permanentemente registado no histórico de versões e libertará a viatura para novas reservas.
          </p>
          <div>
            <label className="block text-xs font-medium mb-1">Motivo / Justificação *</label>
            <textarea
              rows={3}
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Indique a razão detalhada do cancelamento..."
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCancelOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              Voltar
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Confirmar Cancelamento
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
