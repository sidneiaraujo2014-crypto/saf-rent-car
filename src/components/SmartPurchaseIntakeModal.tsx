import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileUp,
  Fuel,
  Layers,
  PackageCheck,
  Pencil,
  Plus,
  QrCode,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Modal } from './Modal';
import { QrCameraScanner, decodeQrFromImageFile } from './QrCameraScanner';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { compareQrWithOcr, parsePortugueseAtQrCode, type ParsedAtQrInvoice } from '../lib/atQrParser';
import { auth } from '../lib/firebase';
import {
  checkBuyerNifDivergence,
  consolidateFuelTollRecordsIntoAllocations,
  evaluateInvoiceStockUpdate,
  findDuplicateSupplierInvoice,
  findMatchingSupplierOrParty,
  resolvePurchaseAccountingDestination,
  validatePurchaseDistribution,
} from '../lib/purchasingEngine';
import {
  PurchaseAccountingDestination,
  PurchaseEntryMode,
  PurchaseFieldSource,
  PurchaseLineCategory,
  PurchaseLineItem,
  PurchaseTaxBreakdown,
  SupplierInvoice,
  SupplierInvoiceDocType,
  TransactionCostAllocation,
} from '../types/erp';

interface SmartPurchaseIntakeModalProps {
  open: boolean;
  onClose: () => void;
  editingInvoice: SupplierInvoice | null;
  onSaved?: (invoiceId: string) => void;
  onOpenExistingInvoice?: (invoice: SupplierInvoice) => void;
}

const LINE_CATEGORIES: { value: PurchaseLineCategory; label: string }[] = [
  { value: 'stock_part', label: 'Peça para Stock' },
  { value: 'workshop_service', label: 'Serviço de Oficina' },
  { value: 'direct_expense', label: 'Despesa Direta' },
  { value: 'vehicle_acquisition', label: 'Aquisição de Viatura' },
  { value: 'other', label: 'Outra Categoria' },
];

function computeLineItem(item: PurchaseLineItem): PurchaseLineItem {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const price = Math.max(0, Number(item.unitPrice) || 0);
  const discPct = Math.max(0, Math.min(100, Number(item.discountPct) || 0));
  const rawNet = qty * price;
  const discAmt = discPct > 0 ? Math.round(rawNet * (discPct / 100) * 100) / 100 : Math.max(0, Number(item.discountAmount) || 0);
  const net = Math.max(0, Math.round((rawNet - discAmt) * 100) / 100);
  const vatRate = Math.max(0, Number(item.vatRate) || 0);
  const vat = Math.round(net * (vatRate / 100) * 100) / 100;
  return {
    ...item,
    quantity: qty,
    receivedQty: item.receivedQty !== undefined ? Math.max(0, Number(item.receivedQty) || 0) : qty,
    unitPrice: price,
    discountPct: discPct,
    discountAmount: discAmt,
    vatRate,
    netTotal: net,
    vatAmount: vat,
    grossTotal: Math.round((net + vat) * 100) / 100,
    updateStock: item.lineCategory === 'stock_part' ? true : item.updateStock,
  };
}

