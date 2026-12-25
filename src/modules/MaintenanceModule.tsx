import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Download,
  Edit2,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { Drive360PartsModal } from '../components/Drive360PartsModal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { useErp } from '../context/ErpContext';
import { exportWorkOrderPDF } from '../lib/exportUtils';
import { formatCurrency } from '../lib/format';
import { compressImageToDataUrl } from '../lib/validators';
import {
  PREVENTIVE_PLAN_CATALOG,
  WORKSHOP_STATUS_LABELS,
  WORKSHOP_STATUS_LIST,
  checkWorkshopBookingConflicts,
  computeWorkshopOrderTotals,
  detectRecurringFaultSuggestions,
  evaluatePreventivePlans,
  evaluateWorkshopExit,
  formatDowntimeDuration,
  resolveWorkshopAccountingAndSeminovosRouting,
} from '../lib/workshopEngine';
import {
  MaintenanceOrder,
  MaintenancePartLine,
  MaintenancePhotoItem,
  MaintenanceServiceLine,
  MaintenanceStatus,
  MaintenanceType,
  ModuleId,
  PreventivePlanItemType,
  VehiclePreventivePlan,
} from '../types/erp';

interface MaintenanceModuleProps {
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (
    moduleId: ModuleId,
    filterPreset?: Record<string, string>,
    highlightId?: string
  ) => void;
}

const TYPE_LABELS: Record<MaintenanceType, string> = {
  preventive: 'Revisão Preventiva',
  corrective: 'Corretiva / Avaria',
  oil_change: 'Mudança de Óleo',
  filters: 'Filtros',
  brakes: 'Travões',
  tires: 'Pneus',
  battery: 'Bateria',
  timing_belt: 'Correia Distribuição',
  bodywork: 'Chapa e Pintura',
  inspection: 'Inspeção IPO',
};

const STATUS_STYLE: Record<MaintenanceStatus, string> = {
  open: 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
  diagnosing: 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300',
  waiting_approval: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  waiting_parts: 'bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300',
  in_progress: 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  ready: 'bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300',
  completed: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  cancelled: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  quote: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  scheduled: 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
};

const PREVENTIVE_BADGE: Record<'on_track' | 'approaching' | 'overdue', { label: string; cls: string }> = {
  on_track: {
    label: 'Em prazo',
    cls: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  },
  approaching: {
    label: 'A aproximar',
    cls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  },
  overdue: {
    label: 'Vencida',
    cls: 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
  },
};

const localIsoDateTimeNow = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

type OrderFormState = Omit<MaintenanceOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>;

const emptyOrderForm = (woNumber: string): OrderFormState => {
  const nowDt = localIsoDateTimeNow();
  const today = nowDt.slice(0, 10);
  return {
    orderNumber: woNumber,
    vehicleId: '',
    vehiclePlate: '',
    sourceOrigin: 'manual',
    type: 'preventive',
    categoryMode: 'preventive',
    serviceMode: 'internal',
    supplierId: '',
    supplierName: '',
    mechanicName: '',
    workshop: 'Oficina Interna SAF Braga',
    description: '',
    entryReason: '',
    reportedFault: '',
    diagnosis: '',
    workPerformed: '',
    entryDate: today,
    entryDateTime: nowDt,
    estimatedCompletionDate: '',
    entryKm: 0,
    kmAtService: 0,
    entryKmSource: 'panel',
    immobilizesVehicle: true,
    quoteAmount: 0,
    quoteApproved: false,
    cost: 0,
    partsUsed: [],
    serviceLines: [],
    photos: [],
    status: 'open',
    linkedSupplierInvoiceId: '',
    notes: '',
  };
};

