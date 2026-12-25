import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  Download,
  Eye,
  FileText,
  Globe,
  History,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { useErp } from '../context/ErpContext';
import { exportSeminovosSalePDF } from '../lib/exportUtils';
import { formatSaveError } from '../lib/firebase';
import { formatCurrency } from '../lib/format';
import {
  SEMINOVOS_STATE_META,
  SeminovosCanonicalState,
  SeminovosFinancialSummary,
  computeDaysInStock,
  computeSeminovosFinancials,
  isActiveSeminovosDeal,
  normalizeSeminovosState,
  validateReturnToFleet,
} from '../lib/seminovosEngine';
import {
  ModuleId,
  PaymentMethod,
  Vehicle,
  VehicleSaleDeal,
  VehicleSaleInstallment,
  VehicleSaleProposal,
  VehicleSaleStatus,
  VehicleSaleWarrantyType,
} from '../types/erp';

interface VehicleSalesModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const CANONICAL_TABS: Array<{ id: 'all' | SeminovosCanonicalState; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'preparing', label: 'Em preparação' },
  { id: 'available', label: 'Disponível para venda' },
  { id: 'reserved', label: 'Reservada para venda' },
  { id: 'sold', label: 'Vendida' },
];

const TONE_BADGE: Record<'amber' | 'emerald' | 'blue' | 'zinc', string> = {
  amber: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  emerald: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  blue: 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  zinc: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

const WARRANTY_OPTIONS: Array<{ value: VehicleSaleWarrantyType; label: string; months: number }> = [
  { value: 'legal_18m', label: 'Garantia Legal Mútuo Acordo (18 meses)', months: 18 },
  { value: 'legal_36m', label: 'Garantia Legal Consumidor (36 meses)', months: 36 },
  { value: 'commercial_12m', label: 'Garantia Comercial (12 meses)', months: 12 },
  { value: 'commercial_24m', label: 'Garantia Comercial (24 meses)', months: 24 },
  { value: 'b2b_no_warranty', label: 'Venda B2B / Comerciante (Sem Garantia)', months: 0 },
  { value: 'damaged_as_is', label: 'No Estado em Que Se Encontra / Salvado', months: 0 },
];

const RECLASS_LABELS: Record<string, { label: string; cls: string }> = {
  pending_review: {
    label: 'Reclassificação Pendente',
    cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  },
  validated: {
    label: 'Reclassificação Validada',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  },
  not_required: {
    label: 'Sem Reclassificação',
    cls: 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700',
  },
};

interface EnrichedSeminovoRow {
  id: string;
  deal: VehicleSaleDeal;
  vehicle?: Vehicle;
  canonicalState: SeminovosCanonicalState;
  daysInStock: number;
  financials: SeminovosFinancialSummary;
  isPublishedOnSite: boolean;
}

type FormState = Omit<VehicleSaleDeal, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

const emptyForm = (nextNum: string): FormState => ({
  dealNumber: nextNum,
  vehicleId: '',
  vehiclePlate: '',
  vehicleLabel: '',
  vin: '',
  stockEntryDate: new Date().toISOString().slice(0, 10),
  purchasePrice: 0,
  purchaseSupplier: '',
  preparationCost: 0,
  repairsCost: 0,
  transportCost: 0,
  legalizationCost: 0,
  otherCosts: 0,
  totalCost: 0,
  targetMarginPct: 18,
  askingPrice: 0,
  minAuthorizedPrice: 0,
  bookValue: 0,
  agreedSalePrice: 0,
  buyerClientId: '',
  buyerName: '',
  buyerNif: '',
  buyerPhone: '',
  buyerEmail: '',
  hasTradeIn: false,
  tradeInPlate: '',
  tradeInModel: '',
  tradeInValue: 0,
  proposals: [],
  reservationDate: '',
  reservationDeposit: 0,
  paymentMode: 'cash_transfer',
  financingEntity: '',
  financingApprovedAmount: 0,
  financingDownPayment: 0,
  installmentsCount: 0,
  installments: [],
  contractNumber: '',
  warrantyType: 'legal_18m',
  warrantyMonths: 18,
  warrantyEndDate: '',
  deliveryDate: '',
  deliveryKm: 0,
  ownershipTransferStatus: 'pending',
  ownershipTransferDate: '',
  ownershipTransferRef: '',
  salespersonName: '',
  commissionRatePct: 2,
  commissionAmount: 0,
  grossProfit: 0,
  netProfit: 0,
  marginRealizedPct: 0,
  status: 'preparing',
  linkedMaintenanceIds: [],
  linkedExpenseTransactionIds: [],
  linkedSupplierInvoiceIds: [],
  accountingReclassStatus: 'pending_review',
  notes: '',
});

export const VehicleSalesModule: React.FC<VehicleSalesModuleProps> = ({
  initialFilter,
  highlightId,
  onNavigateModule,
}) => {
  const {
    vehicleSales,
    vehicles,
    clients,
    bankAccounts,
    maintenances,
    transactions,
    supplierInvoices,
    websiteConfig,
    activeCompany,
    userProfile,
    hasPermission,
    saveVehicleSaleDeal,
    recordVehicleSaleInstallmentPayment,
    generateSaleContractFromDeal,
    confirmSeminovosSaleIdempotent,
    returnVehicleFromSeminovosToFleet,
    toggleSeminovosWebsiteListing,
    deleteVehicleSaleDeal,
  } = useErp();

  const canCreate = hasPermission('vehicle_sales', 'create');
  const canEdit = hasPermission('vehicle_sales', 'edit');
  const canDelete = hasPermission('vehicle_sales', 'delete');
  const canViewFinancials = hasPermission('vehicle_sales', 'view_financials');
  const canApprove = hasPermission('vehicle_sales', 'approve');
  const canManageWebsite = hasPermission('website', 'edit') || canEdit;
  const currency = activeCompany.currency || 'EUR';

  const [stateFilter, setStateFilter] = useState<'all' | SeminovosCanonicalState>(
    (initialFilter?.state as 'all' | SeminovosCanonicalState) || 'all'
  );
  const [brandFilter, setBrandFilter] = useState('all');
  const [modelSearch, setModelSearch] = useState(initialFilter?.plate || '');
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [minDaysFilter, setMinDaysFilter] = useState('');

  const [detailDealId, setDetailDealId] = useState<string | null>(highlightId || null);
  const [detailTab, setDetailTab] = useState<'overview' | 'prep' | 'sale' | 'history' | 'audit'>('overview');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm('VDA-2026-001'));
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  const [newPropBuyer, setNewPropBuyer] = useState('');
  const [newPropPrice, setNewPropPrice] = useState('');
  const [newPropNotes, setNewPropNotes] = useState('');

  const [returnDeal, setReturnDeal] = useState<VehicleSaleDeal | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnBusy, setReturnBusy] = useState(false);

  const [webDeal, setWebDeal] = useState<VehicleSaleDeal | null>(null);
  const [webPublicPrice, setWebPublicPrice] = useState('');
  const [webDescription, setWebDescription] = useState('');
  const [webSelectedPhotos, setWebSelectedPhotos] = useState<string[]>([]);
  const [webBusy, setWebBusy] = useState(false);

  const [payDeal, setPayDeal] = useState<VehicleSaleDeal | null>(null);
  const [payInstId, setPayInstId] = useState<string | null>(null);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bank_transfer');
  const [payBankId, setPayBankId] = useState('');

  useEffect(() => {
    if (highlightId) setDetailDealId(highlightId);
  }, [highlightId]);

  const saleTemplates = useMemo(
    () =>
      (activeCompany.contractTemplates || []).filter(
        (tpl) =>
          tpl.active !== false &&
          (tpl.type === 'sale_warranty' ||
            tpl.type === 'sale_b2b' ||
            tpl.type === 'sale_commercial_warranty' ||
            tpl.type === 'pro_resale' ||
            tpl.name.toLowerCase().includes('venda'))
      ),
    [activeCompany.contractTemplates]
  );

  const vehicleMap = useMemo(() => {
    const map = new Map<string, Vehicle>();
    vehicles.forEach((v) => map.set(v.id, v));
    return map;
  }, [vehicles]);

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    vehicleSales.forEach((s) => {
      const v = vehicleMap.get(s.vehicleId);
      if (v?.brand) set.add(v.brand);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [vehicleSales, vehicleMap]);

  const nextDealNumber = useMemo(() => {
    const yr = new Date().getFullYear();
    return `VDA-${yr}-${String(vehicleSales.length + 1).padStart(3, '0')}`;
  }, [vehicleSales.length]);

  const enrichedDeals: EnrichedSeminovoRow[] = useMemo(() => {
    return vehicleSales
      .filter((d) => !d.deletedAt && d.status !== 'cancelled' && !d.returnedToFleetAt)
      .map((deal) => {
        const vehicle = vehicleMap.get(deal.vehicleId);
        const canonicalState = normalizeSeminovosState(deal.status);
        const daysInStock = computeDaysInStock(
          deal.transferDate || deal.stockEntryDate,
          canonicalState === 'sold' ? deal.deliveryDate || deal.saleConfirmedAt?.slice(0, 10) : undefined
        );
        const financials = computeSeminovosFinancials({
          deal,
          vehicle,
          maintenances,
          transactions,
          supplierInvoices,
          canViewFinancials,
        });
        const listing = websiteConfig.listings?.find(
          (l) => l.vehicleId === deal.vehicleId && (l.categories || []).includes('sale')
        );
        return {
          id: deal.id,
          deal,
          vehicle,
          canonicalState,
          daysInStock,
          financials,
          isPublishedOnSite: Boolean(listing?.published || deal.publishedOnWebsite),
        };
      });
  }, [vehicleSales, vehicleMap, maintenances, transactions, supplierInvoices, canViewFinancials, websiteConfig.listings]);

  const filtered = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const minP = minPriceFilter ? Number(minPriceFilter) : null;
    const maxP = maxPriceFilter ? Number(maxPriceFilter) : null;
    const minD = minDaysFilter ? Number(minDaysFilter) : null;

    return enrichedDeals.filter((row) => {
      if (stateFilter !== 'all' && row.canonicalState !== stateFilter) return false;
      if (brandFilter !== 'all' && (row.vehicle?.brand || '') !== brandFilter) return false;
      if (q) {
        const hay = `${row.deal.dealNumber} ${row.deal.vehiclePlate} ${row.deal.vehicleLabel} ${row.vehicle?.brand || ''} ${row.vehicle?.model || ''} ${row.deal.buyerName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const price = row.financials.effectiveSalePrice || row.financials.askingPrice;
      if (minP !== null && price < minP) return false;
      if (maxP !== null && price > maxP) return false;
      if (minD !== null && row.daysInStock < minD) return false;
      return true;
    });
  }, [enrichedDeals, stateFilter, brandFilter, modelSearch, minPriceFilter, maxPriceFilter, minDaysFilter]);

  const kpis = useMemo(() => {
    const active = enrichedDeals.filter((r) => isActiveSeminovosDeal(r.deal) && r.canonicalState !== 'sold');
    const preparing = enrichedDeals.filter((r) => r.canonicalState === 'preparing').length;
    const available = enrichedDeals.filter((r) => r.canonicalState === 'available').length;
    const reserved = enrichedDeals.filter((r) => r.canonicalState === 'reserved').length;
    const sold = enrichedDeals.filter((r) => r.canonicalState === 'sold');
    const stockCapital = active.reduce((acc, r) => acc + (r.financials.totalCostBasis || 0), 0);
    const salesRevenue = sold.reduce(
      (acc, r) => acc + (r.financials.effectiveSalePrice || r.financials.askingPrice),
      0
    );
    const totalEstimatedMargin = sold.reduce((acc, r) => acc + (r.financials.estimatedMargin || 0), 0);
    const avgDays =
      active.length > 0
        ? Math.round(active.reduce((acc, r) => acc + r.daysInStock, 0) / active.length)
        : 0;
    return {
      activeCount: active.length,
      preparing,
      available,
      reserved,
      soldCount: sold.length,
      stockCapital,
      salesRevenue,
      totalEstimatedMargin,
      avgDays,
    };
  }, [enrichedDeals]);

  const detailRow = useMemo(
    () => (detailDealId ? enrichedDeals.find((r) => r.deal.id === detailDealId) || null : null),
    [detailDealId, enrichedDeals]
  );

  const liveCalc = useMemo(() => {
    const totalCost =
      Math.round(
        ((Number(form.purchasePrice) || 0) +
          (Number(form.preparationCost) || 0) +
          (Number(form.repairsCost) || 0) +
          (Number(form.transportCost) || 0) +
          (Number(form.legalizationCost) || 0) +
          (Number(form.otherCosts) || 0)) *
          100
      ) / 100;
    const suggestedAsking =
      totalCost > 0
        ? Math.round(totalCost * (1 + (Number(form.targetMarginPct) || 0) / 100) * 100) / 100
        : 0;
    const salePrice =
      Number(form.agreedSalePrice) > 0
        ? Number(form.agreedSalePrice)
        : Number(form.askingPrice) || suggestedAsking;
    const commissionAmount =
      Math.round(((salePrice * (Number(form.commissionRatePct) || 0)) / 100) * 100) / 100;
    const grossProfit = Math.round((salePrice - totalCost) * 100) / 100;
    const netProfit = Math.round((grossProfit - commissionAmount) * 100) / 100;
    const marginPct = salePrice > 0 ? Math.round((netProfit / salePrice) * 1000) / 10 : 0;
    return { totalCost, suggestedAsking, salePrice, commissionAmount, grossProfit, netProfit, marginPct };
  }, [form]);

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm(nextDealNumber));
    setModalOpen(true);
  };

  const openEdit = (deal: VehicleSaleDeal) => {
    setEditingId(deal.id);
    setForm({
      ...emptyForm(deal.dealNumber),
      ...deal,
      proposals: deal.proposals || [],
      installments: deal.installments || [],
      linkedMaintenanceIds: deal.linkedMaintenanceIds || [],
      linkedExpenseTransactionIds: deal.linkedExpenseTransactionIds || [],
      linkedSupplierInvoiceIds: deal.linkedSupplierInvoiceIds || [],
    });
    setModalOpen(true);
  };

  const handleSelectVehicle = (vehicleId: string) => {
    const v = vehicles.find((x) => x.id === vehicleId);
    if (!v) return;
    setForm((f) => ({
      ...f,
      vehicleId: v.id,
      vehiclePlate: v.plate,
      vehicleLabel: `${v.brand} ${v.model} (${v.year})`,
      vin: v.vin || '',
      purchasePrice: v.purchasePrice || f.purchasePrice,
      purchaseSupplier: v.supplier || f.purchaseSupplier,
      bookValue: v.bookValue || v.purchasePrice || 0,
      deliveryKm: v.currentKm || 0,
    }));
  };

  const handleSelectBuyer = (clientId: string) => {
    const c = clients.find((x) => x.id === clientId);
    if (!c) {
      setForm((f) => ({ ...f, buyerClientId: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      buyerClientId: c.id,
      buyerName: c.name,
      buyerNif: c.nif || '',
      buyerPhone: c.phone || '',
      buyerEmail: c.email || '',
    }));
  };

  const addProposal = () => {
    if (!newPropBuyer.trim() || !Number(newPropPrice)) return;
    const prop: VehicleSaleProposal = {
      id: `prop_${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      buyerName: newPropBuyer.trim(),
      offeredPrice: Number(newPropPrice),
      status: 'open',
      notes: newPropNotes.trim() || undefined,
    };
    setForm((f) => ({ ...f, proposals: [prop, ...(f.proposals || [])] }));
    setNewPropBuyer('');
    setNewPropPrice('');
    setNewPropNotes('');
  };

  const generateInstallmentsPlan = () => {
    const count = Math.max(1, Number(form.installmentsCount) || 1);
    const totalDue = Math.max(
      0,
      liveCalc.salePrice -
        (Number(form.reservationDeposit) || 0) -
        (form.hasTradeIn ? Number(form.tradeInValue) || 0 : 0)
    );
    const perInst = Math.round((totalDue / count) * 100) / 100;
    const baseDate = new Date(form.deliveryDate || new Date().toISOString().slice(0, 10));
    const list: VehicleSaleInstallment[] = [];
    let allocated = 0;
    for (let i = 1; i <= count; i++) {
      const d = new Date(baseDate);
      d.setMonth(d.getMonth() + i);
      const amount = i === count ? Math.round((totalDue - allocated) * 100) / 100 : perInst;
      allocated += amount;
      list.push({
        id: `inst_${Date.now()}_${i}`,
        number: i,
        dueDate: d.toISOString().slice(0, 10),
        amount,
        paid: false,
      });
    }
    setForm((f) => ({ ...f, installments: list }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vehiclePlate.trim()) {
      setActionBanner({ ok: false, msg: 'Selecione uma viatura ou indique a matrícula.' });
      return;
    }
    setSaving(true);
    try {
      const canonical = normalizeSeminovosState(form.status);
      const statusToSave: VehicleSaleStatus =
        canonical === 'sold'
          ? 'sold'
          : canonical === 'reserved'
          ? 'reserved'
          : canonical === 'available'
          ? 'available'
          : 'preparing';

      await saveVehicleSaleDeal(
        {
          ...form,
          status: statusToSave,
          totalCost: liveCalc.totalCost,
          askingPrice: Number(form.askingPrice) || liveCalc.suggestedAsking,
          commissionAmount: liveCalc.commissionAmount,
          grossProfit: liveCalc.grossProfit,
          netProfit: liveCalc.netProfit,
          marginRealizedPct: liveCalc.marginPct,
        },
        editingId || undefined,
        { postToFinance: false, generateInvoice: false, postAccounting: false }
      );
      setModalOpen(false);
      setActionBanner({ ok: true, msg: 'Ficha de Seminovo guardada com sucesso.' });
    } catch (err) {
      setActionBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'Erro ao guardar ficha de Seminovo.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmSale = async (deal: VehicleSaleDeal) => {
    setBusyAction(`confirm_${deal.id}`);
    setActionBanner(null);
    try {
      const res = await confirmSeminovosSaleIdempotent(deal.id);
      if (!res.ok) {
        setActionBanner({ ok: false, msg: res.error || 'Não foi possível concluir a venda.' });
      } else if (res.alreadyConfirmed) {
        setActionBanner({
          ok: true,
          msg: `Venda ${deal.dealNumber} já estava concluída — confirmação idempotente preservou a saída única de stock e plano de contas a receber.`,
        });
      } else {
        setActionBanner({
          ok: true,
          msg: `Venda ${deal.dealNumber} concluída! Stock baixado, ${res.createdReceivablesCount || 0} lançamento(s) de contas a receber criado(s) e anúncio removido do website.`,
        });
      }
    } catch (err) {
      setActionBanner({ ok: false, msg: formatSaveError(err, 'Erro ao concluir a venda na base de dados.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmReturnToFleet = async () => {
    if (!returnDeal || !returnReason.trim()) return;
    setReturnBusy(true);
    setActionBanner(null);
    try {
      const res = await returnVehicleFromSeminovosToFleet({
        dealId: returnDeal.id,
        reason: returnReason.trim(),
      });
      if (!res.ok) {
        setActionBanner({ ok: false, msg: res.error || 'Falha ao devolver viatura à frota.' });
      } else {
        setActionBanner({
          ok: true,
          msg: `Viatura ${returnDeal.vehiclePlate} devolvida à Frota com sucesso (anúncio de venda removido do website).`,
        });
        setReturnDeal(null);
        setReturnReason('');
        setDetailDealId(null);
      }
    } catch (err) {
      setActionBanner({ ok: false, msg: formatSaveError(err, 'Erro ao devolver viatura à frota.') });
    } finally {
      setReturnBusy(false);
    }
  };

  const openWebsiteModal = (deal: VehicleSaleDeal) => {
    const vehicle = vehicleMap.get(deal.vehicleId);
    const existingListing = websiteConfig.listings?.find(
      (l) => l.vehicleId === deal.vehicleId && (l.categories || []).includes('sale')
    );
    setWebDeal(deal);
    setWebPublicPrice(
      existingListing?.publicPrice !== undefined
        ? String(existingListing.publicPrice)
        : deal.askingPrice
        ? String(deal.askingPrice)
        : ''
    );
    setWebDescription(
      existingListing?.customDescription ||
        `${deal.vehicleLabel} em excelente estado, histórico verificado pela SAF Rent a Car Braga.`
    );
    const availablePhotos = (vehicle?.media || []).filter((m) => m.kind === 'photo').map((m) => m.url);
    setWebSelectedPhotos(
      existingListing?.publishedPhotoUrls?.length ? existingListing.publishedPhotoUrls : availablePhotos.slice(0, 6)
    );
  };

  const handleToggleWebsite = async (publish: boolean) => {
    if (!webDeal) return;
    setWebBusy(true);
    try {
      const res = await toggleSeminovosWebsiteListing({
        dealId: webDeal.id,
        publish,
        publicPrice: webPublicPrice ? Number(webPublicPrice) : undefined,
        description: webDescription.trim() || undefined,
        photoUrls: webSelectedPhotos,
      });
      if (!res.ok) {
        setActionBanner({ ok: false, msg: res.error || 'Erro ao atualizar publicação no website.' });
      } else {
        setActionBanner({
          ok: true,
          msg: publish
            ? `Viatura ${webDeal.vehiclePlate} publicada em Seminovos no Website comercial.`
            : `Anúncio de ${webDeal.vehiclePlate} removido do Website comercial.`,
        });
        setWebDeal(null);
      }
    } catch (err) {
      setActionBanner({ ok: false, msg: formatSaveError(err, 'Erro ao atualizar publicação no website.') });
    } finally {
      setWebBusy(false);
    }
  };

  const handleLinkWorkshopOrder = async (deal: VehicleSaleDeal, orderId: string) => {
    const current = new Set(deal.linkedMaintenanceIds || []);
    if (current.has(orderId)) current.delete(orderId);
    else current.add(orderId);
    await saveVehicleSaleDeal(
      { ...deal, linkedMaintenanceIds: Array.from(current) },
      deal.id,
      { postToFinance: false, generateInvoice: false, postAccounting: false }
    );
    setActionBanner({
      ok: true,
      msg: 'Vínculo de ordem de oficina atualizado na ficha do Seminovo (sem criar segunda conta a pagar).',
    });
  };

  const handleLinkExpense = async (deal: VehicleSaleDeal, txId: string) => {
    const current = new Set(deal.linkedExpenseTransactionIds || []);
    if (current.has(txId)) current.delete(txId);
    else current.add(txId);
    await saveVehicleSaleDeal(
      { ...deal, linkedExpenseTransactionIds: Array.from(current) },
      deal.id,
      { postToFinance: false, generateInvoice: false, postAccounting: false }
    );
    setActionBanner({
      ok: true,
      msg: 'Despesa de preparação associada à ficha do Seminovo (sem duplicação financeira).',
    });
  };

  const handleValidateReclass = async (deal: VehicleSaleDeal) => {
    await saveVehicleSaleDeal(
      {
        ...deal,
        accountingReclassStatus: 'validated',
        accountingReclassValidatedBy: userProfile?.displayName || 'Financeiro',
      },
      deal.id,
      { postToFinance: false, generateInvoice: false, postAccounting: false }
    );
    setActionBanner({
      ok: true,
      msg: `Reclassificação contabilística de ${deal.vehiclePlate} marcada como validada.`,
    });
  };

  const handleGenerateContract = async (deal: VehicleSaleDeal) => {
    setBusyAction(`contract_${deal.id}`);
    try {
      const updated = selectedTemplateId ? { ...deal, contractTemplateId: selectedTemplateId } : deal;
      const res = await generateSaleContractFromDeal(updated);
      setActionBanner({
        ok: res.ok,
        msg: res.ok
          ? `Contrato de compra e venda ${res.contractNumber || ''} gerado com sucesso.`
          : res.message || 'Erro ao gerar contrato de venda.',
      });
    } catch (err) {
      setActionBanner({ ok: false, msg: formatSaveError(err, 'Erro ao gerar contrato de venda.') });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportPdf = (deal: VehicleSaleDeal) => {
    const row = enrichedDeals.find((r) => r.deal.id === deal.id);
    if (!row) return;
    const agreed = row.deal.agreedSalePrice || row.deal.askingPrice || 0;
    const discount = row.deal.discountAmount || 0;
    const tradeIn = row.deal.hasTradeIn ? row.deal.tradeInValue || 0 : 0;
    const deposit = row.deal.reservationDeposit || 0;
    const remaining = Math.max(0, agreed - discount - tradeIn - deposit);
    const warrantyLabel =
      WARRANTY_OPTIONS.find((w) => w.value === row.deal.warrantyType)?.label || row.deal.warrantyType;

    exportSeminovosSalePDF(`seminovo_${row.deal.dealNumber}_${row.deal.vehiclePlate}`, {
      companyName: activeCompany.companyName || activeCompany.tradeName,
      companyTradeName: activeCompany.tradeName || activeCompany.companyName,
      companyTaxId: activeCompany.taxId || '',
      companyAddress: activeCompany.address || 'Braga, Portugal',
      dealNumber: row.deal.dealNumber,
      saleDate: row.deal.deliveryDate || new Date().toISOString().slice(0, 10),
      vehiclePlate: row.deal.vehiclePlate,
      vehicleLabel: row.deal.vehicleLabel,
      vin: row.deal.vin || row.vehicle?.vin,
      km: row.vehicle?.currentKm || row.deal.deliveryKm || 0,
      buyerName: row.deal.buyerName || 'Por definir',
      buyerNif: row.deal.buyerNif,
      buyerPhone: row.deal.buyerPhone,
      buyerEmail: row.deal.buyerEmail,
      agreedPrice: agreed,
      discountAmount: discount,
      tradeInLabel: row.deal.hasTradeIn
        ? `${row.deal.tradeInModel || ''} (${row.deal.tradeInPlate || ''})`
        : undefined,
      tradeInValue: tradeIn,
      reservationDeposit: deposit,
      remainingBalance: remaining,
      paymentModeLabel: row.deal.paymentMode,
      warrantyLabel,
      formatMoney: (v) => formatCurrency(v, currency),
    });
  };

  const handlePayInstallment = async () => {
    if (!payDeal || !payInstId) return;
    await recordVehicleSaleInstallmentPayment(payDeal, payInstId, {
      paidDate: payDate,
      method: payMethod,
      bankAccountId: payBankId || undefined,
    });
    setPayDeal(null);
    setPayInstId(null);
    setActionBanner({ ok: true, msg: 'Recebimento de prestação registado e lançado na tesouraria.' });
  };

  const columns: ColumnDef<EnrichedSeminovoRow>[] = [
    {
      key: 'vehicle',
      label: 'Viatura & Processo',
      sortValue: (r) => r.deal.vehiclePlate,
      exportValue: (r) => `${r.deal.vehiclePlate} — ${r.deal.vehicleLabel} (${r.deal.dealNumber})`,
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-zinc-950 dark:text-white">
              {r.deal.vehiclePlate}
            </span>
            <span className="text-[11px] text-zinc-500">{r.deal.dealNumber}</span>
            {r.isPublishedOnSite && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[10px] font-medium">
                <Globe className="w-2.5 h-2.5" />
                Site
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-0.5">
            {r.deal.vehicleLabel}
            {r.vehicle?.currentKm ? ` · ${r.vehicle.currentKm.toLocaleString('pt-PT')} km` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'state',
      label: 'Estado & Dias Stock',
      sortValue: (r) => r.daysInStock,
      exportValue: (r) => `${SEMINOVOS_STATE_META[r.canonicalState].label} (${r.daysInStock}d)`,
      render: (r) => {
        const meta = SEMINOVOS_STATE_META[r.canonicalState];
        return (
          <div className="space-y-1">
            <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${TONE_BADGE[meta.tone]}`}>
              {meta.label}
            </span>
            <p className="text-[11px] text-zinc-500">{r.daysInStock} dias em stock</p>
          </div>
        );
      },
    },
    {
      key: 'price',
      label: 'Preço Pedido / Venda',
      align: 'right',
      sortValue: (r) => r.financials.effectiveSalePrice || r.financials.askingPrice,
      exportValue: (r) => r.financials.effectiveSalePrice || r.financials.askingPrice,
      render: (r) => (
        <div className="text-xs">
          <p className="font-semibold text-zinc-950 dark:text-white">
            {r.financials.effectiveSalePrice > 0
              ? formatCurrency(r.financials.effectiveSalePrice, currency)
              : r.financials.askingPrice > 0
              ? formatCurrency(r.financials.askingPrice, currency)
              : 'Sob consulta'}
          </p>
          {canViewFinancials && r.financials.totalCostBasis !== null && (
            <p className="text-[11px] text-zinc-500">
              Custo: {formatCurrency(r.financials.totalCostBasis, currency)}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'margin',
      label: canViewFinancials ? 'Margem Estimada' : 'Comprador',
      align: 'right',
      sortValue: (r) => r.financials.estimatedMargin ?? 0,
      exportValue: (r) => (canViewFinancials ? r.financials.estimatedMargin ?? 0 : r.deal.buyerName || ''),
      render: (r) =>
        canViewFinancials && r.financials.estimatedMargin !== null ? (
          <div className="text-xs">
            <p
              className={`font-semibold ${
                r.financials.estimatedMargin >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(r.financials.estimatedMargin, currency)} (
              {r.financials.estimatedMarginPct ?? 0}%)
            </p>
            <p className="text-[10px] text-zinc-500">
              Prep.: {formatCurrency(r.financials.totalPreparationCost || 0, currency)}
            </p>
          </div>
        ) : (
          <span className="text-xs text-zinc-700 dark:text-zinc-300">
            {r.deal.buyerName || '—'}
          </span>
        ),
    },
    {
      key: 'buyer',
      label: 'Comprador / Sinal',
      exportValue: (r) => r.deal.buyerName || '',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            {r.deal.buyerName || 'Sem comprador'}
          </p>
          {r.deal.reservationDeposit > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Sinal: {formatCurrency(r.deal.reservationDeposit, currency)}
            </p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-semibold text-zinc-950 dark:text-white tracking-tight">
            Seminovos
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Stock de viaturas para venda, preparação, custos vinculados, publicação no website e conclusão de venda com controlo financeiro.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onNavigateModule && (
            <button
              type="button"
              onClick={() => onNavigateModule('vehicles')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Transferir da Frota
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova Ficha de Seminovo
            </button>
          )}
        </div>
      </div>

      {actionBanner && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-3 text-xs font-medium border ${
            actionBanner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-300'
          }`}
        >
          <span>{actionBanner.msg}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-[11px] underline ml-4 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Em Stock Ativo</p>
          <p className="text-2xl font-bold text-zinc-950 dark:text-white mt-1">{kpis.activeCount}</p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {kpis.preparing} prep. · {kpis.available} disp. · {kpis.reserved} res.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Tempo Médio Stock</p>
          <p className="text-2xl font-bold text-zinc-950 dark:text-white mt-1">{kpis.avgDays} d</p>
          <p className="text-[11px] text-zinc-500 mt-1">Viaturas ainda por vender</p>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Viaturas Vendidas</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {kpis.soldCount}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Processos concluídos</p>
        </div>
        {canViewFinancials ? (
          <>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Capital em Stock</p>
              <p className="text-xl font-bold text-zinc-950 dark:text-white mt-1">
                {formatCurrency(kpis.stockCapital, currency)}
              </p>
              <p className="text-[11px] text-zinc-500 mt-1">Base + preparação vinculada</p>
            </div>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Volume & Margem</p>
              <p className="text-xl font-bold text-[#9A7732] dark:text-[#D4AF37] mt-1">
                {formatCurrency(kpis.salesRevenue, currency)}
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                Margem: {formatCurrency(kpis.totalEstimatedMargin, currency)}
              </p>
            </div>
          </>
        ) : (
          <div className="col-span-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 p-4 flex items-center text-xs text-zinc-500">
            Valores de custo e margem reservados a perfis com permissão financeira.
          </div>
        )}
      </div>

      {/* State Tabs + Filters */}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {CANONICAL_TABS.map((tab) => {
            const active = stateFilter === tab.id;
            const count =
              tab.id === 'all'
                ? enrichedDeals.length
                : enrichedDeals.filter((r) => r.canonicalState === tab.id).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStateFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                    : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800'
                }`}
              >
                {tab.label} <span className="opacity-70 ml-1">({count})</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              placeholder="Pesquisar matrícula, modelo, comprador..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
            />
          </div>
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
          >
            <option value="all">Todas as marcas</option>
            {brandOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            value={minPriceFilter}
            onChange={(e) => setMinPriceFilter(e.target.value)}
            placeholder="Preço mín. (€)"
            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
          />
          <input
            type="number"
            min={0}
            value={maxPriceFilter}
            onChange={(e) => setMaxPriceFilter(e.target.value)}
            placeholder="Preço máx. (€)"
            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
          />
          <input
            type="number"
            min={0}
            value={minDaysFilter}
            onChange={(e) => setMinDaysFilter(e.target.value)}
            placeholder="Mín. dias em stock"
            className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white"
          />
        </div>
      </div>

      {/* Main DataTable */}
      <DataTable
        tableId="seminovos_stock_v10"
        title="Carteira de Seminovos"
        data={filtered}
        columns={columns}
        highlightId={highlightId}
        rowActions={(r) => (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDetailDealId(r.deal.id);
                setDetailTab('overview');
              }}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
              title="Abrir Ficha do Seminovo"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => openEdit(r.deal)}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                title="Editar"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {canDelete && r.canonicalState !== 'sold' && (
              <button
                type="button"
                onClick={() => deleteVehicleSaleDeal(r.deal.id)}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-rose-500 text-rose-600 cursor-pointer"
                title="Arquivar / Remover"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      />

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailRow)}
        onClose={() => setDetailDealId(null)}
        title={
          detailRow
            ? `Seminovo · ${detailRow.deal.vehiclePlate} — ${detailRow.deal.vehicleLabel}`
            : 'Ficha de Seminovo'
        }
        size="xl"
      >
        {detailRow && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-3.5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span
                  className={`px-2.5 py-1 rounded-md font-semibold ${
                    TONE_BADGE[SEMINOVOS_STATE_META[detailRow.canonicalState].tone]
                  }`}
                >
                  {SEMINOVOS_STATE_META[detailRow.canonicalState].label}
                </span>
                <span className="text-zinc-600 dark:text-zinc-400">
                  {detailRow.daysInStock} dias em stock · Entrada: {detailRow.deal.stockEntryDate}
                </span>
                {detailRow.deal.accountingReclassStatus && (
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                      RECLASS_LABELS[detailRow.deal.accountingReclassStatus]?.cls || ''
                    }`}
                  >
                    {RECLASS_LABELS[detailRow.deal.accountingReclassStatus]?.label}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canManageWebsite && detailRow.canonicalState !== 'sold' && (
                  <button
                    type="button"
                    onClick={() => openWebsiteModal(detailRow.deal)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    {detailRow.isPublishedOnSite ? 'Gerir Anúncio no Site' : 'Publicar no Website'}
                  </button>
                )}
                {canEdit && detailRow.canonicalState !== 'sold' && (
                  <button
                    type="button"
                    onClick={() => {
                      setReturnDeal(detailRow.deal);
                      setReturnReason('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Devolver à Frota
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportPdf(detailRow.deal)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 hover:border-[#C6A15B] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF da Venda
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={busyAction === `confirm_${detailRow.deal.id}`}
                    onClick={() => handleConfirmSale(detailRow.deal)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                  >
                    {busyAction === `confirm_${detailRow.deal.id}` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {detailRow.canonicalState === 'sold'
                      ? 'Confirmar Venda (Já Concluída)'
                      : 'Concluir Venda'}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2 text-xs">
              {[
                { id: 'overview', label: 'Ficha & Financeiro' },
                { id: 'prep', label: 'Preparação & Oficina' },
                { id: 'sale', label: 'Propostas, Retoma & Prestações' },
                { id: 'history', label: 'Histórico & Transferências' },
                { id: 'audit', label: 'Auditoria' },
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setDetailTab(tb.id as typeof detailTab)}
                  className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                    detailTab === tb.id
                      ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[10px] uppercase text-zinc-500">Marca / Modelo</p>
                    <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                      {detailRow.vehicle
                        ? `${detailRow.vehicle.brand} ${detailRow.vehicle.model}`
                        : detailRow.deal.vehicleLabel}
                    </p>
                    {detailRow.vehicle?.version && (
                      <p className="text-[11px] text-zinc-500">{detailRow.vehicle.version}</p>
                    )}
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[10px] uppercase text-zinc-500">Ano / Cor / Combustível</p>
                    <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                      {detailRow.vehicle?.year || '—'} · {detailRow.vehicle?.color || '—'}
                    </p>
                    <p className="text-[11px] text-zinc-500">{detailRow.vehicle?.fuelType || '—'}</p>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[10px] uppercase text-zinc-500">Matrícula / VIN</p>
                    <p className="font-mono font-semibold text-zinc-950 dark:text-white mt-0.5">
                      {detailRow.deal.vehiclePlate}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-500 truncate">
                      {detailRow.deal.vin || detailRow.vehicle?.vin || '—'}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    <p className="text-[10px] uppercase text-zinc-500">Quilometragem</p>
                    <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                      {(detailRow.vehicle?.currentKm || detailRow.deal.deliveryKm || 0).toLocaleString('pt-PT')} km
                    </p>
                    {onNavigateModule && detailRow.vehicle && (
                      <button
                        type="button"
                        onClick={() => {
                          setDetailDealId(null);
                          onNavigateModule('vehicles', undefined, detailRow.vehicle!.id);
                        }}
                        className="text-[11px] text-[#9A7732] dark:text-[#D4AF37] hover:underline mt-0.5 cursor-pointer"
                      >
                        Abrir Ficha 360° da Frota
                      </button>
                    )}
                  </div>
                </div>

                {canViewFinancials ? (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                        <Coins className="w-4 h-4 text-[#C6A15B]" />
                        Resumo Financeiro & Margem ({detailRow.financials.marginBasisLabel})
                      </h3>
                      {canApprove &&
                        detailRow.deal.accountingReclassStatus === 'pending_review' && (
                          <button
                            type="button"
                            onClick={() => handleValidateReclass(detailRow.deal)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-600 text-white hover:bg-amber-700 cursor-pointer"
                          >
                            Validar Reclassificação Contabilística
                          </button>
                        )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                        <p className="text-[10px] text-zinc-500">Valor de Compra</p>
                        <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                          {formatCurrency(detailRow.financials.purchasePrice || 0, currency)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                        <p className="text-[10px] text-zinc-500">Valor Contabilístico</p>
                        <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                          {detailRow.financials.bookValue
                            ? formatCurrency(detailRow.financials.bookValue, currency)
                            : 'N/D'}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                        <p className="text-[10px] text-zinc-500">Custos de Preparação</p>
                        <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                          {formatCurrency(detailRow.financials.totalPreparationCost || 0, currency)}
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          Oficina: {formatCurrency(detailRow.financials.linkedWorkshopCost || 0, currency)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                        <p className="text-[10px] text-zinc-500">Preço Pedido</p>
                        <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                          {formatCurrency(detailRow.financials.askingPrice, currency)}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900">
                        <p className="text-[10px] text-zinc-500">Mínimo Autorizado</p>
                        <p className="font-semibold text-zinc-950 dark:text-white mt-0.5">
                          {detailRow.financials.minAuthorizedPrice
                            ? formatCurrency(detailRow.financials.minAuthorizedPrice, currency)
                            : '—'}
                        </p>
                      </div>
                      <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          Margem Estimada
                        </p>
                        <p className="font-bold text-emerald-800 dark:text-emerald-300 mt-0.5">
                          {formatCurrency(detailRow.financials.estimatedMargin || 0, currency)}
                        </p>
                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          {detailRow.financials.estimatedMarginPct ?? 0}%
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 text-xs text-zinc-500">
                    Os custos de aquisição, preparação e margens são apresentados apenas a utilizadores com permissão financeira.
                  </div>
                )}

                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <p className="font-semibold text-zinc-900 dark:text-white">
                      Contrato de Compra e Venda
                    </p>
                    <p className="text-zinc-500 mt-0.5">
                      {detailRow.deal.contractNumber
                        ? `Contrato gerado: ${detailRow.deal.contractNumber}`
                        : 'Selecione o modelo para gerar o contrato com os dados da viatura e do comprador.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {saleTemplates.length > 0 && (
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => setSelectedTemplateId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      >
                        <option value="">Modelo padrão de venda</option>
                        {saleTemplates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        disabled={busyAction === `contract_${detailRow.deal.id}`}
                        onClick={() => handleGenerateContract(detailRow.deal)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {detailRow.deal.contractNumber ? 'Regerar Contrato' : 'Gerar Contrato'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'prep' && (
              <div className="space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="text-zinc-600 dark:text-zinc-400">
                    Associe ordens de oficina e despesas de preparação já lançadas — os valores entram no custo da viatura sem criar uma segunda conta a pagar.
                  </p>
                  {onNavigateModule && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailDealId(null);
                        onNavigateModule('maintenance', {
                          vehicleId: detailRow.deal.vehicleId,
                          plate: detailRow.deal.vehiclePlate,
                          sourceOrigin: 'fleet',
                          openNew: '1',
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/30 text-orange-800 dark:text-orange-300 cursor-pointer"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Nova Ordem de Preparação
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-semibold text-zinc-900 dark:text-white">
                    Ordens de Oficina desta Matrícula
                  </h4>
                  {maintenances
                    .filter(
                      (m) =>
                        !m.deletedAt &&
                        (m.vehicleId === detailRow.deal.vehicleId ||
                          m.vehiclePlate === detailRow.deal.vehiclePlate)
                    )
                    .map((m) => {
                      const isLinked =
                        (detailRow.deal.linkedMaintenanceIds || []).includes(m.id) ||
                        m.linkedSeminovosDealId === detailRow.deal.id;
                      return (
                        <div
                          key={m.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800"
                        >
                          <div>
                            <p className="font-semibold text-zinc-900 dark:text-white">
                              {m.orderNumber || m.id.slice(0, 8)} · {m.description}
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              Data: {m.entryDate} · Estado: {m.status}
                              {canViewFinancials
                                ? ` · Custo: ${formatCurrency(m.cost || 0, currency)}`
                                : ''}
                            </p>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleLinkWorkshopOrder(detailRow.deal, m.id)}
                              className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                                isLinked
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              {isLinked ? 'Vinculada à Preparação' : 'Vincular à Preparação'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>

                <div className="space-y-2">
                  <h4 className="font-semibold text-zinc-900 dark:text-white">
                    Despesas Financeiras da Viatura (Sem Duplicação de AP)
                  </h4>
                  {transactions
                    .filter(
                      (tx) =>
                        !tx.deletedAt &&
                        tx.type === 'expense' &&
                        tx.status !== 'cancelled' &&
                        (tx.vehicleId === detailRow.deal.vehicleId ||
                          tx.vehiclePlate === detailRow.deal.vehiclePlate)
                    )
                    .slice(0, 12)
                    .map((tx) => {
                      const isLinked = (detailRow.deal.linkedExpenseTransactionIds || []).includes(tx.id);
                      return (
                        <div
                          key={tx.id}
                          className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800"
                        >
                          <div>
                            <p className="font-medium text-zinc-900 dark:text-white">
                              {tx.description}
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {tx.date} · {tx.category}
                              {canViewFinancials ? ` · ${formatCurrency(tx.amount, currency)}` : ''}
                            </p>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleLinkExpense(detailRow.deal, tx.id)}
                              className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer ${
                                isLinked
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              {isLinked ? 'Associada' : 'Associar Custo'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {detailTab === 'sale' && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                    <h4 className="font-semibold text-zinc-900 dark:text-white">Comprador & Condições</h4>
                    <p>Nome: <strong>{detailRow.deal.buyerName || 'Não definido'}</strong></p>
                    <p>NIF: {detailRow.deal.buyerNif || '—'} · Tel.: {detailRow.deal.buyerPhone || '—'}</p>
                    <p>Sinal recebido: <strong>{formatCurrency(detailRow.deal.reservationDeposit || 0, currency)}</strong></p>
                    {detailRow.deal.hasTradeIn && (
                      <p className="text-violet-700 dark:text-violet-300">
                        Retoma: {detailRow.deal.tradeInModel} ({detailRow.deal.tradeInPlate}) —{' '}
                        {formatCurrency(detailRow.deal.tradeInValue || 0, currency)}
                      </p>
                    )}
                  </div>
                  <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                    <h4 className="font-semibold text-zinc-900 dark:text-white">Propostas Recebidas</h4>
                    {(detailRow.deal.proposals || []).length === 0 ? (
                      <p className="text-zinc-500">Nenhuma proposta registada.</p>
                    ) : (
                      (detailRow.deal.proposals || []).map((p) => (
                        <div key={p.id} className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-800">
                          <span>{p.date} · {p.buyerName}</span>
                          <strong>{formatCurrency(p.offeredPrice, currency)}</strong>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
                  <h4 className="font-semibold text-zinc-900 dark:text-white">
                    Plano de Pagamento / Prestações
                  </h4>
                  {(detailRow.deal.installments || []).length === 0 ? (
                    <p className="text-zinc-500">
                      Pagamento pronto / sem prestações configuradas. Edite a ficha para gerar um plano de prestações.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {(detailRow.deal.installments || []).map((inst) => (
                        <div
                          key={inst.id}
                          className="flex items-center justify-between p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900"
                        >
                          <div>
                            <span className="font-semibold">Prestação #{inst.number}</span> · Venc.:{' '}
                            {inst.dueDate}
                          </div>
                          <div className="flex items-center gap-3">
                            <strong>{formatCurrency(inst.amount, currency)}</strong>
                            {inst.paid ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                                Paga ({inst.paidDate})
                              </span>
                            ) : (
                              canEdit && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayDeal(detailRow.deal);
                                    setPayInstId(inst.id);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer"
                                >
                                  Registar Recebimento
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'history' && (
              <div className="space-y-3 text-xs">
                <h4 className="font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                  <History className="w-4 h-4 text-[#C6A15B]" />
                  Histórico de Transferências Frota ↔ Seminovos
                </h4>
                {(detailRow.vehicle?.transferHistory || []).length === 0 ? (
                  <p className="text-zinc-500">
                    Sem movimentos de transferência registados nesta viatura.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(detailRow.vehicle?.transferHistory || []).map((h) => (
                      <div
                        key={h.id}
                        className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 flex flex-wrap justify-between gap-2"
                      >
                        <div>
                          <p className="font-semibold text-zinc-900 dark:text-white">
                            {h.origin === 'fleet' && h.destination === 'seminovos'
                              ? 'Frota → Seminovos'
                              : 'Seminovos → Frota'}
                          </p>
                          <p className="text-zinc-600 dark:text-zinc-400 mt-0.5">{h.reason}</p>
                        </div>
                        <div className="text-right text-[11px] text-zinc-500">
                          <p>{h.transferDate}</p>
                          <p>{h.actorName}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'audit' && (
              <RecordAuditHistoryTab
                module="vehicle_sales"
                recordId={detailRow.deal.id}
                recordLabel={`${detailRow.deal.dealNumber} (${detailRow.deal.vehiclePlate})`}
                vehiclePlate={detailRow.deal.vehiclePlate}
              />
            )}
          </div>
        )}
      </Modal>

      {/* Edit / New Form Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Editar Ficha de Seminovo' : 'Nova Ficha de Seminovo'}
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                N.º Processo
              </label>
              <input
                type="text"
                value={form.dealNumber}
                onChange={(e) => setForm({ ...form, dealNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Viatura da Frota
              </label>
              <select
                value={form.vehicleId}
                onChange={(e) => handleSelectVehicle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="">Selecionar viatura...</option>
                {vehicles
                  .filter((v) => !v.deletedAt)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model} ({v.year})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Estado em Seminovos
              </label>
              <select
                value={normalizeSeminovosState(form.status)}
                onChange={(e) => {
                  const s = e.target.value as VehicleSaleStatus;
                  setForm({ ...form, status: s });
                }}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="preparing">Em preparação</option>
                <option value="available">Disponível para venda</option>
                <option value="reserved">Reservada para venda</option>
                <option value="sold">Vendida</option>
              </select>
            </div>
          </div>

          {canViewFinancials && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Valor de Compra (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.purchasePrice}
                  onChange={(e) => setForm({ ...form, purchasePrice: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Preparação Manual (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.preparationCost}
                  onChange={(e) => setForm({ ...form, preparationCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Preço Pedido (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.askingPrice}
                  onChange={(e) => setForm({ ...form, askingPrice: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Mínimo Autorizado (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.minAuthorizedPrice || 0}
                  onChange={(e) => setForm({ ...form, minAuthorizedPrice: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Preço Acordado (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.agreedSalePrice}
                  onChange={(e) => setForm({ ...form, agreedSalePrice: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Sinal / Reserva (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.reservationDeposit}
                  onChange={(e) => setForm({ ...form, reservationDeposit: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Valor Contabilístico (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.bookValue || 0}
                  onChange={(e) => setForm({ ...form, bookValue: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div className="flex flex-col justify-center">
                <p className="text-[10px] text-zinc-500">Margem Prevista</p>
                <p className="font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(liveCalc.netProfit, currency)} ({liveCalc.marginPct}%)
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Cliente Comprador
              </label>
              <select
                value={form.buyerClientId || ''}
                onChange={(e) => handleSelectBuyer(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="">Selecionar cliente ou preencher...</option>
                {clients
                  .filter((c) => !c.deletedAt)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.nif || 'S/ NIF'})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Nome do Comprador
              </label>
              <input
                type="text"
                value={form.buyerName || ''}
                onChange={(e) => setForm({ ...form, buyerName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Garantia
              </label>
              <select
                value={form.warrantyType}
                onChange={(e) => {
                  const wt = e.target.value as VehicleSaleWarrantyType;
                  const opt = WARRANTY_OPTIONS.find((o) => o.value === wt);
                  setForm({ ...form, warrantyType: wt, warrantyMonths: opt?.months || 0 });
                }}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                {WARRANTY_OPTIONS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <div className="space-y-2">
              <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.hasTradeIn)}
                  onChange={(e) => setForm({ ...form, hasTradeIn: e.target.checked })}
                />
                Incluir Retoma
              </label>
              {form.hasTradeIn && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Matrícula"
                    value={form.tradeInPlate || ''}
                    onChange={(e) => setForm({ ...form, tradeInPlate: e.target.value })}
                    className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                  <input
                    type="text"
                    placeholder="Modelo"
                    value={form.tradeInModel || ''}
                    onChange={(e) => setForm({ ...form, tradeInModel: e.target.value })}
                    className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                  <input
                    type="number"
                    placeholder="Valor (€)"
                    value={form.tradeInValue || 0}
                    onChange={(e) => setForm({ ...form, tradeInValue: Number(e.target.value) })}
                    className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
              )}
            </div>
            <div className="space-y-2">
              <p className="font-medium">Plano de Prestações (Opcional)</p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={form.installmentsCount || 0}
                  onChange={(e) => setForm({ ...form, installmentsCount: Number(e.target.value) })}
                  placeholder="N.º prestações"
                  className="w-28 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
                <button
                  type="button"
                  onClick={generateInstallmentsPlan}
                  className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-medium cursor-pointer"
                >
                  Gerar Plano ({(form.installments || []).length})
                </button>
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
            <p className="font-medium">Registar Proposta Comercial</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                placeholder="Nome do interessado"
                value={newPropBuyer}
                onChange={(e) => setNewPropBuyer(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
              <input
                type="number"
                placeholder="Valor oferecido (€)"
                value={newPropPrice}
                onChange={(e) => setNewPropPrice(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Observações"
                value={newPropNotes}
                onChange={(e) => setNewPropNotes(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
              <button
                type="button"
                onClick={addProposal}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white font-medium cursor-pointer"
              >
                Adicionar Proposta
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
            >
              {saving ? 'A guardar...' : 'Guardar Ficha'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Return to Fleet Modal */}
      <Modal
        open={Boolean(returnDeal)}
        onClose={() => setReturnDeal(null)}
        title="Devolver Viatura à Frota de Aluguer"
        size="lg"
      >
        {returnDeal && (
          <div className="space-y-4 text-xs">
            {(() => {
              const check = validateReturnToFleet({ deal: returnDeal, reason: returnReason });
              return (
                <>
                  <p className="text-zinc-600 dark:text-zinc-300">
                    A viatura <strong>{returnDeal.vehiclePlate}</strong> regressará ao estado{' '}
                    <strong>Disponível</strong> na Frota, o processo de Seminovo será encerrado e
                    qualquer anúncio ativo de venda no Website será removido automaticamente.
                  </p>
                  {!check.allowed && returnReason.trim().length >= 3 && (
                    <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-300">
                      {check.reason}
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Motivo da Devolução à Frota *
                    </label>
                    <textarea
                      rows={3}
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="Ex.: Aumento de procura sazonal em Braga; viatura retoma operação de aluguer."
                      className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReturnDeal(null)}
                      className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={returnBusy || !check.allowed}
                      onClick={handleConfirmReturnToFleet}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      {returnBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Confirmar Devolução
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>

      {/* Website Publication Modal */}
      <Modal
        open={Boolean(webDeal)}
        onClose={() => setWebDeal(null)}
        title="Publicação em Seminovos no Website"
        size="lg"
      >
        {webDeal && (
          <div className="space-y-4 text-xs">
            <p className="text-zinc-600 dark:text-zinc-300">
              Apenas as fotos selecionadas, descrição comercial e preço público serão exibidos no
              Website. Matrícula completa, VIN, custos e documentos permanecem estritamente privados.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                  Preço Público (€) — deixe vazio para &quot;Sob consulta&quot;
                </label>
                <input
                  type="number"
                  min={0}
                  step="50"
                  value={webPublicPrice}
                  onChange={(e) => setWebPublicPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div className="flex items-end text-[11px] text-zinc-500">
                Fotos selecionadas: {webSelectedPhotos.length}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                Descrição Pública do Anúncio
              </label>
              <textarea
                rows={3}
                value={webDescription}
                onChange={(e) => setWebDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                disabled={webBusy}
                onClick={() => handleToggleWebsite(false)}
                className="px-3.5 py-2 rounded-lg border border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300 font-medium cursor-pointer"
              >
                Remover do Site
              </button>
              <button
                type="button"
                disabled={webBusy}
                onClick={() => handleToggleWebsite(true)}
                className="px-4 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
              >
                {webBusy ? 'A publicar...' : 'Publicar em Seminovos'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Installment Payment Modal */}
      <Modal
        open={Boolean(payDeal && payInstId)}
        onClose={() => {
          setPayDeal(null);
          setPayInstId(null);
        }}
        title="Registar Recebimento de Prestação"
        size="md"
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Data do Recebimento</label>
            <input
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Método de Pagamento</label>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            >
              <option value="bank_transfer">Transferência Bancária</option>
              <option value="multibanco">Multibanco</option>
              <option value="mbway">MB WAY</option>
              <option value="cash">Numerário</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Conta Bancária / Caixa</label>
            <select
              value={payBankId}
              onChange={(e) => setPayBankId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            >
              <option value="">Padrão da empresa</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.bankName})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setPayDeal(null);
                setPayInstId(null);
              }}
              className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handlePayInstallment}
              className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold cursor-pointer"
            >
              Confirmar Recebimento
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