function emptyLine(defaultVat: number): PurchaseLineItem {
  return computeLineItem({
    id: `pli_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    description: '',
    lineCategory: 'direct_expense',
    quantity: 1,
    receivedQty: 1,
    unitPrice: 0,
    discountPct: 0,
    discountAmount: 0,
    vatRate: defaultVat,
    netTotal: 0,
    vatAmount: 0,
    grossTotal: 0,
    updateStock: false,
  });
}

const SourceBadge: React.FC<{ source?: PurchaseFieldSource }> = ({ source }) => {
  if (!source) return null;
  if (source === 'qr') {
    return (
      <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
        QR AT
      </span>
    );
  }
  if (source === 'ocr') {
    return (
      <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-sky-500/15 text-sky-700 dark:text-sky-400">
        OCR
      </span>
    );
  }
  return (
    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
      Manual
    </span>
  );
};

export const SmartPurchaseIntakeModal: React.FC<SmartPurchaseIntakeModalProps> = ({
  open,
  onClose,
  editingInvoice,
  onSaved,
  onOpenExistingInvoice,
}) => {
  const {
    activeCompany,
    suppliers,
    parties,
    purchaseOrders,
    supplierInvoices,
    stockParts,
    vehicles,
    maintenances,
    costCenters,
    bankAccounts,
    transactions,
    integrationRecords,
    saveSupplierInvoice,
    language,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const defaultVat = activeCompany.taxRate ?? 23;
  const todayStr = new Date().toISOString().slice(0, 10);

  const [entryMode, setEntryMode] = useState<PurchaseEntryMode>('qr');
  const [docType, setDocType] = useState<SupplierInvoiceDocType>('invoice');
  const [documentNumber, setDocumentNumber] = useState('');
  const [atcud, setAtcud] = useState('');
  const [atDocType, setAtDocType] = useState('');
  const [atDocStatus, setAtDocStatus] = useState('N');
  const [atHash4, setAtHash4] = useState('');
  const [atCertNumber, setAtCertNumber] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [supplierPartyId, setSupplierPartyId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierNif, setSupplierNif] = useState('');
  const [buyerNif, setBuyerNif] = useState(activeCompany.taxId || '');
  const [purchaseOrderId, setPurchaseOrderId] = useState('');
  const [issueDate, setIssueDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState(todayStr);
  const [paymentTerms, setPaymentTerms] = useState('');
  const [installmentCount, setInstallmentCount] = useState(1);
  const [status, setStatus] = useState<SupplierInvoice['status']>('pending');
  const [vehicleId, setVehicleId] = useState('');
  const [workOrderId, setWorkOrderId] = useState('');
  const [costCenterId, setCostCenterId] = useState('');
  const [accountingDestination, setAccountingDestination] = useState<PurchaseAccountingDestination | ''>('');
  const [items, setItems] = useState<PurchaseLineItem[]>([emptyLine(defaultVat)]);
  const [manualSubtotalNet, setManualSubtotalNet] = useState<number>(0);
  const [manualTotalVat, setManualTotalVat] = useState<number>(0);
  const [manualTotalGross, setManualTotalGross] = useState<number>(0);
  const [useHeaderTotalsOverride, setUseHeaderTotalsOverride] = useState(false);
  const [taxBreakdown, setTaxBreakdown] = useState<PurchaseTaxBreakdown[]>([]);

  // Field provenance map
  const [fieldSources, setFieldSources] = useState<Record<string, PurchaseFieldSource>>({});
  // QR & OCR tracking
  const [qrCodeRaw, setQrCodeRaw] = useState('');
  const [parsedQr, setParsedQr] = useState<ParsedAtQrInvoice | null>(null);
  const [qrReadable, setQrReadable] = useState<boolean | undefined>(undefined);
  const [qrOcrDivergence, setQrOcrDivergence] = useState(false);
  const [qrOcrDivergenceDetails, setQrOcrDivergenceDetails] = useState<string[]>([]);
  const [ocrExtracted, setOcrExtracted] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrMessage, setOcrMessage] = useState<string | null>(null);

  // Original document attachment
  const [originalDocumentUrl, setOriginalDocumentUrl] = useState('');
  const [originalDocumentName, setOriginalDocumentName] = useState('');
  const [originalDocumentMime, setOriginalDocumentMime] = useState('');

  // Multi-vehicle rateio
  const [costAllocations, setCostAllocations] = useState<TransactionCostAllocation[]>([]);
  // PRIO / GALP / Via Verde consolidation
  const [selectedIntegrationIds, setSelectedIntegrationIds] = useState<string[]>([]);

  // Financial integration controls
  const [createPayable, setCreatePayable] = useState(true);
  const [updateStock, setUpdateStock] = useState(true);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [paidDate, setPaidDate] = useState(todayStr);
  const [paidBankAccountId, setPaidBankAccountId] = useState('');
  const [paidProofUrl, setPaidProofUrl] = useState('');
  const [paidProofName, setPaidProofName] = useState('');
  const [linkExistingTransactionId, setLinkExistingTransactionId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Hydrate when opening
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setOcrMessage(null);
    if (editingInvoice) {
      setEntryMode(editingInvoice.entryMode || 'manual');
      setDocType(editingInvoice.docType);
      setDocumentNumber(editingInvoice.documentNumber);
      setAtcud(editingInvoice.atcud || '');
      setAtDocType(editingInvoice.atDocType || '');
      setAtDocStatus(editingInvoice.atDocStatus || 'N');
      setAtHash4(editingInvoice.atHash4 || '');
      setAtCertNumber(editingInvoice.atCertNumber || '');
      setSupplierId(editingInvoice.supplierId || '');
      setSupplierPartyId(editingInvoice.supplierPartyId || '');
      setSupplierName(editingInvoice.supplierName);
      setSupplierNif(editingInvoice.supplierNif || '');
      setBuyerNif(editingInvoice.buyerNif || activeCompany.taxId || '');
      setPurchaseOrderId(editingInvoice.purchaseOrderId || '');
      setIssueDate(editingInvoice.issueDate);
      setDueDate(editingInvoice.dueDate);
      setPaymentTerms(editingInvoice.paymentTerms || '');
      setInstallmentCount(editingInvoice.installmentCount || 1);
      setStatus(editingInvoice.status);
      setVehicleId(editingInvoice.vehicleId || '');
      setWorkOrderId(editingInvoice.workOrderId || '');
      setCostCenterId(editingInvoice.costCenterId || '');
      setAccountingDestination(editingInvoice.accountingDestination || '');
      setItems(editingInvoice.items?.length ? editingInvoice.items.map(computeLineItem) : [emptyLine(defaultVat)]);
      setManualSubtotalNet(editingInvoice.subtotalNet);
      setManualTotalVat(editingInvoice.totalVat);
      setManualTotalGross(editingInvoice.totalGross);
      setUseHeaderTotalsOverride(!(editingInvoice.items?.some((i) => i.grossTotal > 0)));
      setTaxBreakdown(editingInvoice.taxBreakdown || []);
      setFieldSources(editingInvoice.fieldSources || {});
      setQrCodeRaw(editingInvoice.qrCodeRaw || '');
      setParsedQr(editingInvoice.qrCodeRaw ? parsePortugueseAtQrCode(editingInvoice.qrCodeRaw) : null);
      setQrReadable(editingInvoice.qrReadable);
      setQrOcrDivergence(Boolean(editingInvoice.qrOcrDivergence));
      setQrOcrDivergenceDetails(editingInvoice.qrOcrDivergenceDetails || []);
      setOcrExtracted(Boolean(editingInvoice.ocrExtracted));
      setOriginalDocumentUrl(editingInvoice.originalDocumentUrl || '');
      setOriginalDocumentName(editingInvoice.originalDocumentName || editingInvoice.ocrSourceFileName || '');
      setOriginalDocumentMime(editingInvoice.originalDocumentMime || '');
      setCostAllocations(editingInvoice.costAllocations || []);
      setSelectedIntegrationIds(editingInvoice.coveredIntegrationRecordIds || []);
      setCreatePayable(!editingInvoice.linkedTransactionId);
      setUpdateStock(!editingInvoice.stockUpdated);
      setAlreadyPaid(Boolean(editingInvoice.alreadyPaid));
      setPaidDate(editingInvoice.paidDate || editingInvoice.issueDate);
      setPaidBankAccountId(editingInvoice.paidBankAccountId || '');
      setPaidProofUrl(editingInvoice.paidProofUrl || '');
      setPaidProofName(editingInvoice.paidProofName || '');
      setLinkExistingTransactionId('');
      setNotes(editingInvoice.notes || '');
    } else {
      setEntryMode('qr');
      setDocType('invoice');
      setDocumentNumber('');
      setAtcud('');
      setAtDocType('');
      setAtDocStatus('N');
      setAtHash4('');
      setAtCertNumber('');
      setSupplierId('');
      setSupplierPartyId('');
      setSupplierName('');
      setSupplierNif('');
      setBuyerNif(activeCompany.taxId || '');
      setPurchaseOrderId('');
      setIssueDate(todayStr);
      setDueDate(todayStr);
      setPaymentTerms('');
      setInstallmentCount(1);
      setStatus('pending');
      setVehicleId('');
      setWorkOrderId('');
      setCostCenterId('');
      setAccountingDestination('');
      setItems([emptyLine(defaultVat)]);
      setManualSubtotalNet(0);
      setManualTotalVat(0);
      setManualTotalGross(0);
      setUseHeaderTotalsOverride(false);
      setTaxBreakdown([]);
      setFieldSources({});
      setQrCodeRaw('');
      setParsedQr(null);
      setQrReadable(undefined);
      setQrOcrDivergence(false);
      setQrOcrDivergenceDetails([]);
      setOcrExtracted(false);
      setOriginalDocumentUrl('');
      setOriginalDocumentName('');
      setOriginalDocumentMime('');
      setCostAllocations([]);
      setSelectedIntegrationIds([]);
      setCreatePayable(true);
      setUpdateStock(true);
      setAlreadyPaid(false);
      setPaidDate(todayStr);
      setPaidBankAccountId(bankAccounts[0]?.id || '');
      setPaidProofUrl('');
      setPaidProofName('');
      setLinkExistingTransactionId('');
      setNotes('');
    }
  }, [open, editingInvoice, activeCompany.taxId, defaultVat, todayStr, bankAccounts]);

  const markFieldSource = (field: string, src: PurchaseFieldSource) => {
    setFieldSources((prev) => ({ ...prev, [field]: src }));
  };

  // Totals derived from lines OR header override (when QR gave totals without line items)
  const linesNet = useMemo(() => Math.round(items.reduce((s, i) => s + i.netTotal, 0) * 100) / 100, [items]);
  const linesVat = useMemo(() => Math.round(items.reduce((s, i) => s + i.vatAmount, 0) * 100) / 100, [items]);
  const linesGross = useMemo(() => Math.round(items.reduce((s, i) => s + i.grossTotal, 0) * 100) / 100, [items]);

  const effectiveNet = useHeaderTotalsOverride || linesGross <= 0 ? manualSubtotalNet : linesNet;
  const effectiveVat = useHeaderTotalsOverride || linesGross <= 0 ? manualTotalVat : linesVat;
  const effectiveGross = useHeaderTotalsOverride || linesGross <= 0 ? manualTotalGross : linesGross;

  // Live intelligence checks
  const supplierMatch = useMemo(
    () => findMatchingSupplierOrParty(supplierNif, supplierName, parties, suppliers),
    [supplierNif, supplierName, parties, suppliers]
  );

  const buyerNifCheck = useMemo(
    () => checkBuyerNifDivergence(buyerNif, activeCompany.taxId, activeCompany.tradeName || activeCompany.companyName),
    [buyerNif, activeCompany.taxId, activeCompany.tradeName, activeCompany.companyName]
  );

  const duplicateCheck = useMemo(
    () =>
      findDuplicateSupplierInvoice(supplierInvoices, {
        id: editingInvoice?.id,
        companyId: activeCompany.id,
        buyerNif: buyerNif || activeCompany.taxId,
        supplierNif,
        docType,
        documentNumber,
        atcud,
      }),
    [supplierInvoices, editingInvoice?.id, activeCompany.id, activeCompany.taxId, buyerNif, supplierNif, docType, documentNumber, atcud]
  );

  const distributionCheck = useMemo(
    () => validatePurchaseDistribution(effectiveGross, costAllocations),
    [effectiveGross, costAllocations]
  );

  const stockEvaluation = useMemo(
    () =>
      evaluateInvoiceStockUpdate(
        {
          docType,
          purchaseOrderId: purchaseOrderId || undefined,
          items,
          stockUpdated: editingInvoice?.stockUpdated,
          stockAlreadyReceivedViaOrder: editingInvoice?.stockAlreadyReceivedViaOrder,
          returnToStock: docType === 'return_note',
          status,
        },
        purchaseOrders
      ),
    [docType, purchaseOrderId, items, editingInvoice?.stockUpdated, editingInvoice?.stockAlreadyReceivedViaOrder, status, purchaseOrders]
  );

  const inferredAccountingDest = useMemo(
    () => resolvePurchaseAccountingDestination(items, accountingDestination || undefined),
    [items, accountingDestination]
  );

  // Unposted PRIO / GALP / Via Verde movements available for consolidation
  const availableFuelTollRecords = useMemo(
    () =>
      integrationRecords.filter(
        (r) =>
          !r.deletedAt &&
          (r.platform === 'prio' || r.platform === 'galp' || r.platform === 'via_verde') &&
          ((!r.linkedTransactionId && r.matchStatus !== 'ignored') || selectedIntegrationIds.includes(r.id))
      ),
    [integrationRecords, selectedIntegrationIds]
  );

  // Existing unlinked AP expense movements (for linking already paid / existing AP without duplicating)
  const unlinkedPayables = useMemo(
    () =>
      transactions.filter(
        (t) =>
          !t.deletedAt &&
          t.type === 'expense' &&
          t.status !== 'cancelled' &&
          !t.supplierInvoiceId &&
          t.sourceDocType !== 'supplier_invoice'
      ),
    [transactions]
  );

  // Apply parsed Portuguese AT QR Code
  const applyAtQrResult = (
    rawText: string,
    sourceFile?: { name: string; dataUrl: string; mimeType: string }
  ) => {
    setErrorMsg(null);
    setQrCodeRaw(rawText);
    if (sourceFile) {
      setOriginalDocumentUrl(sourceFile.dataUrl);
      setOriginalDocumentName(sourceFile.name);
      setOriginalDocumentMime(sourceFile.mimeType);
    }

    const parsed = parsePortugueseAtQrCode(rawText);
    setParsedQr(parsed);

    if (!parsed.valid) {
      setQrReadable(false);
      setStatus('draft');
      setOcrMessage(
        `QR Code incompleto ou ilegível (${parsed.errors.join(' ')}). Compra mantida em Rascunho para conferência manual.`
      );
      return;
    }

    setQrReadable(true);
    setDocType(parsed.mappedDocType);
    setAtDocType(parsed.atDocType);
    setAtDocStatus(parsed.atDocStatus);
    setAtHash4(parsed.hash4);
    setAtCertNumber(parsed.certNumber);
    setDocumentNumber(parsed.documentNumber);
    setAtcud(parsed.atcud);
    setSupplierNif(parsed.supplierNif);
    if (parsed.buyerNif) setBuyerNif(parsed.buyerNif);
    if (parsed.issueDate) {
      setIssueDate(parsed.issueDate);
      setDueDate(parsed.issueDate);
    }
    setTaxBreakdown(parsed.taxBreakdown);
    setManualSubtotalNet(parsed.subtotalNet);
    setManualTotalVat(parsed.totalVat);
    setManualTotalGross(parsed.totalGross);
    setUseHeaderTotalsOverride(true);

    // Populate a default summary line if no items entered yet
    setItems((prev) => {
      const hasRealLines = prev.some((i) => i.description.trim() && i.grossTotal > 0);
      if (hasRealLines) return prev;
      const vatRateCalc =
        parsed.subtotalNet > 0 ? Math.round((parsed.totalVat / parsed.subtotalNet) * 100) : defaultVat;
      return [
        computeLineItem({
          id: `pli_qr_${Date.now()}`,
          description: `Fatura ${parsed.documentNumber}${parsed.atcud ? ` (ATCUD ${parsed.atcud})` : ''}`,
          lineCategory: 'direct_expense',
          quantity: 1,
          receivedQty: 1,
          unitPrice: parsed.subtotalNet,
          vatRate: vatRateCalc,
          netTotal: parsed.subtotalNet,
          vatAmount: parsed.totalVat,
          grossTotal: parsed.totalGross,
          updateStock: false,
        }),
      ];
    });

    // Auto-match supplier in Cadastro Único / Suppliers
    const match = findMatchingSupplierOrParty(parsed.supplierNif, '', parties, suppliers);
    if (match.matched) {
      if (match.supplierId) setSupplierId(match.supplierId);
      if (match.supplierPartyId) setSupplierPartyId(match.supplierPartyId);
      if (match.supplierName) setSupplierName(match.supplierName);
      if (match.paymentTerms) setPaymentTerms(match.paymentTerms);
    }

    setFieldSources((prev) => ({
      ...prev,
      docType: 'qr',
      documentNumber: 'qr',
      atcud: 'qr',
      supplierNif: 'qr',
      buyerNif: parsed.buyerNif ? 'qr' : prev.buyerNif || 'manual',
      issueDate: 'qr',
      subtotalNet: 'qr',
      totalVat: 'qr',
      totalGross: 'qr',
    }));

    setOcrMessage(
      `QR Code AT interpretado com sucesso: ${parsed.documentNumber} · Total ${formatCurrency(parsed.totalGross, language, cur)}${
        match.matched ? ` · Fornecedor identificado: ${match.supplierName}` : ' · Fornecedor não encontrado pelo NIF (complete o nome).'
      }`
    );
  };

  // Handle PDF or Photo OCR upload (plus client-side QR attempt on images!)
  const handleOcrFileUpload = async (file: File) => {
    setOcrBusy(true);
    setOcrMessage(null);
    setErrorMsg(null);

    try {
      const { decoded: clientQr, dataUrl } = await decodeQrFromImageFile(file);
      setOriginalDocumentUrl(dataUrl);
      setOriginalDocumentName(file.name);
      setOriginalDocumentMime(file.type || 'application/octet-stream');

      let activeQr: ParsedAtQrInvoice | null = parsedQr;
      if (clientQr) {
        const parsedFromImg = parsePortugueseAtQrCode(clientQr);
        if (parsedFromImg.valid) {
          activeQr = parsedFromImg;
          applyAtQrResult(clientQr, { name: file.name, dataUrl, mimeType: file.type });
        }
      }

      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const resp = await fetch('/api/ocr/supplier-invoice', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ mimeType: file.type, base64 }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          docType?: SupplierInvoiceDocType;
          atDocType?: string;
          documentNumber?: string;
          atcud?: string;
          qrCodeRaw?: string;
          supplierName?: string;
          supplierNif?: string;
          buyerNif?: string;
          issueDate?: string;
          dueDate?: string;
          paymentTerms?: string;
          discountAmount?: number;
          subtotalNet?: number;
          totalVat?: number;
          totalGross?: number;
          vehiclePlate?: string;
          notes?: string;
          items?: Array<{
            description?: string;
            sku?: string;
            lineCategory?: PurchaseLineCategory;
            quantity?: number;
            unitPrice?: number;
            discountPct?: number;
            discountAmount?: number;
            vatRate?: number;
          }>;
        };
      };

      if (!resp.ok || !json.ok || !json.data) {
        setOcrMessage(json.error || 'Não foi possível extrair os dados por OCR. Pode preencher manualmente.');
        return;
      }

      const d = json.data;
      setOcrExtracted(true);

      // If OCR itself read the AT QR string and we didn't have one yet, parse it!
      if (!activeQr && d.qrCodeRaw && d.qrCodeRaw.includes('A:') && d.qrCodeRaw.includes('*')) {
        const ocrQrParsed = parsePortugueseAtQrCode(d.qrCodeRaw);
        if (ocrQrParsed.valid) {
          activeQr = ocrQrParsed;
          setParsedQr(ocrQrParsed);
          setQrCodeRaw(d.qrCodeRaw);
          setQrReadable(true);
        }
      }

      // Compare QR vs OCR if both exist!
      if (activeQr) {
        const cmp = compareQrWithOcr(activeQr, {
          supplierNif: d.supplierNif,
          buyerNif: d.buyerNif,
          documentNumber: d.documentNumber,
          issueDate: d.issueDate,
          atcud: d.atcud,
          totalGross: d.totalGross,
          totalVat: d.totalVat,
        });
        setQrOcrDivergence(cmp.hasDivergence);
        setQrOcrDivergenceDetails(cmp.details);
        if (cmp.hasDivergence) {
          setStatus('draft');
        }
      }

      // Fill missing fields from OCR (without overwriting already QR-verified fields!)
      const nextSources: Record<string, PurchaseFieldSource> = { ...fieldSources };
      if (!documentNumber && d.documentNumber) {
        setDocumentNumber(d.documentNumber);
        nextSources.documentNumber = 'ocr';
      }
      if (!atcud && d.atcud) {
        setAtcud(d.atcud);
        nextSources.atcud = 'ocr';
      }
      if (!atDocType && d.atDocType) setAtDocType(d.atDocType);
      if (d.docType && !activeQr) {
        setDocType(d.docType);
        nextSources.docType = 'ocr';
      }
      if (!supplierNif && d.supplierNif) {
        setSupplierNif(d.supplierNif);
        nextSources.supplierNif = 'ocr';
      }
      if (!buyerNif && d.buyerNif) {
        setBuyerNif(d.buyerNif);
        nextSources.buyerNif = 'ocr';
      }
      if (!supplierName && d.supplierName) {
        setSupplierName(d.supplierName);
        nextSources.supplierName = 'ocr';
      }
      if (d.issueDate && !activeQr) {
        setIssueDate(d.issueDate);
        nextSources.issueDate = 'ocr';
      }
      if (d.dueDate) {
        setDueDate(d.dueDate);
        nextSources.dueDate = 'ocr';
      }
      if (d.paymentTerms) {
        setPaymentTerms(d.paymentTerms);
        nextSources.paymentTerms = 'ocr';
      }
      if (d.notes && !notes) setNotes(d.notes);

      // Supplier lookup with OCR NIF/name
      const match = findMatchingSupplierOrParty(d.supplierNif || supplierNif, d.supplierName || supplierName, parties, suppliers);
      if (match.matched && !supplierId) {
        if (match.supplierId) setSupplierId(match.supplierId);
        if (match.supplierPartyId) setSupplierPartyId(match.supplierPartyId);
        if (match.supplierName && !supplierName) setSupplierName(match.supplierName);
      }

      // Vehicle plate auto-match
      if (d.vehiclePlate) {
        const matchedVeh = vehicles.find((v) => v.plate.toLowerCase() === d.vehiclePlate!.toLowerCase());
        if (matchedVeh) setVehicleId(matchedVeh.id);
      }

      // Lines from OCR
      if (d.items && d.items.length > 0) {
        const mappedLines = d.items.map((it, idx) => {
          const matchedPart = it.sku
            ? stockParts.find((p) => p.sku.toLowerCase() === it.sku!.toLowerCase())
            : undefined;
          const validCat: PurchaseLineCategory =
            it.lineCategory && ['stock_part', 'workshop_service', 'direct_expense', 'vehicle_acquisition', 'other'].includes(it.lineCategory)
              ? it.lineCategory
              : matchedPart
                ? 'stock_part'
                : 'direct_expense';
          return computeLineItem({
            id: `pli_ocr_${Date.now()}_${idx}`,
            description: it.description || 'Artigo / Serviço',
            partId: matchedPart?.id,
            sku: it.sku || matchedPart?.sku,
            lineCategory: validCat,
            quantity: Number(it.quantity) || 1,
            receivedQty: Number(it.quantity) || 1,
            unitPrice: Number(it.unitPrice) || 0,
            discountPct: Number(it.discountPct) || 0,
            discountAmount: Number(it.discountAmount) || 0,
            vatRate: typeof it.vatRate === 'number' ? it.vatRate : defaultVat,
            netTotal: 0,
            vatAmount: 0,
            grossTotal: 0,
            updateStock: validCat === 'stock_part',
          });
        });
        setItems(mappedLines);
        setUseHeaderTotalsOverride(false);
        nextSources.items = 'ocr';
      } else if (!activeQr && typeof d.totalGross === 'number' && d.totalGross > 0) {
        setManualSubtotalNet(Number(d.subtotalNet) || 0);
        setManualTotalVat(Number(d.totalVat) || 0);
        setManualTotalGross(Number(d.totalGross) || 0);
        setUseHeaderTotalsOverride(true);
        nextSources.totalGross = 'ocr';
      }

      setFieldSources(nextSources);
      setOcrMessage(
        `OCR concluído (${file.name}). ${
          activeQr ? 'Dados cruzados com QR Code AT.' : 'Reveja e confirme os campos extraídos.'
        }`
      );
    } catch (err) {
      setOcrMessage(err instanceof Error ? err.message : 'Erro na leitura OCR do documento.');
    } finally {
      setOcrBusy(false);
    }
  };

  // Apply Purchase Order selection
  const handleSelectPurchaseOrder = (poId: string) => {
    setPurchaseOrderId(poId);
    const po = purchaseOrders.find((o) => o.id === poId);
    if (!po) return;
    if (!supplierId) setSupplierId(po.supplierId);
    if (!supplierName) setSupplierName(po.supplierName);
    if (!supplierNif && po.supplierNif) setSupplierNif(po.supplierNif);
    if (!vehicleId && po.vehicleId) setVehicleId(po.vehicleId);
    if (!workOrderId && po.workOrderId) setWorkOrderId(po.workOrderId);
    if (!costCenterId && po.costCenterId) setCostCenterId(po.costCenterId);
    if (po.items.length > 0 && (!items.some((i) => i.description.trim() && i.grossTotal > 0))) {
      setItems(
        po.items.map((it) =>
          computeLineItem({
            ...it,
            lineCategory: it.lineCategory || (it.partId || it.updateStock ? 'stock_part' : 'direct_expense'),
            receivedQty: it.receivedQty ?? it.quantity,
          })
        )
      );
      setUseHeaderTotalsOverride(false);
    }
  };

  // Consolidate selected PRIO / GALP / Via Verde records into per-plate allocations
  const handleConsolidateFuelTolls = () => {
    const selectedRecs = integrationRecords.filter((r) => selectedIntegrationIds.includes(r.id));
    if (selectedRecs.length === 0) return;
    const consolidated = consolidateFuelTollRecordsIntoAllocations(selectedRecs, vehicles);
    setCostAllocations(consolidated.allocations);
    if (effectiveGross <= 0 && consolidated.totalAmount > 0) {
      const netEst = Math.round((consolidated.totalAmount / (1 + defaultVat / 100)) * 100) / 100;
      const vatEst = Math.round((consolidated.totalAmount - netEst) * 100) / 100;
      setManualSubtotalNet(netEst);
      setManualTotalVat(vatEst);
      setManualTotalGross(consolidated.totalAmount);
      setUseHeaderTotalsOverride(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent, forceStatus?: SupplierInvoice['status']) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!documentNumber.trim()) {
      setErrorMsg('Indique o número do documento de compra.');
      return;
    }
    if (!supplierName.trim()) {
      setErrorMsg('Indique o nome do fornecedor.');
      return;
    }
    if (duplicateCheck.isDuplicate) {
      setErrorMsg(duplicateCheck.message || 'Documento duplicado detetado. Abra o registo existente.');
      return;
    }
    if (costAllocations.length > 0 && !distributionCheck.valid) {
      setErrorMsg(distributionCheck.message || 'O rateio por viaturas não coincide com o total.');
      return;
    }

    const finalStatus = forceStatus || status;
    const veh = vehicles.find((v) => v.id === vehicleId);
    const wo = maintenances.find((m) => m.id === workOrderId);
    const cc = costCenters.find((c) => c.id === costCenterId);
    const po = purchaseOrders.find((p) => p.id === purchaseOrderId);

    const cleanItems = items
      .filter((i) => i.description.trim() || i.grossTotal > 0)
      .map(computeLineItem);

    setSaving(true);
    try {
      const savedId = await saveSupplierInvoice(
        {
          docType,
          documentNumber: documentNumber.trim(),
          supplierId: supplierId || undefined,
          supplierPartyId: supplierPartyId || undefined,
          supplierName: supplierName.trim(),
          supplierNif: supplierNif.trim() || undefined,
          buyerNif: buyerNif.trim() || undefined,
          buyerNifMismatch: buyerNifCheck.hasMismatch || undefined,
          buyerNifMismatchNote: buyerNifCheck.message || undefined,
          atcud: atcud.trim() || undefined,
          atDocType: atDocType || undefined,
          atDocStatus: atDocStatus || undefined,
          atHash4: atHash4 || undefined,
          atCertNumber: atCertNumber || undefined,
          entryMode,
          qrCodeRaw: qrCodeRaw || undefined,
          qrReadable,
          qrOcrDivergence: qrOcrDivergence || undefined,
          qrOcrDivergenceDetails: qrOcrDivergenceDetails.length ? qrOcrDivergenceDetails : undefined,
          fieldSources,
          taxBreakdown: taxBreakdown.length ? taxBreakdown : undefined,
          purchaseOrderId: po?.id,
          purchaseOrderNumber: po?.orderNumber,
          issueDate,
          dueDate: dueDate || issueDate,
          paymentTerms: paymentTerms.trim() || undefined,
          installmentCount: installmentCount > 1 ? installmentCount : undefined,
          alreadyPaid: alreadyPaid || undefined,
          paidDate: alreadyPaid ? paidDate : undefined,
          paidBankAccountId: alreadyPaid && paidBankAccountId ? paidBankAccountId : undefined,
          paidProofUrl: alreadyPaid && paidProofUrl ? paidProofUrl : undefined,
          paidProofName: alreadyPaid && paidProofName ? paidProofName : undefined,
          items: cleanItems,
          subtotalNet: effectiveNet,
          totalVat: effectiveVat,
          totalGross: effectiveGross,
          status: alreadyPaid ? 'paid' : finalStatus,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          workOrderId: wo?.id,
          workOrderNumber: wo?.orderNumber,
          costCenterId: cc?.id,
          costCenterName: cc?.name,
          costAllocations: costAllocations.length ? costAllocations : undefined,
          accountingDestination: inferredAccountingDest,
          ocrExtracted: ocrExtracted || undefined,
          ocrSourceFileName: originalDocumentName || undefined,
          originalDocumentUrl: originalDocumentUrl || undefined,
          originalDocumentName: originalDocumentName || undefined,
          originalDocumentMime: originalDocumentMime || undefined,
          stockUpdated: editingInvoice?.stockUpdated,
          stockAlreadyReceivedViaOrder: editingInvoice?.stockAlreadyReceivedViaOrder,
          linkedTransactionId: editingInvoice?.linkedTransactionId,
          linkedTransactionIds: editingInvoice?.linkedTransactionIds,
          coveredIntegrationRecordIds: selectedIntegrationIds.length ? selectedIntegrationIds : undefined,
          notes: notes.trim() || undefined,
        },
        editingInvoice?.id,
        {
          createPayable: createPayable && finalStatus !== 'draft',
          updateStock: updateStock && finalStatus !== 'draft',
          linkExistingTransactionId: linkExistingTransactionId || undefined,
        }
      );
      onSaved?.(savedId);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gravar a compra.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingInvoice ? `Editar Compra ${editingInvoice.documentNumber}` : 'Nova Compra (QR Code AT · OCR · Manual)'}
      size="xl"
    >
      <form onSubmit={(e) => handleSubmit(e)} className="space-y-4">
        {/* 3 Entry Mode Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'qr' as const, label: '1. Ler QR Code AT', sub: 'Câmara, imagem ou string AT', icon: QrCode },
            { id: 'ocr' as const, label: '2. Anexar PDF / Foto (OCR)', sub: 'Extração automática + pré-visualização', icon: FileUp },
            { id: 'manual' as const, label: '3. Preenchimento Manual', sub: 'Digitação direta de compra', icon: Pencil },
          ].map((m) => {
            const Icon = m.icon;
            const active = entryMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setEntryMode(m.id)}
                className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#C6A15B] bg-[#C6A15B]/10 text-zinc-950 dark:text-white'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] text-zinc-600 dark:text-zinc-400 hover:border-zinc-300'
                }`}
              >
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${active ? 'bg-[#C6A15B] text-black' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{m.label}</p>
                  <p className="text-[11px] opacity-75 truncate">{m.sub}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Mode 1: QR Scanner */}
        {entryMode === 'qr' && (
          <QrCameraScanner
            onDecoded={(raw, file) => applyAtQrResult(raw, file)}
            onUnreadable={(reason, file) => {
              setQrReadable(false);
              setStatus('draft');
              setOcrMessage(reason);
              if (file) {
                setOriginalDocumentUrl(file.dataUrl);
                setOriginalDocumentName(file.name);
                setOriginalDocumentMime(file.mimeType);
              }
            }}
          />
        )}

        {/* Mode 2: PDF / Photo OCR Upload */}
        {entryMode === 'ocr' && (
          <div className="p-4 rounded-xl border border-dashed border-[#C6A15B]/60 bg-[#C6A15B]/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-5 h-5 text-[#C6A15B] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-white">
                  Extrair Fatura PDF ou Fotografia por OCR (cruzando automaticamente com QR Code AT)
                </p>
                <p className="text-[11px] text-zinc-500">
                  O documento original fica guardado em anexo. Cada campo indica se veio de QR AT, OCR ou Manual.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black text-xs font-semibold cursor-pointer shrink-0">
              <Camera className="w-4 h-4" />
              {ocrBusy ? 'A extrair dados...' : 'Selecionar PDF / Foto'}
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={ocrBusy}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleOcrFileUpload(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}

        {ocrMessage && (
          <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-800 dark:text-sky-300 flex items-center justify-between gap-2">
            <span>{ocrMessage}</span>
            {originalDocumentName && (
              <span className="text-[11px] font-mono opacity-80 shrink-0">Anexo: {originalDocumentName}</span>
            )}
          </div>
        )}

        {/* CRITICAL ALERTS: Duplicate Blocker / Buyer NIF Divergence / QR vs OCR Divergence */}
        {duplicateCheck.isDuplicate && duplicateCheck.existingInvoice && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border-2 border-red-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-red-700 dark:text-red-300">
                  Duplicado Bloqueado — Esta fatura já existe no sistema!
                </p>
                <p className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">
                  {duplicateCheck.message}
                </p>
              </div>
            </div>
            {onOpenExistingInvoice && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenExistingInvoice(duplicateCheck.existingInvoice!);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir registo existente
              </button>
            )}
          </div>
        )}

        {buyerNifCheck.hasMismatch && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/50 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <p className="font-bold">Divergência no NIF do Adquirente</p>
              <p className="text-[11px] mt-0.5">{buyerNifCheck.message}</p>
            </div>
          </div>
        )}

        {(qrOcrDivergence || qrReadable === false) && (
          <div className="p-3 rounded-xl bg-orange-500/15 border border-orange-500/50 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
            <div className="text-xs text-orange-900 dark:text-orange-200 space-y-1">
              <p className="font-bold">
                Verificação Manual Recomendada — Mantido em Rascunho
              </p>
              {qrOcrDivergenceDetails.map((d, i) => (
                <p key={i} className="text-[11px]">• {d}</p>
              ))}
            </div>
          </div>
        )}

        {/* Supplier Suggestion Banner from Cadastro Único */}
        {supplierMatch.matched && (!supplierId || supplierName !== supplierMatch.supplierName) && (
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <Building2 className="w-4 h-4 shrink-0" />
              <span>
                Fornecedor encontrado no Cadastro Único: <strong>{supplierMatch.supplierName}</strong> (NIF {supplierMatch.supplierNif})
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (supplierMatch.supplierId) setSupplierId(supplierMatch.supplierId);
                if (supplierMatch.supplierPartyId) setSupplierPartyId(supplierMatch.supplierPartyId);
                if (supplierMatch.supplierName) setSupplierName(supplierMatch.supplierName);
                if (supplierMatch.supplierNif) setSupplierNif(supplierMatch.supplierNif);
                if (supplierMatch.paymentTerms) setPaymentTerms(supplierMatch.paymentTerms);
              }}
              className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 cursor-pointer"
            >
              Usar ficha sugerida
            </button>
          </div>
        )}

        {/* Document Header Fields (Editable Preview with Provenance) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Tipo Documento <SourceBadge source={fieldSources.docType} />
            </label>
            <select
              value={docType}
              onChange={(e) => {
                setDocType(e.target.value as SupplierInvoiceDocType);
                markFieldSource('docType', 'manual');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            >
              <option value="invoice">Fatura / FT / FR / FS</option>
              <option value="credit_note">Nota de Crédito (NC)</option>
              <option value="return_note">Guia de Devolução</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              N.º Documento * <SourceBadge source={fieldSources.documentNumber} />
            </label>
            <input
              required
              value={documentNumber}
              onChange={(e) => {
                setDocumentNumber(e.target.value);
                markFieldSource('documentNumber', 'manual');
              }}
              placeholder="FT 2026/00123"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              ATCUD <SourceBadge source={fieldSources.atcud} />
            </label>
            <input
              value={atcud}
              onChange={(e) => {
                setAtcud(e.target.value);
                markFieldSource('atcud', 'manual');
              }}
              placeholder="JJJJJJJJ-123"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Estado do Documento
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as SupplierInvoice['status'])}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            >
              <option value="draft">Rascunho (aguarda conferência)</option>
              <option value="pending">Pendente (gera Conta a Pagar)</option>
              <option value="approved">Aprovada (gera Conta a Pagar)</option>
              <option value="paid">Paga</option>
              <option value="cancelled">Cancelada</option>
            </select>
          </div>
        </div>

        {/* Supplier & Buyer NIF Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              NIF Fornecedor <SourceBadge source={fieldSources.supplierNif} />
            </label>
            <input
              value={supplierNif}
              onChange={(e) => {
                setSupplierNif(e.target.value);
                markFieldSource('supplierNif', 'manual');
              }}
              placeholder="500123456"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Fornecedor (Cadastro Único) * <SourceBadge source={fieldSources.supplierName} />
            </label>
            <div className="flex gap-1.5">
              <select
                value={supplierId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSupplierId(id);
                  const s = suppliers.find((x) => x.id === id);
                  if (s) {
                    setSupplierName(s.name);
                    if (s.nif) setSupplierNif(s.nif);
                    if (s.paymentTerms) setPaymentTerms(s.paymentTerms);
                    markFieldSource('supplierName', 'manual');
                  }
                }}
                className="w-40 px-2 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <input
                required
                value={supplierName}
                onChange={(e) => {
                  setSupplierName(e.target.value);
                  markFieldSource('supplierName', 'manual');
                }}
                placeholder="Nome / Denominação Social"
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              NIF Adquirente <SourceBadge source={fieldSources.buyerNif} />
            </label>
            <input
              value={buyerNif}
              onChange={(e) => {
                setBuyerNif(e.target.value);
                markFieldSource('buyerNif', 'manual');
              }}
              placeholder={activeCompany.taxId || 'NIF empresa'}
              className={`w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border ${
                buyerNifCheck.hasMismatch ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-zinc-200 dark:border-zinc-800'
              }`}
            />
          </div>
        </div>

        {/* Dates, PO Link, Vehicle, Work Order, Cost Center */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Emissão <SourceBadge source={fieldSources.issueDate} />
            </label>
            <input
              type="date"
              required
              value={issueDate}
              onChange={(e) => {
                setIssueDate(e.target.value);
                markFieldSource('issueDate', 'manual');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Vencimento <SourceBadge source={fieldSources.dueDate} />
            </label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                markFieldSource('dueDate', 'manual');
              }}
              className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Ordem de Compra / Receção
            </label>
            <select
              value={purchaseOrderId}
              onChange={(e) => handleSelectPurchaseOrder(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            >
              <option value="">Sem OC associada</option>
              {purchaseOrders.map((po) => (
                <option key={po.id} value={po.id}>
                  {po.orderNumber} — {po.supplierName} {po.stockUpdated || po.stockReceived ? '(Stock já recebido)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Matrícula (Principal)
            </label>
            <select
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
            >
              <option value="">Geral / Rateio</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>{v.plate} — {v.brand} {v.model}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
              Ordem Oficina / Centro Custo
            </label>
            <div className="flex gap-1">
              <select
                value={workOrderId}
                onChange={(e) => setWorkOrderId(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">OT...</option>
                {maintenances.map((m) => (
                  <option key={m.id} value={m.id}>{m.orderNumber || m.vehiclePlate}</option>
                ))}
              </select>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="w-1/2 px-2 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">CC...</option>
                {costCenters.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Stock Deduplication Banner */}
        {stockEvaluation.alreadyReceivedViaOrder && (
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <PackageCheck className="w-4 h-4 shrink-0" />
            <span>{stockEvaluation.reason}</span>
          </div>
        )}

        {/* Line Items with Classification, Received Qty, Discounts, Vehicle/Part */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
              Linhas de Produtos / Serviços e Classificação <SourceBadge source={fieldSources.items} />
            </p>
            <button
              type="button"
              onClick={() => {
                setItems((prev) => [...prev, emptyLine(defaultVat)]);
                setUseHeaderTotalsOverride(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs font-semibold hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Adicionar linha
            </button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {items.map((it, idx) => (
              <div
                key={it.id}
                className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 grid grid-cols-12 gap-2 items-end"
              >
                <div className="col-span-12 sm:col-span-3">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Descrição</label>
                  <input
                    value={it.description}
                    onChange={(e) => {
                      const val = e.target.value;
                      setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, description: val } : x)));
                      setUseHeaderTotalsOverride(false);
                    }}
                    placeholder="Ex: Pastilhas travão, óleo 5W30..."
                    className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div className="col-span-6 sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Classificação</label>
                  <select
                    value={it.lineCategory || 'direct_expense'}
                    onChange={(e) => {
                      const cat = e.target.value as PurchaseLineCategory;
                      setItems((prev) =>
                        prev.map((x, i) =>
                          i === idx ? computeLineItem({ ...x, lineCategory: cat, updateStock: cat === 'stock_part' }) : x
                        )
                      );
                    }}
                    className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  >
                    {LINE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-6 sm:col-span-2">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Peça Stock / Matrícula</label>
                  {it.lineCategory === 'stock_part' ? (
                    <select
                      value={it.partId || ''}
                      onChange={(e) => {
                        const p = stockParts.find((sp) => sp.id === e.target.value);
                        setItems((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? computeLineItem({
                                  ...x,
                                  partId: p?.id,
                                  sku: p?.sku || x.sku,
                                  description: x.description || p?.name || '',
                                  unitPrice: x.unitPrice || p?.avgUnitCost || 0,
                                })
                              : x
                          )
                        );
                      }}
                      className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="">Nova peça / SKU</option>
                      {stockParts.map((sp) => (
                        <option key={sp.id} value={sp.id}>{sp.sku} · {sp.name}</option>
                      ))}
                    </select>
                  ) : (
                    <select
                      value={it.vehicleId || ''}
                      onChange={(e) => {
                        const v = vehicles.find((vh) => vh.id === e.target.value);
                        setItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, vehicleId: v?.id, vehiclePlate: v?.plate } : x))
                        );
                      }}
                      className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="">Geral</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>{v.plate}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="col-span-3 sm:col-span-1">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Qtd</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={it.quantity}
                    onChange={(e) => {
                      const q = Number(e.target.value);
                      setItems((prev) =>
                        prev.map((x, i) => (i === idx ? computeLineItem({ ...x, quantity: q, receivedQty: q }) : x))
                      );
                      setUseHeaderTotalsOverride(false);
                    }}
                    className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div className="col-span-4 sm:col-span-1">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">Preço</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={it.unitPrice}
                    onChange={(e) => {
                      const p = Number(e.target.value);
                      setItems((prev) => prev.map((x, i) => (i === idx ? computeLineItem({ ...x, unitPrice: p }) : x)));
                      setUseHeaderTotalsOverride(false);
                    }}
                    className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[10px] text-zinc-500 mb-0.5">IVA %</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={it.vatRate}
                    onChange={(e) => {
                      const vr = Number(e.target.value);
                      setItems((prev) => prev.map((x, i) => (i === idx ? computeLineItem({ ...x, vatRate: vr }) : x)));
                      setUseHeaderTotalsOverride(false);
                    }}
                    className="w-full px-2 py-1.5 text-xs rounded bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div className="col-span-3 sm:col-span-2 flex items-center justify-between gap-1">
                  <div className="text-right flex-1">
                    <p className="text-[10px] text-zinc-500">Total</p>
                    <p className="text-xs font-bold tabular-nums">{formatCurrency(it.grossTotal, language, cur)}</p>
                  </div>
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Totals Box (supports QR totals directly OR summed lines) */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-zinc-900 text-white">
          <div>
            <p className="text-[10px] uppercase text-zinc-400">
              Base Tributável <SourceBadge source={fieldSources.subtotalNet} />
            </p>
            <input
              type="number"
              step="0.01"
              value={effectiveNet}
              onChange={(e) => {
                setUseHeaderTotalsOverride(true);
                const net = Number(e.target.value) || 0;
                setManualSubtotalNet(net);
                setManualTotalGross(Math.round((net + effectiveVat) * 100) / 100);
                markFieldSource('subtotalNet', 'manual');
              }}
              className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm font-bold tabular-nums text-white"
            />
          </div>
          <div>
            <p className="text-[10px] uppercase text-zinc-400">
              Total IVA <SourceBadge source={fieldSources.totalVat} />
            </p>
            <input
              type="number"
              step="0.01"
              value={effectiveVat}
              onChange={(e) => {
                setUseHeaderTotalsOverride(true);
                const vat = Number(e.target.value) || 0;
                setManualTotalVat(vat);
                setManualTotalGross(Math.round((effectiveNet + vat) * 100) / 100);
                markFieldSource('totalVat', 'manual');
              }}
              className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm font-bold tabular-nums text-white"
            />
          </div>
          <div>
            <p className="text-[10px] uppercase text-[#C6A15B]">
              Total com IVA <SourceBadge source={fieldSources.totalGross} />
            </p>
            <input
              type="number"
              step="0.01"
              value={effectiveGross}
              onChange={(e) => {
                setUseHeaderTotalsOverride(true);
                setManualTotalGross(Number(e.target.value) || 0);
                markFieldSource('totalGross', 'manual');
              }}
              className="mt-1 w-full bg-zinc-800 border border-[#C6A15B]/60 rounded px-2 py-1 text-sm font-bold tabular-nums text-[#C6A15B]"
            />
          </div>
          <div>
            <p className="text-[10px] uppercase text-zinc-400">Destino Contabilístico / DRE</p>
            <select
              value={inferredAccountingDest}
              onChange={(e) => setAccountingDestination(e.target.value as PurchaseAccountingDestination)}
              className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-xs text-white"
            >
              <option value="operating_expense">Despesa Operacional (DRE)</option>
              <option value="stock_inventory">Entrada em Stock (Inventário)</option>
              <option value="fleet_asset">Ativo Fixo Frota (Imobilizado)</option>
            </select>
          </div>
        </div>

        {/* Multi-Vehicle Distribution (Rateio) + PRIO/GALP/Via Verde Consolidation */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Rateio */}
          <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#C6A15B]" />
                Rateio por Várias Viaturas / Centros de Custo
              </p>
              <button
                type="button"
                onClick={() =>
                  setCostAllocations((prev) => [
                    ...prev,
                    {
                      id: `alloc_${Date.now()}_${prev.length}`,
                      amount: Math.max(0, Math.round((effectiveGross - prev.reduce((s, a) => s + a.amount, 0)) * 100) / 100),
                    },
                  ])
                }
                className="text-[11px] font-semibold text-[#C6A15B] hover:underline cursor-pointer"
              >
                + Adicionar matrícula
              </button>
            </div>
            {costAllocations.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Opcional: distribua o valor total desta fatura por múltiplas matrículas. A soma é validada automaticamente.
              </p>
            ) : (
              <div className="space-y-1.5">
                {costAllocations.map((al, idx) => (
                  <div key={al.id} className="flex items-center gap-1.5">
                    <select
                      value={al.vehicleId || ''}
                      onChange={(e) => {
                        const v = vehicles.find((vh) => vh.id === e.target.value);
                        setCostAllocations((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, vehicleId: v?.id, vehiclePlate: v?.plate } : x))
                        );
                      }}
                      className="flex-1 px-2 py-1 text-xs rounded bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                    >
                      <option value="">Matrícula...</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>{v.plate}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={al.amount}
                      onChange={(e) => {
                        const amt = Number(e.target.value) || 0;
                        setCostAllocations((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, amount: amt } : x))
                        );
                      }}
                      className="w-24 px-2 py-1 text-xs text-right tabular-nums rounded bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                    />
                    <button
                      type="button"
                      onClick={() => setCostAllocations((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <p className={`text-[11px] font-semibold ${distributionCheck.valid ? 'text-emerald-600' : 'text-red-600'}`}>
                  Soma distribuída: {formatCurrency(distributionCheck.distributedTotal, language, cur)} / {formatCurrency(effectiveGross, language, cur)}
                  {!distributionCheck.valid && ` (${distributionCheck.difference > 0 ? '+' : ''}${distributionCheck.difference.toFixed(2)} €)`}
                </p>
              </div>
            )}
          </div>

          {/* PRIO / GALP / Via Verde Integration Consolidation */}
          <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold flex items-center gap-1.5">
                <Fuel className="w-3.5 h-3.5 text-[#C6A15B]" />
                Associar Movimentos PRIO / GALP / Via Verde
              </p>
              {selectedIntegrationIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleConsolidateFuelTolls}
                  className="text-[11px] font-semibold text-emerald-600 hover:underline cursor-pointer"
                >
                  Consolidar {selectedIntegrationIds.length} em rateio
                </button>
              )}
            </div>
            {availableFuelTollRecords.length === 0 ? (
              <p className="text-[11px] text-zinc-500">
                Sem movimentos importados pendentes de PRIO, GALP ou Via Verde. Quando disponíveis, gera uma única Conta a Pagar com detalhe por matrícula.
              </p>
            ) : (
              <div className="max-h-28 overflow-y-auto space-y-1">
                {availableFuelTollRecords.slice(0, 20).map((rec) => {
                  const checked = selectedIntegrationIds.includes(rec.id);
                  return (
                    <label
                      key={rec.id}
                      className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedIntegrationIds((prev) =>
                              e.target.checked ? [...prev, rec.id] : prev.filter((x) => x !== rec.id)
                            )
                          }
                        />
                        <span className="font-semibold uppercase">{rec.platform}</span>
                        <span>{rec.vehiclePlate || '—'}</span>
                        <span className="text-zinc-500">{rec.recordDate}</span>
                      </span>
                      <span className="font-mono font-semibold">{formatCurrency(Math.abs(rec.grossAmount || rec.netAmount || 0), language, cur)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Financial & Payment Controls */}
        <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={createPayable} onChange={(e) => setCreatePayable(e.target.checked)} />
              Integrar com Contas a Pagar
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={updateStock}
                disabled={stockEvaluation.alreadyReceivedViaOrder}
                onChange={(e) => setUpdateStock(e.target.checked)}
              />
              Dar entrada no Stock (peças recebidas)
            </label>
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input type="checkbox" checked={alreadyPaid} onChange={(e) => setAlreadyPaid(e.target.checked)} />
              Compra já paga
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {!alreadyPaid && (
              <>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Parcelas / Prestações</label>
                  <select
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value={1}>1x (Conta a pagar única)</option>
                    <option value={2}>2x prestações mensais</option>
                    <option value={3}>3x prestações mensais</option>
                    <option value={4}>4x prestações mensais</option>
                    <option value={6}>6x prestações mensais</option>
                    <option value={12}>12x prestações mensais</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-zinc-500 mb-1">
                    Ou associar a movimento/conta a pagar já existente (evita duplicação)
                  </label>
                  <select
                    value={linkExistingTransactionId}
                    onChange={(e) => setLinkExistingTransactionId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Criar nova Conta a Pagar automaticamente</option>
                    {unlinkedPayables.slice(0, 40).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.reference} · {t.supplierName || t.description.slice(0, 40)} · {formatCurrency(t.amount, language, cur)} ({t.status})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {alreadyPaid && (
              <>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Data Efetiva do Pagamento</label>
                  <input
                    type="date"
                    value={paidDate}
                    onChange={(e) => setPaidDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Conta Bancária / Caixa</label>
                  <select
                    value={paidBankAccountId}
                    onChange={(e) => setPaidBankAccountId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
                  >
                    <option value="">Selecionar conta...</option>
                    {bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>{acc.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Comprovativo Pagamento</label>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        setPaidProofUrl(String(reader.result || ''));
                        setPaidProofName(f.name);
                      };
                      reader.readAsDataURL(f);
                    }}
                    className="w-full text-[11px]"
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
            Observações / Condições de Pagamento
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notas internas, garantia de peças, referência de entrega..."
            className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-[#0A0A0B] border border-zinc-200 dark:border-zinc-800"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || duplicateCheck.isDuplicate}
            onClick={(e) => handleSubmit(e, 'draft')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111114] text-xs font-semibold hover:border-[#C6A15B] disabled:opacity-40 cursor-pointer"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            Guardar Rascunho
          </button>
          <button
            type="submit"
            disabled={saving || duplicateCheck.isDuplicate}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#C6A15B] hover:bg-[#B48E46] text-black text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'A gravar...'
              : status === 'draft'
                ? 'Confirmar e Gravar'
                : 'Confirmar Compra e Integrar'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