export const MaintenanceModule: React.FC<MaintenanceModuleProps> = ({
  initialFilter,
  highlightId,
}) => {
  const {
    maintenances,
    vehicles,
    parties,
    contracts,
    transactions,
    stockParts,
    supplierInvoices,
    vehicleSales,
    activeCompany,
    userProfile,
    hasPermission,
    saveMaintenance,
    savePurchaseOrder,
    saveVehiclePreventivePlans,
    deleteMaintenance,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const canCreate = hasPermission('maintenance', 'create');
  const canEdit = hasPermission('maintenance', 'edit');
  const canDelete = hasPermission('maintenance', 'delete');
  const canApprove = hasPermission('maintenance', 'approve');
  const canManageStock = hasPermission('purchasing', 'edit') || canEdit;
  const canViewCosts = hasPermission('maintenance', 'view_financials');
  const canCloseOrder = canEdit || canApprove;

  const [activeTab, setActiveTab] = useState<'orders' | 'preventive'>('orders');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState(initialFilter?.plate || '');
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<MaintenanceOrder | null>(null);
  const [formTab, setFormTab] = useState<'general' | 'parts' | 'services' | 'finance' | 'audit'>('general');
  const [form, setForm] = useState<OrderFormState>(() => emptyOrderForm('OS-2026-0001'));
  const [saving, setSaving] = useState(false);
  const [panelKmConfirmed, setPanelKmConfirmed] = useState(true);

  // Part quick-add
  const [partSearch, setPartSearch] = useState('');
  const [selectedStockPartId, setSelectedStockPartId] = useState('');
  const [partQty, setPartQty] = useState(1);
  const [partUnitPrice, setPartUnitPrice] = useState(0);
  const [partWarrantyMonths, setPartWarrantyMonths] = useState(12);
  const [partAdditional, setPartAdditional] = useState(false);
  const [drive360ModalOpen, setDrive360ModalOpen] = useState(false);

  // Service quick-add
  const [svcDesc, setSvcDesc] = useState('');
  const [svcExec, setSvcExec] = useState<'internal' | 'external'>('internal');
  const [svcBilling, setSvcBilling] = useState<'hourly' | 'fixed'>('hourly');
  const [svcQty, setSvcQty] = useState(1);
  const [svcRate, setSvcRate] = useState(45);
  const [svcTech, setSvcTech] = useState('');
  const [svcAdditional, setSvcAdditional] = useState(false);

  // Exit / Close Modal
  const [exitModalOrder, setExitModalOrder] = useState<MaintenanceOrder | null>(null);
  const [exitDateTime, setExitDateTime] = useState(() => localIsoDateTimeNow());
  const [exitKm, setExitKm] = useState(0);
  const [exitDiagnosis, setExitDiagnosis] = useState('');
  const [exitWorkPerformed, setExitWorkPerformed] = useState('');
  const [exitRoadTestPassed, setExitRoadTestPassed] = useState(true);
  const [exitRoadTestNotes, setExitRoadTestNotes] = useState('');
  const [exitReleasedBy, setExitReleasedBy] = useState('');
  const [exitKmCorrectionReason, setExitKmCorrectionReason] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);

  // Preventive Config Modal
  const [prevVehicleId, setPrevVehicleId] = useState<string>('');
  const [prevPlansDraft, setPrevPlansDraft] = useState<VehiclePreventivePlan[]>([]);
  const [prevModalOpen, setPrevModalOpen] = useState(false);

  const appliedFilterRef = useRef<string>('');

  const suppliers = useMemo(
    () =>
      parties
        .filter((p) => !p.deletedAt && p.profiles.includes('supplier'))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [parties]
  );

  const nextWorkOrderNumber = useMemo(() => {
    const yr = new Date().getFullYear();
    return `OS-${yr}-${String(maintenances.length + 1).padStart(4, '0')}`;
  }, [maintenances.length]);

  const activeOrders = useMemo(
    () => maintenances.filter((m) => !m.deletedAt),
    [maintenances]
  );

  const openNewWithPreset = (preset?: {
    vehicleId?: string;
    plate?: string;
    inspectionId?: string;
    sourceOrigin?: MaintenanceOrder['sourceOrigin'];
    preventiveType?: PreventivePlanItemType;
  }) => {
    const v = preset?.vehicleId
      ? vehicles.find((x) => x.id === preset.vehicleId)
      : preset?.plate
      ? vehicles.find((x) => x.plate.toLowerCase() === preset.plate!.toLowerCase())
      : undefined;
    const base = emptyOrderForm(nextWorkOrderNumber);
    const catalogMatch = preset?.preventiveType
      ? PREVENTIVE_PLAN_CATALOG.find((c) => c.itemType === preset.preventiveType)
      : undefined;
    const latestCartrack = (v?.mileageHistory || []).find((h) => h.source === 'cartrack');
    const hasCartrack = Boolean(latestCartrack && latestCartrack.km > 0);
    setEditingOrder(null);
    setFormTab('general');
    setPanelKmConfirmed(!hasCartrack);
    setForm({
      ...base,
      vehicleId: v?.id || '',
      vehiclePlate: v?.plate || preset?.plate || '',
      sourceOrigin: preset?.sourceOrigin || 'manual',
      linkedInspectionId: preset?.inspectionId,
      type: catalogMatch ? catalogMatch.matchingOrderTypes[0] : 'corrective',
      categoryMode: catalogMatch ? 'preventive' : 'corrective',
      entryKm: v?.currentKm || 0,
      kmAtService: v?.currentKm || 0,
      entryKmSource: hasCartrack ? 'cartrack' : 'panel',
      cartrackKmAtEntry: latestCartrack?.km,
      cartrackReadingAt: latestCartrack?.dateTime,
      mechanicName: userProfile?.displayName || '',
      description: catalogMatch
        ? `Manutenção Preventiva — ${catalogMatch.label}`
        : preset?.sourceOrigin === 'inspection'
        ? 'Reparação / verificação resultante de vistoria de devolução'
        : '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (!initialFilter) return;
    const key = JSON.stringify(initialFilter);
    if (appliedFilterRef.current === key) return;
    appliedFilterRef.current = key;
    if (initialFilter.openNew === '1') {
      openNewWithPreset({
        vehicleId: initialFilter.vehicleId,
        plate: initialFilter.plate,
        inspectionId: initialFilter.inspectionId,
        sourceOrigin: (initialFilter.sourceOrigin as MaintenanceOrder['sourceOrigin']) || 'manual',
        preventiveType: initialFilter.preventiveType as PreventivePlanItemType | undefined,
      });
    } else if (initialFilter.plate) {
      setSearchQuery(initialFilter.plate);
    }
  }, [initialFilter, vehicles]);

  const openEditOrder = (order: MaintenanceOrder) => {
    setEditingOrder(order);
    setFormTab('general');
    setPanelKmConfirmed(true);
    setForm({
      ...emptyOrderForm(order.orderNumber || nextWorkOrderNumber),
      ...order,
      partsUsed: order.partsUsed || [],
      serviceLines: order.serviceLines || [],
      photos: order.photos || [],
      entryDateTime: order.entryDateTime || `${order.entryDate}T09:00`,
    });
    setModalOpen(true);
  };

  const openExitModal = (order: MaintenanceOrder) => {
    setExitModalOrder(order);
    setExitDateTime(order.exitDateTime || localIsoDateTimeNow());
    setExitKm(order.exitKm || order.entryKm || order.kmAtService || 0);
    setExitDiagnosis(order.diagnosis || '');
    setExitWorkPerformed(order.workPerformed || order.description || '');
    setExitRoadTestPassed(order.roadTestPassed ?? true);
    setExitRoadTestNotes(order.roadTestNotes || '');
    setExitReleasedBy(order.releasedBy || userProfile?.displayName || '');
    setExitKmCorrectionReason(order.kmCorrectionReason || '');
  };

  const handleSelectVehicle = (vid: string) => {
    const v = vehicles.find((x) => x.id === vid);
    if (!v) return;
    const latestCartrack = (v.mileageHistory || []).find((h) => h.source === 'cartrack');
    const hasCartrack = Boolean(latestCartrack && latestCartrack.km > 0);
    setPanelKmConfirmed(!hasCartrack);
    setForm((f) => ({
      ...f,
      vehicleId: v.id,
      vehiclePlate: v.plate,
      entryKm: v.currentKm || 0,
      kmAtService: v.currentKm || 0,
      entryKmSource: hasCartrack ? 'cartrack' : 'panel',
      cartrackKmAtEntry: latestCartrack?.km,
      cartrackReadingAt: latestCartrack?.dateTime,
    }));
  };

  const formTotals = useMemo(
    () =>
      computeWorkshopOrderTotals({
        partsUsed: form.partsUsed,
        serviceLines: form.serviceLines,
        laborHours: form.laborHours,
        laborRate: form.laborRate,
        quoteAmount: form.quoteAmount,
      }),
    [form.partsUsed, form.serviceLines, form.laborHours, form.laborRate, form.quoteAmount]
  );

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === form.vehicleId) || null,
    [vehicles, form.vehicleId]
  );

  const bookingConflicts = useMemo(() => {
    if (!form.vehicleId || !form.immobilizesVehicle) return [];
    return checkWorkshopBookingConflicts({
      vehicleId: form.vehicleId,
      entryDate: (form.entryDateTime || form.entryDate).slice(0, 10),
      estimatedCompletionDate: form.estimatedCompletionDate,
      contracts,
    });
  }, [form.vehicleId, form.immobilizesVehicle, form.entryDateTime, form.entryDate, form.estimatedCompletionDate, contracts]);

  const recurringSuggestions = useMemo(() => {
    if (!form.vehicleId) return [];
    return detectRecurringFaultSuggestions({
      vehicleId: form.vehicleId,
      currentOrderId: editingOrder?.id,
      maintenanceType: form.type,
      reportedFault: form.reportedFault || form.description,
      existingOrders: activeOrders,
    });
  }, [form.vehicleId, editingOrder?.id, form.type, form.reportedFault, form.description, activeOrders]);

  const routingPreview = useMemo(() => {
    return resolveWorkshopAccountingAndSeminovosRouting({
      order: { ...form, id: editingOrder?.id || 'draft' } as MaintenanceOrder,
      vehicle: selectedVehicle || undefined,
      existingTransactions: transactions,
      existingSupplierInvoices: supplierInvoices,
      existingSeminovosDeals: vehicleSales,
    });
  }, [form, editingOrder?.id, selectedVehicle, transactions, supplierInvoices, vehicleSales]);

  const exitValidation = useMemo(() => {
    if (!exitModalOrder) return null;
    return evaluateWorkshopExit({
      entryDateTime: exitModalOrder.entryDateTime || `${exitModalOrder.entryDate}T09:00`,
      exitDateTime,
      entryKm: exitModalOrder.entryKm ?? exitModalOrder.kmAtService ?? 0,
      exitKm,
      kmCorrectionReason: exitKmCorrectionReason,
    });
  }, [exitModalOrder, exitDateTime, exitKm, exitKmCorrectionReason]);

  const filteredStock = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    return stockParts
      .filter((p) => !p.deletedAt)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.externalRef || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [stockParts, partSearch]);

  const handleAddPartLine = (mode: 'reserved' | 'applied') => {
    const sp = stockParts.find((p) => p.id === selectedStockPartId);
    if (!sp && !partSearch.trim()) return;
    const unitCost = partUnitPrice > 0 ? partUnitPrice : sp?.avgUnitCost || 0;
    const qty = Math.max(1, Number(partQty) || 1);
    const warrantyExpiry =
      partWarrantyMonths > 0
        ? new Date(Date.now() + partWarrantyMonths * 30 * 86400000).toISOString().slice(0, 10)
        : undefined;
    const line: MaintenancePartLine = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      partId: sp?.id,
      sku: sp?.sku,
      reference: sp?.externalRef,
      name: sp?.name || partSearch.trim(),
      quantity: qty,
      unit: sp?.unit || 'un',
      unitCost,
      discountPct: 0,
      vatRate: 23,
      totalCost: Math.round(qty * unitCost * 100) / 100,
      stockStatus: mode,
      warrantyMonths: partWarrantyMonths || undefined,
      warrantyExpiry,
      isAdditionalLine: partAdditional,
      approved: !partAdditional,
    };
    setForm((f) => ({ ...f, partsUsed: [...(f.partsUsed || []), line] }));
    setSelectedStockPartId('');
    setPartSearch('');
    setPartQty(1);
    setPartUnitPrice(0);
    setPartAdditional(false);
  };

  const handleCreatePurchaseRequestForPart = async (line: MaintenancePartLine) => {
    const poNum = `PO-OF-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const subtotalNet = line.totalCost;
    const totalVat = Math.round(subtotalNet * 0.23 * 100) / 100;
    const poId = await savePurchaseOrder({
      orderNumber: poNum,
      supplierId: form.supplierId || suppliers[0]?.id || 'pending_supplier',
      supplierName: form.supplierName || suppliers[0]?.name || 'Fornecedor Peças (A definir)',
      vehicleId: form.vehicleId || undefined,
      vehiclePlate: form.vehiclePlate || undefined,
      orderDate: new Date().toISOString().slice(0, 10),
      status: 'pending_approval',
      approvalStatus: 'pending',
      items: [
        {
          id: `poi_${Date.now()}`,
          partId: line.partId,
          sku: line.sku,
          description: `${line.name} (OS ${form.orderNumber} · ${form.vehiclePlate})`,
          quantity: line.quantity,
          unitPrice: line.unitCost,
          vatRate: 23,
          netTotal: subtotalNet,
          vatAmount: totalVat,
          grossTotal: Math.round((subtotalNet + totalVat) * 100) / 100,
        },
      ],
      subtotalNet,
      totalVat,
      totalGross: Math.round((subtotalNet + totalVat) * 100) / 100,
      notes: `Pedido gerado automaticamente por rutura de stock na OS ${form.orderNumber}.`,
    });
    setForm((f) => ({
      ...f,
      linkedPurchaseOrderId: poId,
    }));
    setBanner({
      ok: true,
      msg: `Pedido de compra ${poNum} criado e ligado à ordem de oficina ${form.orderNumber}.`,
    });
  };

  const handleAddServiceLine = () => {
    if (!svcDesc.trim()) return;
    const qty = Math.max(0.25, Number(svcQty) || 1);
    const rate = Math.max(0, Number(svcRate) || 0);
    const totalCost = svcBilling === 'fixed' ? rate : Math.round(qty * rate * 100) / 100;
    const line: MaintenanceServiceLine = {
      id: `sl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      description: svcDesc.trim(),
      executionMode: svcExec,
      technicianOrSupplier:
        svcTech.trim() || (svcExec === 'internal' ? 'Equipa Interna' : form.supplierName),
      pricingMode: svcBilling,
      hours: svcBilling === 'hourly' ? qty : undefined,
      hourlyRate: svcBilling === 'hourly' ? rate : undefined,
      fixedPrice: svcBilling === 'fixed' ? rate : undefined,
      discountPct: 0,
      vatRate: svcExec === 'external' ? 23 : 0,
      totalCost,
      isAdditionalLine: svcAdditional,
      approved: !svcAdditional,
    };
    setForm((f) => ({ ...f, serviceLines: [...(f.serviceLines || []), line] }));
    setSvcDesc('');
    setSvcQty(1);
    setSvcAdditional(false);
  };

  const handleUploadPhoto = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const newPhotos: MaintenancePhotoItem[] = [];
    for (const file of Array.from(files).slice(0, 4)) {
      const compressed = await compressImageToDataUrl(file, 1024, 0.78);
      newPhotos.push({
        id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        dataUrl: compressed.dataUrl,
        label: file.name,
        includeInPdf: true,
        uploadedAt: new Date().toISOString(),
      });
    }
    setForm((f) => ({ ...f, photos: [...(f.photos || []), ...newPhotos] }));
  };

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vehicleId || !form.description.trim()) {
      setBanner({ ok: false, msg: 'Selecione a viatura e descreva a intervenção.' });
      return;
    }
    setSaving(true);
    try {
      const payload: OrderFormState = {
        ...form,
        entryDate: (form.entryDateTime || form.entryDate).slice(0, 10),
        kmAtService: form.entryKm,
        partsCost: formTotals.partsNet,
        laborCost: formTotals.internalLaborNet,
        externalServicesCost: formTotals.externalServicesNet,
        vatTotal: formTotals.totalVat,
        cost: formTotals.totalGross || form.cost || 0,
      };
      await saveMaintenance(payload, editingOrder?.id);
      setModalOpen(false);
      setBanner({ ok: true, msg: `Ordem de oficina ${form.orderNumber} guardada com sucesso.` });
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'Erro ao guardar ordem de oficina.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmExitAndClose = async () => {
    if (!exitModalOrder || !exitValidation?.valid) return;
    setClosingBusy(true);
    try {
      const totals = computeWorkshopOrderTotals({
        partsUsed: exitModalOrder.partsUsed,
        serviceLines: exitModalOrder.serviceLines,
        laborHours: exitModalOrder.laborHours,
        laborRate: exitModalOrder.laborRate,
        quoteAmount: exitModalOrder.quoteAmount,
      });
      await saveMaintenance(
        {
          ...exitModalOrder,
          status: 'completed',
          exitDateTime,
          exitDate: exitDateTime.slice(0, 10),
          exitKm: Number(exitKm),
          downtimeMinutes: exitValidation.downtimeMinutes,
          kmDriven: exitValidation.kmDriven,
          kmDiscrepancyFlag: exitValidation.kmDiscrepancyFlag,
          kmCorrectionReason: exitKmCorrectionReason.trim() || undefined,
          diagnosis: exitDiagnosis.trim() || exitModalOrder.diagnosis,
          workPerformed: exitWorkPerformed.trim() || exitModalOrder.workPerformed,
          roadTestPassed: exitRoadTestPassed,
          roadTestNotes: exitRoadTestNotes.trim() || undefined,
          releasedBy: exitReleasedBy.trim() || userProfile?.displayName || 'Oficina',
          cost: totals.totalGross || exitModalOrder.cost || 0,
        },
        exitModalOrder.id
      );
      setExitModalOrder(null);
      setBanner({
        ok: true,
        msg: `Ordem ${exitModalOrder.orderNumber || ''} encerrada! Imobilização: ${exitValidation.downtimeFormatted} · Percorrido: ${exitValidation.kmDriven} km. Quilometragem e planos preventivos atualizados.`,
      });
    } catch (err) {
      setBanner({
        ok: false,
        msg: err instanceof Error ? err.message : 'Erro ao encerrar ordem de oficina.',
      });
    } finally {
      setClosingBusy(false);
    }
  };

  const preventiveEvaluations = useMemo(() => {
    return vehicles
      .filter((v) => !v.deletedAt && v.status !== 'sold' && v.status !== 'inactive')
      .flatMap((v) => evaluatePreventivePlans({ vehicle: v }));
  }, [vehicles]);

  const preventiveCounts = useMemo(() => {
    const overdue = preventiveEvaluations.filter((e) => e.status === 'overdue').length;
    const approaching = preventiveEvaluations.filter((e) => e.status === 'approaching').length;
    const onTrack = preventiveEvaluations.filter((e) => e.status === 'on_track').length;
    return { overdue, approaching, onTrack };
  }, [preventiveEvaluations]);

  const openPreventiveConfig = (vid: string) => {
    const v = vehicles.find((x) => x.id === vid);
    if (!v) return;
    setPrevVehicleId(vid);
    const existing = v.preventivePlans || [];
    const fullList: VehiclePreventivePlan[] = PREVENTIVE_PLAN_CATALOG.map((cat) => {
      const found = existing.find((p) => p.itemType === cat.itemType);
      if (found) return found;
      return {
        id: `plan_${v.id}_${cat.itemType}`,
        itemType: cat.itemType,
        label: cat.label,
        triggerMode: 'whichever_first',
        intervalKm: cat.defaultIntervalKm,
        intervalMonths: cat.defaultIntervalMonths,
        lastDoneKm: v.currentKm || 0,
        lastDoneDate: new Date().toISOString().slice(0, 10),
        active: cat.itemType === 'revision' || cat.itemType === 'oil',
      };
    });
    setPrevPlansDraft(fullList);
    setPrevModalOpen(true);
  };

  const handleSavePreventiveConfig = async () => {
    if (!prevVehicleId) return;
    const normalized = prevPlansDraft.map((p) => {
      const nextDueKm =
        p.triggerMode !== 'date_only' && p.intervalKm && p.lastDoneKm !== undefined
          ? p.lastDoneKm + p.intervalKm
          : p.nextDueKm;
      let nextDueDate = p.nextDueDate;
      if (p.triggerMode !== 'km_only' && p.intervalMonths && p.lastDoneDate) {
        const d = new Date(`${p.lastDoneDate}T12:00:00`);
        if (!Number.isNaN(d.getTime())) {
          d.setMonth(d.getMonth() + p.intervalMonths);
          nextDueDate = d.toISOString().slice(0, 10);
        }
      }
      return { ...p, nextDueKm, nextDueDate };
    });
    await saveVehiclePreventivePlans(prevVehicleId, normalized);
    setPrevModalOpen(false);
    setBanner({ ok: true, msg: 'Plano de manutenção preventiva inteligente atualizado.' });
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeOrders.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (q) {
        const hay = `${m.orderNumber || ''} ${m.vehiclePlate} ${m.description} ${m.workshop || ''} ${m.supplierName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeOrders, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const openCount = activeOrders.filter(
      (m) => m.status !== 'completed' && m.status !== 'cancelled'
    ).length;
    const immobilized = activeOrders.filter(
      (m) => m.immobilizesVehicle && m.status !== 'completed' && m.status !== 'cancelled'
    ).length;
    const awaitingApproval = activeOrders.filter(
      (m) => m.status === 'waiting_approval' || m.status === 'quote'
    ).length;
    const totalCost = activeOrders
      .filter((m) => m.status !== 'cancelled')
      .reduce((acc, m) => acc + (m.cost || 0), 0);
    return { openCount, immobilized, awaitingApproval, totalCost };
  }, [activeOrders]);

  const handleExportPdf = (m: MaintenanceOrder) => {
    const v = vehicles.find((x) => x.id === m.vehicleId);
    const totals = computeWorkshopOrderTotals({
      partsUsed: m.partsUsed,
      serviceLines: m.serviceLines,
      laborHours: m.laborHours,
      laborRate: m.laborRate,
      quoteAmount: m.quoteAmount,
    });
    exportWorkOrderPDF(`ordem_oficina_${m.orderNumber || m.id.slice(0, 8)}_${m.vehiclePlate}`, {
      companyName: activeCompany.companyName || activeCompany.tradeName,
      companyTradeName: activeCompany.tradeName || activeCompany.companyName,
      companyTaxId: activeCompany.taxId || '',
      orderNumber: m.orderNumber || m.id.slice(0, 8),
      statusLabel: WORKSHOP_STATUS_LABELS[m.status] || m.status,
      vehiclePlate: m.vehiclePlate,
      vehicleLabel: v ? `${v.brand} ${v.model} (${v.year})` : m.vehiclePlate,
      workshopLabel: m.workshop || m.supplierName || 'Oficina Interna SAF',
      responsibleName: m.mechanicName || '—',
      entryDateTime: (m.entryDateTime || m.entryDate).replace('T', ' '),
      exitDateTime: m.exitDateTime ? m.exitDateTime.replace('T', ' ') : m.exitDate,
      entryKm: m.entryKm ?? m.kmAtService ?? 0,
      exitKm: m.exitKm,
      kmDriven: m.kmDriven,
      downtimeFormatted:
        m.downtimeMinutes !== undefined ? formatDowntimeDuration(m.downtimeMinutes) : 'Em curso',
      reportedFault: m.reportedFault || m.description,
      diagnosis: m.diagnosis,
      workPerformed: m.workPerformed,
      roadTestNotes: m.roadTestNotes,
      releasedBy: m.releasedBy,
      canViewCosts,
      partsRows: (m.partsUsed || []).map((p) => ({
        sku: p.sku || p.reference || '—',
        name: p.name,
        qty: p.quantity,
        unitCost: p.unitCost,
        total: p.totalCost,
        warranty: p.warrantyExpiry,
      })),
      serviceRows: (m.serviceLines || []).map((s) => ({
        description: s.description,
        mode: s.executionMode === 'internal' ? 'Interno' : 'Externo',
        executor: s.technicianOrSupplier || '—',
        hoursOrFixed: s.pricingMode === 'fixed' ? 'Fixo' : `${s.hours || 0}h`,
        total: s.totalCost,
      })),
      partsTotal: totals.partsGross,
      internalLaborTotal: totals.internalLaborGross,
      externalServicesTotal: totals.externalServicesGross,
      grandTotal: totals.totalGross || m.cost || 0,
      photos: (m.photos || [])
        .filter((ph) => ph.includeInPdf !== false)
        .map((ph) => ({ label: ph.label, dataUrl: ph.dataUrl })),
      formatMoney: (val) => formatCurrency(val, cur),
    });
  };

  const columns: ColumnDef<MaintenanceOrder>[] = [
    {
      key: 'wo',
      label: 'Ordem / Matrícula',
      sortValue: (m) => m.vehiclePlate,
      exportValue: (m) => `${m.vehiclePlate} · ${m.orderNumber || m.id.slice(0, 8)} · ${m.description}`,
      render: (m) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-semibold text-zinc-950 dark:text-white">
              {m.vehiclePlate}
            </span>
            <span className="text-[11px] text-zinc-500">{m.orderNumber || m.id.slice(0, 8)}</span>
            {m.immobilizesVehicle && m.status !== 'completed' && m.status !== 'cancelled' && (
              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 text-[10px] font-semibold">
                Imobilizada
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-0.5 truncate max-w-xs">
            {m.description}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Estado & Tipo',
      sortValue: (m) => m.status,
      exportValue: (m) => `${WORKSHOP_STATUS_LABELS[m.status] || m.status} (${TYPE_LABELS[m.type] || m.type})`,
      render: (m) => (
        <div className="space-y-1">
          <span
            className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${
              STATUS_STYLE[m.status] || ''
            }`}
          >
            {WORKSHOP_STATUS_LABELS[m.status] || m.status}
          </span>
          <p className="text-[11px] text-zinc-500">{TYPE_LABELS[m.type] || m.type}</p>
        </div>
      ),
    },
    {
      key: 'timing',
      label: 'Entrada / Imobilização',
      sortValue: (m) => m.entryDateTime || m.entryDate,
      exportValue: (m) => (m.entryDateTime || m.entryDate).replace('T', ' '),
      render: (m) => (
        <div className="text-xs">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            {(m.entryDateTime || m.entryDate).replace('T', ' ')}
          </p>
          <p className="text-[11px] text-zinc-500">
            {m.downtimeMinutes !== undefined
              ? `Imobil.: ${formatDowntimeDuration(m.downtimeMinutes)} · +${m.kmDriven || 0} km`
              : `KM entrada: ${(m.entryKm ?? m.kmAtService ?? 0).toLocaleString('pt-PT')} km`}
          </p>
        </div>
      ),
    },
    {
      key: 'cost',
      label: canViewCosts ? 'Custos / Fatura' : 'Oficina',
      align: 'right',
      sortValue: (m) => (canViewCosts ? m.cost || 0 : 0),
      exportValue: (m) => (canViewCosts ? m.cost || 0 : m.workshop || ''),
      render: (m) =>
        canViewCosts ? (
          <div className="text-xs">
            <p className="font-semibold text-zinc-950 dark:text-white">
              {formatCurrency(m.cost || 0, cur)}
            </p>
            <p className="text-[10px] text-zinc-500">
              {m.linkedSupplierInvoiceId ? 'Fatura Compras ligada (1 AP)' : m.workshop || 'Interna'}
            </p>
          </div>
        ) : (
          <span className="text-xs text-zinc-700 dark:text-zinc-300">{m.workshop || 'Interna'}</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-serif font-semibold text-zinc-950 dark:text-white tracking-tight">
            Oficina e Manutenção
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ordens de oficina, imobilização controlada, peças em stock, manutenção preventiva inteligente e integração financeira sem duplicações.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 p-0.5 bg-white dark:bg-zinc-950 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === 'orders'
                  ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Ordens de Oficina ({activeOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preventive')}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === 'preventive'
                  ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Preventiva Inteligente ({preventiveCounts.overdue + preventiveCounts.approaching} alertas)
            </button>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => openNewWithPreset()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nova Ordem de Oficina
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-3 text-xs font-medium border ${
            banner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-300'
          }`}
        >
          <span>{banner.msg}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline ml-4 cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Ordens Abertas</p>
          <p className="text-2xl font-bold text-zinc-950 dark:text-white mt-1">{kpis.openCount}</p>
          <p className="text-[11px] text-zinc-500 mt-1">{kpis.awaitingApproval} a aguardar aprovação</p>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Viaturas Imobilizadas</p>
          <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">
            {kpis.immobilized}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Bloqueadas para novas reservas</p>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Alertas Preventivos</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
            {preventiveCounts.overdue} venc. / {preventiveCounts.approaching} próx.
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">{preventiveCounts.onTrack} planos em prazo</p>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">
            {canViewCosts ? 'Custo Acumulado' : 'Frota Monitorizada'}
          </p>
          <p className="text-2xl font-bold text-zinc-950 dark:text-white mt-1">
            {canViewCosts ? formatCurrency(kpis.totalCost, cur) : vehicles.length}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {canViewCosts ? 'Peças + mão de obra + externos' : 'Acesso a custos restrito'}
          </p>
        </div>
      </div>

      {/* TAB 1: WORK ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar matrícula, número OS, descrição ou oficina..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            >
              <option value="all">Todos os estados</option>
              {WORKSHOP_STATUS_LIST.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          <DataTable
            tableId="workshop_orders_v10"
            title="Ordens de Oficina e Manutenção"
            data={filteredOrders}
            columns={columns}
            highlightId={highlightId}
            rowActions={(m) => (
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => openEditOrder(m)}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer"
                  title="Abrir / Editar Ordem"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                {canCloseOrder && m.status !== 'completed' && m.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => openExitModal(m)}
                    className="px-2 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer"
                    title="Registar Saída e Encerrar Ordem"
                  >
                    Saída / Encerrar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportPdf(m)}
                  className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] cursor-pointer"
                  title="Exportar PDF da Ordem"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {canDelete && m.status !== 'completed' && (
                  <button
                    type="button"
                    onClick={() => deleteMaintenance(m.id)}
                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-rose-500 text-rose-600 cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          />
        </div>
      )}

      {/* TAB 2: SMART PREVENTIVE MAINTENANCE */}
      {activeTab === 'preventive' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <p className="text-zinc-600 dark:text-zinc-300">
              Monitorização automática por <strong>quilometragem</strong>, <strong>data</strong> ou{' '}
              <strong>o que ocorrer primeiro</strong>. Ao encerrar uma revisão, a próxima meta é recalculada automaticamente.
            </p>
            <div className="flex items-center gap-2">
              <select
                value={prevVehicleId}
                onChange={(e) => setPrevVehicleId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="">Configurar plano da matrícula...</option>
                {vehicles
                  .filter((v) => !v.deletedAt && v.status !== 'sold')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model} ({(v.currentKm || 0).toLocaleString('pt-PT')} km)
                    </option>
                  ))}
              </select>
              {canEdit && (
                <button
                  type="button"
                  disabled={!prevVehicleId}
                  onClick={() => prevVehicleId && openPreventiveConfig(prevVehicleId)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Configurar Plano
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {preventiveEvaluations.length === 0 ? (
              <div className="col-span-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-8 text-center text-xs text-zinc-500">
                Selecione uma matrícula acima para configurar planos preventivos por km, data ou o que ocorrer primeiro.
              </div>
            ) : (
              preventiveEvaluations.map((ev) => {
                const badge = PREVENTIVE_BADGE[ev.status];
                return (
                  <div
                    key={`${ev.vehicleId}-${ev.planId}`}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-zinc-950 dark:text-white">
                          {ev.vehiclePlate}
                        </p>
                        <p className="font-medium text-zinc-700 dark:text-zinc-300">{ev.label}</p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                      <div>
                        <p className="text-zinc-400">KM Atual / Meta</p>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {ev.currentKm.toLocaleString('pt-PT')} /{' '}
                          {ev.nextDueKm ? `${ev.nextDueKm.toLocaleString('pt-PT')} km` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-zinc-400">Data Limite</p>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {ev.nextDueDate || '—'}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {ev.remainingKm !== undefined
                        ? `Faltam ${ev.remainingKm.toLocaleString('pt-PT')} km`
                        : ''}
                      {ev.remainingKm !== undefined && ev.remainingDays !== undefined ? ' · ' : ''}
                      {ev.remainingDays !== undefined ? `${ev.remainingDays} dias` : ''}
                      {ev.limitingFactor !== 'none'
                        ? ` (limite prioritário: ${ev.limitingFactor === 'km' ? 'KM' : 'Data'})`
                        : ''}
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => openPreventiveConfig(ev.vehicleId)}
                        className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-white underline cursor-pointer"
                      >
                        Ajustar plano
                      </button>
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() =>
                            openNewWithPreset({
                              vehicleId: ev.vehicleId,
                              plate: ev.vehiclePlate,
                              sourceOrigin: 'preventive_alert',
                              preventiveType: ev.itemType,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-[11px] font-semibold cursor-pointer"
                        >
                          <Wrench className="w-3 h-3" />
                          Abrir Ordem
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ORDER FORM MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingOrder
            ? `Ordem de Oficina · ${editingOrder.orderNumber || editingOrder.id.slice(0, 8)}`
            : 'Nova Ordem de Oficina'
        }
        size="xl"
      >
        <form onSubmit={handleSaveOrder} className="space-y-4 text-xs">
          <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2">
            {[
              { id: 'general', label: '1. Entrada & Diagnóstico' },
              { id: 'parts', label: `2. Peças / Stock (${form.partsUsed?.length || 0})` },
              { id: 'services', label: `3. Serviços (${form.serviceLines?.length || 0})` },
              { id: 'finance', label: '4. Faturação, Fotos & Custos' },
              ...(editingOrder ? [{ id: 'audit', label: '5. Auditoria' }] : []),
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setFormTab(tb.id as typeof formTab)}
                className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                  formTab === tb.id
                    ? 'bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
              >
                {tb.label}
              </button>
            ))}
          </div>

          {bookingConflicts.length > 0 && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-rose-800 dark:text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Atenção: existem {bookingConflicts.length} contrato(s)/reserva(s) sobrepostos a esta imobilização!
                </p>
                <p className="text-[11px] mt-0.5">
                  {bookingConflicts
                    .map((c) => `${c.contractNumber} (${c.clientName}: ${c.startDate} → ${c.endDate})`)
                    .join(' · ')}
                </p>
              </div>
            </div>
          )}

          {recurringSuggestions.length > 0 && formTab === 'general' && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-1.5">
              <p className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                Histórico de Avarias Recorrentes e Garantias Ativas nesta Matrícula
              </p>
              {recurringSuggestions.map((s) => (
                <p key={s.orderId} className="text-[11px] text-amber-800 dark:text-amber-300">
                  <strong>{s.orderNumber}</strong> ({s.orderDate}): {s.summary}
                  {s.activeWarrantiesCount > 0 && (
                    <span className="ml-1 font-semibold text-emerald-700 dark:text-emerald-300">
                      [{s.activeWarrantiesCount} garantia(s) ativa(s)]
                    </span>
                  )}
                </p>
              ))}
            </div>
          )}

          {formTab === 'general' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">N.º Ordem</label>
                <input
                  type="text"
                  value={form.orderNumber || ''}
                  onChange={(e) => setForm({ ...form, orderNumber: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Viatura (Matrícula) *</label>
                <select
                  value={form.vehicleId}
                  onChange={(e) => handleSelectVehicle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="">Selecionar matrícula...</option>
                  {vehicles
                    .filter((v) => !v.deletedAt)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} — {v.brand} {v.model} ({(v.currentKm || 0).toLocaleString('pt-PT')} km)
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Estado da Ordem</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as MaintenanceStatus })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  {WORKSHOP_STATUS_LIST.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Tipo de Manutenção</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value as MaintenanceType })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  {(Object.keys(TYPE_LABELS) as MaintenanceType[]).map((k) => (
                    <option key={k} value={k}>
                      {TYPE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Execução</label>
                <select
                  value={form.serviceMode || 'internal'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      serviceMode: e.target.value as 'internal' | 'external' | 'mixed',
                      workshop:
                        e.target.value === 'internal'
                          ? 'Oficina Interna SAF Braga'
                          : form.supplierName || '',
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="internal">Oficina Interna</option>
                  <option value="external">Oficina Externa / Fornecedor</option>
                  <option value="mixed">Mista (Interna + Externa)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  {form.serviceMode === 'external' ? 'Fornecedor / Oficina Externa' : 'Responsável Interno'}
                </label>
                {form.serviceMode === 'external' ? (
                  <select
                    value={form.supplierId || ''}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setForm({
                        ...form,
                        supplierId: sup?.id || '',
                        supplierName: sup?.name || '',
                        workshop: sup?.name || form.workshop,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  >
                    <option value="">Selecionar fornecedor...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.taxId || 'S/ NIF'})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={form.mechanicName || ''}
                    onChange={(e) => setForm({ ...form, mechanicName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Data e Hora de Entrada *</label>
                <input
                  type="datetime-local"
                  value={form.entryDateTime || ''}
                  onChange={(e) => setForm({ ...form, entryDateTime: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Previsão de Conclusão</label>
                <input
                  type="date"
                  value={form.estimatedCompletionDate || ''}
                  onChange={(e) => setForm({ ...form, estimatedCompletionDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">KM de Entrada *</label>
                <input
                  type="number"
                  min={0}
                  value={form.entryKm || 0}
                  onChange={(e) => setForm({ ...form, entryKm: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>

              {form.cartrackKmAtEntry ? (
                <div className="sm:col-span-3 rounded-lg border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sky-900 dark:text-sky-200">
                      Leitura Cartrack disponível: {form.cartrackKmAtEntry.toLocaleString('pt-PT')} km
                      {form.cartrackReadingAt
                        ? ` (em ${form.cartrackReadingAt.slice(0, 16).replace('T', ' ')})`
                        : ''}
                    </p>
                    <p className="text-[11px] text-sky-800 dark:text-sky-300">
                      Confirme a quilometragem real no painel da viatura antes de iniciar a intervenção.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={panelKmConfirmed}
                      onChange={(e) => setPanelKmConfirmed(e.target.checked)}
                    />
                    KM confirmado no painel
                  </label>
                </div>
              ) : null}

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Descrição / Motivo da Entrada *</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Ex.: Revisão periódica dos 85.000 km + substituição filtro de óleo"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 w-full cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.immobilizesVehicle)}
                    onChange={(e) => setForm({ ...form, immobilizesVehicle: e.target.checked })}
                  />
                  <span>Imobiliza viatura (bloqueia reservas)</span>
                </label>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">Avaria Reportada / Diagnóstico</label>
                <textarea
                  rows={2}
                  value={form.reportedFault || ''}
                  onChange={(e) => setForm({ ...form, reportedFault: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>
          )}

          {formTab === 'parts' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-[#C6A15B]/40">
                <div className="text-[11px] text-zinc-700 dark:text-zinc-300">
                  <strong className="text-zinc-950 dark:text-white">Catálogo Drive360 / Brightmotive:</strong>{' '}
                  Pesquise peças pela matrícula (<span className="font-mono">{selectedVehicle?.plate || '—'}</span>), VIN (<span className="font-mono">{selectedVehicle?.vin || '—'}</span>), referência OE ou fabricante.
                </div>
                <button
                  type="button"
                  onClick={() => setDrive360ModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Pesquisar peças Drive360</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-1">Pesquisar Stock (SKU / Ref / Nome)</label>
                  <input
                    type="text"
                    value={partSearch}
                    onChange={(e) => setPartSearch(e.target.value)}
                    placeholder="Ex.: FLT-001 ou Filtro óleo"
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-1">Peça em Stock</label>
                  <select
                    value={selectedStockPartId}
                    onChange={(e) => {
                      const sp = stockParts.find((p) => p.id === e.target.value);
                      setSelectedStockPartId(e.target.value);
                      if (sp) setPartUnitPrice(sp.avgUnitCost);
                    }}
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  >
                    <option value="">Entrada livre / selecionar do stock...</option>
                    {filteredStock.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.sku} — {sp.name} (Stock: {sp.currentQty} {sp.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Qtd</label>
                  <input
                    type="number"
                    min={1}
                    value={partQty}
                    onChange={(e) => setPartQty(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Custo Unit. (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={partUnitPrice}
                    onChange={(e) => setPartUnitPrice(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5">
                      Garantia (meses):
                      <input
                        type="number"
                        min={0}
                        value={partWarrantyMonths}
                        onChange={(e) => setPartWarrantyMonths(Number(e.target.value))}
                        className="w-16 px-2 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={partAdditional}
                        onChange={(e) => setPartAdditional(e.target.checked)}
                      />
                      Linha adicional (requer aprovação)
                    </label>
                  </div>
                  {canManageStock && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleAddPartLine('reserved')}
                        className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-medium cursor-pointer"
                      >
                        Reservar Peça
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddPartLine('applied')}
                        className="px-3 py-1.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
                      >
                        Aplicar (Saída Única Stock)
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {(form.partsUsed || []).length === 0 ? (
                <p className="text-zinc-500 text-center py-4">Nenhuma peça adicionada a esta ordem.</p>
              ) : (
                <div className="space-y-2">
                  {(form.partsUsed || []).map((pl) => {
                    const stockObj = pl.partId ? stockParts.find((s) => s.id === pl.partId) : null;
                    const insufficient = stockObj ? stockObj.currentQty < pl.quantity && !pl.deductedFromStock : false;
                    return (
                      <div
                        key={pl.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800"
                      >
                        <div>
                          <p className="font-semibold text-zinc-900 dark:text-white">
                            {pl.sku ? `[${pl.sku}] ` : ''}
                            {pl.name} × {pl.quantity}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            Estado: <strong>{pl.stockStatus || 'applied'}</strong>
                            {pl.deductedFromStock ? ' · Baixada do stock' : ''}
                            {pl.warrantyExpiry ? ` · Garantia até ${pl.warrantyExpiry}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {canViewCosts && (
                            <span className="font-semibold">{formatCurrency(pl.totalCost, cur)}</span>
                          )}
                          {insufficient && (
                            <button
                              type="button"
                              onClick={() => handleCreatePurchaseRequestForPart(pl)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-600 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <ShoppingCart className="w-3 h-3" />
                              Pedir Compra
                            </button>
                          )}
                          {pl.stockStatus === 'applied' && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  partsUsed: (f.partsUsed || []).map((x) =>
                                    x.id === pl.id ? { ...x, stockStatus: 'returned', returnedQty: x.quantity } : x
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] cursor-pointer"
                              title="Devolver peça não usada ao stock"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Devolver
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                partsUsed: (f.partsUsed || []).filter((x) => x.id !== pl.id),
                              }))
                            }
                            className="p-1 text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {formTab === 'services' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-1">Descrição do Serviço / Mão de Obra</label>
                  <input
                    type="text"
                    value={svcDesc}
                    onChange={(e) => setSvcDesc(e.target.value)}
                    placeholder="Ex.: Mão de obra revisão e diagnóstico"
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Tipo</label>
                  <select
                    value={svcExec}
                    onChange={(e) => setSvcExec(e.target.value as 'internal' | 'external')}
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  >
                    <option value="internal">Interno</option>
                    <option value="external">Externo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Cobrança</label>
                  <select
                    value={svcBilling}
                    onChange={(e) => setSvcBilling(e.target.value as 'hourly' | 'fixed')}
                    className="w-full px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  >
                    <option value="hourly">Por Hora</option>
                    <option value="fixed">Valor Fixo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">
                    {svcBilling === 'hourly' ? 'Horas' : 'Qtd'}
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min={0.25}
                    value={svcQty}
                    onChange={(e) => setSvcQty(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Tarifa (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={svcRate}
                    onChange={(e) => setSvcRate(Number(e.target.value))}
                    className="w-full px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-6 flex items-center justify-between pt-1">
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      value={svcTech}
                      onChange={(e) => setSvcTech(e.target.value)}
                      placeholder="Técnico ou oficina externa"
                      className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                    />
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={svcAdditional}
                        onChange={(e) => setSvcAdditional(e.target.checked)}
                      />
                      Serviço adicional (aprovação)
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddServiceLine}
                    className="px-3 py-1.5 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
                  >
                    Adicionar Serviço
                  </button>
                </div>
              </div>

              {(form.serviceLines || []).map((sl) => (
                <div
                  key={sl.id}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800"
                >
                  <div>
                    <p className="font-semibold text-zinc-900 dark:text-white">{sl.description}</p>
                    <p className="text-[11px] text-zinc-500">
                      {sl.executionMode === 'internal' ? 'Mão de obra interna' : 'Serviço externo'} ·{' '}
                      {sl.pricingMode === 'fixed'
                        ? 'Valor fixo'
                        : `${sl.hours || 0}h × ${canViewCosts ? formatCurrency(sl.hourlyRate || 0, cur) : '—'}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {canViewCosts && (
                      <span className="font-semibold">{formatCurrency(sl.totalCost, cur)}</span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          serviceLines: (f.serviceLines || []).filter((x) => x.id !== sl.id),
                        }))
                      }
                      className="p-1 text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {formTab === 'finance' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2">
                <label className="block font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                  <Link2 className="w-4 h-4 text-[#C6A15B]" />
                  Associar Fatura de Fornecedor já lançada em Compras (Sem Duplicar Conta a Pagar)
                </label>
                <select
                  value={form.linkedSupplierInvoiceId || ''}
                  onChange={(e) => setForm({ ...form, linkedSupplierInvoiceId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="">Sem fatura de Compras associada</option>
                  {supplierInvoices
                    .filter((inv) => !inv.deletedAt)
                    .map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.documentNumber} — {inv.supplierName} ({inv.issueDate}) ·{' '}
                        {canViewCosts ? formatCurrency(inv.totalGross, cur) : 'Fatura'}
                      </option>
                    ))}
                </select>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  {routingPreview.reason}
                </p>
              </div>

              {canViewCosts ? (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Orçamento Previsto (€)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={form.quoteAmount || 0}
                        onChange={(e) => setForm({ ...form, quoteAmount: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      />
                    </div>
                    <div className="flex items-end">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canApprove}
                          checked={Boolean(form.quoteApproved)}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              quoteApproved: e.target.checked,
                              quoteApprovedBy: e.target.checked ? userProfile?.displayName : undefined,
                            })
                          }
                        />
                        <span>Orçamento Aprovado {!canApprove ? '(sem permissão)' : ''}</span>
                      </label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <div>
                      <p className="text-[10px] text-zinc-500">Peças / Materiais</p>
                      <p className="font-bold">{formatCurrency(formTotals.partsGross, cur)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500">Mão de Obra Interna</p>
                      <p className="font-bold">{formatCurrency(formTotals.internalLaborGross, cur)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500">Serviços Externos</p>
                      <p className="font-bold">{formatCurrency(formTotals.externalServicesGross, cur)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500">Total da Ordem (Desvio)</p>
                      <p className="font-bold text-[#9A7732] dark:text-[#D4AF37]">
                        {formatCurrency(formTotals.totalGross, cur)} (
                        {formTotals.varianceVsQuote >= 0 ? '+' : ''}
                        {formatCurrency(formTotals.varianceVsQuote, cur)})
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-3 text-zinc-500">
                  Visualização de custos e desvios orçamentais reservada a utilizadores autorizados.
                </div>
              )}

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-[#C6A15B]" />
                    Fotografias da Intervenção (selecionar para PDF)
                  </span>
                  <label className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer font-medium">
                    Carregar Fotos
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(e) => handleUploadPhoto(e.target.files)}
                    />
                  </label>
                </div>
                {(form.photos || []).length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(form.photos || []).map((ph) => (
                      <div
                        key={ph.id}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                      >
                        <img src={ph.dataUrl} alt={ph.label} className="w-full h-24 object-cover" />
                        <div className="p-1.5 flex items-center justify-between text-[10px]">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={ph.includeInPdf !== false}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  photos: (f.photos || []).map((x) =>
                                    x.id === ph.id ? { ...x, includeInPdf: e.target.checked } : x
                                  ),
                                }))
                              }
                            />
                            PDF
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                photos: (f.photos || []).filter((x) => x.id !== ph.id),
                              }))
                            }
                            className="text-rose-600 cursor-pointer"
                          >
                            Remover
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {formTab === 'audit' && editingOrder && (
            <RecordAuditHistoryTab
              module="maintenance"
              recordId={editingOrder.id}
              recordLabel={`${editingOrder.orderNumber || editingOrder.id} (${editingOrder.vehiclePlate})`}
              vehiclePlate={editingOrder.vehiclePlate}
            />
          )}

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
              {saving ? 'A guardar...' : 'Guardar Ordem de Oficina'}
            </button>
          </div>
        </form>
      </Modal>

      {/* EXIT & CLOSE MODAL */}
      <Modal
        open={Boolean(exitModalOrder)}
        onClose={() => setExitModalOrder(null)}
        title="Saída de Oficina e Encerramento da Ordem"
        size="lg"
      >
        {exitModalOrder && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 p-3 grid grid-cols-3 gap-2">
              <div>
                <p className="text-[10px] text-zinc-500">Matrícula / OS</p>
                <p className="font-semibold">
                  {exitModalOrder.vehiclePlate} · {exitModalOrder.orderNumber}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Entrada</p>
                <p className="font-semibold">
                  {(exitModalOrder.entryDateTime || exitModalOrder.entryDate).replace('T', ' ')}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">KM Entrada</p>
                <p className="font-semibold">
                  {(exitModalOrder.entryKm ?? exitModalOrder.kmAtService ?? 0).toLocaleString('pt-PT')} km
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Data e Hora de Saída *
                </label>
                <input
                  type="datetime-local"
                  value={exitDateTime}
                  onChange={(e) => setExitDateTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Quilometragem de Saída *
                </label>
                <input
                  type="number"
                  min={0}
                  value={exitKm}
                  onChange={(e) => setExitKm(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            {exitValidation && (
              <div
                className={`rounded-xl p-3 border ${
                  exitValidation.valid
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-200'
                }`}
              >
                {exitValidation.valid ? (
                  <p className="font-semibold">
                    Tempo de imobilização: {exitValidation.downtimeFormatted} · Percorrido em oficina:{' '}
                    {exitValidation.kmDriven} km
                  </p>
                ) : (
                  <p className="font-medium">{exitValidation.error || 'Dados de saída inválidos.'}</p>
                )}
              </div>
            )}

            {exitValidation?.kmDiscrepancyFlag && (
              <div>
                <label className="block text-[11px] font-medium text-amber-700 dark:text-amber-300 mb-1">
                  Justificação obrigatória (KM de saída inferior ao KM de entrada — será auditada) *
                </label>
                <input
                  type="text"
                  value={exitKmCorrectionReason}
                  onChange={(e) => setExitKmCorrectionReason(e.target.value)}
                  placeholder="Ex.: Erro de digitação na entrada (leitura confirmada no quadrante)"
                  className="w-full px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-950"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Diagnóstico Final</label>
              <input
                type="text"
                value={exitDiagnosis}
                onChange={(e) => setExitDiagnosis(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Trabalhos Executados</label>
              <textarea
                rows={2}
                value={exitWorkPerformed}
                onChange={(e) => setExitWorkPerformed(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Responsável pela Libertação</label>
                <input
                  type="text"
                  value={exitReleasedBy}
                  onChange={(e) => setExitReleasedBy(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
              <div className="flex items-end">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exitRoadTestPassed}
                    onChange={(e) => setExitRoadTestPassed(e.target.checked)}
                  />
                  <span>Teste de estrada aprovado</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setExitModalOrder(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={closingBusy || !exitValidation?.valid}
                onClick={handleConfirmExitAndClose}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold disabled:opacity-40 cursor-pointer"
              >
                {closingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Confirmar Saída e Encerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* PREVENTIVE PLAN CONFIG MODAL */}
      <Modal
        open={prevModalOpen}
        onClose={() => setPrevModalOpen(false)}
        title="Configurar Plano de Manutenção Preventiva Inteligente"
        size="xl"
      >
        <div className="space-y-3 text-xs">
          <p className="text-zinc-500">
            Ative os planos aplicáveis à viatura e defina o intervalo por quilómetros, por meses ou pelo critério &quot;O que ocorrer primeiro&quot;.
          </p>
          <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
            {prevPlansDraft.map((p, idx) => (
              <div
                key={p.id}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800"
              >
                <label className="sm:col-span-3 inline-flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={p.active}
                    onChange={(e) =>
                      setPrevPlansDraft((list) =>
                        list.map((item, i) => (i === idx ? { ...item, active: e.target.checked } : item))
                      )
                    }
                  />
                  <span>{p.label}</span>
                </label>
                <select
                  value={p.triggerMode}
                  onChange={(e) =>
                    setPrevPlansDraft((list) =>
                      list.map((item, i) =>
                        i === idx
                          ? { ...item, triggerMode: e.target.value as VehiclePreventivePlan['triggerMode'] }
                          : item
                      )
                    )
                  }
                  className="sm:col-span-3 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <option value="whichever_first">O que ocorrer 1.º</option>
                  <option value="km_only">Apenas KM</option>
                  <option value="date_only">Apenas Data</option>
                </select>
                <input
                  type="number"
                  placeholder="Intervalo KM"
                  value={p.intervalKm || ''}
                  onChange={(e) =>
                    setPrevPlansDraft((list) =>
                      list.map((item, i) =>
                        i === idx ? { ...item, intervalKm: Number(e.target.value) || undefined } : item
                      )
                    )
                  }
                  className="sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
                <input
                  type="number"
                  placeholder="Meses"
                  value={p.intervalMonths || ''}
                  onChange={(e) =>
                    setPrevPlansDraft((list) =>
                      list.map((item, i) =>
                        i === idx
                          ? { ...item, intervalMonths: Number(e.target.value) || undefined }
                          : item
                      )
                    )
                  }
                  className="sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
                <input
                  type="date"
                  value={p.lastDoneDate || ''}
                  onChange={(e) =>
                    setPrevPlansDraft((list) =>
                      list.map((item, i) =>
                        i === idx ? { ...item, lastDoneDate: e.target.value } : item
                      )
                    )
                  }
                  className="sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setPrevModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSavePreventiveConfig}
              className="px-4 py-2 rounded-lg bg-zinc-950 dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
            >
              Guardar Planos Preventivos
            </button>
          </div>
        </div>
      </Modal>

      <Drive360PartsModal
        open={drive360ModalOpen}
        onClose={() => setDrive360ModalOpen(false)}
        vehicleId={selectedVehicle?.id}
        vehiclePlate={selectedVehicle?.plate}
        vehicleVin={selectedVehicle?.vin}
        workOrderId={editingOrder?.id}
        workOrderNumber={form.orderNumber}
        onOrderCreated={(orderNum) =>
          setBanner({
            ok: true,
            msg: `Ordem de Compra ${orderNum} (Drive360) criada em rascunho e ligada a esta Ordem de Serviço e matrícula.`,
          })
        }
      />
    </div>
  );
};
