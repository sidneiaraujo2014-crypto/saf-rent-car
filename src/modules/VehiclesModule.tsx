import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  Camera,
  Car,
  CheckCircle2,
  ClipboardCheck,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Gauge,
  Globe,
  History,
  Key,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import safFleetFallbackImg from '../assets/images/saf_tvde_fleet_1797166334203.jpg';
import {
  FUEL_PUBLIC_LABELS,
  TRANSMISSION_PUBLIC_LABELS,
  WEBSITE_MODALITY_LABELS,
  formatPublicPriceDisplay,
} from '../lib/websiteEngine';
import { ColumnDef, DataTable } from '../components/DataTable';
import { CatalogSelectField } from '../components/CatalogSelectField';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { VehicleDocumentImportModal } from '../components/VehicleDocumentImportModal';
import { CHECKVIATURA_URL } from '../lib/checkViaturaEngine';
import { useErp } from '../context/ErpContext';
import { formatSaveError } from '../lib/firebase';
import { getModelsForBrand, normalizeCatalogKey } from '../lib/vehicleCatalog';
import { formatCurrency, formatNumber, translations } from '../i18n/translations';
import { isSafeHttpUrl, isSafeImageSrc } from '../lib/rbac';
import { validateTransferToSeminovos } from '../lib/seminovosEngine';
import { compressImageToDataUrl } from '../lib/validators';
import {
  VEHICLE_ACCOUNTING_CLASS_LABELS,
  VEHICLE_AUTHORIZED_USE_LABELS,
  VEHICLE_BODY_TYPE_LABELS,
  VEHICLE_COMBUSTION_FUEL_LABELS,
  VEHICLE_FUEL_LABELS,
  VEHICLE_MILEAGE_SOURCE_LABELS,
  computeVehicleFinancialMetrics,
  evaluateVehicleAlerts,
  formatVehicleFuelDisplay,
  matchesVehicleSearch,
  normalizePlate,
  validateVehicleUniqueness,
} from '../lib/vehicles';
import {
  ModuleId,
  PaymentMethod,
  Vehicle,
  VehicleAccountingClassification,
  VehicleAuthorizedUse,
  VehicleBodyType,
  VehicleCombustionFuel,
  VehicleFuelType,
  VehicleMediaItem,
  VehicleMileageSource,
  VehicleOwnershipType,
  VehiclePrivateAttachment,
  VehiclePurchaseExpenseItem,
  VehiclePurchasePaymentStatus,
  VehicleStatus,
  VehicleTransmission,
  WebsiteModality,
  WebsiteVehicleListing,
} from '../types/erp';

interface VehiclesModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const VEHICLE_STATUS_OPTIONS: { value: VehicleStatus; label: string; colorClass: string }[] = [
  { value: 'available', label: 'Disponível', colorClass: 'text-emerald-700 dark:text-emerald-400' },
  { value: 'reserved', label: 'Reservada', colorClass: 'text-amber-700 dark:text-amber-400' },
  { value: 'rented', label: 'Alugada', colorClass: 'text-blue-700 dark:text-blue-400' },
  { value: 'tvde', label: 'TVDE', colorClass: 'text-[#9A7732] dark:text-[#D4AF37]' },
  { value: 'uber_eats', label: 'Uber Eats', colorClass: 'text-teal-700 dark:text-teal-400' },
  { value: 'slot', label: 'SLOT', colorClass: 'text-indigo-700 dark:text-indigo-400' },
  { value: 'maintenance', label: 'Em manutenção', colorClass: 'text-orange-700 dark:text-orange-400' },
  { value: 'damaged', label: 'Sinistrada', colorClass: 'text-red-700 dark:text-red-400' },
  { value: 'blocked', label: 'Bloqueada', colorClass: 'text-rose-700 dark:text-rose-400' },
  { value: 'for_sale', label: 'Para venda', colorClass: 'text-violet-700 dark:text-violet-400' },
  { value: 'sold', label: 'Vendida', colorClass: 'text-zinc-500' },
  { value: 'inactive', label: 'Inativa', colorClass: 'text-zinc-400' },
];

const TRANSMISSION_LABELS: Record<VehicleTransmission, string> = {
  manual: 'Manual',
  automatic: 'Automática',
  semi_automatic: 'Semiautomática',
};

const PURCHASE_EXPENSE_KIND_LABELS: Record<VehiclePurchaseExpenseItem['type'], string> = {
  transport: 'Transporte',
  legalization: 'Legalização / ISV / IMT',
  preparation: 'Preparação / Revisão Inicial',
  other: 'Outra Despesa',
};

const PURCHASE_PAYMENT_STATUS_LABELS: Record<VehiclePurchasePaymentStatus, string> = {
  paid: 'Pago',
  partial: 'Parcialmente Pago',
  pending: 'Pendente (Conta a Pagar)',
  financed: 'Financiado / Leasing',
};

const ATTACHMENT_CATEGORY_LABELS: Record<VehiclePrivateAttachment['category'], string> = {
  dua: 'DUA (Documento Único)',
  insurance: 'Seguro / Carta Verde',
  ipo: 'Inspeção Periódica (IPO)',
  iuc: 'IUC',
  tvde: 'Documentação TVDE',
  purchase_invoice: 'Fatura / Contrato de Compra',
  purchase_expense: 'Comprovativo Despesa Compra',
  other: 'Outro Documento',
};

interface ConnectorStatus {
  id: 'vin_nhtsa' | 'pt_plate' | 'cartrack' | 'drive360' | 'tecdoc';
  name: string;
  configured: boolean;
  mode: string;
  requiredEnv?: string[];
  description: string;
}

const emptyForm: Omit<Vehicle, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
  internalCode: '',
  ownerType: 'group_company',
  ownerCompanyId: '',
  ownerCompanyName: '',
  ownerCompanyNif: '',
  custodyStatus: 'own',
  plate: '',
  plateCountry: 'PT',
  firstRegistrationDate: '',
  portugalRegistrationDate: '',
  plateHistory: [],
  brand: '',
  model: '',
  version: '',
  year: new Date().getFullYear(),
  color: '',
  bodyType: 'hatchback',
  vin: '',
  category: 'Turismo / Ligeiro',
  fuelType: 'diesel',
  hybridCombustionFuel: undefined,
  engineDisplacement: '',
  powerHp: 0,
  transmission: 'manual',
  doors: 5,
  seats: 5,
  status: 'available',
  authorizedUses: ['private_rental'],
  currentKm: 0,
  initialKm: 0,
  odometerOffsetKm: 0,
  mileageHistory: [],
  dailyRate: 0,
  weeklyRate: 0,
  monthlyRate: 0,
  acquisitionDate: '',
  purchasePrice: 0,
  purchaseCurrency: 'EUR',
  purchaseVatRate: 0,
  purchaseVatAmount: 0,
  purchaseTotalAmount: 0,
  purchaseInvoiceRef: '',
  purchasePaymentMethod: 'bank_transfer',
  purchasePaymentStatus: 'paid',
  purchasePaidAmount: 0,
  purchaseInstallmentsCount: 1,
  linkedPayableTransactionId: '',
  purchaseExpenses: [],
  accountingClassification: 'fixed_asset_tangible',
  supplier: '',
  supplierPartyId: '',
  marketValue: 0,
  salePrice: 0,
  financingEntity: '',
  financingContractRef: '',
  financingBalance: 0,
  monthlyInstallment: 0,
  depreciationAnnualPct: 15,
  insuranceProvider: '',
  insurancePolicyNumber: '',
  insuranceExpiry: '',
  iucAmount: 0,
  iucExpiry: '',
  inspectionExpiry: '',
  duaReference: '',
  duaExpiry: '',
  tvdeLicenseNumber: '',
  tvdeLicenseExpiry: '',
  tiresSpec: '',
  tiresCondition: 'Bom',
  lastTireChangeDate: '',
  nextServiceKm: 0,
  nextServiceDate: '',
  gpsLocation: { address: '', provider: '' },
  media: [],
  keysAvailable: 2,
  keysNotes: '',
  equipment: ['Ar Condicionado', 'Bluetooth / GPS', 'Triângulo e Colete'],
  externalRefs: {},
  notes: '',
};

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
    reader.readAsDataURL(file);
  });

