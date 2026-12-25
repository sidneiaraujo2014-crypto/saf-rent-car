import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Eye,
  FileMinus2,
  FileScan,
  FileSpreadsheet,
  History,
  PackageCheck,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  Scale,
  ShoppingCart,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import { formatSaveError } from '../lib/firebase';
import {
  computePurchaseInvoiceOpenBalance,
  computeSupplierBalanceSummary,
} from '../lib/purchasingEngine';
import { reconcileSupplierInvoiceWithOrderAndReceipts } from '../lib/drive360Engine';
import {
  PaymentMethod,
  PurchaseLineItem,
  PurchaseOrder,
  PurchaseQuote,
  Supplier,
  SupplierCategory,
  SupplierInvoice,
  SupplierInvoiceDocType,
  SupplierQuoteOffer,
} from '../types/erp';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { SmartPurchaseIntakeModal } from '../components/SmartPurchaseIntakeModal';

type PurchasingTab = 'suppliers' | 'quotes' | 'orders' | 'invoices';

const SUPPLIER_CATEGORIES: { value: SupplierCategory; label: string }[] = [
  { value: 'parts', label: 'Peças & Componentes' },
  { value: 'workshop', label: 'Oficina & Serviços Auto' },
  { value: 'tires', label: 'Pneus & Jantes' },
  { value: 'fuel', label: 'Combustíveis & Energia' },
  { value: 'insurance', label: 'Seguros & Mediação' },
  { value: 'vehicles', label: 'Viaturas & Stands' },
  { value: 'services', label: 'Serviços & Logística' },
  { value: 'general', label: 'Fornecedor Geral' },
];

function computeLine(item: Omit<PurchaseLineItem, 'netTotal' | 'vatAmount' | 'grossTotal'>): PurchaseLineItem {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const price = Math.max(0, Number(item.unitPrice) || 0);
  const vatRate = Math.max(0, Number(item.vatRate) || 0);
  const netTotal = Math.round(qty * price * 100) / 100;
  const vatAmount = Math.round(netTotal * (vatRate / 100) * 100) / 100;
  const grossTotal = Math.round((netTotal + vatAmount) * 100) / 100;
  return { ...item, quantity: qty, unitPrice: price, vatRate, netTotal, vatAmount, grossTotal };
}