export const VehiclesModule: React.FC<VehiclesModuleProps> = ({
  initialFilter,
  highlightId,
  onNavigateModule,
}) => {
  const {
    vehicles,
    parties,
    contracts,
    transactions,
    tvdeEarnings,
    maintenances,
    documents,
    clientEvents,
    driverAssignments,
    vehicleMovements,
    inspections,
    insuranceClaims,
    trafficFinesTolls,
    vehicleAttachments,
    vehicleSales,
    websiteConfig,
    language,
    activeCompany,
    visibleCompanies,
    hasPermission,
    getIdToken,
    saveVehicle,
    saveWebsiteConfig,
    recordVehicleMileage,
    resolveVehicleMileageDiscrepancy,
    saveVehicleAttachment,
    openVehicleAttachmentSecure,
    transferVehicleToSeminovos,
    transferOrLoanVehicleBetweenCompanies,
    returnLoanedVehicleToOwner,
    vehicleCatalog,
    groupIntegrationRecords,
    saveVehicleCatalogOption,
    removeVehicleCatalogOption,
    deleteVehicle,
  } = useErp();

  const t = translations[language];
  const cur = activeCompany.currency || 'EUR';

  const canCreate = hasPermission('vehicles', 'create');
  const canEdit = hasPermission('vehicles', 'edit');
  const canDelete = hasPermission('vehicles', 'delete');
  const canViewFinancials = hasPermission('vehicles', 'view_financials');
  const canAccessDocuments = hasPermission('vehicles', 'access_documents');
  const canManageWebsite = hasPermission('website', 'edit');

  const supplierParties = useMemo(
    () =>
      parties
        .filter((p) => !p.deletedAt && p.status !== 'archived' && p.profiles.includes('supplier'))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [parties]
  );

  const payableTransactions = useMemo(
    () =>
      transactions.filter(
        (tx) => !tx.deletedAt && tx.type === 'expense' && tx.status !== 'cancelled'
      ),
    [transactions]
  );

  const [statusFilter, setStatusFilter] = useState<string>(initialFilter?.status || 'all');
  const [fuelFilter, setFuelFilter] = useState<string>('all');
  const [useFilter, setUseFilter] = useState<string>('all');
  const [custodyFilter, setCustodyFilter] = useState<'all' | 'own' | 'loaned_out' | 'borrowed'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [formTab, setFormTab] = useState<'tech' | 'finance' | 'legal' | 'media' | 'integrations' | 'website'>('tech');
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [transferModalVehicle, setTransferModalVehicle] = useState<Vehicle | null>(null);
  const [transferDate, setTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [transferReason, setTransferReason] = useState('Renovação de frota / passagem a stock de venda');
  const [transferInitialStatus, setTransferInitialStatus] = useState<'preparing' | 'available'>('preparing');
  const [transferAskingPrice, setTransferAskingPrice] = useState('');
  const [transferMinPrice, setTransferMinPrice] = useState('');
  const [transferReclass, setTransferReclass] = useState(true);
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferFeedback, setTransferFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Inter-Company Transfer & Loan Modal State
  const [companyTransferVehicle, setCompanyTransferVehicle] = useState<Vehicle | null>(null);
  const [companyTransferMode, setCompanyTransferMode] = useState<'loan' | 'transfer' | 'return'>('loan');
  const [companyTransferTargetId, setCompanyTransferTargetId] = useState('');
  const [companyTransferDate, setCompanyTransferDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [companyTransferReturnDate, setCompanyTransferReturnDate] = useState('');
  const [companyTransferKm, setCompanyTransferKm] = useState('');
  const [companyTransferKeepOwner, setCompanyTransferKeepOwner] = useState(true);
  const [companyTransferReason, setCompanyTransferReason] = useState('');
  const [companyTransferNotes, setCompanyTransferNotes] = useState('');
  const [companyTransferBusy, setCompanyTransferBusy] = useState(false);
  const [companyTransferFeedback, setCompanyTransferFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [companyTransferKmSyncBusy, setCompanyTransferKmSyncBusy] = useState(false);
  const [companyTransferKmNote, setCompanyTransferKmNote] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  const findLocalCartrackKm = (v: Vehicle): { km: number; sourceLabel: string; dateLabel?: string } | null => {
    const plateNorm = normalizePlate(v.plate || '');
    const histCandidates = (v.mileageHistory || [])
      .filter((h) => h.source === 'cartrack' && typeof h.km === 'number' && Number.isFinite(h.km) && h.km > 0)
      .sort((a, b) => (b.dateTime || '').localeCompare(a.dateTime || '') || b.km - a.km);
    const bestHist = histCandidates[0];

    const recCandidates = (groupIntegrationRecords || [])
      .filter((r) => {
        if (r.deletedAt || r.platform !== 'cartrack') return false;
        if (typeof r.odometerKm !== 'number' || !Number.isFinite(r.odometerKm) || r.odometerKm <= 0) return false;
        if (r.matchedVehicleId && r.matchedVehicleId === v.id) return true;
        if (r.vehiclePlate && plateNorm && normalizePlate(r.vehiclePlate) === plateNorm) return true;
        return false;
      })
      .sort((a, b) => (b.occurredAt || b.recordDate || '').localeCompare(a.occurredAt || a.recordDate || '') || (b.odometerKm || 0) - (a.odometerKm || 0));
    const bestRec = recCandidates[0];

    if (bestHist && bestRec) {
      const histDate = bestHist.dateTime || '';
      const recDate = bestRec.occurredAt || bestRec.recordDate || '';
      if ((bestRec.odometerKm || 0) >= bestHist.km && recDate >= histDate.slice(0, 10)) {
        return {
          km: Math.round(bestRec.odometerKm || 0),
          sourceLabel: 'Extrato Cartrack importado',
          dateLabel: (bestRec.recordDate || recDate).slice(0, 10),
        };
      }
      return {
        km: Math.round(bestHist.km),
        sourceLabel: 'Histórico Cartrack da viatura',
        dateLabel: histDate.slice(0, 10),
      };
    }
    if (bestRec) {
      return {
        km: Math.round(bestRec.odometerKm || 0),
        sourceLabel: 'Extrato Cartrack importado',
        dateLabel: (bestRec.recordDate || bestRec.occurredAt || '').slice(0, 10),
      };
    }
    if (bestHist) {
      return {
        km: Math.round(bestHist.km),
        sourceLabel: 'Histórico Cartrack da viatura',
        dateLabel: (bestHist.dateTime || '').slice(0, 10),
      };
    }
    return null;
  };

  const handleFetchCartrackKmForTransfer = async () => {
    if (!companyTransferVehicle) return;
    setCompanyTransferKmSyncBusy(true);
    setCompanyTransferKmNote(null);
    const fallbackIds = visibleCompanies.map((c) => c.id);
    try {
      const token = await getIdToken();
      if (token) {
        const resp = await fetch('/api/vehicles/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            provider: 'cartrack',
            query: companyTransferVehicle.externalRefs?.cartrackId || companyTransferVehicle.plate,
            companyId: companyTransferVehicle.companyId || activeCompany.id,
            fallbackCompanyIds: fallbackIds,
          }),
        });
        const json = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          data?: { odometerKm?: number; readingAt?: string };
        };
        if (resp.ok && json.ok && typeof json.data?.odometerKm === 'number' && json.data.odometerKm > 0) {
          setCompanyTransferKm(String(Math.round(json.data.odometerKm)));
          setCompanyTransferKmNote({
            kind: 'ok',
            text: `Cartrack API: ${formatNumber(json.data.odometerKm, language)} km${json.data.readingAt ? ` (${json.data.readingAt.slice(0, 16).replace('T', ' ')})` : ''}.`,
          });
          return;
        }
        const localHit = findLocalCartrackKm(companyTransferVehicle);
        if (localHit) {
          setCompanyTransferKm(String(localHit.km));
          setCompanyTransferKmNote({
            kind: 'ok',
            text: `${localHit.sourceLabel}: ${formatNumber(localHit.km, language)} km${localHit.dateLabel ? ` (${localHit.dateLabel})` : ''}.`,
          });
          return;
        }
        setCompanyTransferKmNote({
          kind: 'warn',
          text:
            json.error ||
            `Sem leitura Cartrack para ${companyTransferVehicle.plate}. Configure a API Cartrack ou importe o extrato de quilometragem.`,
        });
        return;
      }
      const localHit = findLocalCartrackKm(companyTransferVehicle);
      if (localHit) {
        setCompanyTransferKm(String(localHit.km));
        setCompanyTransferKmNote({
          kind: 'ok',
          text: `${localHit.sourceLabel}: ${formatNumber(localHit.km, language)} km${localHit.dateLabel ? ` (${localHit.dateLabel})` : ''}.`,
        });
      } else {
        setCompanyTransferKmNote({ kind: 'warn', text: 'Sessão expirada e sem leitura Cartrack local.' });
      }
    } catch {
      const localHit = findLocalCartrackKm(companyTransferVehicle);
      if (localHit) {
        setCompanyTransferKm(String(localHit.km));
        setCompanyTransferKmNote({
          kind: 'ok',
          text: `${localHit.sourceLabel}: ${formatNumber(localHit.km, language)} km${localHit.dateLabel ? ` (${localHit.dateLabel})` : ''}.`,
        });
      } else {
        setCompanyTransferKmNote({
          kind: 'warn',
          text: 'Não foi possível contactar a API Cartrack. Introduza a quilometragem manualmente.',
        });
      }
    } finally {
      setCompanyTransferKmSyncBusy(false);
    }
  };

  const openCompanyTransferModal = (v: Vehicle, initialMode?: 'loan' | 'transfer' | 'return') => {
    const isLoaned = v.custodyStatus === 'loaned' && Boolean(v.loanedToCompanyId);
    const otherCompanies = visibleCompanies.filter((c) => c.id !== (v.companyId || activeCompany.id));
    const localCartrack = findLocalCartrackKm(v);
    const initialKmVal =
      v.currentKm && v.currentKm > 0
        ? v.currentKm
        : localCartrack?.km || 0;
    setCompanyTransferVehicle(v);
    setCompanyTransferMode(initialMode || (isLoaned ? 'return' : 'loan'));
    setCompanyTransferTargetId(otherCompanies[0]?.id || '');
    setCompanyTransferDate(new Date().toISOString().slice(0, 10));
    setCompanyTransferReturnDate('');
    setCompanyTransferKm(String(initialKmVal));
    setCompanyTransferKeepOwner(true);
    setCompanyTransferReason(
      isLoaned
        ? 'Devolução à empresa proprietária'
        : 'Cessão operacional entre empresas do grupo'
    );
    setCompanyTransferNotes('');
    setCompanyTransferFeedback(null);
    setCompanyTransferKmNote(
      localCartrack && (!v.currentKm || v.currentKm === 0)
        ? {
            kind: 'ok',
            text: `Preenchido com ${localCartrack.sourceLabel}: ${formatNumber(localCartrack.km, language)} km${localCartrack.dateLabel ? ` (${localCartrack.dateLabel})` : ''}.`,
          }
        : null
    );
  };

  const handleSubmitCompanyTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyTransferVehicle) return;
    setCompanyTransferBusy(true);
    setCompanyTransferFeedback(null);
    try {
      const kmParsed = companyTransferKm.trim() !== '' ? Number(companyTransferKm) : undefined;
      if (companyTransferMode === 'return') {
        const res = await returnLoanedVehicleToOwner({
          vehicleId: companyTransferVehicle.id,
          returnDate: companyTransferDate,
          kmAtReturn: Number.isFinite(kmParsed) ? kmParsed : undefined,
          notes: companyTransferNotes,
        });
        if (!res.ok) {
          setCompanyTransferFeedback({ ok: false, msg: res.error || 'Erro ao devolver viatura.' });
          return;
        }
        setCompanyTransferFeedback({
          ok: true,
          msg: `Viatura ${companyTransferVehicle.plate} devolvida à empresa proprietária com sucesso.`,
        });
        setTimeout(() => setCompanyTransferVehicle(null), 900);
        return;
      }

      if (!companyTransferTargetId) {
        setCompanyTransferFeedback({ ok: false, msg: 'Selecione a empresa de destino.' });
        return;
      }

      const res = await transferOrLoanVehicleBetweenCompanies({
        vehicleId: companyTransferVehicle.id,
        mode: companyTransferMode,
        targetCompanyId: companyTransferTargetId,
        date: companyTransferDate,
        expectedReturnDate: companyTransferMode === 'loan' ? companyTransferReturnDate || undefined : undefined,
        kmAtTransfer: Number.isFinite(kmParsed) ? kmParsed : undefined,
        keepOriginalOwner: companyTransferMode === 'loan' ? true : companyTransferKeepOwner,
        reason: companyTransferReason,
        notes: companyTransferNotes,
      });
      if (!res.ok) {
        setCompanyTransferFeedback({ ok: false, msg: res.error || 'Erro ao executar operação.' });
        return;
      }
      const targetName =
        visibleCompanies.find((c) => c.id === companyTransferTargetId)?.companyName || 'empresa destino';
      setCompanyTransferFeedback({
        ok: true,
        msg:
          companyTransferMode === 'loan'
            ? `Viatura ${companyTransferVehicle.plate} emprestada para ${targetName} (proprietário preservado).`
            : `Viatura ${companyTransferVehicle.plate} transferida para ${targetName}.`,
      });
      setTimeout(() => setCompanyTransferVehicle(null), 900);
    } catch (err) {
      setCompanyTransferFeedback({
        ok: false,
        msg: formatSaveError(err, 'Erro ao processar operação entre empresas.'),
      });
    } finally {
      setCompanyTransferBusy(false);
    }
  };

  const transferValidation = useMemo(() => {
    if (!transferModalVehicle) return null;
    return validateTransferToSeminovos({
      vehicle: transferModalVehicle,
      contracts,
      inspections,
      deals: vehicleSales,
    });
  }, [transferModalVehicle, contracts, inspections, vehicleSales]);

  const openTransferModal = (v: Vehicle) => {
    setTransferModalVehicle(v);
    setTransferDate(new Date().toISOString().slice(0, 10));
    setTransferReason('Renovação de frota / passagem a stock de venda');
    setTransferInitialStatus('preparing');
    setTransferAskingPrice(v.purchasePrice ? String(v.purchasePrice) : '');
    setTransferMinPrice('');
    setTransferReclass(true);
    setTransferFeedback(null);
  };

  const handleConfirmTransferToSeminovos = async () => {
    if (!transferModalVehicle) return;
    setTransferBusy(true);
    setTransferFeedback(null);
    try {
      const res = await transferVehicleToSeminovos({
        vehicleId: transferModalVehicle.id,
        transferDate,
        reason: transferReason.trim(),
        initialSaleStatus: transferInitialStatus,
        askingPrice: transferAskingPrice ? Number(transferAskingPrice) : undefined,
        minAuthorizedPrice: transferMinPrice ? Number(transferMinPrice) : undefined,
        requestAccountingReclass: transferReclass,
      });
      if (!res.ok) {
        setTransferFeedback({
          ok: false,
          msg: res.error || 'Não foi possível transferir a viatura para Seminovos.',
        });
      } else {
        setTransferFeedback({
          ok: true,
          msg: `Viatura ${transferModalVehicle.plate} transferida com sucesso para Seminovos.`,
        });
        setTimeout(() => {
          setTransferModalVehicle(null);
          setDossierVehicleId(null);
          onNavigateModule?.('vehicle_sales', undefined, res.dealId);
        }, 700);
      }
    } finally {
      setTransferBusy(false);
    }
  };
  const [websiteDraft, setWebsiteDraft] = useState<WebsiteVehicleListing>({
    vehicleId: '',
    published: false,
    categories: ['particular'],
    customTitle: '',
    customDescription: '',
    publicPrice: undefined,
    publicPriceUnit: 'dia',
    dailyPrice: undefined,
    weeklyPrice: undefined,
    monthlyPrice: undefined,
    salePrice: undefined,
    showMileage: false,
    displayOrder: 10,
    featured: false,
    publishedPhotoUrls: [],
    showAvailability: true,
  });
  const [websiteDraftDirty, setWebsiteDraftDirty] = useState(false);
  const [plateChangeReason, setPlateChangeReason] = useState('');
  const [autoCreatePayable, setAutoCreatePayable] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newEquipment, setNewEquipment] = useState('');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoTitleInput, setVideoTitleInput] = useState('');
  const [mediaFeedback, setMediaFeedback] = useState<string | null>(null);

  // Purchase individualized expense inline form
  const [expKind, setExpKind] = useState<VehiclePurchaseExpenseItem['type']>('transport');
  const [expDesc, setExpDesc] = useState('');
  const [expDocRef, setExpDocRef] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expAmount, setExpAmount] = useState<number>(0);

  // External integrations & CheckViatura / DUA document import state
  const [connectors, setConnectors] = useState<ConnectorStatus[]>([]);
  const [lookupLoading, setLookupLoading] = useState<string | null>(null);
  const [lookupFeedback, setLookupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [docImportModalOpen, setDocImportModalOpen] = useState(false);
  const [plateCopied, setPlateCopied] = useState(false);

  // 360-degree vehicle dossier modal
  const [dossierVehicleId, setDossierVehicleId] = useState<string | null>(null);
  const dossierVehicle = useMemo(
    () => (dossierVehicleId ? vehicles.find((v) => v.id === dossierVehicleId) || null : null),
    [dossierVehicleId, vehicles]
  );
  const [dossierTab, setDossierTab] = useState<
    'overview' | 'mileage' | 'contracts' | 'movements' | 'maintenance' | 'inspections' | 'docs' | 'tvde' | 'media' | 'audit'
  >('overview');

  // Mileage reading form in 360 dossier
  const [kmInput, setKmInput] = useState<string>('');
  const [kmSource, setKmSource] = useState<VehicleMileageSource>('manual');
  const [kmDateTime, setKmDateTime] = useState<string>(new Date().toISOString().slice(0, 16));
  const [kmNotes, setKmNotes] = useState<string>('');
  const [kmJustification, setKmJustification] = useState<string>('');
  const [kmPrevFinal, setKmPrevFinal] = useState<string>('');
  const [kmBusy, setKmBusy] = useState(false);
  const [kmFeedback, setKmFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [resolvingReadingId, setResolvingReadingId] = useState<string | null>(null);
  const [resolveJustification, setResolveJustification] = useState('');
  const [resolveApplyKm, setResolveApplyKm] = useState(false);

  // Private attachment upload & viewer in 360 dossier
  const [attCategory, setAttCategory] = useState<VehiclePrivateAttachment['category']>('dua');
  const [attTitle, setAttTitle] = useState('');
  const [attBusy, setAttBusy] = useState(false);
  const [attFeedback, setAttFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [viewingAttachment, setViewingAttachment] = useState<VehiclePrivateAttachment | null>(null);

  useEffect(() => {
    if (initialFilter?.status) setStatusFilter(initialFilter.status);
  }, [initialFilter]);

  useEffect(() => {
    if (highlightId) {
      const target = vehicles.find((v) => v.id === highlightId);
      if (target) setDossierVehicleId(target.id);
    }
  }, [highlightId, vehicles]);

  // Load connector statuses when opening modal
  useEffect(() => {
    if (!modalOpen) return;
    let active = true;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const resp = await fetch('/api/vehicles/integrations/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok && active) {
          const data = (await resp.json()) as { connectors?: ConnectorStatus[] };
          setConnectors(data.connectors || []);
        }
      } catch {
        // non-blocking
      }
    })();
    return () => {
      active = false;
    };
  }, [modalOpen, getIdToken]);

  const filteredVehicles = useMemo(() => {
    return vehicles.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (fuelFilter !== 'all' && v.fuelType !== fuelFilter) return false;
      if (useFilter !== 'all' && !(v.authorizedUses || []).includes(useFilter as VehicleAuthorizedUse)) return false;
      const isBorrowedHere = v.custodyStatus === 'loaned' && v.loanedToCompanyId === activeCompany.id;
      const isLoanedOutHere = v.custodyStatus === 'loaned' && v.loanedToCompanyId !== activeCompany.id;
      if (custodyFilter === 'own' && (isBorrowedHere || isLoanedOutHere)) return false;
      if (custodyFilter === 'loaned_out' && !isLoanedOutHere) return false;
      if (custodyFilter === 'borrowed' && !isBorrowedHere) return false;
      return true;
    });
  }, [vehicles, statusFilter, fuelFilter, useFilter, custodyFilter, activeCompany.id]);

  const statusCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const v of vehicles) {
      map[v.status] = (map[v.status] || 0) + 1;
    }
    return map;
  }, [vehicles]);

  const statusMeta = (status: VehicleStatus) =>
    VEHICLE_STATUS_OPTIONS.find((s) => s.value === status) || VEHICLE_STATUS_OPTIONS[0];

  // Live uniqueness preview inside form
  const uniquenessCheck = useMemo(() => {
    if (!form.plate.trim()) return { valid: true };
    return validateVehicleUniqueness({
      vehicles,
      plate: form.plate,
      plateCountry: form.plateCountry || 'PT',
      vin: form.vin,
      status: form.status,
      ignoreVehicleId: editing?.id,
    });
  }, [vehicles, form.plate, form.plateCountry, form.vin, form.status, editing?.id]);

  // Derived purchase calculations in form
  const computedPurchaseVat = useMemo(() => {
    const base = Math.max(0, Number(form.purchasePrice) || 0);
    const rate = Math.max(0, Number(form.purchaseVatRate) || 0);
    return Number(((base * rate) / 100).toFixed(2));
  }, [form.purchasePrice, form.purchaseVatRate]);

  const computedPurchaseDocTotal = useMemo(() => {
    const base = Math.max(0, Number(form.purchasePrice) || 0);
    return Number((base + computedPurchaseVat).toFixed(2));
  }, [form.purchasePrice, computedPurchaseVat]);

  const computedPurchaseExpensesTotal = useMemo(
    () => Number((form.purchaseExpenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0).toFixed(2)),
    [form.purchaseExpenses]
  );

  const computedPendingPurchaseBalance = useMemo(() => {
    const paid =
      form.purchasePaymentStatus === 'paid'
        ? computedPurchaseDocTotal
        : Math.max(0, Number(form.purchasePaidAmount) || 0);
    return Math.max(0, Number((computedPurchaseDocTotal - paid).toFixed(2)));
  }, [form.purchasePaymentStatus, form.purchasePaidAmount, computedPurchaseDocTotal]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      ownerType: 'group_company',
      ownerCompanyId: activeCompany.id,
      ownerCompanyName: activeCompany.companyName || activeCompany.tradeName || '',
      ownerCompanyNif: activeCompany.taxId || '',
      custodyStatus: 'own',
      purchaseCurrency: cur,
    });
    setWebsiteDraft({
      vehicleId: '',
      published: false,
      categories: ['particular'],
      customTitle: '',
      customDescription: '',
      publicPrice: undefined,
      publicPriceUnit: 'dia',
      dailyPrice: undefined,
      weeklyPrice: undefined,
      monthlyPrice: undefined,
      salePrice: undefined,
      showMileage: false,
      displayOrder: (websiteConfig.listings?.length || 0) + 1,
      featured: false,
      publishedPhotoUrls: [],
      showAvailability: true,
    });
    setWebsiteDraftDirty(false);
    setPlateChangeReason('');
    setAutoCreatePayable(false);
    setFormError(null);
    setFormTab('tech');
    setLookupFeedback(null);
    setMediaFeedback(null);
    setModalOpen(true);
  };

  const openEdit = (v: Vehicle) => {
    setEditing(v);
    const existingListing = (websiteConfig.listings || []).find((l) => l.vehicleId === v.id);
    setWebsiteDraft(
      existingListing
        ? {
            ...existingListing,
            categories: existingListing.categories?.length ? existingListing.categories : ['particular'],
            publishedPhotoUrls: existingListing.publishedPhotoUrls || [],
            displayOrder: existingListing.displayOrder ?? 10,
            showMileage: Boolean(existingListing.showMileage),
            showAvailability: existingListing.showAvailability !== false,
          }
        : {
            vehicleId: v.id,
            published: false,
            categories: v.status === 'for_sale' ? ['sale'] : ['particular'],
            customTitle: `${v.brand} ${v.model}${v.version ? ` ${v.version}` : ''}`.trim(),
            customDescription: '',
            publicPrice: undefined,
            publicPriceUnit: v.status === 'for_sale' ? 'venda' : 'dia',
            dailyPrice: v.dailyRate || undefined,
            weeklyPrice: v.weeklyRate || undefined,
            monthlyPrice: v.monthlyRate || undefined,
            salePrice: v.salePrice || undefined,
            showMileage: false,
            displayOrder: (websiteConfig.listings?.length || 0) + 1,
            featured: false,
            publishedPhotoUrls: [],
            showAvailability: true,
          }
    );
    setWebsiteDraftDirty(false);
    const {
      id: _omitId,
      ownerId: _omitOwnerId,
      createdAt: _omitCreatedAt,
      updatedAt: _omitUpdatedAt,
      deletedAt: _omitDeletedAt,
      deletedBy: _omitDeletedBy,
      deletedByName: _omitDeletedByName,
      ...cleanVehicle
    } = v;
    setForm({
      ...emptyForm,
      ...cleanVehicle,
      ownerType: v.ownerType || 'group_company',
      ownerCompanyId: v.ownerCompanyId || (v.ownerType === 'external_partner' || v.ownerType === 'private_owner' ? '' : v.companyId || activeCompany.id),
      ownerCompanyName:
        v.ownerCompanyName ||
        visibleCompanies.find((c) => c.id === (v.ownerCompanyId || v.companyId))?.companyName ||
        activeCompany.companyName ||
        activeCompany.tradeName ||
        '',
      ownerCompanyNif:
        v.ownerCompanyNif ||
        visibleCompanies.find((c) => c.id === (v.ownerCompanyId || v.companyId))?.taxId ||
        activeCompany.taxId ||
        '',
      custodyStatus: v.custodyStatus || 'own',
      internalCode: v.internalCode || '',
      plateCountry: v.plateCountry || 'PT',
      firstRegistrationDate: v.firstRegistrationDate || '',
      portugalRegistrationDate: v.portugalRegistrationDate || '',
      plateHistory: v.plateHistory || [],
      version: v.version || '',
      color: v.color || '',
      bodyType: v.bodyType || 'hatchback',
      vin: v.vin || '',
      category: v.category || 'Turismo / Ligeiro',
      hybridCombustionFuel: v.hybridCombustionFuel,
      engineDisplacement: v.engineDisplacement || '',
      powerHp: v.powerHp || 0,
      transmission: v.transmission || 'manual',
      doors: v.doors || 5,
      seats: v.seats || 5,
      authorizedUses: v.authorizedUses?.length ? v.authorizedUses : ['private_rental'],
      initialKm: v.initialKm ?? v.currentKm,
      weeklyRate: v.weeklyRate || 0,
      monthlyRate: v.monthlyRate || 0,
      acquisitionDate: v.acquisitionDate || '',
      purchasePrice: v.purchasePrice || 0,
      purchaseCurrency: v.purchaseCurrency || cur,
      purchaseVatRate: v.purchaseVatRate || 0,
      purchaseVatAmount: v.purchaseVatAmount || 0,
      purchaseTotalAmount: v.purchaseTotalAmount || v.purchasePrice || 0,
      purchaseInvoiceRef: v.purchaseInvoiceRef || '',
      purchasePaymentMethod: v.purchasePaymentMethod || 'bank_transfer',
      purchasePaymentStatus: v.purchasePaymentStatus || 'paid',
      purchasePaidAmount: v.purchasePaidAmount ?? (v.purchasePaymentStatus === 'paid' ? v.purchaseTotalAmount || v.purchasePrice || 0 : 0),
      purchaseInstallmentsCount: v.purchaseInstallmentsCount || 1,
      linkedPayableTransactionId: v.linkedPayableTransactionId || '',
      purchaseExpenses: v.purchaseExpenses || [],
      accountingClassification: v.accountingClassification || 'fixed_asset_tangible',
      supplier: v.supplier || '',
      supplierPartyId: v.supplierPartyId || '',
      marketValue: v.marketValue || 0,
      salePrice: v.salePrice || 0,
      financingEntity: v.financingEntity || '',
      financingContractRef: v.financingContractRef || '',
      financingBalance: v.financingBalance || 0,
      monthlyInstallment: v.monthlyInstallment || 0,
      depreciationAnnualPct: v.depreciationAnnualPct ?? 15,
      insuranceProvider: v.insuranceProvider || '',
      insurancePolicyNumber: v.insurancePolicyNumber || '',
      insuranceExpiry: v.insuranceExpiry || '',
      iucAmount: v.iucAmount || 0,
      iucExpiry: v.iucExpiry || '',
      inspectionExpiry: v.inspectionExpiry || '',
      duaReference: v.duaReference || '',
      duaExpiry: v.duaExpiry || '',
      tvdeLicenseNumber: v.tvdeLicenseNumber || '',
      tvdeLicenseExpiry: v.tvdeLicenseExpiry || '',
      tiresSpec: v.tiresSpec || '',
      tiresCondition: v.tiresCondition || 'Bom',
      lastTireChangeDate: v.lastTireChangeDate || '',
      nextServiceKm: v.nextServiceKm || 0,
      nextServiceDate: v.nextServiceDate || '',
      gpsLocation: v.gpsLocation || { address: '', provider: '' },
      media: v.media || [],
      keysAvailable: v.keysAvailable ?? 2,
      keysNotes: v.keysNotes || '',
      equipment: v.equipment || [],
      externalRefs: v.externalRefs || {},
      notes: v.notes || '',
    });
    setPlateChangeReason('');
    setAutoCreatePayable(false);
    setFormError(null);
    setFormTab('tech');
    setLookupFeedback(null);
    setMediaFeedback(null);
    setModalOpen(true);
  };

  const toggleAuthorizedUse = (use: VehicleAuthorizedUse) => {
    setForm((prev) => {
      const current = prev.authorizedUses || [];
      const exists = current.includes(use);
      return {
        ...prev,
        authorizedUses: exists ? current.filter((u) => u !== use) : [...current, use],
      };
    });
  };

  const handleAddPurchaseExpense = () => {
    if (!expDesc.trim() || expAmount <= 0) return;
    const item: VehiclePurchaseExpenseItem = {
      id: `pexp_${Date.now().toString(36)}`,
      type: expKind,
      description: expDesc.trim(),
      documentRef: expDocRef.trim() || undefined,
      date: expDate || new Date().toISOString().slice(0, 10),
      amount: Number(expAmount),
    };
    setForm((prev) => ({
      ...prev,
      purchaseExpenses: [...(prev.purchaseExpenses || []), item],
    }));
    setExpDesc('');
    setExpDocRef('');
    setExpAmount(0);
  };

  const handleVehicleLookup = async (
    provider: 'vin_nhtsa' | 'pt_plate' | 'cartrack' | 'drive360' | 'tecdoc',
    queryVal: string
  ) => {
    if (!queryVal.trim()) {
      setLookupFeedback({ ok: false, msg: 'Introduza primeiro a matrícula ou o VIN para consultar.' });
      return;
    }
    setLookupLoading(provider);
    setLookupFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/vehicles/lookup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          query: queryVal,
          companyId: activeCompany.id,
          fallbackCompanyIds: visibleCompanies.map((c) => c.id),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        source?: string;
        error?: string;
        data?: Record<string, unknown>;
      };
      if (!resp.ok || !json.ok || !json.data) {
        setLookupFeedback({
          ok: false,
          msg: json.error || `Serviço ${provider} indisponível (HTTP ${resp.status}).`,
        });
        return;
      }

      const d = json.data;
      const nowIso = new Date().toISOString();
      const lookupSource = provider === 'pt_plate' ? 'apivehiculo' : 'manual';
      setForm((prev) => {
        const nextProv = { ...(prev.fieldProvenance || {}) };
        const stamp = (key: string, val: unknown) => {
          if (val !== undefined && val !== '') {
            nextProv[key] = { source: lookupSource, updatedAt: nowIso, documentRef: json.source || provider };
          }
        };
        stamp('plate', d.plate);
        stamp('vin', d.vin);
        stamp('brand', d.brand);
        stamp('model', d.model);
        stamp('version', d.version);
        stamp('year', d.year);
        stamp('color', d.color);
        stamp('fuelType', d.fuelType);
        stamp('engineDisplacement', d.engineDisplacement);
        stamp('powerHp', d.powerHp);
        stamp('transmission', d.transmission);
        return {
          ...prev,
          plate: prev.plate || (d.plate as string) || prev.plate,
          vin: (d.vin as string) || prev.vin,
          brand: (d.brand as string) || prev.brand,
          model: (d.model as string) || prev.model,
          version: (d.version as string) || prev.version,
          year: typeof d.year === 'number' ? d.year : prev.year,
          color: (d.color as string) || prev.color,
          fuelType: (d.fuelType as VehicleFuelType) || prev.fuelType,
          engineDisplacement: (d.engineDisplacement as string) || prev.engineDisplacement,
          powerHp: typeof d.powerHp === 'number' ? d.powerHp : prev.powerHp,
          transmission: (d.transmission as VehicleTransmission) || prev.transmission,
          seats: typeof d.seats === 'number' ? d.seats : prev.seats,
          category: (d.category as string) || prev.category,
          currentKm:
            !editing && (!prev.currentKm || prev.currentKm === 0) && typeof d.odometerKm === 'number' && d.odometerKm > 0
              ? d.odometerKm
              : prev.currentKm,
          gpsLocation: d.gpsAddress
            ? {
                ...(prev.gpsLocation || {}),
                address: String(d.gpsAddress),
                provider: provider === 'cartrack' ? 'Cartrack' : prev.gpsLocation?.provider || '',
                updatedAt: nowIso.slice(0, 16),
              }
            : prev.gpsLocation,
          fieldProvenance: nextProv,
          externalRefs: {
            ...(prev.externalRefs || {}),
            cartrackId: (d.cartrackId as string) || prev.externalRefs?.cartrackId,
            lastLookupSource: json.source || provider,
            lastLookupAt: nowIso.slice(0, 16),
          },
        };
      });
      setLookupFeedback({
        ok: true,
        msg: `Dados técnicos preenchidos com sucesso via ${json.source || provider}.`,
      });
    } catch (err) {
      setLookupFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Erro na consulta externa.',
      });
    } finally {
      setLookupLoading(null);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if ((form.media || []).length >= 12) {
      setMediaFeedback('Limite máximo de 12 itens de multimédia por viatura.');
      return;
    }
    try {
      const { dataUrl } = await compressImageToDataUrl(file, 720, 0.72);
      const item: VehicleMediaItem = {
        id: `med_${Date.now().toString(36)}`,
        kind: 'photo',
        title: file.name.slice(0, 60),
        url: dataUrl,
        uploadedAt: new Date().toISOString().slice(0, 16),
      };
      setForm((prev) => ({ ...prev, media: [...(prev.media || []), item] }));
      setMediaFeedback(null);
    } catch (err) {
      setMediaFeedback(err instanceof Error ? err.message : 'Falha ao processar imagem.');
    }
  };

  const handleAddVideoLink = () => {
    if (!videoUrlInput.trim()) return;
    if (!isSafeHttpUrl(videoUrlInput.trim())) {
      setMediaFeedback('URL de vídeo inválido. Utilize um link seguro https://');
      return;
    }
    if ((form.media || []).length >= 12) {
      setMediaFeedback('Limite máximo de 12 itens de multimédia por viatura.');
      return;
    }
    const item: VehicleMediaItem = {
      id: `vid_${Date.now().toString(36)}`,
      kind: 'video',
      title: (videoTitleInput.trim() || 'Vídeo da viatura').slice(0, 60),
      url: videoUrlInput.trim(),
      uploadedAt: new Date().toISOString().slice(0, 16),
    };
    setForm((prev) => ({ ...prev, media: [...(prev.media || []), item] }));
    setVideoUrlInput('');
    setVideoTitleInput('');
    setMediaFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.plate.trim() || !form.brand.trim() || !form.model.trim()) {
      setFormError('Matrícula, marca e modelo são obrigatórios.');
      return;
    }
    if (!uniquenessCheck.valid) {
      setFormError(uniquenessCheck.error || 'Matrícula ou VIN já registado.');
      setFormTab('tech');
      return;
    }
    if (
      (form.fuelType === 'hybrid' || form.fuelType === 'plugin_hybrid') &&
      !form.hybridCombustionFuel
    ) {
      setFormError('Para viaturas híbridas ou híbridas plug-in, indique o combustível do motor de combustão.');
      setFormTab('tech');
      return;
    }

    setSaving(true);
    try {
      const payload: Omit<Vehicle, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        ...form,
        plate: form.plate.trim().toUpperCase(),
        plateCountry: (form.plateCountry || 'PT').trim().toUpperCase(),
        vin: form.vin?.trim().toUpperCase() || '',
        year: Number(form.year) || new Date().getFullYear(),
        powerHp: Number(form.powerHp) || 0,
        doors: Number(form.doors) || 5,
        seats: Number(form.seats) || 5,
        hybridCombustionFuel:
          form.fuelType === 'hybrid' || form.fuelType === 'plugin_hybrid'
            ? form.hybridCombustionFuel || 'petrol'
            : undefined,
        currentKm: Math.max(0, Number(form.currentKm) || 0),
        initialKm: Math.max(0, Number(form.initialKm) || 0),
        dailyRate: Math.max(0, Number(form.dailyRate) || 0),
        weeklyRate: Math.max(0, Number(form.weeklyRate) || 0),
        monthlyRate: Math.max(0, Number(form.monthlyRate) || 0),
        nextServiceKm: Math.max(0, Number(form.nextServiceKm) || 0),
        keysAvailable: Math.max(0, Number(form.keysAvailable) || 0),
      };

      // Only send financial fields if user has financial permission (server/context also protects existing values)
      if (canViewFinancials) {
        const base = Math.max(0, Number(form.purchasePrice) || 0);
        const vatRate = Math.max(0, Number(form.purchaseVatRate) || 0);
        const vatAmt = Number(((base * vatRate) / 100).toFixed(2));
        const docTotal = Number((base + vatAmt).toFixed(2));
        payload.purchasePrice = base;
        payload.purchaseCurrency = form.purchaseCurrency || cur;
        payload.purchaseVatRate = vatRate;
        payload.purchaseVatAmount = vatAmt;
        payload.purchaseTotalAmount = docTotal;
        payload.purchasePaidAmount =
          form.purchasePaymentStatus === 'paid'
            ? docTotal
            : Math.max(0, Number(form.purchasePaidAmount) || 0);
        payload.purchaseInstallmentsCount = Math.max(1, Number(form.purchaseInstallmentsCount) || 1);
        payload.marketValue = Math.max(0, Number(form.marketValue) || 0);
        payload.salePrice = Math.max(0, Number(form.salePrice) || 0);
        payload.financingBalance = Math.max(0, Number(form.financingBalance) || 0);
        payload.monthlyInstallment = Math.max(0, Number(form.monthlyInstallment) || 0);
        payload.depreciationAnnualPct = Math.max(0, Math.min(100, Number(form.depreciationAnnualPct) || 0));
        payload.iucAmount = Math.max(0, Number(form.iucAmount) || 0);
      }

      const savedVehicleId = await saveVehicle(payload, editing?.id, {
        autoCreatePayable: canViewFinancials && autoCreatePayable && !form.linkedPayableTransactionId,
        plateChangeReason: plateChangeReason.trim() || undefined,
      });

      // Sync Website listing when modified or already present and user has website edit permission
      if (canManageWebsite && savedVehicleId && (websiteDraftDirty || websiteDraft.published)) {
        const currentListings = websiteConfig.listings || [];
        const sanitizedListing: WebsiteVehicleListing = {
          vehicleId: savedVehicleId,
          published: Boolean(websiteDraft.published),
          categories: websiteDraft.categories.length ? websiteDraft.categories : ['particular'],
          customTitle:
            websiteDraft.customTitle?.trim() || `${payload.brand} ${payload.model}`.trim(),
          customDescription: websiteDraft.customDescription?.trim() || undefined,
          publicPrice:
            typeof websiteDraft.publicPrice === 'number' && websiteDraft.publicPrice > 0
              ? websiteDraft.publicPrice
              : undefined,
          publicPriceUnit: websiteDraft.publicPriceUnit || 'dia',
          dailyPrice:
            typeof websiteDraft.dailyPrice === 'number' && websiteDraft.dailyPrice > 0
              ? websiteDraft.dailyPrice
              : undefined,
          weeklyPrice:
            typeof websiteDraft.weeklyPrice === 'number' && websiteDraft.weeklyPrice > 0
              ? websiteDraft.weeklyPrice
              : undefined,
          monthlyPrice:
            typeof websiteDraft.monthlyPrice === 'number' && websiteDraft.monthlyPrice > 0
              ? websiteDraft.monthlyPrice
              : undefined,
          salePrice:
            typeof websiteDraft.salePrice === 'number' && websiteDraft.salePrice > 0
              ? websiteDraft.salePrice
              : undefined,
          showMileage: Boolean(websiteDraft.showMileage),
          displayOrder: Number(websiteDraft.displayOrder) || 10,
          featured: Boolean(websiteDraft.featured),
          publishedPhotoUrls: (websiteDraft.publishedPhotoUrls || []).filter((u) =>
            (payload.media || []).some((m) => m.kind === 'photo' && m.url === u)
          ),
          showAvailability: websiteDraft.showAvailability !== false,
        };
        const exists = currentListings.some((l) => l.vehicleId === savedVehicleId);
        const nextListings = exists
          ? currentListings.map((l) => (l.vehicleId === savedVehicleId ? sanitizedListing : l))
          : [...currentListings, sanitizedListing];
        await saveWebsiteConfig({ listings: nextListings });
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(formatSaveError(err, 'Erro ao guardar ficha da viatura.'));
    } finally {
      setSaving(false);
    }
  };

  // Mileage reading submission from 360 dossier
  const handleAddMileageReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossierVehicle) return;
    const kmVal = Number(kmInput);
    if (!Number.isFinite(kmVal) || kmVal < 0) {
      setKmFeedback({ kind: 'err', text: 'Introduza uma quilometragem válida.' });
      return;
    }
    setKmBusy(true);
    setKmFeedback(null);
    try {
      const res = await recordVehicleMileage(dossierVehicle.id, {
        km: kmVal,
        source: kmSource,
        dateTime: kmDateTime ? new Date(kmDateTime).toISOString() : undefined,
        notes: kmNotes.trim() || undefined,
        justification: kmJustification.trim() || undefined,
        previousOdometerFinalKm: kmPrevFinal ? Number(kmPrevFinal) : undefined,
        newOdometerStartKm: kmSource === 'odometer_replacement' ? kmVal : undefined,
      });
      setKmInput('');
      setKmNotes('');
      setKmJustification('');
      setKmPrevFinal('');
      if (res.discrepancyDetected) {
        setKmFeedback({
          kind: 'warn',
          text:
            res.warningMessage ||
            'Divergência sinalizada para revisão. A quilometragem atual foi preservada.',
        });
      } else {
        setKmFeedback({
          kind: 'ok',
          text: `Leitura de ${formatNumber(kmVal, language)} km registada com sucesso.`,
        });
      }
    } catch (err) {
      setKmFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao registar quilometragem.',
      });
    } finally {
      setKmBusy(false);
    }
  };

  const handleResolveDiscrepancy = async (readingId: string) => {
    if (!dossierVehicle || !resolveJustification.trim()) return;
    setKmBusy(true);
    setKmFeedback(null);
    try {
      await resolveVehicleMileageDiscrepancy(
        dossierVehicle.id,
        readingId,
        resolveJustification.trim(),
        resolveApplyKm
      );
      setResolvingReadingId(null);
      setResolveJustification('');
      setResolveApplyKm(false);
      setKmFeedback({ kind: 'ok', text: 'Divergência de quilometragem resolvida e auditada.' });
    } catch (err) {
      setKmFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao resolver divergência.',
      });
    } finally {
      setKmBusy(false);
    }
  };

  const handleCartrackSyncDossier = async () => {
    if (!dossierVehicle) return;
    setKmBusy(true);
    setKmFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/vehicles/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          provider: 'cartrack',
          query: dossierVehicle.externalRefs?.cartrackId || dossierVehicle.plate,
          companyId: dossierVehicle.companyId || activeCompany.id,
          fallbackCompanyIds: visibleCompanies.map((c) => c.id),
        }),
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string; data?: { odometerKm?: number } };
      if (!resp.ok || !json.ok || typeof json.data?.odometerKm !== 'number') {
        setKmFeedback({
          kind: 'warn',
          text: json.error || 'Integração Cartrack sem leitura ativa no servidor. Registe manualmente ou configure as credenciais Cartrack.',
        });
        return;
      }
      const res = await recordVehicleMileage(dossierVehicle.id, {
        km: json.data.odometerKm,
        source: 'cartrack',
        notes: 'Sincronização automática Cartrack',
      });
      setKmFeedback({
        kind: res.discrepancyDetected ? 'warn' : 'ok',
        text:
          res.warningMessage ||
          `Leitura Cartrack sincronizada: ${formatNumber(json.data.odometerKm, language)} km.`,
      });
    } catch (err) {
      setKmFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha na sincronização Cartrack.',
      });
    } finally {
      setKmBusy(false);
    }
  };

  const handleUploadPrivateAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !dossierVehicle) return;
    setAttBusy(true);
    setAttFeedback(null);
    try {
      let dataUrl: string;
      let mimeType = file.type || 'application/octet-stream';
      if (file.type.startsWith('image/')) {
        const compressed = await compressImageToDataUrl(file, 1024, 0.78);
        dataUrl = compressed.dataUrl;
        mimeType = 'image/jpeg';
      } else {
        if (file.size > 480 * 1024) {
          throw new Error('Ficheiro demasiado grande para anexo direto (máx. 480 KB para PDF).');
        }
        dataUrl = await readFileAsDataUrl(file);
      }
      const isFinancial = attCategory === 'purchase_invoice' || attCategory === 'purchase_expense';
      await saveVehicleAttachment({
        vehicleId: dossierVehicle.id,
        category: attCategory,
        title: attTitle.trim() || ATTACHMENT_CATEGORY_LABELS[attCategory],
        fileName: file.name,
        mimeType,
        dataUrl,
        isFinancialSensitive: isFinancial,
      });
      setAttTitle('');
      setAttFeedback({ kind: 'ok', text: `Documento "${file.name}" guardado em cofre privado.` });
    } catch (err) {
      setAttFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar documento privado.',
      });
    } finally {
      setAttBusy(false);
    }
  };

  const handleOpenAttachment = async (att: VehiclePrivateAttachment) => {
    if (!dossierVehicle) return;
    setAttFeedback(null);
    try {
      const verified = await openVehicleAttachmentSecure(dossierVehicle.id, att.id);
      setViewingAttachment(verified);
    } catch (err) {
      setAttFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Acesso negado ao anexo privado.',
      });
    }
  };

  // Compute 360-degree dossier data for selected vehicle
  const dossierData = useMemo(() => {
    if (!dossierVehicle) return null;
    const vid = dossierVehicle.id;
    const vContracts = contracts
      .filter((c) => c.vehicleId === vid)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
    const vTx = transactions
      .filter((tx) => tx.vehicleId === vid && tx.status !== 'cancelled')
      .sort((a, b) => b.date.localeCompare(a.date));
    const vTvde = tvdeEarnings.filter((e) => e.vehicleId === vid);
    const vMaint = maintenances
      .filter((m) => m.vehicleId === vid)
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
    const vDocs = documents.filter((d) => d.entityType === 'vehicle' && d.entityId === vid);
    const vEvents = clientEvents.filter((ev) => ev.vehicleId === vid);
    const vClaims = insuranceClaims.filter((c) => c.vehicleId === vid);
    const vFines = trafficFinesTolls.filter((f) => f.vehicleId === vid);
    const vAssignments = driverAssignments
      .filter((a) => a.vehicleId === vid)
      .sort((a, b) => b.startDateTime.localeCompare(a.startDateTime));
    const vMovements = vehicleMovements
      .filter((m) => m.vehicleId === vid)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
    const vInspections = inspections
      .filter((i) => i.vehicleId === vid)
      .sort((a, b) => b.dateTime.localeCompare(a.dateTime));
    const vAttachments = vehicleAttachments
      .filter((a) => a.vehicleId === vid && (canViewFinancials || !a.isFinancialSensitive))
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));

    const metrics = computeVehicleFinancialMetrics({
      vehicle: dossierVehicle,
      transactions: vTx,
      tvdeEarnings: vTvde,
      maintenances: vMaint,
      finesTolls: vFines,
      claims: vClaims,
    });
    const alerts = evaluateVehicleAlerts(dossierVehicle);
    const mileageSorted = [...(dossierVehicle.mileageHistory || [])].sort((a, b) =>
      b.dateTime.localeCompare(a.dateTime)
    );
    const annualDepreciation =
      ((dossierVehicle.purchasePrice || 0) * (dossierVehicle.depreciationAnnualPct || 0)) / 100;

    return {
      vContracts,
      vTx,
      vTvde,
      vMaint,
      vDocs,
      vEvents,
      vClaims,
      vFines,
      vAssignments,
      vMovements,
      vInspections,
      vAttachments,
      metrics,
      alerts,
      mileageSorted,
      annualDepreciation,
    };
  }, [
    dossierVehicle,
    contracts,
    transactions,
    tvdeEarnings,
    maintenances,
    documents,
    clientEvents,
    insuranceClaims,
    trafficFinesTolls,
    driverAssignments,
    vehicleMovements,
    inspections,
    vehicleAttachments,
    canViewFinancials,
  ]);

  const columns: ColumnDef<Vehicle>[] = [
    {
      key: 'plate',
      label: 'Matrícula / ID',
      render: (v) => {
        const vAlerts = evaluateVehicleAlerts(v);
        const hasCritical = vAlerts.some((a) => a.severity === 'critical');
        return (
          <div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDossierVehicleId(v.id);
                  setDossierTab('overview');
                  setKmFeedback(null);
                  setAttFeedback(null);
                }}
                className="font-mono font-semibold text-zinc-950 dark:text-[#D4AF37] hover:underline cursor-pointer"
              >
                {v.plate}
              </button>
              <span className="text-[10px] font-mono text-zinc-400">{v.plateCountry || 'PT'}</span>
              {hasCritical && (
                <span title={`${vAlerts.length} alerta(s) ativo(s)`}>
                  <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                </span>
              )}
            </div>
            {v.internalCode && (
              <p className="text-[10px] font-mono text-zinc-500">{v.internalCode}</p>
            )}
          </div>
        );
      },
      sortValue: (v) => v.plate,
      exportValue: (v) => `${v.plate} (${v.plateCountry || 'PT'})`,
    },
    {
      key: 'model',
      label: 'Viatura',
      render: (v) => (
        <div>
          <p className="font-medium text-zinc-950 dark:text-white">
            {v.brand} {v.model}{' '}
            {v.version ? <span className="text-zinc-500 font-normal">{v.version}</span> : ''}
          </p>
          <p className="text-[11px] text-zinc-500">
            {v.year} · {formatVehicleFuelDisplay(v.fuelType, v.hybridCombustionFuel)} ·{' '}
            {v.transmission ? TRANSMISSION_LABELS[v.transmission] : 'Manual'}
            {v.color ? ` · ${v.color}` : ''}
          </p>
        </div>
      ),
      sortValue: (v) => `${v.brand} ${v.model}`,
      exportValue: (v) =>
        `${v.brand} ${v.model} ${v.version || ''} (${v.year}) - ${formatVehicleFuelDisplay(v.fuelType, v.hybridCombustionFuel)}`.trim(),
    },
    {
      key: 'owner',
      label: 'Proprietário / Posse',
      render: (v) => {
        const ownerCompany = v.ownerCompanyId
          ? visibleCompanies.find((c) => c.id === v.ownerCompanyId)
          : undefined;
        const ownerDisplay =
          v.ownerCompanyName ||
          ownerCompany?.companyName ||
          ownerCompany?.tradeName ||
          visibleCompanies.find((c) => c.id === v.companyId)?.companyName ||
          activeCompany.companyName ||
          activeCompany.tradeName;
        const isBorrowed = v.custodyStatus === 'loaned' && v.loanedToCompanyId === activeCompany.id;
        const isLoanedOut = v.custodyStatus === 'loaned' && v.loanedToCompanyId !== activeCompany.id;
        return (
          <div className="max-w-[200px]">
            <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate" title={ownerDisplay}>
              {ownerDisplay}
            </p>
            {v.ownerCompanyNif && (
              <p className="text-[10px] font-mono text-zinc-500">NIF {v.ownerCompanyNif}</p>
            )}
            {isBorrowed && (
              <p className="text-[10px] font-semibold text-sky-700 dark:text-sky-400 truncate">
                Emprestada a esta empresa{v.loanExpectedReturnDate ? ` · até ${v.loanExpectedReturnDate}` : ''}
              </p>
            )}
            {isLoanedOut && (
              <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                Emprestada para {v.loanedToCompanyName || 'outra empresa'}
              </p>
            )}
            {!isBorrowed && !isLoanedOut && v.ownerType && v.ownerType !== 'group_company' && (
              <p className="text-[10px] text-zinc-500">
                {v.ownerType === 'external_partner' ? 'Parceiro Externo' : 'Particular / Motorista'}
              </p>
            )}
          </div>
        );
      },
      sortValue: (v) => v.ownerCompanyName || '',
      exportValue: (v) =>
        `${v.ownerCompanyName || activeCompany.companyName}${v.custodyStatus === 'loaned' ? ` (Emprestada: ${v.loanedToCompanyName || ''})` : ''}`,
    },
    {
      key: 'status',
      label: 'Estado & Utilização',
      render: (v) => {
        const meta = statusMeta(v.status);
        return (
          <div>
            <span className={`font-medium ${meta.colorClass}`}>{meta.label}</span>
            {(v.authorizedUses || []).length > 0 && (
              <p className="text-[10px] text-zinc-500 truncate max-w-[160px]">
                {(v.authorizedUses || []).map((u) => VEHICLE_AUTHORIZED_USE_LABELS[u]).join(' · ')}
              </p>
            )}
          </div>
        );
      },
      sortValue: (v) => v.status,
      exportValue: (v) => statusMeta(v.status).label,
    },
    {
      key: 'currentKm',
      label: 'Quilometragem',
      align: 'right',
      render: (v) => {
        const hasDisc = (v.mileageHistory || []).some(
          (r) => r.discrepancyFlag && r.reviewStatus === 'pending_review'
        );
        return (
          <div className="font-mono">
            <p className="text-zinc-950 dark:text-white">{formatNumber(v.currentKm, language)} km</p>
            {hasDisc && (
              <p className="text-[10px] text-red-500 font-sans">Divergência pendente</p>
            )}
          </div>
        );
      },
      sortValue: (v) => v.currentKm,
      exportValue: (v) => v.currentKm,
    },
    {
      key: 'dailyRate',
      label: 'Tarifa Dia / Sem.',
      align: 'right',
      render: (v) => (
        <div className="font-mono">
          <p>{formatCurrency(v.dailyRate, language, cur)}</p>
          {v.weeklyRate ? (
            <p className="text-[11px] text-zinc-500">{formatCurrency(v.weeklyRate, language, cur)}/sem</p>
          ) : null}
        </div>
      ),
      sortValue: (v) => v.dailyRate,
      exportValue: (v) => v.dailyRate,
    },
    {
      key: 'compliance',
      label: 'Seguro / IPO / IUC',
      render: (v) => (
        <div className="text-[11px] text-zinc-500 space-y-0.5 font-mono">
          <p>Seg: {v.insuranceExpiry || '—'}</p>
          <p>
            IPO: {v.inspectionExpiry || '—'} · IUC: {v.iucExpiry || '—'}
          </p>
        </div>
      ),
      exportValue: (v) =>
        `Seg:${v.insuranceExpiry || '-'} IPO:${v.inspectionExpiry || '-'} IUC:${v.iucExpiry || '-'}`,
    },
    {
      key: 'vin',
      label: 'VIN / Chassis',
      defaultVisible: false,
      render: (v) => <span className="font-mono text-xs">{v.vin || '—'}</span>,
      exportValue: (v) => v.vin || '',
    },
    {
      key: 'gps',
      label: 'GPS / Chaves',
      defaultVisible: false,
      render: (v) => (
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          {v.gpsLocation?.address || '—'} · {v.keysAvailable ?? 2} chaves
        </span>
      ),
      exportValue: (v) => v.gpsLocation?.address || '',
    },
  ];

  const inputCls =
    'w-full px-3 py-2 text-sm rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]';
  const labelCls = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1';

  const plateChanged =
    Boolean(editing) &&
    editing!.plate.trim().toUpperCase() !== form.plate.trim().toUpperCase();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-950 dark:text-white">
            {t.navVehicles}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ficha completa da viatura ligada a Compras, Pessoas e Empresas, Alugueres, Checklists, Oficina, Cartrack e Financeiro.
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                openCreate();
                setDocImportModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-[#C6A15B]/70 bg-[#C6A15B]/10 text-[#9A7732] dark:text-[#D4AF37] text-xs font-semibold hover:bg-[#C6A15B]/20 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Importar CheckViatura / DUA
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova Viatura
            </button>
          </div>
        )}
      </div>

      {/* Live 12-Status Interactive Filter Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
        {VEHICLE_STATUS_OPTIONS.map((st) => {
          const count = statusCounts[st.value] || 0;
          const active = statusFilter === st.value;
          return (
            <button
              key={st.value}
              type="button"
              onClick={() => setStatusFilter(active ? 'all' : st.value)}
              className={`text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                active
                  ? 'bg-zinc-950 dark:bg-[#C6A15B]/15 border-[#C6A15B] text-white dark:text-white'
                  : 'bg-white dark:bg-[#111113] border-zinc-200 dark:border-zinc-800/90 hover:border-[#C6A15B]/60'
              }`}
            >
              <p className={`text-[11px] font-medium truncate ${active ? 'text-[#D4AF37]' : st.colorClass}`}>
                {st.label}
              </p>
              <p
                className={`text-lg font-mono font-bold mt-0.5 ${
                  active ? 'text-white' : 'text-zinc-950 dark:text-white'
                }`}
              >
                {count}
              </p>
            </button>
          );
        })}
      </div>

      {/* Main Fleet Table */}
      <DataTable
        tableId="vehicles_v3"
        title={t.navVehicles}
        data={filteredVehicles}
        columns={columns}
        highlightId={highlightId}
        searchKeys={(v) =>
          [
            v.internalCode,
            v.plate,
            v.plateCountry,
            v.brand,
            v.model,
            v.version,
            v.vin,
            v.color,
            v.ownerCompanyName,
            v.ownerCompanyNif,
            v.loanedToCompanyName,
            ...(v.plateHistory || []).map((p) => p.plate),
          ]
            .filter(Boolean)
            .join(' ')
        }
        rowActions={(v) => (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setDossierVehicleId(v.id);
                setDossierTab('overview');
                setKmFeedback(null);
                setAttFeedback(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-[#C6A15B]/40 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 cursor-pointer"
              title="Ficha Completa 360º da Viatura"
            >
              <Eye className="w-3.5 h-3.5" />
              360º
            </button>
            {canEdit && visibleCompanies.length > 1 && (
              <button
                type="button"
                onClick={() => openCompanyTransferModal(v)}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                  v.custodyStatus === 'loaned'
                    ? 'border-amber-400/70 text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100'
                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] hover:text-[#9A7732] dark:hover:text-[#D4AF37]'
                }`}
                title={
                  v.custodyStatus === 'loaned'
                    ? 'Gerir empréstimo / Devolver à proprietária'
                    : 'Emprestar ou Transferir para outra empresa'
                }
              >
                {v.custodyStatus === 'loaned' ? (
                  <RotateCcw className="w-3 h-3" />
                ) : (
                  <ArrowRightLeft className="w-3 h-3" />
                )}
                <span className="hidden xl:inline">
                  {v.custodyStatus === 'loaned' ? 'Devolver' : 'Emprestar'}
                </span>
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => openEdit(v)}
                className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                title={t.edit}
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => deleteVehicle(v.id)}
                className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 cursor-pointer"
                title={t.delete}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        filterBar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
            >
              <option value="all">Estado: Todos (12)</option>
              {VEHICLE_STATUS_OPTIONS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={fuelFilter}
              onChange={(e) => setFuelFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
            >
              <option value="all">Combustível: Todos</option>
              {(Object.entries(VEHICLE_FUEL_LABELS) as [VehicleFuelType, string][]).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
            <select
              value={useFilter}
              onChange={(e) => setUseFilter(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
            >
              <option value="all">Utilização: Todas</option>
              {(Object.entries(VEHICLE_AUTHORIZED_USE_LABELS) as [VehicleAuthorizedUse, string][]).map(
                ([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                )
              )}
            </select>
            <select
              value={custodyFilter}
              onChange={(e) => setCustodyFilter(e.target.value as typeof custodyFilter)}
              className="px-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
            >
              <option value="all">Posse: Todas</option>
              <option value="own">Frota Própria (na empresa)</option>
              <option value="loaned_out">Emprestadas para outra empresa</option>
              <option value="borrowed">Recebidas por empréstimo</option>
            </select>
          </div>
        }
      />

      {/* ==================== CREATE / EDIT VEHICLE MODAL ==================== */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? `Editar Viatura — ${editing.plate}${editing.internalCode ? ` (${editing.internalCode})` : ''}`
            : 'Registar Nova Viatura'
        }
        subtitle="Identificação, importação, quilometragem, compra, despesas, documentação, manutenção e integrações."
        size="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Form Section Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-3">
            {[
              { id: 'tech', label: '1. Identificação & Características' },
              {
                id: 'finance',
                label: canViewFinancials
                  ? '2. Compra, Custos & Tarifas'
                  : '2. Tarifas (Compra Restrita)',
              },
              { id: 'legal', label: '3. Documentos, Revisão, Pneus & GPS' },
              { id: 'media', label: '4. Fotos, Vídeos & Acessórios' },
              { id: 'integrations', label: '5. Cartrack, VIN & Integrações' },
              {
                id: 'website',
                label: websiteDraft.published ? '6. Website (No Site)' : '6. Website & Anúncio',
              },
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setFormTab(tb.id as typeof formTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  formTab === tb.id
                    ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                    : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white'
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          {formError && (
            <div className="px-3 py-2.5 rounded-lg text-xs border bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {lookupFeedback && (
            <div
              className={`px-3 py-2 rounded-lg text-xs border ${
                lookupFeedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
              }`}
            >
              {lookupFeedback.msg}
            </div>
          )}

          {/* TAB 1: IDENTIFICAÇÃO E CARACTERÍSTICAS */}
          {formTab === 'tech' && (
            <div className="space-y-4">
              {/* Quick Lookup & Document Import Bar (APIVehículo · CheckViatura · DUA) */}
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  <strong className="text-zinc-950 dark:text-white">Preenchimento Assistido da Ficha:</strong>{' '}
                  Consulte a matrícula, abra o CheckViatura ou importe um relatório / DUA com validação de matrícula.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={lookupLoading !== null || !form.plate.trim()}
                    onClick={() => handleVehicleLookup('pt_plate', form.plate)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  >
                    {lookupLoading === 'pt_plate' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    <span>Consultar matrícula</span>
                  </button>
                  <a
                    href={CHECKVIATURA_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-semibold hover:border-[#C6A15B]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#C6A15B]" />
                    <span>Abrir CheckViatura</span>
                  </a>
                  <button
                    type="button"
                    disabled={!form.plate.trim()}
                    onClick={() => {
                      if (!form.plate.trim()) return;
                      navigator.clipboard?.writeText(form.plate.trim().toUpperCase()).catch(() => {});
                      setPlateCopied(true);
                      setTimeout(() => setPlateCopied(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 text-xs font-medium hover:border-[#C6A15B] disabled:opacity-40 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>{plateCopied ? 'Matrícula copiada!' : 'Copiar matrícula'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocImportModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] bg-[#C6A15B]/10 text-xs font-semibold hover:bg-[#C6A15B]/20 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Importar relatório ou DUA</span>
                  </button>
                </div>
              </div>

              {!uniquenessCheck.valid && (
                <div className="px-3 py-2 rounded-lg text-xs border bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300">
                  {uniquenessCheck.error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Matrícula Atual *</label>
                  <input
                    required
                    value={form.plate}
                    onChange={(e) => setForm({ ...form, plate: e.target.value.toUpperCase() })}
                    placeholder="AA-00-BB"
                    className={`${inputCls} font-mono uppercase`}
                  />
                </div>
                <div>
                  <label className={labelCls}>País da Matrícula *</label>
                  <select
                    value={form.plateCountry || 'PT'}
                    onChange={(e) => setForm({ ...form, plateCountry: e.target.value })}
                    className={inputCls}
                  >
                    <option value="PT">Portugal (PT)</option>
                    <option value="ES">Espanha (ES)</option>
                    <option value="FR">França (FR)</option>
                    <option value="DE">Alemanha (DE)</option>
                    <option value="BE">Bélgica (BE)</option>
                    <option value="NL">Países Baixos (NL)</option>
                    <option value="IT">Itália (IT)</option>
                    <option value="BR">Brasil (BR)</option>
                    <option value="OTHER">Outro</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>ID Interno Permanente</label>
                  <input
                    value={form.internalCode || ''}
                    readOnly
                    placeholder="Gerado automaticamente (VIA-XXXX)"
                    className={`${inputCls} font-mono opacity-75`}
                  />
                </div>

                {plateChanged && (
                  <div className="sm:col-span-3 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10">
                    <label className="block text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                      Alteração de Matrícula detetada ({editing?.plate} → {form.plate}) — Motivo para histórico:
                    </label>
                    <input
                      value={plateChangeReason}
                      onChange={(e) => setPlateChangeReason(e.target.value)}
                      placeholder="Ex.: Legalização em Portugal / atribuição de matrícula nacional"
                      className={inputCls}
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className={labelCls}>Número de Chassis (VIN — único na frota)</label>
                  <div className="flex gap-2">
                    <input
                      value={form.vin || ''}
                      onChange={(e) => setForm({ ...form, vin: e.target.value.toUpperCase() })}
                      placeholder="VF1RFA00123456789"
                      className={`${inputCls} font-mono uppercase`}
                    />
                    <button
                      type="button"
                      disabled={lookupLoading !== null}
                      onClick={() => handleVehicleLookup('vin_nhtsa', form.vin || '')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#C6A15B] text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      {lookupLoading === 'vin_nhtsa' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      Descodificar VIN
                    </button>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Estado Atual *</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as VehicleStatus })}
                    className={inputCls}
                  >
                    {VEHICLE_STATUS_OPTIONS.map((st) => (
                      <option key={st.value} value={st.value}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Datas de Matrícula (Viaturas Nacionais vs Importadas — suporta YYYY-MM-DD ou YYYY-MM) */}
                <div>
                  <label className={labelCls}>
                    Data da 1.ª Matrícula
                    {form.firstRegistrationPrecision === 'month' && (
                      <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        (mês/ano — dia pendente DUA)
                      </span>
                    )}
                  </label>
                  <input
                    type={form.firstRegistrationPrecision === 'month' || /^\d{4}-\d{2}$/.test(form.firstRegistrationDate || '') ? 'month' : 'date'}
                    value={form.firstRegistrationDate || ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      setForm({
                        ...form,
                        firstRegistrationDate: v,
                        firstRegistrationPrecision: /^\d{4}-\d{2}$/.test(v) ? 'month' : v ? 'day' : undefined,
                      });
                    }}
                    className={inputCls}
                  />
                  {form.fieldProvenance?.firstRegistrationDate && (
                    <p className="text-[10px] text-zinc-500 mt-0.5">
                      Origem: {form.fieldProvenance.firstRegistrationDate.source}
                    </p>
                  )}
                </div>
                <div>
                  <label className={labelCls}>
                    Data da Matrícula em Portugal (Importadas)
                    {form.portugalRegistrationPrecision === 'month' && (
                      <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        (mês/ano)
                      </span>
                    )}
                  </label>
                  <input
                    type={form.portugalRegistrationPrecision === 'month' || /^\d{4}-\d{2}$/.test(form.portugalRegistrationDate || '') ? 'month' : 'date'}
                    value={form.portugalRegistrationDate || ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      setForm({
                        ...form,
                        portugalRegistrationDate: v,
                        portugalRegistrationPrecision: /^\d{4}-\d{2}$/.test(v) ? 'month' : v ? 'day' : undefined,
                      });
                    }}
                    className={inputCls}
                  />
                </div>
                <div className="flex items-end">
                  {form.firstRegistrationDate &&
                  form.portugalRegistrationDate &&
                  form.firstRegistrationDate !== form.portugalRegistrationDate ? (
                    <div className="w-full px-3 py-2 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 text-[11px] text-[#9A7732] dark:text-[#D4AF37]">
                      Viatura importada: 1.ª mat. {form.firstRegistrationDate} · PT {form.portugalRegistrationDate}
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500 pb-2">
                      Ano de fabrico, 1.ª matrícula e matrícula em Portugal mantidos em separado.
                    </p>
                  )}
                </div>

                <CatalogSelectField
                  label="Marca"
                  required
                  value={form.brand}
                  onChange={(nextBrand) => setForm({ ...form, brand: nextBrand })}
                  options={vehicleCatalog.brands}
                  customOptions={vehicleCatalog.customBrands}
                  placeholder="Selecionar marca..."
                  addPlaceholder="Ex.: Toyota, Mercedes-Benz, BYD..."
                  onSaveOption={(val) => saveVehicleCatalogOption('brand', val)}
                  onRemoveOption={(val) => removeVehicleCatalogOption('brand', val)}
                  selectClassName={inputCls}
                  labelClassName="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                />
                {(() => {
                  const brandModels = getModelsForBrand(vehicleCatalog, form.brand);
                  const customBrandKey = Object.keys(vehicleCatalog.customModelsByBrand).find(
                    (k) => normalizeCatalogKey(k) === normalizeCatalogKey(form.brand || 'Outros')
                  );
                  const customModelsForBrand = customBrandKey
                    ? vehicleCatalog.customModelsByBrand[customBrandKey]
                    : [];
                  return (
                    <CatalogSelectField
                      label="Modelo"
                      required
                      value={form.model}
                      onChange={(nextModel) => setForm({ ...form, model: nextModel })}
                      options={brandModels.length > 0 ? brandModels : vehicleCatalog.allModels}
                      primaryGroupLabel={
                        brandModels.length > 0 && form.brand ? `Modelos ${form.brand}` : undefined
                      }
                      secondaryOptions={brandModels.length > 0 ? vehicleCatalog.allModels : undefined}
                      secondaryGroupLabel="Outros modelos guardados"
                      customOptions={customModelsForBrand}
                      placeholder={
                        form.brand ? `Selecionar modelo ${form.brand}...` : 'Selecionar modelo...'
                      }
                      addPlaceholder="Ex.: Yaris, Corolla, Megane, 208..."
                      onSaveOption={(val) => saveVehicleCatalogOption('model', val, form.brand)}
                      onRemoveOption={(val) => removeVehicleCatalogOption('model', val, form.brand)}
                      selectClassName={inputCls}
                      labelClassName="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    />
                  );
                })()}
                <CatalogSelectField
                  label="Versão / Acabamento"
                  value={form.version || ''}
                  onChange={(nextVersion) => setForm({ ...form, version: nextVersion })}
                  options={vehicleCatalog.versions}
                  customOptions={vehicleCatalog.customVersions}
                  placeholder="Selecionar versão / acabamento..."
                  addPlaceholder="Ex.: 1.5 Blue dCi Techno, Comfort, GT Line..."
                  onSaveOption={(val) => saveVehicleCatalogOption('version', val)}
                  onRemoveOption={(val) => removeVehicleCatalogOption('version', val)}
                  selectClassName={inputCls}
                  labelClassName="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                />

                <div>
                  <label className={labelCls}>Ano de Fabrico *</label>
                  <input
                    type="number"
                    required
                    min={1950}
                    max={2100}
                    value={form.year}
                    onChange={(e) => setForm({ ...form, year: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <CatalogSelectField
                  label="Cor"
                  value={form.color || ''}
                  onChange={(nextColor) => setForm({ ...form, color: nextColor })}
                  options={vehicleCatalog.colors}
                  customOptions={vehicleCatalog.customColors}
                  placeholder="Selecionar cor..."
                  addPlaceholder="Ex.: Preto Metalizado, Branco Pérola..."
                  showColorSwatch
                  onSaveOption={(val) => saveVehicleCatalogOption('color', val)}
                  onRemoveOption={(val) => removeVehicleCatalogOption('color', val)}
                  selectClassName={inputCls}
                  labelClassName="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                />
                <div>
                  <label className={labelCls}>Tipo de Carroçaria</label>
                  <select
                    value={form.bodyType || 'hatchback'}
                    onChange={(e) => setForm({ ...form, bodyType: e.target.value as VehicleBodyType })}
                    className={inputCls}
                  >
                    {(Object.entries(VEHICLE_BODY_TYPE_LABELS) as [VehicleBodyType, string][]).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className={labelCls}>Combustível / Motorização *</label>
                  <select
                    value={form.fuelType}
                    onChange={(e) => {
                      const nextFuel = e.target.value as VehicleFuelType;
                      setForm({
                        ...form,
                        fuelType: nextFuel,
                        hybridCombustionFuel:
                          nextFuel === 'hybrid' || nextFuel === 'plugin_hybrid'
                            ? form.hybridCombustionFuel || 'petrol'
                            : undefined,
                      });
                    }}
                    className={inputCls}
                  >
                    {(Object.entries(VEHICLE_FUEL_LABELS) as [VehicleFuelType, string][]).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      )
                    )}
                  </select>
                </div>

                {(form.fuelType === 'hybrid' || form.fuelType === 'plugin_hybrid') && (
                  <div>
                    <label className={labelCls}>Combustível do Motor de Combustão *</label>
                    <select
                      value={form.hybridCombustionFuel || 'petrol'}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          hybridCombustionFuel: e.target.value as VehicleCombustionFuel,
                        })
                      }
                      className={inputCls}
                    >
                      {(
                        Object.entries(VEHICLE_COMBUSTION_FUEL_LABELS) as [
                          VehicleCombustionFuel,
                          string,
                        ][]
                      ).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className={labelCls}>Cilindrada</label>
                  <input
                    value={form.engineDisplacement || ''}
                    onChange={(e) => setForm({ ...form, engineDisplacement: e.target.value })}
                    placeholder="1461 cc"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Potência (cv)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.powerHp || 0}
                    onChange={(e) => setForm({ ...form, powerHp: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Caixa de Velocidades</label>
                  <select
                    value={form.transmission || 'manual'}
                    onChange={(e) =>
                      setForm({ ...form, transmission: e.target.value as VehicleTransmission })
                    }
                    className={inputCls}
                  >
                    {(Object.entries(TRANSMISSION_LABELS) as [VehicleTransmission, string][]).map(
                      ([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className={labelCls}>N.º de Portas</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={form.doors || 5}
                    onChange={(e) => setForm({ ...form, doors: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>N.º de Lugares</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={form.seats || 5}
                    onChange={(e) => setForm({ ...form, seats: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Categoria / Segmento</label>
                  <input
                    value={form.category || ''}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    placeholder="Utilitário, Sedan, SUV, TVDE..."
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className={labelCls}>Quilometragem na Compra (km)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.initialKm || 0}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setForm((prev) => ({
                        ...prev,
                        initialKm: val,
                        currentKm: !editing && prev.currentKm < val ? val : prev.currentKm,
                      }));
                    }}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Quilometragem Atual (km) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={form.currentKm}
                    onChange={(e) => setForm({ ...form, currentKm: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div className="flex items-end">
                  <p className="text-[11px] text-zinc-500 pb-2">
                    Leituras posteriores, checklists, oficina e Cartrack alimentam o histórico de quilometragem.
                  </p>
                </div>
              </div>

              {/* Proprietário Legal & Posse entre Empresas */}
              <div className="p-4 rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#C6A15B]" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                        Proprietário Legal da Viatura (De quem é a viatura)
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        Mantém sempre visível o verdadeiro proprietário mesmo quando emprestada ou transferida para outra empresa.
                      </p>
                    </div>
                  </div>
                  {editing && canEdit && visibleCompanies.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        openCompanyTransferModal(editing);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] bg-white dark:bg-zinc-950 text-xs font-semibold hover:bg-[#C6A15B]/15 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      {editing.custodyStatus === 'loaned'
                        ? 'Gerir Empréstimo / Devolver'
                        : 'Emprestar / Transferir Empresa'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelCls}>Tipo de Proprietário *</label>
                    <select
                      value={form.ownerType || 'group_company'}
                      onChange={(e) => {
                        const nextType = e.target.value as VehicleOwnershipType;
                        if (nextType === 'group_company') {
                          const targetComp =
                            visibleCompanies.find((c) => c.id === form.ownerCompanyId) || activeCompany;
                          setForm({
                            ...form,
                            ownerType: nextType,
                            ownerCompanyId: targetComp.id,
                            ownerCompanyName: targetComp.companyName || targetComp.tradeName || '',
                            ownerCompanyNif: targetComp.taxId || '',
                          });
                        } else {
                          setForm({
                            ...form,
                            ownerType: nextType,
                            ownerCompanyId: '',
                          });
                        }
                      }}
                      className={inputCls}
                    >
                      <option value="group_company">Empresa do Grupo</option>
                      <option value="external_partner">Parceiro Externo / Rent-a-Car</option>
                      <option value="private_owner">Particular / Motorista (Slot)</option>
                    </select>
                  </div>

                  {form.ownerType === 'group_company' || !form.ownerType ? (
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Empresa Proprietária *</label>
                      <select
                        value={form.ownerCompanyId || activeCompany.id}
                        onChange={(e) => {
                          const picked = visibleCompanies.find((c) => c.id === e.target.value);
                          setForm({
                            ...form,
                            ownerCompanyId: picked?.id || e.target.value,
                            ownerCompanyName: picked?.companyName || picked?.tradeName || '',
                            ownerCompanyNif: picked?.taxId || '',
                          });
                        }}
                        className={inputCls}
                      >
                        {visibleCompanies.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.companyName || c.tradeName}
                            {c.taxId ? ` (NIF ${c.taxId})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className={labelCls}>Nome do Proprietário *</label>
                        <input
                          value={form.ownerCompanyName || ''}
                          onChange={(e) => setForm({ ...form, ownerCompanyName: e.target.value })}
                          placeholder="Ex.: Nome do proprietário ou parceiro"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>NIF / Documento do Proprietário</label>
                        <input
                          value={form.ownerCompanyNif || ''}
                          onChange={(e) => setForm({ ...form, ownerCompanyNif: e.target.value })}
                          placeholder="Ex.: 517162903"
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                    </>
                  )}
                </div>

                {form.custodyStatus === 'loaned' && form.loanedToCompanyName && (
                  <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
                    <strong>Estado de Posse:</strong> Atualmente emprestada para{' '}
                    <strong>{form.loanedToCompanyName}</strong>
                    {form.loanStartDate ? ` desde ${form.loanStartDate}` : ''}
                    {form.loanExpectedReturnDate ? ` (devolução prevista: ${form.loanExpectedReturnDate})` : ''}.
                  </div>
                )}
              </div>

              {/* Utilizações Autorizadas */}
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60">
                <p className="text-xs font-semibold text-zinc-950 dark:text-white mb-2">
                  Utilizações Autorizadas
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    Object.entries(VEHICLE_AUTHORIZED_USE_LABELS) as [VehicleAuthorizedUse, string][]
                  ).map(([useKey, label]) => {
                    const active = (form.authorizedUses || []).includes(useKey);
                    return (
                      <button
                        key={useKey}
                        type="button"
                        onClick={() => toggleAuthorizedUse(useKey)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-zinc-950 dark:border-[#C6A15B]'
                            : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B]'
                        }`}
                      >
                        {active ? '✓ ' : ''}
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: COMPRA, CUSTOS, TARIFAS & FINANCIAMENTO */}
          {formTab === 'finance' && (
            <div className="space-y-5">
              {/* Operational Rental Rates (visible to fleet editors) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelCls}>Tarifa Diária ({cur}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={form.dailyRate}
                    onChange={(e) => setForm({ ...form, dailyRate: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Tarifa Semanal / TVDE ({cur})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.weeklyRate || 0}
                    onChange={(e) => setForm({ ...form, weeklyRate: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Tarifa Mensal ({cur})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.monthlyRate || 0}
                    onChange={(e) => setForm({ ...form, monthlyRate: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {/* Financial Purchase & Costs Section — STRICTLY RBAC GATED */}
              {!canViewFinancials ? (
                <div className="p-5 rounded-xl border border-amber-500/30 bg-amber-500/5 flex items-start gap-3">
                  <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-semibold text-zinc-950 dark:text-white">
                      Dados de Compra, Custos e Financiamento Restritos
                    </p>
                    <p className="text-zinc-600 dark:text-zinc-400 mt-1">
                      O seu perfil não tem permissão para consultar ou alterar valores de compra, despesas de aquisição, contas a pagar ou comprovativos financeiros desta viatura.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <p className="text-xs font-semibold text-zinc-950 dark:text-[#D4AF37]">
                    Compra, Fornecedor (Pessoas e Empresas) & Classificação Contabilística
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelCls}>Data de Compra</label>
                      <input
                        type="date"
                        value={form.acquisitionDate || ''}
                        onChange={(e) => setForm({ ...form, acquisitionDate: e.target.value })}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Fornecedor (Pessoas e Empresas)</label>
                      <select
                        value={form.supplierPartyId || ''}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const matched = supplierParties.find((p) => p.id === pid);
                          setForm({
                            ...form,
                            supplierPartyId: pid,
                            supplier: matched ? matched.name : form.supplier,
                          });
                        }}
                        className={inputCls}
                      >
                        <option value="">— Selecionar fornecedor cadastrado —</option>
                        {supplierParties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.taxId ? `(${p.taxId})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Nome do Fornecedor / Stand (Livre)</label>
                      <input
                        value={form.supplier || ''}
                        onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                        placeholder="Stand / Concessionário"
                        className={inputCls}
                      />
                    </div>

                    <div>
                      <label className={labelCls}>Valor Base de Compra</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.purchasePrice || 0}
                        onChange={(e) => setForm({ ...form, purchasePrice: Number(e.target.value) })}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className={labelCls}>Moeda</label>
                        <select
                          value={form.purchaseCurrency || cur}
                          onChange={(e) => setForm({ ...form, purchaseCurrency: e.target.value })}
                          className={inputCls}
                        >
                          <option value="EUR">EUR (€)</option>
                          <option value="BRL">BRL (R$)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>IVA (%)</label>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={100}
                          value={form.purchaseVatRate || 0}
                          onChange={(e) =>
                            setForm({ ...form, purchaseVatRate: Number(e.target.value) })
                          }
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelCls}>Total do Documento (Base + IVA)</label>
                      <div className="px-3 py-2 text-sm rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono font-semibold text-zinc-950 dark:text-[#D4AF37]">
                        {formatCurrency(computedPurchaseDocTotal, language, form.purchaseCurrency || cur)}
                        {computedPurchaseVat > 0 && (
                          <span className="text-[11px] font-normal text-zinc-500 ml-1.5">
                            (IVA {formatCurrency(computedPurchaseVat, language, form.purchaseCurrency || cur)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>N.º Fatura / Contrato de Compra</label>
                      <input
                        value={form.purchaseInvoiceRef || ''}
                        onChange={(e) => setForm({ ...form, purchaseInvoiceRef: e.target.value })}
                        placeholder="FT 2026/00123"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Forma de Pagamento</label>
                      <select
                        value={form.purchasePaymentMethod || 'bank_transfer'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            purchasePaymentMethod: e.target.value as PaymentMethod,
                          })
                        }
                        className={inputCls}
                      >
                        <option value="bank_transfer">Transferência Bancária</option>
                        <option value="direct_debit">Débito Direto / Financiamento</option>
                        <option value="multibanco">Multibanco</option>
                        <option value="card">Cartão</option>
                        <option value="cash">Numerário</option>
                        <option value="mbway">MB WAY</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Estado do Pagamento</label>
                      <select
                        value={form.purchasePaymentStatus || 'paid'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            purchasePaymentStatus: e.target.value as VehiclePurchasePaymentStatus,
                          })
                        }
                        className={inputCls}
                      >
                        {(
                          Object.entries(PURCHASE_PAYMENT_STATUS_LABELS) as [
                            VehiclePurchasePaymentStatus,
                            string,
                          ][]
                        ).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>

                    {form.purchasePaymentStatus !== 'paid' && (
                      <>
                        <div>
                          <label className={labelCls}>Valor Já Pago ({form.purchaseCurrency || cur})</label>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={form.purchasePaidAmount || 0}
                            onChange={(e) =>
                              setForm({ ...form, purchasePaidAmount: Number(e.target.value) })
                            }
                            className={`${inputCls} font-mono`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>N.º de Prestações</label>
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={form.purchaseInstallmentsCount || 1}
                            onChange={(e) =>
                              setForm({ ...form, purchaseInstallmentsCount: Number(e.target.value) })
                            }
                            className={`${inputCls} font-mono`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Saldo Por Pagar</label>
                          <div className="px-3 py-2 text-sm rounded-lg bg-amber-500/10 border border-amber-500/30 font-mono font-semibold text-amber-700 dark:text-amber-400">
                            {formatCurrency(computedPendingPurchaseBalance, language, form.purchaseCurrency || cur)}
                          </div>
                        </div>
                      </>
                    )}

                    <div className="sm:col-span-2">
                      <label className={labelCls}>Classificação Contabilística (SNC — Configurável)</label>
                      <select
                        value={form.accountingClassification || 'fixed_asset_tangible'}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            accountingClassification: e.target.value as VehicleAccountingClassification,
                          })
                        }
                        className={inputCls}
                      >
                        {(
                          Object.entries(VEHICLE_ACCOUNTING_CLASS_LABELS) as [
                            VehicleAccountingClassification,
                            string,
                          ][]
                        ).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelCls}>Depreciação Anual (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={form.depreciationAnnualPct ?? 15}
                        onChange={(e) =>
                          setForm({ ...form, depreciationAnnualPct: Number(e.target.value) })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  </div>

                  {/* Contas a Pagar Link / Auto-Create */}
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-2.5">
                    <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                      Ligação a Contas a Pagar (Financeiro)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <label className={labelCls}>Ligar a Lançamento Existente (evita duplicação)</label>
                        <select
                          value={form.linkedPayableTransactionId || ''}
                          onChange={(e) =>
                            setForm({ ...form, linkedPayableTransactionId: e.target.value })
                          }
                          className={inputCls}
                        >
                          <option value="">— Nenhum lançamento ligado —</option>
                          {payableTransactions.map((tx) => (
                            <option key={tx.id} value={tx.id}>
                              {tx.reference} · {tx.description.slice(0, 40)} ({formatCurrency(tx.amount, language, cur)})
                            </option>
                          ))}
                        </select>
                      </div>
                      {!form.linkedPayableTransactionId && computedPendingPurchaseBalance > 0 && (
                        <label className="inline-flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer pt-4">
                          <input
                            type="checkbox"
                            checked={autoCreatePayable}
                            onChange={(e) => setAutoCreatePayable(e.target.checked)}
                            className="rounded border-zinc-300"
                          />
                          Gerar Conta a Pagar de{' '}
                          <strong className="font-mono">
                            {formatCurrency(computedPendingPurchaseBalance, language, form.purchaseCurrency || cur)}
                          </strong>
                        </label>
                      )}
                    </div>
                  </div>

                  {/* Despesas de Aquisição Individualizadas */}
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                        Despesas de Aquisição Individualizadas (Transporte, Legalização, Preparação)
                      </p>
                      <span className="text-xs font-mono font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                        Total Extras: {formatCurrency(computedPurchaseExpensesTotal, language, form.purchaseCurrency || cur)} · Custo Global:{' '}
                        {formatCurrency(
                          computedPurchaseDocTotal + computedPurchaseExpensesTotal,
                          language,
                          form.purchaseCurrency || cur
                        )}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                      <select
                        value={expKind}
                        onChange={(e) =>
                          setExpKind(e.target.value as VehiclePurchaseExpenseItem['type'])
                        }
                        className={inputCls}
                      >
                        {(
                          Object.entries(PURCHASE_EXPENSE_KIND_LABELS) as [
                            VehiclePurchaseExpenseItem['type'],
                            string,
                          ][]
                        ).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                      <input
                        value={expDesc}
                        onChange={(e) => setExpDesc(e.target.value)}
                        placeholder="Descrição"
                        className={`${inputCls} sm:col-span-2`}
                      />
                      <input
                        value={expDocRef}
                        onChange={(e) => setExpDocRef(e.target.value)}
                        placeholder="Ref. Doc."
                        className={`${inputCls} font-mono`}
                      />
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={expAmount || ''}
                        onChange={(e) => setExpAmount(Number(e.target.value))}
                        placeholder="Valor"
                        className={`${inputCls} font-mono`}
                      />
                      <button
                        type="button"
                        onClick={handleAddPurchaseExpense}
                        className="px-3 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                      >
                        + Adicionar
                      </button>
                    </div>
                    {(form.purchaseExpenses || []).length > 0 && (
                      <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        {(form.purchaseExpenses || []).map((ex) => (
                          <div
                            key={ex.id}
                            className="px-3 py-2 flex items-center justify-between text-xs bg-white dark:bg-zinc-900/50"
                          >
                            <div>
                              <span className="font-semibold text-zinc-950 dark:text-white">
                                {PURCHASE_EXPENSE_KIND_LABELS[ex.type]}
                              </span>{' '}
                              — {ex.description}
                              {ex.documentRef ? (
                                <span className="text-zinc-500 font-mono"> ({ex.documentRef})</span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono font-semibold">
                                {formatCurrency(ex.amount, language, form.purchaseCurrency || cur)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setForm((prev) => ({
                                    ...prev,
                                    purchaseExpenses: (prev.purchaseExpenses || []).filter(
                                      (item) => item.id !== ex.id
                                    ),
                                  }))
                                }
                                className="text-zinc-400 hover:text-red-500 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Valuation & Financing */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className={labelCls}>Valor de Mercado ({cur})</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.marketValue || 0}
                        onChange={(e) => setForm({ ...form, marketValue: Number(e.target.value) })}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Preço Pretendido de Venda ({cur})</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.salePrice || 0}
                        onChange={(e) => setForm({ ...form, salePrice: Number(e.target.value) })}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Entidade de Financiamento</label>
                      <input
                        value={form.financingEntity || ''}
                        onChange={(e) => setForm({ ...form, financingEntity: e.target.value })}
                        placeholder="Santander, Credibom, Cofidis..."
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>N.º Contrato Financiamento</label>
                      <input
                        value={form.financingContractRef || ''}
                        onChange={(e) =>
                          setForm({ ...form, financingContractRef: e.target.value })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Prestação Mensal ({cur})</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.monthlyInstallment || 0}
                        onChange={(e) =>
                          setForm({ ...form, monthlyInstallment: Number(e.target.value) })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Saldo Devedor Financiamento ({cur})</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={form.financingBalance || 0}
                        onChange={(e) =>
                          setForm({ ...form, financingBalance: Number(e.target.value) })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DOCUMENTOS, REVISÃO, PNEUS, GPS & CHAVES */}
          {formTab === 'legal' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Referência DUA</label>
                <input
                  value={form.duaReference || ''}
                  onChange={(e) => setForm({ ...form, duaReference: e.target.value })}
                  placeholder="N.º Documento Único Automóvel"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Validade / Renovação DUA (se aplicável)</label>
                <input
                  type="date"
                  value={form.duaExpiry || ''}
                  onChange={(e) => setForm({ ...form, duaExpiry: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Inspeção Periódica (IPO)</label>
                <input
                  type="date"
                  value={form.inspectionExpiry || ''}
                  onChange={(e) => setForm({ ...form, inspectionExpiry: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Seguradora</label>
                <input
                  value={form.insuranceProvider || ''}
                  onChange={(e) => setForm({ ...form, insuranceProvider: e.target.value })}
                  placeholder="Fidelidade, Allianz, Ageas..."
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>N.º Apólice Seguro</label>
                <input
                  value={form.insurancePolicyNumber || ''}
                  onChange={(e) => setForm({ ...form, insurancePolicyNumber: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Validade do Seguro</label>
                <input
                  type="date"
                  value={form.insuranceExpiry || ''}
                  onChange={(e) => setForm({ ...form, insuranceExpiry: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Validade IUC</label>
                <input
                  type="date"
                  value={form.iucExpiry || ''}
                  onChange={(e) => setForm({ ...form, iucExpiry: e.target.value })}
                  className={inputCls}
                />
              </div>
              {canViewFinancials ? (
                <div>
                  <label className={labelCls}>Valor IUC ({cur})</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.iucAmount || 0}
                    onChange={(e) => setForm({ ...form, iucAmount: Number(e.target.value) })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              ) : (
                <div className="flex items-end pb-2 text-[11px] text-zinc-500">
                  Valor IUC restrito ao perfil financeiro.
                </div>
              )}
              <div>
                <label className={labelCls}>Chaves Disponíveis</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={form.keysAvailable ?? 2}
                  onChange={(e) => setForm({ ...form, keysAvailable: Number(e.target.value) })}
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label className={labelCls}>Licença / Dístico TVDE (N.º)</label>
                <input
                  value={form.tvdeLicenseNumber || ''}
                  onChange={(e) => setForm({ ...form, tvdeLicenseNumber: e.target.value })}
                  placeholder="IMT / TVDE"
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Validade Documentação TVDE</label>
                <input
                  type="date"
                  value={form.tvdeLicenseExpiry || ''}
                  onChange={(e) => setForm({ ...form, tvdeLicenseExpiry: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Pneus (Medida)</label>
                <input
                  value={form.tiresSpec || ''}
                  onChange={(e) => setForm({ ...form, tiresSpec: e.target.value })}
                  placeholder="205/55 R16"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Estado dos Pneus / Última Troca</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={form.tiresCondition || ''}
                    onChange={(e) => setForm({ ...form, tiresCondition: e.target.value })}
                    placeholder="Bom / 70%"
                    className={inputCls}
                  />
                  <input
                    type="date"
                    value={form.lastTireChangeDate || ''}
                    onChange={(e) => setForm({ ...form, lastTireChangeDate: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Próxima Revisão (KM)</label>
                <input
                  type="number"
                  min={0}
                  value={form.nextServiceKm || 0}
                  onChange={(e) => setForm({ ...form, nextServiceKm: Number(e.target.value) })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Próxima Revisão (Data)</label>
                <input
                  type="date"
                  value={form.nextServiceDate || ''}
                  onChange={(e) => setForm({ ...form, nextServiceDate: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelCls}>Localização GPS / Parque Atual</label>
                <input
                  value={form.gpsLocation?.address || ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      gpsLocation: {
                        ...(form.gpsLocation || {}),
                        address: e.target.value,
                        updatedAt: new Date().toISOString().slice(0, 16),
                      },
                    })
                  }
                  placeholder="Ex.: Parque Sede Braga — Av. da Liberdade"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Fornecedor GPS</label>
                <input
                  value={form.gpsLocation?.provider || ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      gpsLocation: { ...(form.gpsLocation || {}), provider: e.target.value },
                    })
                  }
                  placeholder="Cartrack, Drive360..."
                  className={inputCls}
                />
              </div>
              <div className="sm:col-span-3">
                <label className={labelCls}>Notas sobre Chaves / Códigos</label>
                <input
                  value={form.keysNotes || ''}
                  onChange={(e) => setForm({ ...form, keysNotes: e.target.value })}
                  placeholder="Ex.: 1 chave com cliente, 1 chave suplente no cofre sede Braga"
                  className={inputCls}
                />
              </div>
            </div>
          )}

          {/* TAB 4: PHOTOS, VIDEOS & EQUIPMENT */}
          {formTab === 'media' && (
            <div className="space-y-5">
              {mediaFeedback && (
                <p className="text-xs text-red-600 dark:text-red-400">{mediaFeedback}</p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <p className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#C6A15B]" />
                    Fotografias da Viatura
                  </p>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[#C6A15B] text-xs font-medium text-[#9A7732] dark:text-[#D4AF37] cursor-pointer hover:bg-[#C6A15B]/10">
                    <Plus className="w-3.5 h-3.5" />
                    Carregar Fotografia (comprimida)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <p className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                    <Video className="w-4 h-4 text-[#C6A15B]" />
                    Anexar Link de Vídeo (Walkaround)
                  </p>
                  <input
                    value={videoTitleInput}
                    onChange={(e) => setVideoTitleInput(e.target.value)}
                    placeholder="Título (ex.: Vídeo Exterior 360º)"
                    className={inputCls}
                  />
                  <div className="flex gap-2">
                    <input
                      value={videoUrlInput}
                      onChange={(e) => setVideoUrlInput(e.target.value)}
                      placeholder="https://..."
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={handleAddVideoLink}
                      className="px-3 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
                    >
                      Adicionar
                    </button>
                  </div>
                </div>
              </div>

              {(form.media || []).length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(form.media || []).map((m) => (
                    <div
                      key={m.id}
                      className="relative rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-900"
                    >
                      {m.kind === 'photo' && isSafeImageSrc(m.url) ? (
                        <img src={m.url} alt={m.title} className="w-full h-24 object-cover" />
                      ) : (
                        <a
                          href={m.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-24 flex flex-col items-center justify-center p-2 text-xs text-[#9A7732] dark:text-[#D4AF37] hover:underline"
                        >
                          <Video className="w-5 h-5 mb-1" />
                          Abrir Vídeo
                        </a>
                      )}
                      <div className="p-2 flex items-center justify-between gap-1">
                        <span className="text-[11px] truncate text-zinc-700 dark:text-zinc-300">
                          {m.title}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              media: (prev.media || []).filter((item) => item.id !== m.id),
                            }))
                          }
                          className="text-zinc-400 hover:text-red-500 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Equipment & Accessories */}
              <div className="space-y-2">
                <label className={labelCls}>Equipamentos e Acessórios</label>
                <div className="flex gap-2">
                  <input
                    value={newEquipment}
                    onChange={(e) => setNewEquipment(e.target.value)}
                    placeholder="Ex.: Via Verde, Cadeira Bebé, Cabo Tipo 2, Câmara Traseira..."
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newEquipment.trim()) return;
                      setForm((prev) => ({
                        ...prev,
                        equipment: [...(prev.equipment || []), newEquipment.trim()],
                      }));
                      setNewEquipment('');
                    }}
                    className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                  >
                    Adicionar
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(form.equipment || []).map((eq, idx) => (
                    <span
                      key={`${eq}_${idx}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-xs text-zinc-800 dark:text-zinc-200"
                    >
                      {eq}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            equipment: (prev.equipment || []).filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>Observações Gerais da Viatura</label>
                <textarea
                  rows={2}
                  value={form.notes || ''}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
          )}

          {/* TAB 5: AUTHORIZED INTEGRATIONS */}
          {formTab === 'integrations' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>ID Cartrack</label>
                  <input
                    value={form.externalRefs?.cartrackId || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        externalRefs: { ...(form.externalRefs || {}), cartrackId: e.target.value },
                      })
                    }
                    placeholder="CTK-..."
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>ID Drive360</label>
                  <input
                    value={form.externalRefs?.drive360Id || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        externalRefs: { ...(form.externalRefs || {}), drive360Id: e.target.value },
                      })
                    }
                    placeholder="D360-..."
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Código K-Type TecDoc</label>
                  <input
                    value={form.externalRefs?.tecdocKType || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        externalRefs: { ...(form.externalRefs || {}), tecdocKType: e.target.value },
                      })
                    }
                    placeholder="K-Type TecDoc"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                    <Link2 className="w-4 h-4 text-[#C6A15B]" />
                    Dados Operacionais &amp; Consultas Autorizadas (Cartrack · Drive360 · Consulta Matrícula)
                  </p>
                  {onNavigateModule && (
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        onNavigateModule('integrations', { platform: 'cartrack' });
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-[#C6A15B]/50 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Configurar na Central de Integrações</span>
                    </button>
                  )}
                </div>
                {connectors.map((cn) => {
                  const targetQuery =
                    cn.id === 'vin_nhtsa'
                      ? form.vin || ''
                      : cn.id === 'cartrack'
                        ? form.externalRefs?.cartrackId || form.plate
                        : cn.id === 'drive360'
                          ? form.externalRefs?.drive360Id || form.plate
                          : cn.id === 'tecdoc'
                            ? form.externalRefs?.tecdocKType || form.vin || form.plate
                            : form.plate;
                  return (
                    <div
                      key={cn.id}
                      className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                            {cn.name}
                          </p>
                          <span
                            className={`text-[10px] font-mono uppercase ${
                              cn.configured
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {cn.configured ? 'Ativo' : 'Por credenciar no servidor'}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 mt-0.5">{cn.description}</p>
                      </div>
                      <button
                        type="button"
                        disabled={lookupLoading !== null}
                        onClick={() => handleVehicleLookup(cn.id, targetQuery)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {lookupLoading === cn.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5" />
                        )}
                        Consultar
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 6: WEBSITE & AD PREVIEW ("Mostrar no site") */}
          {formTab === 'website' && (
            <div className="space-y-4">
              {!canManageWebsite && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-300">
                  O seu perfil não tem permissão para editar anúncios do Website. Pode apenas consultar a pré-visualização.
                </div>
              )}

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left: Publication Controls */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-950">
                    <div className="flex items-center gap-2.5">
                      <Globe className="h-4 w-4 text-[#C6A15B]" />
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 dark:text-white">
                          Mostrar no site
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Ao desativar, o anúncio é removido de imediato do catálogo e da API pública.
                        </p>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canManageWebsite}
                        checked={websiteDraft.published}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({ ...prev, published: e.target.checked }));
                          setWebsiteDraftDirty(true);
                        }}
                        className="h-4 w-4 accent-[#C6A15B]"
                      />
                      <span>{websiteDraft.published ? 'Ativo no site' : 'Oculto'}</span>
                    </label>
                  </div>

                  {/* Modalities */}
                  <div>
                    <label className={labelCls}>Modalidades no website</label>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {(
                        [
                          ['particular', WEBSITE_MODALITY_LABELS.particular],
                          ['tvde', WEBSITE_MODALITY_LABELS.tvde],
                          ['slot', WEBSITE_MODALITY_LABELS.slot],
                          ['uber_eats', WEBSITE_MODALITY_LABELS.uber_eats],
                          ['sale', WEBSITE_MODALITY_LABELS.sale],
                        ] as [WebsiteModality, string][]
                      ).map(([modKey, modLabel]) => {
                        const active = websiteDraft.categories.includes(modKey);
                        return (
                          <button
                            key={modKey}
                            type="button"
                            disabled={!canManageWebsite}
                            onClick={() => {
                              setWebsiteDraft((prev) => {
                                const next = active
                                  ? prev.categories.filter((c) => c !== modKey)
                                  : [...prev.categories, modKey];
                                return {
                                  ...prev,
                                  categories: next.length ? next : ['particular'],
                                };
                              });
                              setWebsiteDraftDirty(true);
                            }}
                            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-zinc-950 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                                : 'border border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                            }`}
                          >
                            {modLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Title, Public Price & Order */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className={labelCls}>Título público do anúncio</label>
                      <input
                        disabled={!canManageWebsite}
                        value={websiteDraft.customTitle || ''}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({ ...prev, customTitle: e.target.value }));
                          setWebsiteDraftDirty(true);
                        }}
                        placeholder={`${form.brand || 'Marca'} ${form.model || 'Modelo'}`.trim()}
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelCls}>Preço público (€)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={!canManageWebsite}
                        value={websiteDraft.publicPrice ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          setWebsiteDraft((prev) => ({
                            ...prev,
                            publicPrice: raw === '' ? undefined : Math.max(0, Number(raw)),
                          }));
                          setWebsiteDraftDirty(true);
                        }}
                        placeholder="Em branco = Sob consulta"
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelCls}>Unidade</label>
                      <select
                        disabled={!canManageWebsite}
                        value={websiteDraft.publicPriceUnit || 'dia'}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({
                            ...prev,
                            publicPriceUnit: e.target.value as WebsiteVehicleListing['publicPriceUnit'],
                          }));
                          setWebsiteDraftDirty(true);
                        }}
                        className={inputCls}
                      >
                        <option value="dia">por dia</option>
                        <option value="semana">por semana</option>
                        <option value="mês">por mês</option>
                        <option value="venda">venda</option>
                      </select>
                    </div>
                  </div>

                  {/* Display Order & Privacy Toggles */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className={labelCls}>Ordem de apresentação</label>
                      <input
                        type="number"
                        min={1}
                        disabled={!canManageWebsite}
                        value={websiteDraft.displayOrder ?? 10}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({
                            ...prev,
                            displayOrder: Math.max(1, Number(e.target.value) || 1),
                          }));
                          setWebsiteDraftDirty(true);
                        }}
                        className={`${inputCls} font-mono`}
                      />
                    </div>
                    <label className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canManageWebsite}
                        checked={Boolean(websiteDraft.showMileage)}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({ ...prev, showMileage: e.target.checked }));
                          setWebsiteDraftDirty(true);
                        }}
                        className="accent-[#C6A15B]"
                      />
                      <span>Autorizar quilometragem</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canManageWebsite}
                        checked={Boolean(websiteDraft.featured)}
                        onChange={(e) => {
                          setWebsiteDraft((prev) => ({ ...prev, featured: e.target.checked }));
                          setWebsiteDraftDirty(true);
                        }}
                        className="accent-[#C6A15B]"
                      />
                      <span>Destaque no Início</span>
                    </label>
                  </div>

                  {/* Public Description */}
                  <div>
                    <label className={labelCls}>Descrição pública do anúncio</label>
                    <textarea
                      rows={3}
                      disabled={!canManageWebsite}
                      value={websiteDraft.customDescription || ''}
                      onChange={(e) => {
                        setWebsiteDraft((prev) => ({ ...prev, customDescription: e.target.value }));
                        setWebsiteDraftDirty(true);
                      }}
                      placeholder="Destaque equipamentos, condições de entrega em Braga, consumos ou vantagens da modalidade..."
                      className={inputCls}
                    />
                  </div>

                  {/* Photo Selection (ONLY selected photos are published) */}
                  <div>
                    <label className={labelCls}>
                      Fotografias selecionadas para publicação ({(websiteDraft.publishedPhotoUrls || []).length})
                    </label>
                    {(form.media || []).filter((m) => m.kind === 'photo').length === 0 ? (
                      <p className="mt-1 rounded-lg border border-dashed border-zinc-300 p-3 text-[11px] text-zinc-500 dark:border-zinc-700">
                        Adicione fotografias no separador <strong>4. Fotos, Vídeos & Acessórios</strong> e selecione aqui apenas as fotos autorizadas para o site.
                      </p>
                    ) : (
                      <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {(form.media || [])
                          .filter((m) => m.kind === 'photo')
                          .map((photo) => {
                            const selected = (websiteDraft.publishedPhotoUrls || []).includes(photo.url);
                            return (
                              <button
                                key={photo.id}
                                type="button"
                                disabled={!canManageWebsite}
                                onClick={() => {
                                  setWebsiteDraft((prev) => {
                                    const curUrls = prev.publishedPhotoUrls || [];
                                    const nextUrls = selected
                                      ? curUrls.filter((u) => u !== photo.url)
                                      : [...curUrls, photo.url];
                                    return { ...prev, publishedPhotoUrls: nextUrls };
                                  });
                                  setWebsiteDraftDirty(true);
                                }}
                                className={`group relative overflow-hidden rounded-lg border-2 text-left transition-all cursor-pointer ${
                                  selected
                                    ? 'border-[#C6A15B] ring-1 ring-[#C6A15B]'
                                    : 'border-zinc-200 opacity-65 hover:opacity-100 dark:border-zinc-800'
                                }`}
                              >
                                <div className="aspect-[4/3] w-full bg-zinc-100 dark:bg-zinc-900">
                                  <img
                                    src={photo.url}
                                    alt={photo.title || 'Foto da viatura'}
                                    className="h-full w-full object-cover"
                                  />
                                </div>
                                <div className="px-1.5 py-1 text-[10px] font-medium truncate">
                                  {selected ? 'Publicada' : 'Privada'}
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Live Ad Preview ("Pré-visualização do anúncio") */}
                <div className="space-y-3 lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                      Pré-visualização do anúncio
                    </span>
                    <span className="text-[11px] font-medium text-[#9A7732] dark:text-[#C6A15B]">
                      {websiteDraft.published ? 'Visível no site' : 'Rascunho oculto'}
                    </span>
                  </div>

                  <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#0A0A0B]">
                    <div className="aspect-[4/3] w-full overflow-hidden bg-zinc-900">
                      <img
                        src={
                          (websiteDraft.publishedPhotoUrls || [])[0] || safFleetFallbackImg
                        }
                        alt={`${form.brand || 'Viatura'} ${form.model || ''}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="space-y-2.5 p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9A7732] dark:text-[#C6A15B]">
                        {websiteDraft.categories.map((c) => WEBSITE_MODALITY_LABELS[c]).join(' · ')}
                      </div>
                      <h4 className="text-base font-semibold text-zinc-950 dark:text-white">
                        {websiteDraft.customTitle?.trim() ||
                          `${form.brand || 'Marca'} ${form.model || 'Modelo'}`.trim()}
                      </h4>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        {form.year || new Date().getFullYear()} ·{' '}
                        {FUEL_PUBLIC_LABELS[form.fuelType] || form.fuelType} · Caixa{' '}
                        {form.transmission
                          ? TRANSMISSION_PUBLIC_LABELS[form.transmission] || form.transmission
                          : 'Manual'}
                        {websiteDraft.showMileage
                          ? ` · ${formatNumber(Number(form.currentKm) || 0, language)} km`
                          : ''}
                      </p>
                      <p className="line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">
                        {websiteDraft.customDescription?.trim() ||
                          'Descrição pública da viatura apresentada aos visitantes em Braga.'}
                      </p>
                      <div className="flex items-center justify-between border-t border-zinc-100 pt-3 dark:border-zinc-800">
                        <span className="font-mono text-sm font-bold text-zinc-950 dark:text-white tabular-nums">
                          {formatPublicPriceDisplay({
                            ...websiteDraft,
                            dailyPrice: undefined,
                            weeklyPrice: undefined,
                            monthlyPrice: undefined,
                            salePrice: undefined,
                          }).priceDisplay}
                        </span>
                        <span className="text-[11px] font-semibold text-[#9A7732] dark:text-[#C6A15B]">
                          Pedir disponibilidade →
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
                    <div className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                      <Lock className="h-3.5 w-3.5 text-[#C6A15B]" />
                      Proteção automática de dados privados
                    </div>
                    <p className="mt-1 leading-relaxed">
                      A matrícula completa ({form.plate || '—'}), o VIN, documentos, GPS, dados de clientes e o valor de compra permanecem privados e nunca são enviados para o site ou API pública.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Submit */}
          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving || !uniquenessCheck.valid}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer disabled:opacity-50"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== FICHA COMPLETA 360º DA VIATURA ==================== */}
      <Modal
        open={Boolean(dossierVehicle && dossierData)}
        onClose={() => {
          setDossierVehicleId(null);
          setViewingAttachment(null);
        }}
        title={
          dossierVehicle
            ? `Ficha 360º — ${dossierVehicle.plate} (${dossierVehicle.brand} ${dossierVehicle.model})`
            : ''
        }
        subtitle={
          dossierVehicle
            ? `${dossierVehicle.internalCode ? `${dossierVehicle.internalCode} · ` : ''}${dossierVehicle.version || ''} · Ano ${dossierVehicle.year} · VIN ${dossierVehicle.vin || '—'} · Estado: ${statusMeta(dossierVehicle.status).label}`
            : ''
        }
        size="xl"
      >
        {dossierVehicle && dossierData && (
          <div className="space-y-5">
            {/* Alerts Strip */}
            {dossierData.alerts.length > 0 && (
              <div className="space-y-1.5">
                {dossierData.alerts.map((al, i) => (
                  <div
                    key={`${al.kind}_${i}`}
                    className={`px-3 py-2 rounded-lg text-xs border flex items-center gap-2 ${
                      al.severity === 'critical'
                        ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      <strong>{al.label}:</strong> {al.detail}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Financial & Operational KPI Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Receitas Acumuladas</p>
                <p className="text-base font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {canViewFinancials
                    ? formatCurrency(dossierData.metrics.totalRevenue, language, cur)
                    : 'Restrito'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Custos Operacionais</p>
                <p className="text-base font-mono font-bold text-red-600 dark:text-red-400 mt-0.5">
                  {canViewFinancials
                    ? formatCurrency(dossierData.metrics.operatingCosts, language, cur)
                    : 'Restrito'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Margem por Matrícula</p>
                <p
                  className={`text-base font-mono font-bold mt-0.5 ${
                    dossierData.metrics.operationalMargin >= 0
                      ? 'text-zinc-950 dark:text-[#D4AF37]'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {canViewFinancials
                    ? formatCurrency(dossierData.metrics.operationalMargin, language, cur)
                    : 'Restrito'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Custo / Km</p>
                <p className="text-base font-mono font-bold text-zinc-950 dark:text-white mt-0.5">
                  {canViewFinancials
                    ? formatCurrency(dossierData.metrics.costPerKm, language, cur)
                    : 'Restrito'}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
                <p className="text-[11px] text-zinc-500">Odómetro Atual</p>
                <p className="text-base font-mono font-bold text-zinc-950 dark:text-white mt-0.5">
                  {formatNumber(dossierVehicle.currentKm, language)} km
                </p>
                <p className="text-[10px] text-zinc-500">
                  +{formatNumber(dossierData.metrics.totalKmDrivenSincePurchase, language)} km desde compra
                </p>
              </div>
            </div>

            {/* 360 Tabs */}
            <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
              {[
                { id: 'overview', label: 'Resumo 360º', icon: Car },
                {
                  id: 'mileage',
                  label: `Quilometragem (${dossierData.mileageSorted.length})`,
                  icon: Gauge,
                },
                {
                  id: 'contracts',
                  label: `Alugueres (${dossierData.vContracts.length})`,
                  icon: FileText,
                },
                {
                  id: 'inspections',
                  label: `Checklists (${dossierData.vInspections.length})`,
                  icon: ClipboardCheck,
                },
                {
                  id: 'maintenance',
                  label: `Oficina & Sinistros (${dossierData.vMaint.length + dossierData.vClaims.length})`,
                  icon: Wrench,
                },
                {
                  id: 'docs',
                  label: `Docs & Cofre (${dossierData.vAttachments.length + dossierData.vDocs.length})`,
                  icon: ShieldCheck,
                },
                {
                  id: 'movements',
                  label: `Movimentos (${dossierData.vMovements.length})`,
                  icon: Activity,
                },
                { id: 'tvde', label: `TVDE (${dossierData.vAssignments.length})`, icon: MapPin },
                {
                  id: 'media',
                  label: `Multimédia (${(dossierVehicle.media || []).length})`,
                  icon: Camera,
                },
                {
                  id: 'audit',
                  label: 'Histórico de alterações',
                  icon: History,
                },
              ].map((tb) => {
                const Icon = tb.icon;
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => setDossierTab(tb.id as typeof dossierTab)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      dossierTab === tb.id
                        ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tb.label}
                  </button>
                );
              })}
            </div>

            {/* OVERVIEW */}
            {dossierTab === 'overview' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="font-semibold text-zinc-950 dark:text-[#D4AF37]">
                    Identificação & Características
                  </p>
                  <p>
                    ID Interno: <strong className="font-mono">{dossierVehicle.internalCode || dossierVehicle.id}</strong>
                  </p>
                  <p>
                    Matrícula / País: <strong className="font-mono">{dossierVehicle.plate} ({dossierVehicle.plateCountry || 'PT'})</strong>
                  </p>
                  <p>
                    1.ª Matrícula: <strong>{dossierVehicle.firstRegistrationDate || '—'}</strong>
                    {dossierVehicle.portugalRegistrationDate &&
                    dossierVehicle.portugalRegistrationDate !== dossierVehicle.firstRegistrationDate ? (
                      <span>
                        {' '}· PT: <strong>{dossierVehicle.portugalRegistrationDate}</strong> (Importada)
                      </span>
                    ) : null}
                  </p>
                  <p>
                    Motorização:{' '}
                    <strong>
                      {formatVehicleFuelDisplay(
                        dossierVehicle.fuelType,
                        dossierVehicle.hybridCombustionFuel
                      )}
                    </strong>
                  </p>
                  <p>
                    Carroçaria / Cor:{' '}
                    <strong>
                      {dossierVehicle.bodyType
                        ? VEHICLE_BODY_TYPE_LABELS[dossierVehicle.bodyType]
                        : '—'}{' '}
                      · {dossierVehicle.color || '—'}
                    </strong>
                  </p>
                  <p>
                    Cilindrada / Potência:{' '}
                    <strong>
                      {dossierVehicle.engineDisplacement || '—'} · {dossierVehicle.powerHp || '—'} cv
                    </strong>
                  </p>
                  <p>
                    Caixa / Portas / Lugares:{' '}
                    <strong>
                      {dossierVehicle.transmission
                        ? TRANSMISSION_LABELS[dossierVehicle.transmission]
                        : 'Manual'}{' '}
                      · {dossierVehicle.doors || 5}p · {dossierVehicle.seats || 5} lug.
                    </strong>
                  </p>
                  <p>
                    Utilizações:{' '}
                    <strong>
                      {(dossierVehicle.authorizedUses || ['private_rental'])
                        .map((u) => VEHICLE_AUTHORIZED_USE_LABELS[u])
                        .join(', ')}
                    </strong>
                  </p>
                  <div className="pt-2 mt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-1">
                    <p>
                      Proprietário Legal:{' '}
                      <strong className="text-[#9A7732] dark:text-[#D4AF37]">
                        {dossierVehicle.ownerCompanyName ||
                          visibleCompanies.find((c) => c.id === (dossierVehicle.ownerCompanyId || dossierVehicle.companyId))?.companyName ||
                          activeCompany.companyName}
                      </strong>
                      {dossierVehicle.ownerCompanyNif ? ` (NIF ${dossierVehicle.ownerCompanyNif})` : ''}
                    </p>
                    {dossierVehicle.custodyStatus === 'loaned' && dossierVehicle.loanedToCompanyName && (
                      <p className="text-amber-700 dark:text-amber-400 font-medium">
                        Emprestada para {dossierVehicle.loanedToCompanyName}
                        {dossierVehicle.loanStartDate ? ` desde ${dossierVehicle.loanStartDate}` : ''}
                        {dossierVehicle.loanExpectedReturnDate ? ` (prev. ${dossierVehicle.loanExpectedReturnDate})` : ''}
                      </p>
                    )}
                    {canEdit && visibleCompanies.length > 1 && (
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => openCompanyTransferModal(dossierVehicle)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#C6A15B]/60 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 text-[11px] font-semibold cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3 h-3" />
                          {dossierVehicle.custodyStatus === 'loaned'
                            ? 'Devolver / Transferir'
                            : 'Emprestar / Transferir Empresa'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Purchase & Costs Box — RBAC PROTECTED */}
                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="font-semibold text-zinc-950 dark:text-[#D4AF37] flex items-center gap-1.5">
                    Compra, Custos & Contabilidade
                    {!canViewFinancials && <Lock className="w-3.5 h-3.5 text-amber-500" />}
                  </p>
                  {!canViewFinancials ? (
                    <div className="py-4 text-zinc-500 space-y-1.5">
                      <p className="font-medium text-zinc-700 dark:text-zinc-300">
                        Valor de compra e dados financeiros protegidos.
                      </p>
                      <p>
                        Apenas perfis financeiros ou direção têm acesso ao valor de aquisição, despesas de compra, margem e faturas de fornecedor.
                      </p>
                    </div>
                  ) : (
                    <>
                      <p>
                        Data / Km Compra:{' '}
                        <strong>
                          {dossierVehicle.acquisitionDate || '—'} ·{' '}
                          {formatNumber(dossierVehicle.initialKm || 0, language)} km
                        </strong>
                      </p>
                      <p>
                        Fornecedor: <strong>{dossierVehicle.supplier || '—'}</strong>
                      </p>
                      <p>
                        Valor Compra (Base / Doc):{' '}
                        <strong className="font-mono">
                          {formatCurrency(
                            dossierData.metrics.purchaseBase,
                            language,
                            dossierVehicle.purchaseCurrency || cur
                          )}{' '}
                          /{' '}
                          {formatCurrency(
                            dossierData.metrics.purchaseTotalDocument,
                            language,
                            dossierVehicle.purchaseCurrency || cur
                          )}
                        </strong>
                      </p>
                      <p>
                        Despesas Aquisição:{' '}
                        <strong className="font-mono">
                          {formatCurrency(
                            dossierData.metrics.purchaseExtraExpensesTotal,
                            language,
                            dossierVehicle.purchaseCurrency || cur
                          )}{' '}
                          (Total:{' '}
                          {formatCurrency(
                            dossierData.metrics.totalAcquisitionCost,
                            language,
                            dossierVehicle.purchaseCurrency || cur
                          )}
                          )
                        </strong>
                      </p>
                      <p>
                        Fatura / Pagamento:{' '}
                        <strong>
                          {dossierVehicle.purchaseInvoiceRef || '—'} ·{' '}
                          {dossierVehicle.purchasePaymentStatus
                            ? PURCHASE_PAYMENT_STATUS_LABELS[dossierVehicle.purchasePaymentStatus]
                            : '—'}
                        </strong>
                      </p>
                      {dossierData.metrics.pendingPurchaseBalance > 0 && (
                        <p className="text-amber-700 dark:text-amber-400">
                          Saldo a Pagar:{' '}
                          <strong className="font-mono">
                            {formatCurrency(
                              dossierData.metrics.pendingPurchaseBalance,
                              language,
                              dossierVehicle.purchaseCurrency || cur
                            )}
                          </strong>
                        </p>
                      )}
                      <p>
                        Classificação:{' '}
                        <strong>
                          {
                            VEHICLE_ACCOUNTING_CLASS_LABELS[
                              dossierData.metrics.accountingClassification
                            ]
                          }
                        </strong>
                      </p>
                      <p>
                        Mercado / Alvo Venda:{' '}
                        <strong className="font-mono">
                          {formatCurrency(dossierVehicle.marketValue || 0, language, cur)} /{' '}
                          {formatCurrency(dossierVehicle.salePrice || 0, language, cur)}
                        </strong>
                      </p>
                    </>
                  )}
                </div>

                <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <p className="font-semibold text-zinc-950 dark:text-[#D4AF37]">
                    Documentação, Revisão & GPS
                  </p>
                  <p>
                    DUA: <strong>{dossierVehicle.duaReference || '—'}</strong>
                    {dossierVehicle.duaExpiry ? ` · Val. ${dossierVehicle.duaExpiry}` : ''}
                  </p>
                  <p>
                    Seguro:{' '}
                    <strong>
                      {dossierVehicle.insuranceProvider || '—'} (
                      {dossierVehicle.insurancePolicyNumber || '—'}) · Val.{' '}
                      {dossierVehicle.insuranceExpiry || '—'}
                    </strong>
                  </p>
                  <p>
                    IPO (Inspeção): <strong>{dossierVehicle.inspectionExpiry || '—'}</strong>
                  </p>
                  <p>
                    IUC:{' '}
                    <strong>
                      {canViewFinancials
                        ? `${formatCurrency(dossierVehicle.iucAmount || 0, language, cur)} · `
                        : ''}
                      Val. {dossierVehicle.iucExpiry || '—'}
                    </strong>
                  </p>
                  {(dossierVehicle.tvdeLicenseNumber || dossierVehicle.tvdeLicenseExpiry) && (
                    <p>
                      TVDE:{' '}
                      <strong>
                        {dossierVehicle.tvdeLicenseNumber || '—'} · Val.{' '}
                        {dossierVehicle.tvdeLicenseExpiry || '—'}
                      </strong>
                    </p>
                  )}
                  <p>
                    Próx. Revisão:{' '}
                    <strong>
                      {dossierVehicle.nextServiceKm
                        ? `${formatNumber(dossierVehicle.nextServiceKm, language)} km`
                        : '—'}{' '}
                      · {dossierVehicle.nextServiceDate || '—'}
                    </strong>
                  </p>
                  <p className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#C6A15B]" /> GPS:{' '}
                    <strong>{dossierVehicle.gpsLocation?.address || 'Não registado'}</strong>
                  </p>
                  <p className="flex items-center gap-1">
                    <Key className="w-3.5 h-3.5 text-[#C6A15B]" /> Chaves:{' '}
                    <strong>
                      {dossierVehicle.keysAvailable ?? 2} · {dossierVehicle.keysNotes || '—'}
                    </strong>
                  </p>
                </div>

                {/* Plate History */}
                {(dossierVehicle.plateHistory || []).length > 0 && (
                  <div className="md:col-span-3 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <p className="font-semibold text-zinc-950 dark:text-white mb-2 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-[#C6A15B]" />
                      Histórico de Matrículas
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(dossierVehicle.plateHistory || []).map((ph, idx) => (
                        <div
                          key={`${ph.plate}_${idx}`}
                          className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                        >
                          <span className="font-mono font-semibold text-zinc-950 dark:text-white">
                            {ph.plate} ({ph.country})
                          </span>
                          <span className="text-zinc-500 ml-2">
                            {ph.fromDate} → {ph.toDate || 'Atual'}
                          </span>
                          {ph.reason ? (
                            <span className="text-zinc-500 ml-1.5">· {ph.reason}</span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(dossierVehicle.equipment || []).length > 0 && (
                  <div className="md:col-span-3 p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <p className="font-semibold text-zinc-950 dark:text-white mb-2">
                      Equipamentos & Acessórios
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(dossierVehicle.equipment || []).map((eq, i) => (
                        <span
                          key={`${eq}_${i}`}
                          className="px-2 py-0.5 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                        >
                          {eq}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MILEAGE LEDGER TAB */}
            {dossierTab === 'mileage' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[11px] text-zinc-500">Km na Compra</p>
                    <p className="font-mono font-bold text-sm mt-0.5">
                      {formatNumber(dossierVehicle.initialKm || 0, language)} km
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[11px] text-zinc-500">Km Atual Válido</p>
                    <p className="font-mono font-bold text-sm text-[#9A7732] dark:text-[#D4AF37] mt-0.5">
                      {formatNumber(dossierVehicle.currentKm, language)} km
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[11px] text-zinc-500">Total Percorrido na Frota</p>
                    <p className="font-mono font-bold text-sm mt-0.5">
                      +{formatNumber(dossierData.metrics.totalKmDrivenSincePurchase, language)} km
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[11px] text-zinc-500">Falta p/ Revisão</p>
                    <p className="font-mono font-bold text-sm mt-0.5">
                      {dossierVehicle.nextServiceKm
                        ? `${formatNumber(dossierVehicle.nextServiceKm - dossierVehicle.currentKm, language)} km`
                        : 'Não definido'}
                    </p>
                  </div>
                </div>

                {kmFeedback && (
                  <div
                    className={`px-3 py-2 rounded-lg border ${
                      kmFeedback.kind === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : kmFeedback.kind === 'warn'
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                          : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {kmFeedback.text}
                  </div>
                )}

                {canEdit && (
                  <form
                    onSubmit={handleAddMileageReading}
                    className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-zinc-950 dark:text-white">
                        Registar Nova Leitura / Correção / Substituição de Conta-Quilómetros
                      </p>
                      <button
                        type="button"
                        disabled={kmBusy}
                        onClick={handleCartrackSyncDossier}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#C6A15B]/50 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 cursor-pointer disabled:opacity-50"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        Sincronizar Cartrack
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className={labelCls}>Leitura (km) *</label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={kmInput}
                          onChange={(e) => setKmInput(e.target.value)}
                          placeholder={String(dossierVehicle.currentKm)}
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Origem</label>
                        <select
                          value={kmSource}
                          onChange={(e) => setKmSource(e.target.value as VehicleMileageSource)}
                          className={inputCls}
                        >
                          <option value="manual">Leitura Manual</option>
                          <option value="workshop">Oficina / Manutenção</option>
                          <option value="cartrack">Cartrack (Telemetria)</option>
                          <option value="odometer_correction">Correção Justificada</option>
                          <option value="odometer_replacement">Substituição de Conta-Quilómetros</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Data e Hora</label>
                        <input
                          type="datetime-local"
                          value={kmDateTime}
                          onChange={(e) => setKmDateTime(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Observações</label>
                        <input
                          value={kmNotes}
                          onChange={(e) => setKmNotes(e.target.value)}
                          placeholder="Ex.: Conferência semanal"
                          className={inputCls}
                        />
                      </div>

                      {(kmSource === 'odometer_correction' ||
                        kmSource === 'odometer_replacement') && (
                        <>
                          <div className="sm:col-span-3">
                            <label className={labelCls}>Justificação Obrigatória *</label>
                            <input
                              required
                              value={kmJustification}
                              onChange={(e) => setKmJustification(e.target.value)}
                              placeholder="Explique o motivo da correção ou substituição do quadrante..."
                              className={inputCls}
                            />
                          </div>
                          {kmSource === 'odometer_replacement' && (
                            <div>
                              <label className={labelCls}>Km Final Quadrante Antigo</label>
                              <input
                                type="number"
                                min={0}
                                value={kmPrevFinal}
                                onChange={(e) => setKmPrevFinal(e.target.value)}
                                placeholder={String(dossierVehicle.currentKm)}
                                className={`${inputCls} font-mono`}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={kmBusy}
                        className="px-4 py-1.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {kmBusy ? 'A registar...' : 'Registar Leitura'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Mileage History Ledger */}
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {dossierData.mileageSorted.length === 0 ? (
                    <p className="text-zinc-500 text-center py-6">
                      Sem leituras no histórico ainda. Novas leituras, checklists e oficina serão registadas automaticamente aqui.
                    </p>
                  ) : (
                    dossierData.mileageSorted.map((r) => (
                      <div
                        key={r.id}
                        className={`p-3 rounded-lg border ${
                          r.discrepancyFlag && r.reviewStatus === 'pending_review'
                            ? 'border-red-500/40 bg-red-500/5'
                            : 'border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-zinc-950 dark:text-white flex items-center gap-2">
                              <span className="font-mono">
                                {formatNumber(r.km, language)} km
                              </span>
                              <span className="text-[11px] font-normal text-zinc-500">
                                · {VEHICLE_MILEAGE_SOURCE_LABELS[r.source] || r.source}
                              </span>
                              {r.discrepancyFlag && r.reviewStatus === 'pending_review' && (
                                <span className="text-[10px] font-semibold text-red-600 dark:text-red-400">
                                  ⚠ DIVERGÊNCIA ({r.discrepancyDelta} km) — REVISÃO PENDENTE
                                </span>
                              )}
                              {r.reviewStatus === 'resolved' && r.justification && (
                                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                                  <CheckCircle2 className="w-3 h-3" /> Resolvida
                                </span>
                              )}
                            </p>
                            <p className="text-zinc-500 mt-0.5">
                              {r.dateTime.replace('T', ' ').slice(0, 16)} · Responsável: {r.recordedBy}
                              {r.referenceLabel ? ` · Ref.: ${r.referenceLabel}` : ''}
                              {r.notes ? ` · ${r.notes}` : ''}
                            </p>
                            {r.justification && (
                              <p className="text-zinc-600 dark:text-zinc-300 mt-0.5">
                                Justificação: <em>{r.justification}</em>
                              </p>
                            )}
                          </div>

                          {canEdit && r.discrepancyFlag && r.reviewStatus === 'pending_review' && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingReadingId(r.id);
                                setResolveJustification('');
                                setResolveApplyKm(false);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-500/40 text-red-700 dark:text-red-300 font-medium hover:bg-red-500/10 cursor-pointer"
                            >
                              Rever Divergência
                            </button>
                          )}
                        </div>

                        {resolvingReadingId === r.id && (
                          <div className="mt-2.5 pt-2.5 border-t border-red-500/20 space-y-2">
                            <input
                              value={resolveJustification}
                              onChange={(e) => setResolveJustification(e.target.value)}
                              placeholder="Justificação da revisão (ex.: erro de digitação no checklist / quadrante substituído)"
                              className={inputCls}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 text-zinc-700 dark:text-zinc-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={resolveApplyKm}
                                  onChange={(e) => setResolveApplyKm(e.target.checked)}
                                />
                                Aplicar {formatNumber(r.km, language)} km como nova quilometragem atual
                              </label>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setResolvingReadingId(null)}
                                  className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={kmBusy || !resolveJustification.trim()}
                                  onClick={() => handleResolveDiscrepancy(r.id)}
                                  className="px-3 py-1 rounded bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar Revisão
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* CONTRACTS */}
            {dossierTab === 'contracts' && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {dossierData.vContracts.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    Sem contratos registados para esta viatura.
                  </p>
                ) : (
                  dossierData.vContracts.map((ct) => {
                    const startKmVal = ct.startKm ?? 0;
                    const kmDriven =
                      ct.kmDriven !== undefined
                        ? ct.kmDriven
                        : ct.endKm !== undefined && ct.endKm >= startKmVal
                          ? ct.endKm - startKmVal
                          : undefined;
                    return (
                      <div
                        key={ct.id}
                        className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-semibold text-zinc-950 dark:text-white">
                            {ct.contractNumber} — {ct.clientName}
                          </p>
                          <p className="text-zinc-500">
                            {ct.startDate} → {ct.endDate} · Tipo: {ct.type} · Estado: {ct.status}
                            {kmDriven !== undefined
                              ? ` · Percorrido: ${formatNumber(kmDriven, language)} km (${formatNumber(startKmVal, language)} → ${formatNumber(ct.endKm ?? startKmVal, language)} km)`
                              : ''}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-zinc-950 dark:text-[#D4AF37]">
                          {formatCurrency(ct.totalValue, language, cur)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* INSPECTIONS */}
            {dossierTab === 'inspections' && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {dossierData.vInspections.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    Sem checklists digitais registados para esta viatura.
                  </p>
                ) : (
                  dossierData.vInspections.map((insp) => {
                    const vidCount =
                      (insp.walkaroundVideos?.length || 0) +
                      (insp.damageMarkers || []).reduce(
                        (s, d) => s + (d.media || []).filter((m) => m.kind === 'video').length,
                        0
                      );
                    return (
                      <div
                        key={insp.id}
                        className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-zinc-950 dark:text-white">
                            {insp.inspectionNumber} v{insp.version || 1} (
                            {insp.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'})
                            {insp.contractNumber ? ` · ${insp.contractNumber}` : ''}
                            {insp.kmDriven !== undefined && insp.inspectionType === 'return' ? (
                              <span className="ml-2 font-mono text-emerald-600 dark:text-emerald-400">
                                +{formatNumber(insp.kmDriven, language)} km
                              </span>
                            ) : null}
                            {insp.signedAt && (
                              <span className="ml-2 text-[10px] text-emerald-600">✓ Assinada</span>
                            )}
                          </p>
                          <p className="text-zinc-500">
                            {insp.dateTime?.replace('T', ' ')} · {insp.clientName || insp.driverName || '—'} · Odómetro{' '}
                            {formatNumber(insp.odometerKm, language)} km · Comb. {insp.fuelLevelPct}% ·{' '}
                            {insp.viewPhotos?.length || 0} fotos · {vidCount} vídeo(s)
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-amber-600 dark:text-amber-400">
                            {insp.damageMarkers.length} dano(s)
                          </span>
                          {onNavigateModule && (
                            <button
                              type="button"
                              onClick={() => {
                                setDossierVehicleId(null);
                                onNavigateModule('inspections', {
                                  action: 'open_id',
                                  inspectionId: insp.id,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 hover:bg-[#C6A15B]/20 text-[11px] font-semibold cursor-pointer"
                            >
                              Abrir / PDF
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* MAINTENANCE, BREAKDOWNS & CLAIMS */}
            {dossierTab === 'maintenance' && (
              <div className="space-y-3 max-h-80 overflow-y-auto text-xs">
                {dossierData.vMaint.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-semibold text-zinc-950 dark:text-white">{m.description}</p>
                      <p className="text-zinc-500">
                        {m.entryDate} · {m.workshop || 'Oficina'} ·{' '}
                        {m.kmAtService ? `${formatNumber(m.kmAtService, language)} km` : '—'} ·{' '}
                        {m.status}
                        {m.partsUsed?.length ? ` · ${m.partsUsed.length} peça(s)` : ''}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                      {canViewFinancials ? formatCurrency(m.cost, language, cur) : '•••'}
                    </span>
                  </div>
                ))}
                {dossierData.vClaims.map((cl) => (
                  <div
                    key={cl.id}
                    className="p-3 rounded-lg border border-red-500/30 bg-red-500/5 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-semibold text-zinc-950 dark:text-white">
                        Sinistro {cl.claimNumber} — {cl.insurerName}
                      </p>
                      <p className="text-zinc-500">
                        {cl.accidentDateTime} · {cl.driverOrClientName || '—'} · {cl.status}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                      {canViewFinancials ? formatCurrency(cl.estimatedRepairCost || 0, language, cur) : '•••'}
                    </span>
                  </div>
                ))}
                {dossierData.vMaint.length === 0 && dossierData.vClaims.length === 0 && (
                  <p className="text-zinc-500 py-6 text-center">
                    Sem ordens de oficina ou sinistros para esta viatura.
                  </p>
                )}
              </div>
            )}

            {/* DOCS & PRIVATE VAULT ATTACHMENTS */}
            {dossierTab === 'docs' && (
              <div className="space-y-4 text-xs">
                {attFeedback && (
                  <div
                    className={`px-3 py-2 rounded-lg border ${
                      attFeedback.kind === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {attFeedback.text}
                  </div>
                )}

                {canEdit && canAccessDocuments && (
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 space-y-2.5">
                    <p className="font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-[#C6A15B]" />
                      Anexar Documento Privado da Viatura (DUA, Seguro, IPO, IUC, TVDE
                      {canViewFinancials ? ', Fatura de Compra' : ''})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={attCategory}
                        onChange={(e) =>
                          setAttCategory(e.target.value as VehiclePrivateAttachment['category'])
                        }
                        className={inputCls}
                      >
                        {(
                          Object.entries(ATTACHMENT_CATEGORY_LABELS) as [
                            VehiclePrivateAttachment['category'],
                            string,
                          ][]
                        )
                          .filter(
                            ([k]) =>
                              canViewFinancials ||
                              (k !== 'purchase_invoice' && k !== 'purchase_expense')
                          )
                          .map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                      </select>
                      <input
                        value={attTitle}
                        onChange={(e) => setAttTitle(e.target.value)}
                        placeholder="Título opcional (ex.: Apólice 2026)"
                        className={inputCls}
                      />
                      <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer hover:opacity-90">
                        <Upload className="w-3.5 h-3.5" />
                        {attBusy ? 'A guardar...' : 'Carregar PDF / Imagem'}
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          disabled={attBusy}
                          onChange={handleUploadPrivateAttachment}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* Private Attachments List */}
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {dossierData.vAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-zinc-950 dark:text-white flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-[#C6A15B]" />
                          {att.title}
                          <span className="text-[10px] font-normal text-zinc-500">
                            ({ATTACHMENT_CATEGORY_LABELS[att.category]})
                          </span>
                        </p>
                        <p className="text-zinc-500">
                          {att.fileName} · Carregado em {att.uploadedAt.slice(0, 10)} por{' '}
                          {att.uploadedBy}
                        </p>
                      </div>
                      {canAccessDocuments && (
                        <button
                          type="button"
                          onClick={() => handleOpenAttachment(att)}
                          className="px-2.5 py-1 rounded-lg border border-[#C6A15B]/50 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 font-medium cursor-pointer"
                        >
                          Visualizar
                        </button>
                      )}
                    </div>
                  ))}

                  {dossierData.vDocs.map((d) => (
                    <div
                      key={d.id}
                      className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex justify-between"
                    >
                      <div>
                        <p className="font-semibold text-zinc-950 dark:text-white">{d.title}</p>
                        <p className="text-zinc-500">
                          {d.documentNumber || '—'} · {d.provider || ''}
                        </p>
                      </div>
                      <span className="font-mono text-zinc-600 dark:text-zinc-300">
                        Val.: {d.expiryDate}
                      </span>
                    </div>
                  ))}

                  {dossierData.vEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-lg border border-red-500/20 bg-red-500/5 flex justify-between"
                    >
                      <div>
                        <p className="font-semibold text-zinc-950 dark:text-white">
                          {ev.eventType === 'fine' ? 'Multa' : 'Sinistro'}: {ev.title}
                        </p>
                        <p className="text-zinc-500">
                          {ev.date} · {ev.clientName} · {ev.status}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                        {formatCurrency(ev.amount, language, cur)}
                      </span>
                    </div>
                  ))}

                  {dossierData.vAttachments.length === 0 &&
                    dossierData.vDocs.length === 0 &&
                    dossierData.vEvents.length === 0 && (
                      <p className="text-zinc-500 text-center py-6">
                        Sem documentos ou ocorrências registados.
                      </p>
                    )}
                </div>

                {/* Inline Secure Attachment Preview */}
                {viewingAttachment && (
                  <div className="p-3 rounded-xl border border-[#C6A15B]/40 bg-zinc-50 dark:bg-zinc-950 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-zinc-950 dark:text-white">
                        Pré-visualização Segura — {viewingAttachment.title} ({viewingAttachment.fileName})
                      </p>
                      <div className="flex items-center gap-2">
                        <a
                          href={viewingAttachment.dataUrl}
                          download={viewingAttachment.fileName}
                          className="text-[#9A7732] dark:text-[#D4AF37] hover:underline font-medium"
                        >
                          Descarregar
                        </a>
                        <button
                          type="button"
                          onClick={() => setViewingAttachment(null)}
                          className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    {viewingAttachment.mimeType.startsWith('image/') &&
                    isSafeImageSrc(viewingAttachment.dataUrl) ? (
                      <img
                        src={viewingAttachment.dataUrl}
                        alt={viewingAttachment.title}
                        className="max-h-72 mx-auto rounded-lg border border-zinc-200 dark:border-zinc-800"
                      />
                    ) : (
                      <iframe
                        src={viewingAttachment.dataUrl}
                        title={viewingAttachment.title}
                        className="w-full h-72 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {/* MOVEMENTS */}
            {dossierTab === 'movements' && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {dossierData.vMovements.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    Sem movimentos operacionais registados ainda.
                  </p>
                ) : (
                  dossierData.vMovements.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-zinc-950 dark:text-white">
                          {m.movementType.toUpperCase()} · {m.clientName || 'Operação Interna'}
                        </p>
                        <p className="text-zinc-500">
                          {m.dateTime} · {m.location || '—'} · {m.notes || ''}
                        </p>
                      </div>
                      <span className="font-mono text-zinc-700 dark:text-zinc-300">
                        {m.km !== undefined ? `${formatNumber(m.km, language)} km` : '—'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TVDE ASSIGNMENTS */}
            {dossierTab === 'tvde' && (
              <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                {dossierData.vAssignments.length === 0 ? (
                  <p className="text-zinc-500 text-center py-6">
                    Sem associações de motoristas TVDE.
                  </p>
                ) : (
                  dossierData.vAssignments.map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex justify-between"
                    >
                      <div>
                        <p className="font-semibold text-zinc-950 dark:text-white">
                          {a.driverName}
                        </p>
                        <p className="text-zinc-500">
                          Início: {a.startDateTime} · Fim: {a.endDateTime || 'Ativo'}
                        </p>
                      </div>
                      <span className="font-mono text-[#9A7732] dark:text-[#D4AF37]">
                        {a.active ? 'Ativo' : 'Encerrado'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* MEDIA GALLERY */}
            {dossierTab === 'media' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(dossierVehicle.media || []).length === 0 ? (
                  <p className="col-span-full text-xs text-zinc-500 text-center py-6">
                    Sem fotografias ou vídeos anexados a esta viatura.
                  </p>
                ) : (
                  (dossierVehicle.media || []).map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                    >
                      {m.kind === 'photo' && isSafeImageSrc(m.url) ? (
                        <img src={m.url} alt={m.title} className="w-full h-28 object-cover" />
                      ) : (
                        <a
                          href={m.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-28 flex flex-col items-center justify-center text-xs text-[#9A7732] dark:text-[#D4AF37] hover:underline"
                        >
                          <Video className="w-6 h-6 mb-1" />
                          Ver Vídeo
                        </a>
                      )}
                      <p className="p-2 text-[11px] truncate text-zinc-700 dark:text-zinc-300">
                        {m.title}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {dossierTab === 'audit' && (
              <RecordAuditHistoryTab
                module="vehicles"
                recordId={dossierVehicle.id}
                recordLabel={`${dossierVehicle.plate} (${dossierVehicle.brand} ${dossierVehicle.model})`}
                vehiclePlate={dossierVehicle.plate}
                legacyMeta={{
                  updatedByName: dossierVehicle.updatedByName,
                  updatedBy: dossierVehicle.updatedBy,
                  updatedAt: dossierVehicle.updatedAt,
                  createdAt: dossierVehicle.createdAt,
                }}
              />
            )}

            <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex flex-wrap gap-2">
                {hasPermission('maintenance', 'create') && (
                  <button
                    type="button"
                    onClick={() => {
                      const v = dossierVehicle;
                      setDossierVehicleId(null);
                      onNavigateModule?.('maintenance', {
                        vehicleId: v.id,
                        plate: v.plate,
                        sourceOrigin: 'fleet',
                        openNew: '1',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50/70 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-950/50 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Abrir Ordem de Oficina
                  </button>
                )}
                {canEdit &&
                  hasPermission('vehicle_sales', 'create') &&
                  dossierVehicle.status !== 'for_sale' &&
                  dossierVehicle.status !== 'sold' && (
                    <button
                      type="button"
                      onClick={() => openTransferModal(dossierVehicle)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-violet-300 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-950/30 text-violet-800 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-950/50 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Transferir para Seminovos
                    </button>
                  )}
              </div>
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const v = dossierVehicle;
                      setDossierVehicleId(null);
                      openEdit(v);
                    }}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                  >
                    Editar Ficha Completa
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDossierVehicleId(null);
                    setViewingAttachment(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                >
                  {t.close}
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(transferModalVehicle)}
        onClose={() => setTransferModalVehicle(null)}
        title="Transferir Viatura para Seminovos"
        size="lg"
      >
        {transferModalVehicle && (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">Matrícula</p>
                <p className="font-semibold text-zinc-900 dark:text-white mt-0.5">
                  {transferModalVehicle.plate}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">VIN / Chassis</p>
                <p className="font-mono text-zinc-800 dark:text-zinc-200 mt-0.5 truncate">
                  {transferModalVehicle.vin || '—'}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">Quilometragem</p>
                <p className="font-semibold text-zinc-900 dark:text-white mt-0.5">
                  {formatNumber(transferModalVehicle.currentKm || 0, language)} km
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-zinc-500">Estado Atual</p>
                <p className="font-semibold text-zinc-900 dark:text-white mt-0.5">
                  {VEHICLE_STATUS_OPTIONS.find((s) => s.value === transferModalVehicle.status)?.label ||
                    transferModalVehicle.status}
                </p>
              </div>
            </div>

            {transferValidation && !transferValidation.allowed && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-4 space-y-2.5">
                <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold">
                      Transferência bloqueada — existem registos impeditivos ativos
                    </p>
                    <p className="text-[11px] opacity-90 mt-0.5">
                      Resolva ou encerre os registos abaixo antes de transferir a viatura para o stock de Seminovos.
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {transferValidation.impediments.map((imp) => (
                    <div
                      key={`${imp.code}-${imp.recordId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white dark:bg-zinc-950 border border-rose-200 dark:border-rose-900/60 px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {imp.recordLabel}
                        </p>
                        <p className="text-[11px] text-rose-700 dark:text-rose-300">{imp.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTransferModalVehicle(null);
                          setDossierVehicleId(null);
                          onNavigateModule?.(imp.targetModule, undefined, imp.recordId);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Abrir registo
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Data de Transferência *
                </label>
                <input
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Estado Inicial em Seminovos *
                </label>
                <select
                  value={transferInitialStatus}
                  onChange={(e) =>
                    setTransferInitialStatus(e.target.value as 'preparing' | 'available')
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
                >
                  <option value="preparing">Em preparação (oficina / estética / inspeção)</option>
                  <option value="available">Disponível para venda (pronta a anunciar)</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Motivo da Transferência *
                </label>
                <input
                  type="text"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="Ex.: Renovação de frota após 36 meses ou 120.000 km"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
                />
              </div>
              {canViewFinancials && (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Preço Pedido Inicial (€)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={transferAskingPrice}
                      onChange={(e) => setTransferAskingPrice(e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Preço Mínimo Autorizado (€)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={transferMinPrice}
                      onChange={(e) => setTransferMinPrice(e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
                    />
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transferReclass}
                    onChange={(e) => setTransferReclass(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  Assinalar reclassificação contabilística (Ativo Fixo Tangível → Inventário para Venda) para validação financeira
                </label>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3 text-[11px] text-zinc-600 dark:text-zinc-400">
              Esta operação reutiliza o mesmo registo interno da viatura — preservando compra, fornecedor, contratos anteriores, vistorias, documentos e manutenções — remove automaticamente a viatura da lista de aluguer e bloqueia novas reservas de locação enquanto estiver em Seminovos.
            </div>

            {transferFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  transferFeedback.ok
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900'
                    : 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900'
                }`}
              >
                {transferFeedback.msg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setTransferModalVehicle(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  transferBusy ||
                  !transferReason.trim() ||
                  Boolean(transferValidation && !transferValidation.allowed)
                }
                onClick={handleConfirmTransferToSeminovos}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-40 cursor-pointer"
              >
                {transferBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirmar Transferência
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== MODAL: TRANSFERIR OU EMPRESTAR VIATURA ENTRE EMPRESAS ==================== */}
      <Modal
        open={Boolean(companyTransferVehicle)}
        onClose={() => setCompanyTransferVehicle(null)}
        title={
          companyTransferVehicle
            ? `Empresas · Emprestar / Transferir — ${companyTransferVehicle.plate}`
            : 'Emprestar ou Transferir Viatura'
        }
        subtitle="Partilhe ou transfira viaturas entre empresas do grupo preservando sempre o registo do proprietário legal."
        size="lg"
      >
        {companyTransferVehicle && (
          <form onSubmit={handleSubmitCompanyTransfer} className="space-y-4 text-xs">
            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="text-[10px] text-zinc-500">Viatura</p>
                <p className="font-mono font-bold text-zinc-950 dark:text-white">
                  {companyTransferVehicle.plate} · {companyTransferVehicle.brand} {companyTransferVehicle.model}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Proprietário Legal Atual</p>
                <p className="font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                  {companyTransferVehicle.ownerCompanyName ||
                    visibleCompanies.find((c) => c.id === (companyTransferVehicle.ownerCompanyId || companyTransferVehicle.companyId))?.companyName ||
                    activeCompany.companyName}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Posse Operacional</p>
                <p className="font-medium text-zinc-800 dark:text-zinc-200">
                  {companyTransferVehicle.custodyStatus === 'loaned'
                    ? `Emprestada para ${companyTransferVehicle.loanedToCompanyName || 'outra empresa'}`
                    : visibleCompanies.find((c) => c.id === companyTransferVehicle.companyId)?.companyName ||
                      activeCompany.companyName}
                </p>
              </div>
            </div>

            {/* Mode Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCompanyTransferMode('loan');
                  setCompanyTransferKeepOwner(true);
                  setCompanyTransferReason('Empréstimo temporário entre empresas do grupo');
                }}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  companyTransferMode === 'loan'
                    ? 'border-[#C6A15B] bg-[#C6A15B]/10 text-zinc-950 dark:text-white'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                }`}
              >
                <p className="font-semibold">Emprestar Viatura</p>
                <p className="text-[10px] opacity-80 mt-0.5">
                  A empresa destino utiliza a viatura, mas o proprietário legal continua a ser a empresa dona.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCompanyTransferMode('transfer');
                  setCompanyTransferReason('Transferência de frota entre empresas do grupo');
                }}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  companyTransferMode === 'transfer'
                    ? 'border-[#C6A15B] bg-[#C6A15B]/10 text-zinc-950 dark:text-white'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                }`}
              >
                <p className="font-semibold">Transferir Definitivamente</p>
                <p className="text-[10px] opacity-80 mt-0.5">
                  Move a viatura para a frota da empresa destino (com opção de manter ou alterar proprietário).
                </p>
              </button>

              <button
                type="button"
                disabled={companyTransferVehicle.custodyStatus !== 'loaned'}
                onClick={() => {
                  setCompanyTransferMode('return');
                  setCompanyTransferReason('Devolução à empresa proprietária');
                }}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-40 ${
                  companyTransferMode === 'return'
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                }`}
              >
                <p className="font-semibold">Devolver à Proprietária</p>
                <p className="text-[10px] opacity-80 mt-0.5">
                  Encerra o empréstimo ativo e regressa a viatura à empresa proprietária.
                </p>
              </button>
            </div>

            {companyTransferMode !== 'return' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={labelCls}>Empresa de Destino *</label>
                  <select
                    required
                    value={companyTransferTargetId}
                    onChange={(e) => setCompanyTransferTargetId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Selecionar empresa...</option>
                    {visibleCompanies
                      .filter((c) => c.id !== (companyTransferVehicle.companyId || activeCompany.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.companyName || c.tradeName}
                          {c.taxId ? ` (NIF ${c.taxId})` : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className={labelCls}>
                    {companyTransferMode === 'loan' ? 'Data de Início do Empréstimo *' : 'Data da Transferência *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={companyTransferDate}
                    onChange={(e) => setCompanyTransferDate(e.target.value)}
                    className={inputCls}
                  />
                </div>

                {companyTransferMode === 'loan' ? (
                  <div>
                    <label className={labelCls}>Previsão de Devolução (opcional)</label>
                    <input
                      type="date"
                      value={companyTransferReturnDate}
                      onChange={(e) => setCompanyTransferReturnDate(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                ) : (
                  <div>
                    <label className={labelCls}>Quilometragem Atual (km)</label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={companyTransferKm}
                        onChange={(e) => setCompanyTransferKm(e.target.value)}
                        className={`${inputCls} font-mono flex-1`}
                      />
                      <button
                        type="button"
                        disabled={companyTransferKmSyncBusy}
                        onClick={handleFetchCartrackKmForTransfer}
                        className="px-2.5 py-2 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/10 hover:bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] font-medium whitespace-nowrap flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        title="Buscar quilometragem atual via Cartrack (API ou extratos importados)"
                      >
                        {companyTransferKmSyncBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        Cartrack
                      </button>
                    </div>
                    {companyTransferKmNote && (
                      <p
                        className={`mt-1 text-[10px] ${
                          companyTransferKmNote.kind === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {companyTransferKmNote.text}
                      </p>
                    )}
                  </div>
                )}

                {companyTransferMode === 'loan' && (
                  <div>
                    <label className={labelCls}>Quilometragem na Entrega (km)</label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={companyTransferKm}
                        onChange={(e) => setCompanyTransferKm(e.target.value)}
                        className={`${inputCls} font-mono flex-1`}
                      />
                      <button
                        type="button"
                        disabled={companyTransferKmSyncBusy}
                        onClick={handleFetchCartrackKmForTransfer}
                        className="px-2.5 py-2 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/10 hover:bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] font-medium whitespace-nowrap flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        title="Buscar quilometragem atual via Cartrack (API ou extratos importados)"
                      >
                        {companyTransferKmSyncBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        Cartrack
                      </button>
                    </div>
                    {companyTransferKmNote && (
                      <p
                        className={`mt-1 text-[10px] ${
                          companyTransferKmNote.kind === 'ok'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {companyTransferKmNote.text}
                      </p>
                    )}
                  </div>
                )}

                <div className={companyTransferMode === 'loan' ? '' : 'sm:col-span-2'}>
                  <label className={labelCls}>Motivo *</label>
                  <input
                    required
                    value={companyTransferReason}
                    onChange={(e) => setCompanyTransferReason(e.target.value)}
                    placeholder="Ex.: Reforço de frota TVDE / Substituição temporária"
                    className={inputCls}
                  />
                </div>

                {companyTransferMode === 'transfer' && (
                  <div className="sm:col-span-2">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={companyTransferKeepOwner}
                        onChange={(e) => setCompanyTransferKeepOwner(e.target.checked)}
                        className="rounded border-zinc-300"
                      />
                      <span>
                        Manter o proprietário legal atual ({companyTransferVehicle.ownerCompanyName || activeCompany.companyName}) — desmarque apenas se a propriedade legal também mudar.
                      </span>
                    </label>
                  </div>
                )}
              </div>
            )}

            {companyTransferMode === 'return' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Data de Devolução *</label>
                  <input
                    type="date"
                    required
                    value={companyTransferDate}
                    onChange={(e) => setCompanyTransferDate(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Quilometragem na Devolução (km)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      value={companyTransferKm}
                      onChange={(e) => setCompanyTransferKm(e.target.value)}
                      className={`${inputCls} font-mono flex-1`}
                    />
                    <button
                      type="button"
                      disabled={companyTransferKmSyncBusy}
                      onClick={handleFetchCartrackKmForTransfer}
                      className="px-2.5 py-2 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/10 hover:bg-[#C6A15B]/20 text-[#9A7732] dark:text-[#D4AF37] font-medium whitespace-nowrap flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      title="Buscar quilometragem atual via Cartrack (API ou extratos importados)"
                    >
                      {companyTransferKmSyncBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Cartrack
                    </button>
                  </div>
                  {companyTransferKmNote && (
                    <p
                      className={`mt-1 text-[10px] ${
                        companyTransferKmNote.kind === 'ok'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {companyTransferKmNote.text}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className={labelCls}>Observações</label>
              <input
                value={companyTransferNotes}
                onChange={(e) => setCompanyTransferNotes(e.target.value)}
                placeholder="Ex.: Entregue com 2 chaves, Via Verde e documentos no porta-luvas"
                className={inputCls}
              />
            </div>

            {/* History of Inter-Company Transfers & Loans */}
            {(companyTransferVehicle.interCompanyTransfers || []).length > 0 && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                <p className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                  Histórico de Empréstimos & Transferências entre Empresas
                </p>
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {[...(companyTransferVehicle.interCompanyTransfers || [])]
                    .reverse()
                    .map((tr) => (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-zinc-100 dark:border-zinc-800/80 last:border-0"
                      >
                        <div>
                          <span className="font-mono text-zinc-500 mr-1.5">{tr.date}</span>
                          <span className="font-semibold text-zinc-900 dark:text-white">
                            {tr.type === 'loan'
                              ? 'Empréstimo'
                              : tr.type === 'return'
                                ? 'Devolução'
                                : 'Transferência'}
                          </span>
                          <span className="text-zinc-600 dark:text-zinc-400">
                            {' '}· {tr.fromCompanyName} → {tr.toCompanyName}
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-500 shrink-0">
                          {tr.kmAtTransfer ? `${formatNumber(tr.kmAtTransfer, language)} km` : ''}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {companyTransferFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  companyTransferFeedback.ok
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900'
                    : 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900'
                }`}
              >
                {companyTransferFeedback.msg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setCompanyTransferVehicle(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={companyTransferBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-40 cursor-pointer"
              >
                {companyTransferBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {companyTransferMode === 'return'
                  ? 'Confirmar Devolução'
                  : companyTransferMode === 'loan'
                    ? 'Confirmar Empréstimo'
                    : 'Confirmar Transferência'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <VehicleDocumentImportModal
        open={docImportModalOpen}
        onClose={() => setDocImportModalOpen(false)}
        currentVehicle={form}
        onApplyPatch={(patch, appliedLabels) => {
          setForm((prev) => ({
            ...prev,
            ...patch,
            // Hard safety lock: never overwrite operational mileage or purchase value
            currentKm: prev.currentKm,
            purchasePrice: prev.purchasePrice,
          }));
          setLookupFeedback({
            ok: true,
            msg: `Campos atualizados com origem registada (${appliedLabels.join(', ')}). Quilometragem e valor de compra preservados.`,
          });
        }}
      />
    </div>
  );
};