export const PurchasingModule: React.FC<{ highlightId?: string }> = ({ highlightId }) => {
  const {
    suppliers,
    purchaseQuotes,
    purchaseOrders,
    supplierInvoices,
    vehicles,
    maintenances,
    costCenters,
    stockParts,
    bankAccounts,
    transactions,
    saveSupplier,
    deleteSupplier,
    savePurchaseQuote,
    deletePurchaseQuote,
    savePurchaseOrder,
    receivePurchaseOrder,
    deletePurchaseOrder,
    saveSupplierInvoice,
    approveSupplierInvoice,
    settleSupplierInvoicePayment,
    createCreditNoteOrReturnForInvoice,
    deleteSupplierInvoice,
    hasPermission,
    getIdToken,
    userProfile,
    user,
    language,
    companySettings,
  } = useErp();

  const t = translations[language];
  const cur = companySettings.currency || 'EUR';
  const defaultVat = companySettings.taxRate ?? 23;
  const todayStr = new Date().toISOString().slice(0, 10);

  const canCreate = hasPermission('purchasing', 'create');
  const canEdit = hasPermission('purchasing', 'edit');
  const canDelete = hasPermission('purchasing', 'delete');
  const canApprove = hasPermission('purchasing', 'approve');
  const canSettle = hasPermission('purchasing', 'settle') || hasPermission('finance', 'settle');

  const [tab, setTab] = useState<PurchasingTab>('invoices');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Smart Nova Compra, Payment, Credit Note & Detail Drawer state
  const [smartIntakeOpen, setSmartIntakeOpen] = useState(false);
  const [smartEditingInv, setSmartEditingInv] = useState<SupplierInvoice | null>(null);
  const [detailInvoice, setDetailInvoice] = useState<SupplierInvoice | null>(null);
  const [payingInvoice, setPayingInvoice] = useState<SupplierInvoice | null>(null);
  const [payForm, setPayForm] = useState({
    amount: 0,
    effectiveDate: todayStr,
    paymentMethod: 'bank_transfer' as PaymentMethod,
    bankAccountId: '',
    proofUrl: '',
    proofName: '',
    notes: '',
  });
  const [creditInvoice, setCreditInvoice] = useState<SupplierInvoice | null>(null);
  const [creditForm, setCreditForm] = useState({
    docType: 'credit_note' as 'credit_note' | 'return_note',
    documentNumber: '',
    issueDate: todayStr,
    reason: '',
    subtotalNet: 0,
    vatRate: defaultVat,
    returnToStock: false,
    atcud: '',
    notes: '',
  });

  // Auto-open highlighted invoice when navigated from Contas a Pagar or DRE
  useEffect(() => {
    if (!highlightId) return;
    const foundInv = supplierInvoices.find((i) => i.id === highlightId);
    if (foundInv) {
      setTab('invoices');
      setDetailInvoice(foundInv);
    } else if (purchaseOrders.some((o) => o.id === highlightId)) {
      setTab('orders');
    } else if (suppliers.some((s) => s.id === highlightId)) {
      setTab('suppliers');
    }
  }, [highlightId, supplierInvoices, purchaseOrders, suppliers]);

  // ==================== SUPPLIERS STATE ====================
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [historySup, setHistorySup] = useState<Supplier | null>(null);
  const [supForm, setSupForm] = useState({
    code: '',
    name: '',
    nif: '',
    category: 'parts' as SupplierCategory,
    address: '',
    postalCode: '',
    city: '',
    country: companySettings.country === 'BR' ? 'Brasil' : 'Portugal',
    phone: '',
    whatsapp: '',
    email: '',
    contactPerson: '',
    iban: '',
    paymentTerms: '30 dias',
    rating: 4,
    ratingNotes: '',
    active: true,
    notes: '',
  });

  // ==================== QUOTES (RFQ) STATE ====================
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<PurchaseQuote | null>(null);
  const [comparingQuote, setComparingQuote] = useState<PurchaseQuote | null>(null);
  const [quoteForm, setQuoteForm] = useState({
    quoteNumber: '',
    title: '',
    requestDate: todayStr,
    deadlineDate: '',
    status: 'comparing' as PurchaseQuote['status'],
    vehicleId: '',
    workOrderId: '',
    costCenterId: '',
    notes: '',
    items: [] as PurchaseLineItem[],
    offers: [] as SupplierQuoteOffer[],
  });
  const [newOffer, setNewOffer] = useState({
    supplierId: '',
    quotedNet: 0,
    deliveryDays: 2,
    validUntil: '',
    paymentTerms: '30 dias',
    notes: '',
  });

  // ==================== PURCHASE ORDERS STATE ====================
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [receivingPo, setReceivingPo] = useState<PurchaseOrder | null>(null);
  const [receiveOpts, setReceiveOpts] = useState({ updateStock: true, createPayable: false, receivedDate: todayStr, notes: '' });
  const [receiveQtyByLine, setReceiveQtyByLine] = useState<Record<string, number>>({});
  const [poForm, setPoForm] = useState({
    orderNumber: '',
    supplierId: '',
    orderDate: todayStr,
    expectedDeliveryDate: '',
    vehicleId: '',
    workOrderId: '',
    costCenterId: '',
    notes: '',
    items: [] as PurchaseLineItem[],
  });

  // ==================== SUPPLIER INVOICES & OCR STATE ====================
  const [invModalOpen, setInvModalOpen] = useState(false);
  const [invModalTab, setInvModalTab] = useState<'details' | 'audit'>('details');
  const [editingInv, setEditingInv] = useState<SupplierInvoice | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const ocrInputRef = useRef<HTMLInputElement | null>(null);
  const [invOpts, setInvOpts] = useState({ createPayable: true, updateStock: false });
  const [invForm, setInvForm] = useState({
    docType: 'invoice' as SupplierInvoiceDocType,
    documentNumber: '',
    supplierId: '',
    supplierName: '',
    supplierNif: '',
    purchaseOrderId: '',
    issueDate: todayStr,
    dueDate: todayStr,
    status: 'pending' as SupplierInvoice['status'],
    vehicleId: '',
    workOrderId: '',
    costCenterId: '',
    ocrExtracted: false,
    ocrSourceFileName: '',
    notes: '',
    items: [] as PurchaseLineItem[],
  });

  const [saving, setSaving] = useState(false);

  // ==================== KPI SUMMARY ====================
  const kpis = useMemo(() => {
    const activeSuppliers = suppliers.filter((s) => s.active).length;
    const openQuotes = purchaseQuotes.filter((q) => q.status !== 'awarded' && q.status !== 'cancelled').length;
    const pendingOrders = purchaseOrders.filter((o) => o.status !== 'received' && o.status !== 'cancelled').length;
    const totalPurchased = supplierInvoices
      .filter((i) => i.status !== 'cancelled')
      .reduce((acc, i) => acc + (i.docType === 'invoice' ? i.totalGross : -i.totalGross), 0);
    return { activeSuppliers, openQuotes, pendingOrders, totalPurchased };
  }, [suppliers, purchaseQuotes, purchaseOrders, supplierInvoices]);

  // ==================== HELPERS FOR LINE ITEMS ====================
  const emptyLine = (): PurchaseLineItem =>
    computeLine({
      id: `ln_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      description: '',
      quantity: 1,
      unitPrice: 0,
      vatRate: defaultVat,
      updateStock: true,
    });

  const sumLines = (items: PurchaseLineItem[]) => {
    const subtotalNet = Math.round(items.reduce((s, i) => s + i.netTotal, 0) * 100) / 100;
    const totalVat = Math.round(items.reduce((s, i) => s + i.vatAmount, 0) * 100) / 100;
    const totalGross = Math.round(items.reduce((s, i) => s + i.grossTotal, 0) * 100) / 100;
    return { subtotalNet, totalVat, totalGross };
  };

  // ==================== SUPPLIER HANDLERS ====================
  const openNewSupplier = () => {
    setEditingSup(null);
    setSupForm({
      code: `FOR-${String(suppliers.length + 1).padStart(4, '0')}`,
      name: '',
      nif: '',
      category: 'parts',
      address: '',
      postalCode: '',
      city: '',
      country: companySettings.country === 'BR' ? 'Brasil' : 'Portugal',
      phone: '',
      whatsapp: '',
      email: '',
      contactPerson: '',
      iban: '',
      paymentTerms: '30 dias',
      rating: 4,
      ratingNotes: '',
      active: true,
      notes: '',
    });
    setSupModalOpen(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSup(s);
    setSupForm({
      code: s.code,
      name: s.name,
      nif: s.nif,
      category: s.category,
      address: s.address || '',
      postalCode: s.postalCode || '',
      city: s.city || '',
      country: s.country || 'Portugal',
      phone: s.phone || '',
      whatsapp: s.whatsapp || '',
      email: s.email || '',
      contactPerson: s.contactPerson || '',
      iban: s.iban || '',
      paymentTerms: s.paymentTerms || '30 dias',
      rating: s.rating || 4,
      ratingNotes: s.ratingNotes || '',
      active: s.active,
      notes: s.notes || '',
    });
    setSupModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supForm.name.trim() || !supForm.nif.trim()) return;
    setSaving(true);
    try {
      await saveSupplier(supForm, editingSup?.id);
      setSupModalOpen(false);
      setFeedback({ type: 'ok', text: `Fornecedor ${supForm.name} guardado com sucesso.` });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Não foi possível guardar o fornecedor.') });
    } finally {
      setSaving(false);
    }
  };

  // ==================== QUOTE (RFQ) HANDLERS ====================
  const openNewQuote = () => {
    setEditingQuote(null);
    setQuoteForm({
      quoteNumber: `COT-${new Date().getFullYear()}-${String(purchaseQuotes.length + 1).padStart(4, '0')}`,
      title: '',
      requestDate: todayStr,
      deadlineDate: '',
      status: 'comparing',
      vehicleId: '',
      workOrderId: '',
      costCenterId: '',
      notes: '',
      items: [emptyLine()],
      offers: [],
    });
    setQuoteModalOpen(true);
  };

  const openEditQuote = (q: PurchaseQuote) => {
    setEditingQuote(q);
    setQuoteForm({
      quoteNumber: q.quoteNumber,
      title: q.title,
      requestDate: q.requestDate,
      deadlineDate: q.deadlineDate || '',
      status: q.status,
      vehicleId: q.vehicleId || '',
      workOrderId: q.workOrderId || '',
      costCenterId: q.costCenterId || '',
      notes: q.notes || '',
      items: q.items.length > 0 ? q.items : [emptyLine()],
      offers: q.offers || [],
    });
    setQuoteModalOpen(true);
  };

  const handleAddOfferToQuote = () => {
    const sup = suppliers.find((s) => s.id === newOffer.supplierId);
    if (!sup || newOffer.quotedNet <= 0) return;
    const net = Math.round(newOffer.quotedNet * 100) / 100;
    const gross = Math.round(net * (1 + defaultVat / 100) * 100) / 100;
    const offer: SupplierQuoteOffer = {
      id: `off_${Date.now().toString(36)}`,
      supplierId: sup.id,
      supplierName: sup.name,
      quotedNet: net,
      quotedGross: gross,
      deliveryDays: Math.max(0, Number(newOffer.deliveryDays) || 0),
      validUntil: newOffer.validUntil || undefined,
      paymentTerms: newOffer.paymentTerms || sup.paymentTerms,
      notes: newOffer.notes || undefined,
    };
    setQuoteForm((prev) => ({ ...prev, offers: [...prev.offers, offer] }));
    setNewOffer({ supplierId: '', quotedNet: 0, deliveryDays: 2, validUntil: '', paymentTerms: '30 dias', notes: '' });
  };

  const handleSaveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteForm.title.trim()) return;
    setSaving(true);
    try {
      const veh = vehicles.find((v) => v.id === quoteForm.vehicleId);
      const wo = maintenances.find((m) => m.id === quoteForm.workOrderId);
      const cc = costCenters.find((c) => c.id === quoteForm.costCenterId);
      await savePurchaseQuote(
        {
          quoteNumber: quoteForm.quoteNumber,
          title: quoteForm.title,
          requestDate: quoteForm.requestDate,
          deadlineDate: quoteForm.deadlineDate || undefined,
          status: quoteForm.status,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          workOrderId: wo?.id,
          workOrderNumber: wo?.orderNumber || wo?.description.slice(0, 30),
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          items: quoteForm.items.filter((i) => i.description.trim()),
          offers: quoteForm.offers,
          notes: quoteForm.notes || undefined,
        },
        editingQuote?.id
      );
      setQuoteModalOpen(false);
      setFeedback({ type: 'ok', text: `Pedido de cotação ${quoteForm.quoteNumber} guardado.` });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Não foi possível guardar o pedido de cotação.') });
    } finally {
      setSaving(false);
    }
  };

  const handleAwardQuoteToOrder = async (quote: PurchaseQuote, offer: SupplierQuoteOffer) => {
    const sup = suppliers.find((s) => s.id === offer.supplierId);
    if (!sup) return;
    setSaving(true);
    try {
      const items =
        quote.items.length > 0
          ? quote.items
          : [
              computeLine({
                id: 'ln_award_1',
                description: quote.title,
                quantity: 1,
                unitPrice: offer.quotedNet,
                vatRate: defaultVat,
                updateStock: false,
              }),
            ];
      const totals = sumLines(items);
      const finalNet = offer.quotedNet > 0 ? offer.quotedNet : totals.subtotalNet;
      const finalGross = offer.quotedGross > 0 ? offer.quotedGross : totals.totalGross;
      const finalVat = Math.round((finalGross - finalNet) * 100) / 100;

      const orderId = await savePurchaseOrder({
        orderNumber: `OC-${new Date().getFullYear()}-${String(purchaseOrders.length + 1).padStart(4, '0')}`,
        quoteId: quote.id,
        supplierId: sup.id,
        supplierName: sup.name,
        supplierNif: sup.nif,
        orderDate: todayStr,
        items,
        subtotalNet: finalNet,
        totalVat: Math.max(0, finalVat),
        totalGross: finalGross,
        status: 'pending_approval',
        approvalStatus: 'pending',
        vehicleId: quote.vehicleId,
        vehiclePlate: quote.vehiclePlate,
        workOrderId: quote.workOrderId,
        workOrderNumber: quote.workOrderNumber,
        costCenterId: quote.costCenterId,
        costCenterName: quote.costCenterName,
        notes: `Gerada a partir da cotação ${quote.quoteNumber} (Prazo ${offer.deliveryDays} dias).`,
      });

      await savePurchaseQuote(
        {
          ...quote,
          status: 'awarded',
          winningSupplierId: sup.id,
          winningSupplierName: sup.name,
          convertedOrderId: orderId,
          offers: quote.offers.map((o) => ({ ...o, selected: o.id === offer.id })),
        },
        quote.id
      );

      setComparingQuote(null);
      setTab('orders');
      setFeedback({ type: 'ok', text: `Cotação adjudicada a ${sup.name} e Ordem de Compra criada!` });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Não foi possível adjudicar a cotação.') });
    } finally {
      setSaving(false);
    }
  };

  // ==================== PURCHASE ORDER HANDLERS ====================
  const openNewOrder = () => {
    setEditingPo(null);
    setPoForm({
      orderNumber: `OC-${new Date().getFullYear()}-${String(purchaseOrders.length + 1).padStart(4, '0')}`,
      supplierId: suppliers[0]?.id || '',
      orderDate: todayStr,
      expectedDeliveryDate: '',
      vehicleId: '',
      workOrderId: '',
      costCenterId: '',
      notes: '',
      items: [emptyLine()],
    });
    setPoModalOpen(true);
  };

  const openEditOrder = (o: PurchaseOrder) => {
    setEditingPo(o);
    setPoForm({
      orderNumber: o.orderNumber,
      supplierId: o.supplierId,
      orderDate: o.orderDate,
      expectedDeliveryDate: o.expectedDeliveryDate || '',
      vehicleId: o.vehicleId || '',
      workOrderId: o.workOrderId || '',
      costCenterId: o.costCenterId || '',
      notes: o.notes || '',
      items: o.items.length > 0 ? o.items : [emptyLine()],
    });
    setPoModalOpen(true);
  };

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === poForm.supplierId);
    const validItems = poForm.items.filter((i) => i.description.trim() && i.quantity > 0);
    if (!sup || validItems.length === 0) return;
    setSaving(true);
    try {
      const totals = sumLines(validItems);
      const veh = vehicles.find((v) => v.id === poForm.vehicleId);
      const wo = maintenances.find((m) => m.id === poForm.workOrderId);
      const cc = costCenters.find((c) => c.id === poForm.costCenterId);
      await savePurchaseOrder(
        {
          orderNumber: poForm.orderNumber,
          supplierId: sup.id,
          supplierName: sup.name,
          supplierNif: sup.nif,
          orderDate: poForm.orderDate,
          expectedDeliveryDate: poForm.expectedDeliveryDate || undefined,
          items: validItems,
          ...totals,
          status: editingPo?.status || 'pending_approval',
          approvalStatus: editingPo?.approvalStatus || 'pending',
          approvedBy: editingPo?.approvedBy,
          approvedAt: editingPo?.approvedAt,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          workOrderId: wo?.id,
          workOrderNumber: wo?.orderNumber || wo?.description.slice(0, 30),
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          notes: poForm.notes || undefined,
        },
        editingPo?.id
      );
      setPoModalOpen(false);
      setFeedback({ type: 'ok', text: `Ordem de Compra ${poForm.orderNumber} guardada.` });
    } catch (err) {
      setFeedback({ type: 'err', text: formatSaveError(err, 'Não foi possível guardar a ordem de compra.') });
    } finally {
      setSaving(false);
    }
  };

  const handleApproveOrder = async (order: PurchaseOrder) => {
    if (!canApprove) return;
    const actor = userProfile?.displayName || user?.displayName || user?.email || 'Administrador';
    await savePurchaseOrder(
      {
        ...order,
        status: 'approved',
        approvalStatus: 'approved',
        approvedBy: actor,
        approvedAt: new Date().toISOString(),
      },
      order.id
    );
    setFeedback({ type: 'ok', text: `Ordem de Compra ${order.orderNumber} aprovada por ${actor}.` });
  };

  const handleConfirmReceiveOrder = async () => {
    if (!receivingPo) return;
    setSaving(true);
    try {
      await receivePurchaseOrder(receivingPo, {
        ...receiveOpts,
        receivedByLine: receiveQtyByLine,
      });
      const totalReceivingNow = Object.values(receiveQtyByLine).reduce((a, b) => a + (Number(b) || 0), 0);
      setReceivingPo(null);
      setFeedback({
        type: 'ok',
        text: `Receção confirmada para ${receivingPo.orderNumber} (+${totalReceivingNow} un. entradas em stock SAF). Quantidades em falta permanecem em aberto.`,
      });
    } finally {
      setSaving(false);
    }
  };

  // ==================== SUPPLIER INVOICE & OCR HANDLERS ====================
  const openNewInvoice = () => {
    setEditingInv(null);
    setInvOpts({ createPayable: true, updateStock: false });
    setInvForm({
      docType: 'invoice',
      documentNumber: '',
      supplierId: suppliers[0]?.id || '',
      supplierName: suppliers[0]?.name || '',
      supplierNif: suppliers[0]?.nif || '',
      purchaseOrderId: '',
      issueDate: todayStr,
      dueDate: todayStr,
      status: 'pending',
      vehicleId: '',
      workOrderId: '',
      costCenterId: '',
      ocrExtracted: false,
      ocrSourceFileName: '',
      notes: '',
      items: [emptyLine()],
    });
    setInvModalOpen(true);
  };

  const openEditInvoice = (inv: SupplierInvoice) => {
    setEditingInv(inv);
    setInvOpts({ createPayable: false, updateStock: false });
    setInvForm({
      docType: inv.docType,
      documentNumber: inv.documentNumber,
      supplierId: inv.supplierId || '',
      supplierName: inv.supplierName,
      supplierNif: inv.supplierNif || '',
      purchaseOrderId: inv.purchaseOrderId || '',
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      status: inv.status,
      vehicleId: inv.vehicleId || '',
      workOrderId: inv.workOrderId || '',
      costCenterId: inv.costCenterId || '',
      ocrExtracted: Boolean(inv.ocrExtracted),
      ocrSourceFileName: inv.ocrSourceFileName || '',
      notes: inv.notes || '',
      items: inv.items.length > 0 ? inv.items : [emptyLine()],
    });
    setInvModalOpen(true);
  };

  const handleOcrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrLoading(true);
    setFeedback(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          resolve(res.includes(',') ? res.split(',')[1] : res);
        };
        reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
        reader.readAsDataURL(file);
      });

      const token = await getIdToken();
      const resp = await fetch('/api/ocr/supplier-invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ mimeType: file.type || 'application/pdf', base64 }),
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string; data?: Record<string, unknown> };
      if (!resp.ok || !json.ok || !json.data) {
        setFeedback({ type: 'err', text: json.error || 'Erro ao executar OCR da fatura.' });
        return;
      }

      const d = json.data;
      const detectedNif = String(d.supplierNif || '').trim();
      const detectedName = String(d.supplierName || '').trim();
      const matchedSup = suppliers.find(
        (s) =>
          (detectedNif && s.nif.replace(/\D/g, '') === detectedNif.replace(/\D/g, '')) ||
          (detectedName && s.name.toLowerCase().includes(detectedName.toLowerCase()))
      );
      const detectedPlate = String(d.vehiclePlate || '').trim().toUpperCase();
      const matchedVeh = detectedPlate
        ? vehicles.find((v) => v.plate.replace(/[^A-Z0-9]/g, '') === detectedPlate.replace(/[^A-Z0-9]/g, ''))
        : undefined;

      const rawItems = Array.isArray(d.items) ? (d.items as Array<Record<string, unknown>>) : [];
      const parsedItems: PurchaseLineItem[] =
        rawItems.length > 0
          ? rawItems.map((it, idx) =>
              computeLine({
                id: `ocr_${idx}_${Date.now().toString(36)}`,
                description: String(it.description || 'Artigo extraído via OCR'),
                sku: String(it.sku || '') || undefined,
                quantity: Number(it.quantity) || 1,
                unitPrice: Number(it.unitPrice) || 0,
                vatRate: Number(it.vatRate) || defaultVat,
                updateStock: false,
              })
            )
          : [
              computeLine({
                id: `ocr_total_${Date.now().toString(36)}`,
                description: `Fatura ${String(d.documentNumber || '')} — ${detectedName || 'Fornecedor'}`.trim(),
                quantity: 1,
                unitPrice: Number(d.subtotalNet) || Number(d.totalGross) || 0,
                vatRate:
                  Number(d.subtotalNet) > 0 && Number(d.totalVat) > 0
                    ? Math.round((Number(d.totalVat) / Number(d.subtotalNet)) * 100)
                    : defaultVat,
                updateStock: false,
              }),
            ];

      const docTypeRaw = String(d.docType || 'invoice');
      const docType: SupplierInvoiceDocType =
        docTypeRaw === 'credit_note' || docTypeRaw === 'return_note' ? docTypeRaw : 'invoice';

      setInvForm((prev) => ({
        ...prev,
        docType,
        documentNumber: String(d.documentNumber || prev.documentNumber),
        supplierId: matchedSup?.id || prev.supplierId,
        supplierName: matchedSup?.name || detectedName || prev.supplierName,
        supplierNif: matchedSup?.nif || detectedNif || prev.supplierNif,
        issueDate: String(d.issueDate || todayStr).slice(0, 10),
        dueDate: String(d.dueDate || d.issueDate || todayStr).slice(0, 10),
        vehicleId: matchedVeh?.id || prev.vehicleId,
        ocrExtracted: true,
        ocrSourceFileName: file.name,
        notes: String(d.notes || prev.notes),
        items: parsedItems,
      }));
      setInvModalOpen(true);
      setFeedback({ type: 'ok', text: `OCR concluído em "${file.name}". Reveja os valores antes de guardar.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro na leitura OCR.' });
    } finally {
      setOcrLoading(false);
      if (ocrInputRef.current) ocrInputRef.current.value = '';
    }
  };

  const handleSaveSupplierInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invForm.documentNumber.trim() || !invForm.supplierName.trim()) return;
    setSaving(true);
    try {
      const validItems = invForm.items.filter((i) => i.description.trim());
      const totals = sumLines(validItems);
      const veh = vehicles.find((v) => v.id === invForm.vehicleId);
      const wo = maintenances.find((m) => m.id === invForm.workOrderId);
      const cc = costCenters.find((c) => c.id === invForm.costCenterId);
      const po = purchaseOrders.find((p) => p.id === invForm.purchaseOrderId);

      await saveSupplierInvoice(
        {
          docType: invForm.docType,
          documentNumber: invForm.documentNumber,
          supplierId: invForm.supplierId || undefined,
          supplierName: invForm.supplierName,
          supplierNif: invForm.supplierNif || undefined,
          purchaseOrderId: po?.id,
          purchaseOrderNumber: po?.orderNumber,
          issueDate: invForm.issueDate,
          dueDate: invForm.dueDate,
          items: validItems,
          ...totals,
          status: invForm.status,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          workOrderId: wo?.id,
          workOrderNumber: wo?.orderNumber || wo?.description.slice(0, 30),
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          ocrExtracted: invForm.ocrExtracted,
          ocrSourceFileName: invForm.ocrSourceFileName || undefined,
          notes: invForm.notes || undefined,
        },
        editingInv?.id,
        invOpts
      );
      setInvModalOpen(false);
      setFeedback({ type: 'ok', text: `Documento de fornecedor ${invForm.documentNumber} guardado.` });
    } finally {
      setSaving(false);
    }
  };

  // ==================== TABLE COLUMNS ====================
  const supplierCols: ColumnDef<Supplier>[] = [
    {
      key: 'code',
      label: 'Código',
      exportValue: (s) => s.code,
      render: (s) => <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">{s.code}</span>,
    },
    {
      key: 'name',
      label: 'Fornecedor',
      exportValue: (s) => s.name,
      render: (s) => (
        <div>
          <p className="font-medium text-zinc-950 dark:text-white">{s.name}</p>
          <p className="text-[11px] text-zinc-500">{s.city || s.country || '—'} · NIF {s.nif}</p>
        </div>
      ),
    },
    {
      key: 'category',
      label: 'Categoria',
      exportValue: (s) => s.category,
      render: (s) => SUPPLIER_CATEGORIES.find((c) => c.value === s.category)?.label || s.category,
    },
    {
      key: 'paymentTerms',
      label: 'Condições',
      exportValue: (s) => s.paymentTerms || '',
      render: (s) => s.paymentTerms || '—',
    },
    {
      key: 'contacts',
      label: 'Contactos',
      exportValue: (s) => `${s.phone || ''} ${s.email || ''}`,
      render: (s) => (
        <div className="text-xs">
          <div>{s.phone || '—'}</div>
          <div className="text-[11px] text-zinc-500">{s.email || ''}</div>
        </div>
      ),
    },
    {
      key: 'rating',
      label: 'Avaliação',
      align: 'right',
      sortValue: (s) => s.rating,
      exportValue: (s) => s.rating,
      render: (s) => (
        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">
          <Star className="w-3.5 h-3.5 fill-current" />
          {s.rating.toFixed(1)}
        </span>
      ),
    },
    {
      key: 'totalSpent',
      label: 'Histórico',
      align: 'right',
      exportValue: (s) =>
        supplierInvoices.filter((i) => i.supplierId === s.id).reduce((acc, i) => acc + i.totalGross, 0),
      render: (s) => {
        const total = supplierInvoices
          .filter((i) => i.supplierId === s.id && i.status !== 'cancelled')
          .reduce((acc, i) => acc + (i.docType === 'invoice' ? i.totalGross : -i.totalGross), 0);
        return (
          <button
            type="button"
            onClick={() => setHistorySup(s)}
            className="font-mono text-xs underline decoration-dotted hover:text-[#C6A15B] cursor-pointer"
          >
            {formatCurrency(total, language, cur)}
          </button>
        );
      },
    },
  ];

  const quoteCols: ColumnDef<PurchaseQuote>[] = [
    {
      key: 'quoteNumber',
      label: 'Cotação',
      exportValue: (q) => q.quoteNumber,
      render: (q) => <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">{q.quoteNumber}</span>,
    },
    {
      key: 'title',
      label: 'Descrição / Pedido',
      exportValue: (q) => q.title,
      render: (q) => (
        <div>
          <p className="font-medium text-zinc-950 dark:text-white">{q.title}</p>
          <p className="text-[11px] text-zinc-500">
            {q.vehiclePlate ? `Viatura ${q.vehiclePlate}` : 'Geral'} {q.costCenterName ? `· ${q.costCenterName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'offers',
      label: 'Propostas',
      align: 'right',
      exportValue: (q) => q.offers.length,
      render: (q) => (
        <button
          type="button"
          onClick={() => setComparingQuote(q)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
        >
          <Scale className="w-3.5 h-3.5" />
          {q.offers.length} proposta(s)
        </button>
      ),
    },
    {
      key: 'bestPrice',
      label: 'Melhor Preço',
      align: 'right',
      exportValue: (q) => (q.offers.length > 0 ? Math.min(...q.offers.map((o) => o.quotedGross)) : 0),
      render: (q) =>
        q.offers.length > 0
          ? formatCurrency(Math.min(...q.offers.map((o) => o.quotedGross)), language, cur)
          : '—',
    },
    {
      key: 'status',
      label: 'Estado',
      exportValue: (q) => q.status,
      render: (q) => (
        <span
          className={`text-xs font-semibold ${
            q.status === 'awarded'
              ? 'text-emerald-600 dark:text-emerald-400'
              : q.status === 'comparing'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-zinc-500'
          }`}
        >
          {q.status === 'awarded'
            ? `Adjudicada (${q.winningSupplierName || ''})`
            : q.status === 'comparing'
              ? 'Em Comparação'
              : q.status === 'sent'
                ? 'Enviada'
                : q.status === 'cancelled'
                  ? 'Cancelada'
                  : 'Rascunho'}
        </span>
      ),
    },
  ];

  const orderCols: ColumnDef<PurchaseOrder>[] = [
    {
      key: 'orderNumber',
      label: 'Ordem',
      exportValue: (o) => o.orderNumber,
      render: (o) => <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">{o.orderNumber}</span>,
    },
    {
      key: 'orderDate',
      label: 'Data',
      exportValue: (o) => o.orderDate,
      render: (o) => <span className="font-mono text-xs">{o.orderDate}</span>,
    },
    {
      key: 'supplierName',
      label: 'Fornecedor',
      exportValue: (o) => o.supplierName,
      render: (o) => o.supplierName,
    },
    {
      key: 'allocation',
      label: 'Imputação (Viatura / OS / CC)',
      exportValue: (o) => `${o.vehiclePlate || ''} ${o.workOrderNumber || ''} ${o.costCenterName || ''}`,
      render: (o) => (
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          {[o.vehiclePlate, o.workOrderNumber, o.costCenterName].filter(Boolean).join(' · ') || 'Geral'}
        </span>
      ),
    },
    {
      key: 'totalGross',
      label: 'Total c/ IVA',
      align: 'right',
      sortValue: (o) => o.totalGross,
      exportValue: (o) => o.totalGross,
      render: (o) => <span className="font-mono font-semibold">{formatCurrency(o.totalGross, language, cur)}</span>,
    },
    {
      key: 'status',
      label: 'Estado / Aprovação',
      exportValue: (o) => o.status,
      render: (o) => (
        <span
          className={`text-xs font-semibold ${
            o.status === 'received'
              ? 'text-emerald-600 dark:text-emerald-400'
              : o.status === 'approved'
                ? 'text-sky-600 dark:text-sky-400'
                : o.status === 'cancelled'
                  ? 'text-red-500'
                  : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {o.status === 'received'
            ? 'Rececionada'
            : o.status === 'approved'
              ? 'Aprovada'
              : o.status === 'pending_approval'
                ? 'Pendente Aprovação'
                : o.status === 'cancelled'
                  ? 'Cancelada'
                  : 'Rascunho'}
        </span>
      ),
    },
  ];

  const invoiceCols: ColumnDef<SupplierInvoice>[] = [
    {
      key: 'issueDate',
      label: 'Emissão / Venc.',
      exportValue: (i) => i.issueDate,
      render: (i) => (
        <div className="font-mono text-xs">
          <div>{i.issueDate}</div>
          <div className="text-[10px] text-zinc-500">Venc: {i.dueDate}</div>
        </div>
      ),
    },
    {
      key: 'documentNumber',
      label: 'Documento / ATCUD',
      exportValue: (i) => `${i.documentNumber} ${i.atcud || ''}`,
      render: (i) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">
              {i.documentNumber}
            </span>
            {i.entryMode === 'qr' && (
              <span className="px-1 py-0.5 rounded text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                QR AT
              </span>
            )}
            {i.ocrExtracted && (
              <span className="px-1 py-0.5 rounded text-[9px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-400">
                OCR
              </span>
            )}
            {(i.buyerNifMismatch || i.qrOcrDivergence) && (
              <span title={i.buyerNifMismatchNote || 'Divergência detetada — rever'}>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              </span>
            )}
          </div>
          <div className="text-[10px] text-zinc-500">
            {i.docType === 'credit_note'
              ? `Nota de Crédito${i.originalDocumentNumber ? ` (ref. ${i.originalDocumentNumber})` : ''}`
              : i.docType === 'return_note'
                ? `Devolução${i.originalDocumentNumber ? ` (ref. ${i.originalDocumentNumber})` : ''}`
                : i.atcud
                  ? `ATCUD ${i.atcud}`
                  : 'Fatura Fornecedor'}
          </div>
        </div>
      ),
    },
    {
      key: 'supplierName',
      label: 'Fornecedor',
      exportValue: (i) => i.supplierName,
      render: (i) => (
        <div>
          <p className="font-medium text-zinc-950 dark:text-white">{i.supplierName}</p>
          <p className="text-[11px] text-zinc-500">NIF {i.supplierNif || '—'}</p>
        </div>
      ),
    },
    {
      key: 'allocation',
      label: 'Viatura / Rateio / OS',
      exportValue: (i) => `${i.vehiclePlate || ''} ${i.workOrderNumber || ''} ${i.costCenterName || ''}`,
      render: (i) => (
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          {i.costAllocations && i.costAllocations.length > 0
            ? `Rateio (${i.costAllocations.length} viaturas)`
            : [i.vehiclePlate, i.workOrderNumber, i.costCenterName].filter(Boolean).join(' · ') || 'Geral'}
        </span>
      ),
    },
    {
      key: 'totalGross',
      label: 'Total / Em Aberto',
      align: 'right',
      sortValue: (i) => i.totalGross,
      exportValue: (i) => i.totalGross,
      render: (i) => {
        const bal = computePurchaseInvoiceOpenBalance(i, transactions, supplierInvoices);
        return (
          <div className="font-mono text-xs text-right">
            <div className={`font-semibold ${i.docType !== 'invoice' ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>
              {i.docType !== 'invoice' ? '-' : ''}
              {formatCurrency(i.totalGross, language, cur)}
            </div>
            {i.docType === 'invoice' && i.status !== 'cancelled' && (
              <div className={`text-[10px] ${bal.openBalance > 0.01 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400'}`}>
                {bal.openBalance > 0.01
                  ? `Aberto: ${formatCurrency(bal.openBalance, language, cur)}`
                  : 'Liquidada'}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'links',
      label: 'Estado & Integração',
      exportValue: (i) => `${i.status} ${i.linkedTransactionId ? 'AP' : ''} ${i.stockUpdated ? 'Stock' : ''}`,
      render: (i) => {
        const bal = computePurchaseInvoiceOpenBalance(i, transactions, supplierInvoices);
        const badgeClass =
          bal.effectiveStatus === 'paid' || bal.effectiveStatus === 'credited'
            ? 'text-emerald-600 dark:text-emerald-400'
            : bal.effectiveStatus === 'partial'
              ? 'text-sky-600 dark:text-sky-400'
              : bal.effectiveStatus === 'draft'
                ? 'text-orange-600 dark:text-orange-400'
                : bal.effectiveStatus === 'cancelled'
                  ? 'text-red-500'
                  : 'text-amber-600 dark:text-amber-400';
        const statusLabel =
          bal.effectiveStatus === 'paid'
            ? 'Paga'
            : bal.effectiveStatus === 'credited'
              ? 'Creditada'
              : bal.effectiveStatus === 'partial'
                ? 'Parcial'
                : bal.effectiveStatus === 'draft'
                  ? 'Rascunho'
                  : bal.effectiveStatus === 'cancelled'
                    ? 'Cancelada'
                    : i.approvalStatus === 'approved'
                      ? 'Aprovada'
                      : 'Pendente';
        return (
          <div className="text-[11px]">
            <div className={`font-semibold ${badgeClass}`}>{statusLabel}</div>
            <div className="text-[10px] font-mono text-zinc-500">
              {[
                i.linkedTransactionId ? 'AP' : null,
                i.stockAlreadyReceivedViaOrder ? 'Stock (via OC)' : i.stockUpdated ? 'Stock' : null,
                i.accountingDestination === 'stock_inventory'
                  ? 'Inventário'
                  : i.accountingDestination === 'fleet_asset'
                    ? 'Ativo Frota'
                    : null,
              ]
                .filter(Boolean)
                .join(' · ') || '—'}
            </div>
          </div>
        );
      },
    },
  ];

  // Reusable line editor renderer
  const renderLineItemsEditor = (
    items: PurchaseLineItem[],
    setItems: (next: PurchaseLineItem[]) => void
  ) => {
    const totals = sumLines(items);
    return (
      <div className="space-y-2 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 bg-zinc-50/60 dark:bg-zinc-900/40">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">Artigos / Peças / Serviços</span>
          <button
            type="button"
            onClick={() => setItems([...items, emptyLine()])}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Adicionar linha
          </button>
        </div>

        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
          {items.map((item, idx) => (
            <div key={item.id} className="grid grid-cols-12 gap-2 items-center bg-white dark:bg-zinc-950 p-2 rounded-lg border border-zinc-200 dark:border-zinc-800">
              <div className="col-span-12 sm:col-span-3">
                <select
                  value={item.partId || ''}
                  onChange={(e) => {
                    const part = stockParts.find((p) => p.id === e.target.value);
                    const next = [...items];
                    next[idx] = computeLine({
                      ...item,
                      partId: part?.id,
                      sku: part?.sku,
                      description: part ? `${part.sku} — ${part.name}` : item.description,
                      unitPrice: part ? part.lastPurchaseCost || part.avgUnitCost : item.unitPrice,
                      updateStock: Boolean(part),
                    });
                    setItems(next);
                  }}
                  className="w-full px-2 py-1.5 text-xs rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Artigo livre (sem stock)...</option>
                  {stockParts.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.sku}] {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-12 sm:col-span-3">
                <input
                  required
                  value={item.description}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = computeLine({ ...item, description: e.target.value });
                    setItems(next);
                  }}
                  placeholder="Descrição da peça ou serviço"
                  className="w-full px-2 py-1.5 text-xs rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={item.quantity}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = computeLine({ ...item, quantity: Number(e.target.value) });
                    setItems(next);
                  }}
                  placeholder="Qtd"
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.unitPrice}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = computeLine({ ...item, unitPrice: Number(e.target.value) });
                    setItems(next);
                  }}
                  placeholder="Preço s/IVA"
                  className="w-full px-2 py-1.5 text-xs font-mono rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="col-span-3 sm:col-span-1">
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={item.vatRate}
                  onChange={(e) => {
                    const next = [...items];
                    next[idx] = computeLine({ ...item, vatRate: Number(e.target.value) });
                    setItems(next);
                  }}
                  title="Taxa IVA %"
                  className="w-full px-1.5 py-1.5 text-xs font-mono rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setItems(items.length > 1 ? items.filter((_, i) => i !== idx) : [emptyLine()])}
                  className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs font-mono">
          <span className="text-zinc-500">Base: {formatCurrency(totals.subtotalNet, language, cur)}</span>
          <span className="text-zinc-500">IVA: {formatCurrency(totals.totalVat, language, cur)}</span>
          <span className="font-bold text-zinc-950 dark:text-white">
            Total: {formatCurrency(totals.totalGross, language, cur)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
            Compras e Fornecedores
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Fornecedores, cotações comparativas, ordens de compra, receção automática em stock, OCR de faturas e Contas a Pagar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setTab('invoices');
                  setSmartEditingInv(null);
                  setSmartIntakeOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black shadow-sm cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>Nova compra</span>
              </button>
              <input
                ref={ocrInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleOcrFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={ocrLoading}
                onClick={() => ocrInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-[#C6A15B]/50 text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/10 disabled:opacity-50 cursor-pointer"
              >
                <FileScan className="w-3.5 h-3.5" />
                <span>{ocrLoading ? 'A ler fatura OCR...' : 'OCR Rápido'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[11px] underline ml-4 cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Fornecedores Ativos</span>
            <Building2 className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">{kpis.activeSuppliers}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Cotações em Curso</span>
            <Scale className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">{kpis.openQuotes}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Ordens por Rececionar</span>
            <ShoppingCart className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">{kpis.pendingOrders}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Total Compras Faturadas</span>
            <ReceiptText className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">
            {formatCurrency(kpis.totalPurchased, language, cur)}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {(
          [
            { id: 'suppliers', label: `Fornecedores (${suppliers.length})`, icon: Building2 },
            { id: 'quotes', label: `Cotações & Preços (${purchaseQuotes.length})`, icon: Scale },
            { id: 'orders', label: `Ordens de Compra (${purchaseOrders.length})`, icon: ClipboardList },
            { id: 'invoices', label: `Faturas, Devoluções & NC (${supplierInvoices.length})`, icon: FileSpreadsheet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#C6A15B] text-zinc-950 dark:text-white'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: SUPPLIERS */}
      {tab === 'suppliers' && (
        <DataTable
          tableId="purchasing_suppliers"
          title="Fornecedores"
          data={suppliers}
          columns={supplierCols}
          highlightId={highlightId}
          searchKeys={(s) => `${s.code} ${s.name} ${s.nif} ${s.city || ''} ${s.email || ''}`}
          primaryAction={
            canCreate ? (
              <button
                type="button"
                onClick={openNewSupplier}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Novo Fornecedor
              </button>
            ) : undefined
          }
          rowActions={(s) => (
            <div className="inline-flex items-center gap-1">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditSupplier(s)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deleteSupplier(s.id)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 2: QUOTES & COMPARISON */}
      {tab === 'quotes' && (
        <DataTable
          tableId="purchasing_quotes"
          title="Pedidos de Cotação (RFQ)"
          data={purchaseQuotes}
          columns={quoteCols}
          highlightId={highlightId}
          searchKeys={(q) => `${q.quoteNumber} ${q.title} ${q.vehiclePlate || ''} ${q.winningSupplierName || ''}`}
          primaryAction={
            canCreate ? (
              <button
                type="button"
                onClick={openNewQuote}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Novo Pedido de Cotação
              </button>
            ) : undefined
          }
          rowActions={(q) => (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                title="Comparar propostas e adjudicar"
                onClick={() => setComparingQuote(q)}
                className="p-1.5 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/15 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditQuote(q)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deletePurchaseQuote(q.id)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 3: PURCHASE ORDERS */}
      {tab === 'orders' && (
        <DataTable
          tableId="purchasing_orders"
          title="Ordens de Compra"
          data={purchaseOrders}
          columns={orderCols}
          highlightId={highlightId}
          searchKeys={(o) => `${o.orderNumber} ${o.supplierName} ${o.vehiclePlate || ''} ${o.workOrderNumber || ''}`}
          primaryAction={
            canCreate ? (
              <button
                type="button"
                disabled={suppliers.length === 0}
                onClick={openNewOrder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Nova Ordem de Compra
              </button>
            ) : undefined
          }
          rowActions={(o) => (
            <div className="inline-flex items-center gap-1">
              {canApprove && o.approvalStatus !== 'approved' && o.status !== 'received' && o.status !== 'cancelled' && (
                <button
                  type="button"
                  title="Aprovar Compra"
                  onClick={() => handleApproveOrder(o)}
                  className="p-1.5 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
              )}
              {canEdit && o.status !== 'received' && o.status !== 'cancelled' && (
                <button
                  type="button"
                  title="Rececionar Mercadoria (Total ou Parcial — Stock SAF)"
                  onClick={() => {
                    const initialMap: Record<string, number> = {};
                    for (const line of o.items) {
                      const rem = Math.max(0, (Number(line.quantity) || 0) - (Number(line.receivedQty) || 0));
                      initialMap[line.id] = rem;
                    }
                    setReceiveQtyByLine(initialMap);
                    setReceivingPo(o);
                    setReceiveOpts({ updateStock: true, createPayable: false, receivedDate: todayStr, notes: '' });
                  }}
                  className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEditOrder(o)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => deletePurchaseOrder(o.id)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* TAB 4: SUPPLIER INVOICES / RETURNS / CREDIT NOTES */}
      {tab === 'invoices' && (
        <DataTable
          tableId="purchasing_invoices"
          title="Compras, Faturas de Fornecedores, Devoluções e Notas de Crédito"
          data={supplierInvoices}
          columns={invoiceCols}
          highlightId={highlightId}
          searchKeys={(i) => `${i.documentNumber} ${i.atcud || ''} ${i.supplierName} ${i.supplierNif || ''} ${i.vehiclePlate || ''}`}
          primaryAction={
            canCreate ? (
              <button
                type="button"
                onClick={() => {
                  setSmartEditingInv(null);
                  setSmartIntakeOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Nova compra (QR / OCR / Manual)
              </button>
            ) : undefined
          }
          rowActions={(i) => {
            const bal = computePurchaseInvoiceOpenBalance(i, transactions, supplierInvoices);
            return (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  title="Consultar detalhes, documento original e histórico de auditoria"
                  onClick={() => setDetailInvoice(i)}
                  className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
                {canApprove && i.docType === 'invoice' && i.approvalStatus !== 'approved' && i.status !== 'cancelled' && (
                  <button
                    type="button"
                    title="Aprovar compra"
                    onClick={async () => {
                      const res = await approveSupplierInvoice(i.id, 'approved');
                      setFeedback({
                        type: res.ok ? 'ok' : 'err',
                        text: res.ok ? `Compra ${i.documentNumber} aprovada.` : res.error || 'Erro ao aprovar.',
                      });
                    }}
                    className="p-1.5 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                )}
                {canSettle && i.docType === 'invoice' && bal.openBalance > 0.01 && i.status !== 'draft' && i.status !== 'cancelled' && (
                  <button
                    type="button"
                    title="Registar pagamento total ou parcial"
                    onClick={() => {
                      setPayingInvoice(i);
                      setPayForm({
                        amount: bal.openBalance,
                        effectiveDate: todayStr,
                        paymentMethod: companySettings.country === 'BR' ? 'pix' : 'bank_transfer',
                        bankAccountId: bankAccounts[0]?.id || '',
                        proofUrl: '',
                        proofName: '',
                        notes: `Pagamento ${i.documentNumber}`,
                      });
                    }}
                    className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                  </button>
                )}
                {canCreate && i.docType === 'invoice' && i.status !== 'cancelled' && (
                  <button
                    type="button"
                    title="Associar Nota de Crédito ou Devolução"
                    onClick={() => {
                      setCreditInvoice(i);
                      setCreditForm({
                        docType: 'credit_note',
                        documentNumber: `NC-${i.documentNumber}`,
                        issueDate: todayStr,
                        reason: '',
                        subtotalNet: i.subtotalNet,
                        vatRate: i.subtotalNet > 0 ? Math.round((i.totalVat / i.subtotalNet) * 100) : defaultVat,
                        returnToStock: Boolean(i.stockUpdated),
                        atcud: '',
                        notes: '',
                      });
                    }}
                    className="p-1.5 rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                  >
                    <FileMinus2 className="w-3.5 h-3.5" />
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    title="Editar compra"
                    onClick={() => {
                      setSmartEditingInv(i);
                      setSmartIntakeOpen(true);
                    }}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    title="Eliminar"
                    onClick={() => deleteSupplierInvoice(i.id)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          }}
        />
      )}

      {/* MODAL: SUPPLIER CRUD */}
      <Modal
        open={supModalOpen}
        title={editingSup ? `Editar Fornecedor · ${editingSup.code}` : 'Novo Fornecedor'}
        onClose={() => setSupModalOpen(false)}
      >
        <form onSubmit={handleSaveSupplier} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Código *</label>
              <input
                required
                value={supForm.code}
                onChange={(e) => setSupForm({ ...supForm, code: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Nome / Razão Social *</label>
              <input
                required
                value={supForm.name}
                onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                placeholder="Ex.: Auto Peças Minho Lda."
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">NIF / CNPJ *</label>
              <input
                required
                value={supForm.nif}
                onChange={(e) => setSupForm({ ...supForm, nif: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Categoria</label>
              <select
                value={supForm.category}
                onChange={(e) => setSupForm({ ...supForm, category: e.target.value as SupplierCategory })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {SUPPLIER_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Condições Pagamento</label>
              <input
                value={supForm.paymentTerms}
                onChange={(e) => setSupForm({ ...supForm, paymentTerms: e.target.value })}
                placeholder="30 dias / Pronto Pagamento"
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Morada</label>
              <input
                value={supForm.address}
                onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Cidade</label>
              <input
                value={supForm.city}
                onChange={(e) => setSupForm({ ...supForm, city: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Telefone</label>
              <input
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">E-mail</label>
              <input
                type="email"
                value={supForm.email}
                onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Pessoa de Contacto</label>
              <input
                value={supForm.contactPerson}
                onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">IBAN</label>
              <input
                value={supForm.iban}
                onChange={(e) => setSupForm({ ...supForm, iban: e.target.value })}
                placeholder="PT50 ..."
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Avaliação (1 a 5)</label>
              <select
                value={supForm.rating}
                onChange={(e) => setSupForm({ ...supForm, rating: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                {[5, 4, 3, 2, 1].map((r) => (
                  <option key={r} value={r}>
                    {r} Estrela{r > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Notas de Avaliação / Observações</label>
            <textarea
              rows={2}
              value={supForm.ratingNotes}
              onChange={(e) => setSupForm({ ...supForm, ratingNotes: e.target.value })}
              placeholder="Qualidade de peças, rapidez de entrega, garantias..."
              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSupModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: SUPPLIER HISTORY */}
      <Modal
        open={Boolean(historySup)}
        title={`Histórico de Compras · ${historySup?.name || ''}`}
        onClose={() => setHistorySup(null)}
      >
        {historySup && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500">NIF</div>
                <div className="font-mono font-semibold mt-0.5">{historySup.nif}</div>
              </div>
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500">Avaliação</div>
                <div className="font-mono font-semibold mt-0.5 text-[#C6A15B]">{historySup.rating} / 5</div>
              </div>
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500">Ordens Compra</div>
                <div className="font-mono font-semibold mt-0.5">
                  {purchaseOrders.filter((o) => o.supplierId === historySup.id).length}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-zinc-500">Faturas</div>
                <div className="font-mono font-semibold mt-0.5">
                  {supplierInvoices.filter((i) => i.supplierId === historySup.id).length}
                </div>
              </div>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {supplierInvoices
                .filter((i) => i.supplierId === historySup.id)
                .map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold">{inv.documentNumber}</span>
                      <span className="ml-2 text-zinc-500">{inv.issueDate}</span>
                      {inv.vehiclePlate && <span className="ml-2 font-mono text-[#C6A15B]">{inv.vehiclePlate}</span>}
                    </div>
                    <span className="font-mono font-semibold">{formatCurrency(inv.totalGross, language, cur)}</span>
                  </div>
                ))}
              {supplierInvoices.filter((i) => i.supplierId === historySup.id).length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-6">Sem faturas registadas para este fornecedor.</p>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: RFQ / QUOTE CRUD */}
      <Modal
        open={quoteModalOpen}
        title={editingQuote ? `Editar Cotação · ${editingQuote.quoteNumber}` : 'Novo Pedido de Cotação (RFQ)'}
        onClose={() => setQuoteModalOpen(false)}
      >
        <form onSubmit={handleSaveQuote} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Nº Cotação *</label>
              <input
                required
                value={quoteForm.quoteNumber}
                onChange={(e) => setQuoteForm({ ...quoteForm, quoteNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Assunto / Material Pretendido *</label>
              <input
                required
                value={quoteForm.title}
                onChange={(e) => setQuoteForm({ ...quoteForm, title: e.target.value })}
                placeholder="Ex.: Kit embraiagem + 4 pneus 205/55 R16"
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Viatura (Opcional)</label>
              <select
                value={quoteForm.vehicleId}
                onChange={(e) => setQuoteForm({ ...quoteForm, vehicleId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem viatura associada</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Ordem de Serviço (Opcional)</label>
              <select
                value={quoteForm.workOrderId}
                onChange={(e) => setQuoteForm({ ...quoteForm, workOrderId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem OS associada</option>
                {maintenances.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.orderNumber || m.entryDate} · {m.vehiclePlate} — {m.description.slice(0, 32)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Centro de Custo</label>
              <select
                value={quoteForm.costCenterId}
                onChange={(e) => setQuoteForm({ ...quoteForm, costCenterId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Geral</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {renderLineItemsEditor(quoteForm.items, (items) => setQuoteForm({ ...quoteForm, items }))}

          {/* Supplier Offers inside Quote */}
          <div className="space-y-2 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3">
            <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">Propostas de Fornecedores para Comparação</div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={newOffer.supplierId}
                onChange={(e) => setNewOffer({ ...newOffer, supplierId: e.target.value })}
                className="sm:col-span-4 px-2 py-1.5 text-xs rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Escolher fornecedor...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min={0}
                value={newOffer.quotedNet || ''}
                onChange={(e) => setNewOffer({ ...newOffer, quotedNet: Number(e.target.value) })}
                placeholder={`Valor s/ IVA (${cur})`}
                className="sm:col-span-3 px-2 py-1.5 text-xs font-mono rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
              <input
                type="number"
                min={0}
                value={newOffer.deliveryDays}
                onChange={(e) => setNewOffer({ ...newOffer, deliveryDays: Number(e.target.value) })}
                placeholder="Dias entrega"
                className="sm:col-span-2 px-2 py-1.5 text-xs font-mono rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
              <button
                type="button"
                onClick={handleAddOfferToQuote}
                className="sm:col-span-3 px-3 py-1.5 text-xs font-semibold rounded bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 cursor-pointer"
              >
                + Registar Proposta
              </button>
            </div>
            {quoteForm.offers.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {quoteForm.offers.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <span className="font-medium">{o.supplierName}</span>
                    <div className="flex items-center gap-3 font-mono">
                      <span>{o.deliveryDays}d</span>
                      <span>{formatCurrency(o.quotedGross, language, cur)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setQuoteForm((prev) => ({ ...prev, offers: prev.offers.filter((x) => x.id !== o.id) }))
                        }
                        className="text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuoteModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: SIDE-BY-SIDE PRICE COMPARISON */}
      <Modal
        open={Boolean(comparingQuote)}
        title={`Comparação de Preços · ${comparingQuote?.quoteNumber || ''}`}
        onClose={() => setComparingQuote(null)}
      >
        {comparingQuote && (
          <div className="space-y-4">
            <p className="text-xs text-zinc-500">
              {comparingQuote.title} · {comparingQuote.vehiclePlate || 'Compra Geral'}
            </p>
            {comparingQuote.offers.length === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                Ainda não foram registadas propostas de fornecedores. Edite esta cotação para adicionar propostas.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[...comparingQuote.offers]
                  .sort((a, b) => a.quotedGross - b.quotedGross)
                  .map((offer, idx) => (
                    <div
                      key={offer.id}
                      className={`p-4 rounded-xl border ${
                        idx === 0
                          ? 'border-[#C6A15B] bg-[#C6A15B]/5'
                          : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-zinc-950 dark:text-white">{offer.supplierName}</span>
                        {idx === 0 && (
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A7732] dark:text-[#D4AF37]">
                            Melhor Preço
                          </span>
                        )}
                      </div>
                      <div className="mt-2 font-mono text-xl font-bold text-zinc-950 dark:text-white">
                        {formatCurrency(offer.quotedGross, language, cur)}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        s/ IVA: {formatCurrency(offer.quotedNet, language, cur)} · Entrega: {offer.deliveryDays} dia(s)
                      </div>
                      {comparingQuote.status !== 'awarded' && canCreate && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleAwardQuoteToOrder(comparingQuote, offer)}
                          className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          Adjudicar & Gerar Ordem de Compra
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL: PURCHASE ORDER CRUD */}
      <Modal
        open={poModalOpen}
        title={editingPo ? `Editar Ordem · ${editingPo.orderNumber}` : 'Nova Ordem de Compra'}
        onClose={() => setPoModalOpen(false)}
      >
        <form onSubmit={handleSaveOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Nº Ordem *</label>
              <input
                required
                value={poForm.orderNumber}
                onChange={(e) => setPoForm({ ...poForm, orderNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Fornecedor *</label>
              <select
                required
                value={poForm.supplierId}
                onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar fornecedor...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.nif})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Data Ordem *</label>
              <input
                type="date"
                required
                value={poForm.orderDate}
                onChange={(e) => setPoForm({ ...poForm, orderDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Associar a Viatura</label>
              <select
                value={poForm.vehicleId}
                onChange={(e) => setPoForm({ ...poForm, vehicleId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Nenhuma (Stock / Geral)</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Associar a Ordem de Serviço</label>
              <select
                value={poForm.workOrderId}
                onChange={(e) => setPoForm({ ...poForm, workOrderId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Nenhuma</option>
                {maintenances.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.orderNumber || m.entryDate} · {m.vehiclePlate} — {m.description.slice(0, 28)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Centro de Custo</label>
              <select
                value={poForm.costCenterId}
                onChange={(e) => setPoForm({ ...poForm, costCenterId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Geral</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {renderLineItemsEditor(poForm.items, (items) => setPoForm({ ...poForm, items }))}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPoModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: RECEIVE PURCHASE ORDER (SUPPORTS PARTIAL RECEIPTS) */}
      <Modal
        open={Boolean(receivingPo)}
        title={`Receção de Mercadoria (Total ou Parcial) · ${receivingPo?.orderNumber || ''}`}
        onClose={() => setReceivingPo(null)}
        size="lg"
      >
        {receivingPo && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <span>
                Fornecedor: <strong>{receivingPo.supplierName}</strong>
                {receivingPo.vehiclePlate ? ` · Matrícula ${receivingPo.vehiclePlate}` : ''}
              </span>
              <strong className="font-mono">{formatCurrency(receivingPo.totalGross, language, cur)}</strong>
            </div>

            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[10px] uppercase text-zinc-500">
                  <tr>
                    <th className="px-3 py-2">Peça / Descrição</th>
                    <th className="px-3 py-2 text-right">Encomendado</th>
                    <th className="px-3 py-2 text-right">Já Recebido</th>
                    <th className="px-3 py-2 text-right">Em Aberto</th>
                    <th className="px-3 py-2 text-right">Chegou Agora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {receivingPo.items.map((line) => {
                    const already = Number(line.receivedQty) || 0;
                    const remaining = Math.max(0, (Number(line.quantity) || 0) - already);
                    return (
                      <tr key={line.id}>
                        <td className="px-3 py-2">
                          <span className="font-semibold text-zinc-900 dark:text-white">{line.description}</span>
                          {line.sku && <span className="ml-1.5 font-mono text-[10px] text-zinc-500">[{line.sku}]</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{line.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-600 dark:text-emerald-400">{already}</td>
                        <td className="px-3 py-2 text-right font-mono text-amber-600 dark:text-amber-400">{remaining}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            max={remaining}
                            step="any"
                            value={receiveQtyByLine[line.id] ?? 0}
                            onChange={(e) =>
                              setReceiveQtyByLine((prev) => ({
                                ...prev,
                                [line.id]: Math.max(0, Math.min(remaining, Number(e.target.value) || 0)),
                              }))
                            }
                            className="w-20 px-2 py-1 text-right font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Data de Receção</label>
                <input
                  type="date"
                  value={receiveOpts.receivedDate}
                  onChange={(e) => setReceiveOpts({ ...receiveOpts, receivedDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observações / Guia de Remessa</label>
                <input
                  value={receiveOpts.notes}
                  onChange={(e) => setReceiveOpts({ ...receiveOpts, notes: e.target.value })}
                  placeholder="Ex.: Entrega parcial 2 de 3 filtros"
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={receiveOpts.updateStock}
                onChange={(e) => setReceiveOpts({ ...receiveOpts, updateStock: e.target.checked })}
                className="accent-[#C6A15B]"
              />
              <span>Registar entrada única no armazém SAF apenas para as quantidades confirmadas acima</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={receiveOpts.createPayable}
                onChange={(e) => setReceiveOpts({ ...receiveOpts, createPayable: e.target.checked })}
                className="accent-[#C6A15B]"
              />
              <span>Criar Conta a Pagar ao concluir 100% da receção (desative se vai ligar fatura do fornecedor)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceivingPo(null)}
                className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={saving || Object.values(receiveQtyByLine).reduce((a, b) => a + (Number(b) || 0), 0) <= 0}
                onClick={handleConfirmReceiveOrder}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <PackageCheck className="w-3.5 h-3.5" />
                {saving ? 'A processar...' : 'Confirmar Receção'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: SUPPLIER INVOICE / CREDIT NOTE / RETURN + OCR */}
      <Modal
        open={invModalOpen}
        title={editingInv ? `Ficha de Compra · ${editingInv.documentNumber}` : 'Registar Fatura / NC / Devolução de Fornecedor'}
        onClose={() => {
          setInvModalOpen(false);
          setInvModalTab('details');
        }}
      >
        {editingInv && (
          <div className="flex items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2 mb-4">
            <button
              type="button"
              onClick={() => setInvModalTab('details')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                invModalTab === 'details'
                  ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Dados da Compra
            </button>
            <button
              type="button"
              onClick={() => setInvModalTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                invModalTab === 'audit'
                  ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Histórico de alterações
            </button>
          </div>
        )}
        {editingInv && invModalTab === 'audit' ? (
          <RecordAuditHistoryTab
            module="purchasing"
            recordId={editingInv.id}
            recordLabel={`${editingInv.documentNumber} — ${editingInv.supplierName}`}
            vehiclePlate={editingInv.vehiclePlate}
            legacyMeta={{
              updatedByName: editingInv.updatedByName,
              updatedBy: editingInv.updatedBy,
              updatedAt: editingInv.updatedAt,
              createdAt: editingInv.createdAt,
            }}
          />
        ) : (
        <form onSubmit={handleSaveSupplierInvoice} className="space-y-4">
          {!editingInv && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#C6A15B]/10 border border-[#C6A15B]/30">
              <div className="text-xs">
                <p className="font-semibold text-zinc-950 dark:text-white">Leitura Automática OCR (PDF ou Fotografia)</p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  {invForm.ocrExtracted
                    ? `Extraído de: ${invForm.ocrSourceFileName}`
                    : 'Carregue uma fatura de fornecedor para preencher os campos automaticamente.'}
                </p>
              </div>
              <button
                type="button"
                disabled={ocrLoading}
                onClick={() => ocrInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {ocrLoading ? 'A ler...' : 'Carregar Ficheiro'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Tipo Documento</label>
              <select
                value={invForm.docType}
                onChange={(e) => setInvForm({ ...invForm, docType: e.target.value as SupplierInvoiceDocType })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="invoice">Fatura de Fornecedor</option>
                <option value="credit_note">Nota de Crédito</option>
                <option value="return_note">Devolução de Mercadoria</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nº Documento *</label>
              <input
                required
                value={invForm.documentNumber}
                onChange={(e) => setInvForm({ ...invForm, documentNumber: e.target.value })}
                placeholder="FT 2026/00123"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Ordem de Compra</label>
              <select
                value={invForm.purchaseOrderId}
                onChange={(e) => {
                  const po = purchaseOrders.find((p) => p.id === e.target.value);
                  setInvForm({
                    ...invForm,
                    purchaseOrderId: e.target.value,
                    supplierId: po?.supplierId || invForm.supplierId,
                    supplierName: po?.supplierName || invForm.supplierName,
                    supplierNif: po?.supplierNif || invForm.supplierNif,
                    vehicleId: po?.vehicleId || invForm.vehicleId,
                    workOrderId: po?.workOrderId || invForm.workOrderId,
                    costCenterId: po?.costCenterId || invForm.costCenterId,
                    items: po && po.items.length > 0 ? po.items : invForm.items,
                  });
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem OC associada</option>
                {purchaseOrders.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.orderNumber} — {po.supplierName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Fornecedor Registado</label>
              <select
                value={invForm.supplierId}
                onChange={(e) => {
                  const sup = suppliers.find((s) => s.id === e.target.value);
                  setInvForm({
                    ...invForm,
                    supplierId: e.target.value,
                    supplierName: sup?.name || invForm.supplierName,
                    supplierNif: sup?.nif || invForm.supplierNif,
                  });
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar ou escrever abaixo...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nome Fornecedor *</label>
              <input
                required
                value={invForm.supplierName}
                onChange={(e) => setInvForm({ ...invForm, supplierName: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">NIF Fornecedor</label>
              <input
                value={invForm.supplierNif}
                onChange={(e) => setInvForm({ ...invForm, supplierNif: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Data Emissão *</label>
              <input
                type="date"
                required
                value={invForm.issueDate}
                onChange={(e) => setInvForm({ ...invForm, issueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Data Vencimento *</label>
              <input
                type="date"
                required
                value={invForm.dueDate}
                onChange={(e) => setInvForm({ ...invForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Estado</label>
              <select
                value={invForm.status}
                onChange={(e) => setInvForm({ ...invForm, status: e.target.value as SupplierInvoice['status'] })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="pending">Pendente</option>
                <option value="approved">Aprovada</option>
                <option value="paid">Paga</option>
                <option value="cancelled">Anulada</option>
              </select>
            </div>
          </div>

          {invForm.purchaseOrderId && (() => {
            const linkedPo = purchaseOrders.find((o) => o.id === invForm.purchaseOrderId);
            if (!linkedPo) return null;
            const previewSubtotal = invForm.items.reduce((s, it) => s + (Number(it.netTotal) || 0), 0);
            const previewVat = invForm.items.reduce((s, it) => s + (Number(it.vatAmount) || 0), 0);
            const previewGross = invForm.items.reduce((s, it) => s + (Number(it.grossTotal) || 0), 0);
            const check = reconcileSupplierInvoiceWithOrderAndReceipts({
              purchaseOrder: linkedPo,
              invoice: {
                id: editingInv?.id || 'preview_inv',
                docType: invForm.docType || 'invoice',
                documentNumber: invForm.documentNumber || 'RASCUNHO',
                supplierId: invForm.supplierId || linkedPo.supplierId,
                supplierName: invForm.supplierName || linkedPo.supplierName,
                supplierNif: invForm.supplierNif || linkedPo.supplierNif,
                issueDate: invForm.issueDate || new Date().toISOString().slice(0, 10),
                dueDate: invForm.dueDate || invForm.issueDate || new Date().toISOString().slice(0, 10),
                purchaseOrderId: linkedPo.id,
                purchaseOrderNumber: linkedPo.orderNumber,
                linkedTransactionId: editingInv?.linkedTransactionId || linkedPo.linkedTransactionId,
                items: invForm.items,
                subtotalNet: previewSubtotal,
                totalVat: previewVat,
                totalGross: previewGross,
                status: invForm.status,
                stockUpdated: Boolean(editingInv?.stockUpdated),
                ownerId: linkedPo.ownerId,
              },
              existingTransactions: transactions,
            });
            return (
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-zinc-900 dark:text-white">
                    Conferência Fatura vs OC {linkedPo.orderNumber} &amp; Receções
                  </strong>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {!check.shouldCreateStockEntries
                      ? 'Stock já entrou na receção (sem duplicação)'
                      : 'Sem receção física prévia'}
                  </span>
                </div>
                {check.duplicatePayablePrevented && (
                  <p className="text-[11px] text-[#9A7732] dark:text-[#D4AF37]">
                    Obrigação financeira já vinculada ({check.payableTransaction.reference || check.payableTransaction.id}) — será mantida uma única Conta a Pagar.
                  </p>
                )}
                {check.variances.length > 0 ? (
                  <ul className="text-[11px] text-amber-700 dark:text-amber-400 space-y-0.5">
                    {check.variances.map((v, i) => (
                      <li key={i}>
                        ⚠ {v.lineDescription}:{' '}
                        {v.type === 'price_mismatch'
                          ? `Preço faturado (${v.invoicedValue.toFixed(2)} €) difere da OC (${v.expectedValue.toFixed(2)} €)`
                          : v.type === 'unreceived_qty'
                            ? `Quantidade faturada (${v.invoicedValue}) superior à recebida (${v.expectedValue})`
                            : `Quantidade faturada (${v.invoicedValue}) difere da esperada (${v.expectedValue})`}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    ✓ Quantidades e preços unitários conferem com a encomenda e receções registadas.
                  </p>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Viatura</label>
              <select
                value={invForm.vehicleId}
                onChange={(e) => setInvForm({ ...invForm, vehicleId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem viatura</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Ordem de Serviço</label>
              <select
                value={invForm.workOrderId}
                onChange={(e) => setInvForm({ ...invForm, workOrderId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem OS</option>
                {maintenances.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.orderNumber || m.entryDate} · {m.vehiclePlate}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Centro de Custo</label>
              <select
                value={invForm.costCenterId}
                onChange={(e) => setInvForm({ ...invForm, costCenterId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Geral</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {renderLineItemsEditor(invForm.items, (items) => setInvForm({ ...invForm, items }))}

          {!editingInv && (
            <div className="flex flex-col sm:flex-row gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={invOpts.createPayable}
                  onChange={(e) => setInvOpts({ ...invOpts, createPayable: e.target.checked })}
                  className="accent-[#C6A15B]"
                />
                <span>Gerar lançamento automático em Contas a Pagar</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={invOpts.updateStock}
                  onChange={(e) => setInvOpts({ ...invOpts, updateStock: e.target.checked })}
                  className="accent-[#C6A15B]"
                />
                <span>Atualizar stock de peças ligadas</span>
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setInvModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
        )}
      </Modal>

      {/* SMART NOVA COMPRA MODAL (QR AT + OCR + MANUAL + RATEIO + PRIO/GALP + PO STOCK DEDUP) */}
      <SmartPurchaseIntakeModal
        open={smartIntakeOpen}
        onClose={() => {
          setSmartIntakeOpen(false);
          setSmartEditingInv(null);
        }}
        editingInvoice={smartEditingInv}
        onSaved={() => {
          setFeedback({ type: 'ok', text: 'Compra registada e integrada com sucesso.' });
        }}
        onOpenExistingInvoice={(existing) => {
          setTab('invoices');
          setDetailInvoice(existing);
        }}
      />

      {/* MODAL: REGISTAR PAGAMENTO (TOTAL OU PARCIAL) */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title={payingInvoice ? `Registar Pagamento · ${payingInvoice.documentNumber}` : 'Registar Pagamento'}
      >
        {payingInvoice && (() => {
          const bal = computePurchaseInvoiceOpenBalance(payingInvoice, transactions, supplierInvoices);
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  const res = await settleSupplierInvoicePayment(payingInvoice.id, payForm);
                  if (res.ok) {
                    setPayingInvoice(null);
                    setFeedback({
                      type: 'ok',
                      text: `Pagamento de ${formatCurrency(payForm.amount, language, cur)} registado. Saldo em aberto: ${formatCurrency(res.remainingBalance, language, cur)}.`,
                    });
                  } else {
                    setFeedback({ type: 'err', text: res.error || 'Erro ao registar pagamento.' });
                  }
                } finally {
                  setSaving(false);
                }
              }}
              className="space-y-4"
            >
              <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <p className="text-zinc-500">Total Fatura</p>
                  <p className="font-mono font-bold">{formatCurrency(bal.originalGross, language, cur)}</p>
                </div>
                <div>
                  <p className="text-zinc-500">Já Pago / NC</p>
                  <p className="font-mono font-bold text-emerald-600">
                    {formatCurrency(bal.paidAmount + bal.creditNotesAmount, language, cur)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Saldo em Aberto</p>
                  <p className="font-mono font-bold text-amber-600">{formatCurrency(bal.openBalance, language, cur)}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Valor a Pagar *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={bal.openBalance}
                    required
                    value={payForm.amount}
                    onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Data Efetiva *</label>
                  <input
                    type="date"
                    required
                    value={payForm.effectiveDate}
                    onChange={(e) => setPayForm({ ...payForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Forma de Pagamento</label>
                  <select
                    value={payForm.paymentMethod}
                    onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value as PaymentMethod })}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="bank_transfer">Transferência Bancária</option>
                    <option value="multibanco">Multibanco</option>
                    <option value="mbway">MB WAY</option>
                    <option value="card">Cartão</option>
                    <option value="direct_debit">Débito Direto</option>
                    <option value="cash">Numerário / Caixa</option>
                    <option value="pix">PIX</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Conta Bancária / Caixa</label>
                  <select
                    value={payForm.bankAccountId}
                    onChange={(e) => setPayForm({ ...payForm, bankAccountId: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Selecionar conta...</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Comprovativo de Pagamento (opcional)</label>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setPayForm((prev) => ({ ...prev, proofUrl: String(reader.result || ''), proofName: f.name }));
                    reader.readAsDataURL(f);
                  }}
                  className="w-full text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || payForm.amount <= 0}
                  className="px-5 py-2 text-xs font-bold rounded-lg bg-[#C6A15B] text-black cursor-pointer disabled:opacity-40"
                >
                  {saving ? 'A liquidar...' : 'Confirmar Pagamento'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* MODAL: NOTA DE CRÉDITO / DEVOLUÇÃO LIGADA À FATURA */}
      <Modal
        open={Boolean(creditInvoice)}
        onClose={() => setCreditInvoice(null)}
        title={creditInvoice ? `Nota de Crédito / Devolução · ref. ${creditInvoice.documentNumber}` : 'Nota de Crédito'}
      >
        {creditInvoice && (() => {
          const vatAmt = Math.round(creditForm.subtotalNet * (creditForm.vatRate / 100) * 100) / 100;
          const grossAmt = Math.round((creditForm.subtotalNet + vatAmt) * 100) / 100;
          return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  const res = await createCreditNoteOrReturnForInvoice(creditInvoice, {
                    docType: creditForm.docType,
                    documentNumber: creditForm.documentNumber,
                    issueDate: creditForm.issueDate,
                    reason: creditForm.reason || 'Correção / Devolução de compra',
                    subtotalNet: creditForm.subtotalNet,
                    totalVat: vatAmt,
                    totalGross: grossAmt,
                    returnToStock: creditForm.returnToStock,
                    items: creditForm.returnToStock ? creditInvoice.items : undefined,
                    atcud: creditForm.atcud || undefined,
                    notes: creditForm.notes || undefined,
                  });
                  if (res.ok) {
                    setCreditInvoice(null);
                    setFeedback({
                      type: 'ok',
                      text: `${creditForm.docType === 'return_note' ? 'Devolução' : 'Nota de Crédito'} ${creditForm.documentNumber} associada com sucesso — saldo do fornecedor atualizado.`,
                    });
                  } else {
                    setFeedback({ type: 'err', text: res.error || 'Erro ao emitir nota de crédito.' });
                  }
                } finally {
                  setSaving(false);
                }
              }}
              className="space-y-3"
            >
              <p className="text-xs text-zinc-500">
                Fatura original: <strong>{creditInvoice.documentNumber}</strong> · {creditInvoice.supplierName} ({formatCurrency(creditInvoice.totalGross, language, cur)})
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Tipo</label>
                  <select
                    value={creditForm.docType}
                    onChange={(e) => setCreditForm({ ...creditForm, docType: e.target.value as 'credit_note' | 'return_note' })}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="credit_note">Nota de Crédito (NC)</option>
                    <option value="return_note">Guia de Devolução</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">N.º Documento *</label>
                  <input
                    required
                    value={creditForm.documentNumber}
                    onChange={(e) => setCreditForm({ ...creditForm, documentNumber: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={creditForm.issueDate}
                    onChange={(e) => setCreditForm({ ...creditForm, issueDate: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">ATCUD (opcional)</label>
                  <input
                    value={creditForm.atcud}
                    onChange={(e) => setCreditForm({ ...creditForm, atcud: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Base Tributável *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={creditForm.subtotalNet}
                    onChange={(e) => setCreditForm({ ...creditForm, subtotalNet: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">IVA % (Total: {formatCurrency(grossAmt, language, cur)})</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={creditForm.vatRate}
                    onChange={(e) => setCreditForm({ ...creditForm, vatRate: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Motivo da Nota de Crédito / Devolução *</label>
                <input
                  required
                  value={creditForm.reason}
                  onChange={(e) => setCreditForm({ ...creditForm, reason: e.target.value })}
                  placeholder="Ex: Peça com defeito devolvida / acerto de preço"
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={creditForm.returnToStock}
                  onChange={(e) => setCreditForm({ ...creditForm, returnToStock: e.target.checked })}
                />
                Abater peças devolvidas no Stock automaticamente
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreditInvoice(null)}
                  className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || grossAmt <= 0}
                  className="px-5 py-2 text-xs font-bold rounded-lg bg-[#C6A15B] text-black cursor-pointer disabled:opacity-40"
                >
                  {saving ? 'A registar...' : 'Emitir e Atualizar Saldo'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* MODAL: CONSULTA COMPLETA, DOCUMENTO ORIGINAL E HISTÓRICO DE AUDITORIA */}
      <Modal
        open={Boolean(detailInvoice)}
        onClose={() => setDetailInvoice(null)}
        title={detailInvoice ? `Documento de Compra · ${detailInvoice.documentNumber}` : 'Detalhe da Compra'}
        size="xl"
      >
        {detailInvoice && (() => {
          const bal = computePurchaseInvoiceOpenBalance(detailInvoice, transactions, supplierInvoices);
          const supBal = computeSupplierBalanceSummary(
            {
              supplierId: detailInvoice.supplierId,
              supplierNif: detailInvoice.supplierNif,
              supplierName: detailInvoice.supplierName,
            },
            supplierInvoices,
            transactions
          );
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
                <div>
                  <p className="text-zinc-500">Fornecedor</p>
                  <p className="font-semibold">{detailInvoice.supplierName}</p>
                  <p className="font-mono text-[11px] text-zinc-500">NIF {detailInvoice.supplierNif || '—'}</p>
                </div>
                <div>
                  <p className="text-zinc-500">ATCUD / Origem</p>
                  <p className="font-mono font-semibold">{detailInvoice.atcud || '—'}</p>
                  <p className="text-[11px] text-zinc-500 uppercase">{detailInvoice.entryMode || 'manual'}</p>
                </div>
                <div>
                  <p className="text-zinc-500">Total / Saldo em Aberto</p>
                  <p className="font-mono font-bold">{formatCurrency(detailInvoice.totalGross, language, cur)}</p>
                  <p className={`font-mono text-[11px] font-semibold ${bal.openBalance > 0.01 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    Aberto: {formatCurrency(bal.openBalance, language, cur)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Saldo Global Fornecedor</p>
                  <p className="font-mono font-bold">{formatCurrency(supBal.openBalance, language, cur)}</p>
                  <p className="text-[11px] text-zinc-500">
                    {supBal.invoiceCount} fat. · {supBal.creditNoteCount} NC
                  </p>
                </div>
              </div>

              {detailInvoice.originalDocumentUrl && (
                <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                  <span>Documento original guardado: <strong>{detailInvoice.originalDocumentName || 'fatura'}</strong></span>
                  <a
                    href={detailInvoice.originalDocumentUrl}
                    download={detailInvoice.originalDocumentName || `${detailInvoice.documentNumber}.pdf`}
                    className="px-3 py-1.5 rounded-lg bg-[#C6A15B] text-black font-semibold"
                  >
                    Descarregar Original
                  </a>
                </div>
              )}

              {bal.linkedCredits.length > 0 && (
                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs space-y-1">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400">Notas de Crédito / Devoluções Associadas</p>
                  {bal.linkedCredits.map((c) => (
                    <div key={c.id} className="flex justify-between">
                      <span>{c.documentNumber} ({c.issueDate}) — {c.notes || 'Sem nota'}</span>
                      <span className="font-mono font-bold">-{formatCurrency(c.totalGross, language, cur)}</span>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <p className="text-xs font-bold flex items-center gap-1.5 mb-2">
                  <History className="w-3.5 h-3.5 text-[#C6A15B]" />
                  Histórico de Alterações, Aprovações, Pagamentos e Estornos
                </p>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {(detailInvoice.changeHistory || []).length === 0 ? (
                    <p className="text-xs text-zinc-500">Sem eventos registados no histórico.</p>
                  ) : (
                    [...(detailInvoice.changeHistory || [])].reverse().map((ev) => (
                      <div key={ev.id} className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs">
                        <div className="flex items-center justify-between text-[11px] text-zinc-500">
                          <span className="font-semibold uppercase text-zinc-700 dark:text-zinc-300">{ev.actor} · {ev.action}</span>
                          <span className="font-mono">{ev.date.slice(0, 19).replace('T', ' ')}</span>
                        </div>
                        <p className="mt-0.5 text-zinc-800 dark:text-zinc-200">{ev.details}</p>
                        {ev.reason && <p className="text-[11px] text-zinc-500 mt-0.5">Motivo: {ev.reason}</p>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
