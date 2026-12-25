import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  CloudUpload,
  CreditCard,
  Download,
  Eye,
  FileCode2,
  Mail,
  Plus,
  ReceiptText,
  Settings2,
  Trash2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { exportInvoicePDF, exportToCSV } from '../lib/exportUtils';
import {
  INVOICE_DOC_META,
  buildDemoAtcud,
  buildPortugueseQrPayload,
  generateSaftPtXml,
} from '../lib/saftPt';
import {
  InvoiceDocType,
  InvoiceDocument,
  InvoiceLineItem,
  InvoicingProviderId,
  OperationType,
  PaymentMethod,
} from '../types/erp';
import { Modal } from '../components/Modal';

type InvoicingTab = 'documents' | 'series' | 'saft';

interface ProviderStatusInfo {
  id: InvoicingProviderId;
  name: string;
  configured: boolean;
  certifiedProductionReady: boolean;
  requiredEnvVars: string[];
}

interface Props {
  highlightId?: string;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const DOC_TYPES: InvoiceDocType[] = [
  'invoice',
  'invoice_receipt',
  'receipt',
  'credit_note',
  'debit_note',
  'quote',
  'proforma',
  'delivery_guide',
  'transport_guide',
];

const PAYMENT_METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: 'bank_transfer', label: 'Transferência Bancária' },
  { id: 'mbway', label: 'MB WAY' },
  { id: 'multibanco', label: 'Referência Multibanco' },
  { id: 'card', label: 'Cartão Débito/Crédito' },
  { id: 'cash', label: 'Numerário' },
  { id: 'pix', label: 'PIX' },
  { id: 'boleto', label: 'Boleto' },
  { id: 'direct_debit', label: 'Débito Direto' },
];

export const InvoicingModule: React.FC<Props> = ({ highlightId }) => {
  const {
    activeCompany,
    userProfile,
    language,
    hasPermission,
    getIdToken,
    invoices,
    clients,
    vehicles,
    contracts,
    costCenters,
    bankAccounts,
    saveInvoice,
    recordInvoicePayment,
    deleteInvoice,
    saveCompany,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const fmt = (v: number) => formatCurrency(v, language, cur);
  const canCreate = hasPermission('invoicing', 'create');
  const canEdit = hasPermission('invoicing', 'edit');
  const canDelete = hasPermission('invoicing', 'delete');
  const canExport = hasPermission('invoicing', 'export');

  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);

  const [tab, setTab] = useState<InvoicingTab>('documents');
  const [docTypeFilter, setDocTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Certified Provider Status from Server
  const [providers, setProviders] = useState<ProviderStatusInfo[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<InvoicingProviderId>('none');
  const [emailConfigured, setEmailConfigured] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const resp = await fetch('/api/invoicing/providers/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) return;
        const json = await resp.json();
        if (!active) return;
        const mapped: ProviderStatusInfo[] = (json.providers || []).map(
          (p: { id: InvoicingProviderId; name: string; configured: boolean; requiredEnv?: string[] }) => ({
            id: p.id,
            name: p.name,
            configured: Boolean(p.configured),
            certifiedProductionReady: Boolean(p.configured),
            requiredEnvVars: p.requiredEnv || [],
          })
        );
        setProviders(mapped);
        setEmailConfigured(Boolean(json.emailConfigured));
        const ready = mapped.find((p) => p.certifiedProductionReady);
        if (ready) setSelectedProvider(ready.id);
      } catch {
        // Fallback stays in demo_test mode
      }
    })();
    return () => {
      active = false;
    };
  }, [getIdToken]);

  const hasCertifiedProvider = useMemo(
    () => providers.some((p) => p.certifiedProductionReady),
    [providers]
  );

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingInv, setEditingInv] = useState<InvoiceDocument | null>(null);
  const [syncToFinance, setSyncToFinance] = useState(true);
  const [form, setForm] = useState({
    docType: 'invoice' as InvoiceDocType,
    series: `FT ${year}`,
    issueDate: today,
    competenceDate: today,
    dueDate: today,
    clientId: '',
    clientName: '',
    clientTaxId: '',
    clientAddress: '',
    clientEmail: '',
    vehicleId: '',
    contractId: '',
    costCenterId: '',
    operationType: 'rental' as OperationType,
    paymentMethod: 'bank_transfer' as PaymentMethod,
    bankAccountId: '',
    status: 'issued' as InvoiceDocument['status'],
    notes: '',
    loadingAddress: '',
    unloadingAddress: '',
    transportPlate: '',
    lines: [
      {
        id: 'line_1',
        description: 'Aluguer de viatura',
        quantity: 1,
        unitPrice: 0,
        discountPct: 0,
        vatRate: activeCompany.taxRate ?? 23,
        vatExemptionReason: '',
      },
    ],
  });

  // Payment Modal
  const [payInv, setPayInv] = useState<InvoiceDocument | null>(null);
  const [payForm, setPayForm] = useState({
    date: today,
    amount: '',
    method: 'bank_transfer' as PaymentMethod,
    bankAccountId: '',
    reference: '',
    issueReceiptDoc: true,
  });

  // Preview Modal (QR Code + Demo Watermark)
  const [previewInv, setPreviewInv] = useState<InvoiceDocument | null>(null);
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');

  // Email Modal
  const [emailInv, setEmailInv] = useState<InvoiceDocument | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [emailMsg, setEmailMsg] = useState('');

  // SAF-T PT Export Range
  const [saftStart, setSaftStart] = useState(`${year}-${today.slice(5, 7)}-01`);
  const [saftEnd, setSaftEnd] = useState(today);

  useEffect(() => {
    if (!previewInv?.qrPayload) {
      setPreviewQrUrl('');
      return;
    }
    QRCode.toDataURL(previewInv.qrPayload, { width: 180, margin: 1 })
      .then(setPreviewQrUrl)
      .catch(() => setPreviewQrUrl(''));
  }, [previewInv]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback((curMsg) => (curMsg?.text === text ? null : curMsg)), 6000);
  };

  const getNextSequenceFor = (docType: InvoiceDocType) => {
    const code = INVOICE_DOC_META[docType].code;
    const same = invoices.filter((i) => i.docType === docType);
    const maxSeq = same.reduce((m, i) => {
      const part = Number(i.documentNumber.split('/').pop() || '0');
      return Math.max(m, Number.isFinite(part) ? part : 0);
    }, same.length);
    return {
      series: `${code} ${year}`,
      nextSeq: maxSeq + 1,
    };
  };

  const computedLines = useMemo<InvoiceLineItem[]>(() => {
    return form.lines.map((l) => {
      const qty = Number(l.quantity) || 0;
      const unit = Number(l.unitPrice) || 0;
      const discPct = Math.min(100, Math.max(0, Number(l.discountPct) || 0));
      const vatRate = Math.max(0, Number(l.vatRate) || 0);
      const raw = qty * unit;
      const net = r2(raw * (1 - discPct / 100));
      const vat = r2(net * (vatRate / 100));
      const gross = r2(net + vat);
      return {
        id: l.id,
        description: l.description,
        quantity: qty,
        unitPrice: unit,
        discountPct: discPct,
        vatRate,
        vatExemptionReason: vatRate === 0 ? l.vatExemptionReason || 'M07 - Isento art. 9º CIVA' : undefined,
        netTotal: net,
        vatAmount: vat,
        grossTotal: gross,
      };
    });
  }, [form.lines]);

  const formTotals = useMemo(() => {
    const rawGrossBeforeDisc = r2(
      form.lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0)
    );
    const netTotal = r2(computedLines.reduce((s, l) => s + l.netTotal, 0));
    const vatTotal = r2(computedLines.reduce((s, l) => s + l.vatAmount, 0));
    const grossTotal = r2(computedLines.reduce((s, l) => s + l.grossTotal, 0));
    const discountTotal = Math.max(0, r2(rawGrossBeforeDisc - netTotal));
    return { netTotal, vatTotal, grossTotal, discountTotal };
  }, [form.lines, computedLines]);

  const openNewDocument = (docType: InvoiceDocType = 'invoice') => {
    const { series } = getNextSequenceFor(docType);
    setEditingInv(null);
    setSyncToFinance(true);
    setForm({
      docType,
      series,
      issueDate: today,
      competenceDate: today,
      dueDate: today,
      clientId: '',
      clientName: '',
      clientTaxId: '',
      clientAddress: '',
      clientEmail: '',
      vehicleId: '',
      contractId: '',
      costCenterId: '',
      operationType: 'rental',
      paymentMethod: 'bank_transfer',
      bankAccountId: bankAccounts[0]?.id || '',
      status: docType === 'invoice_receipt' ? 'paid' : 'issued',
      notes: '',
      loadingAddress: activeCompany.address || 'Braga, Portugal',
      unloadingAddress: '',
      transportPlate: '',
      lines: [
        {
          id: `line_${Date.now()}`,
          description: 'Aluguer de viatura',
          quantity: 1,
          unitPrice: 0,
          discountPct: 0,
          vatRate: activeCompany.taxRate ?? 23,
          vatExemptionReason: '',
        },
      ],
    });
    setEditorOpen(true);
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.clientName.trim()) {
      showNotice('err', 'Indique o nome do cliente.');
      return;
    }
    if (computedLines.length === 0 || formTotals.grossTotal <= 0) {
      showNotice('err', 'Adicione pelo menos uma linha com valor superior a zero.');
      return;
    }

    const seqInfo = editingInv
      ? {
          series: editingInv.seriesCode,
          nextSeq: Number(editingInv.documentNumber.split('/').pop() || '1') || 1,
        }
      : getNextSequenceFor(form.docType);
    const seriesToUse = form.series.trim() || seqInfo.series;
    const documentNumber = editingInv
      ? editingInv.documentNumber
      : `${seriesToUse}/${seqInfo.nextSeq}`;

    const veh = vehicles.find((v) => v.id === form.vehicleId);
    const ctr = contracts.find((c) => c.id === form.contractId);
    const cc = costCenters.find((c) => c.id === form.costCenterId);

    const isPaidImmediately = form.docType === 'invoice_receipt' || form.docType === 'receipt';
    const paidAmount = editingInv
      ? editingInv.paidAmount
      : isPaidImmediately
        ? formTotals.grossTotal
        : 0;
    const pendingAmount = Math.max(0, r2(formTotals.grossTotal - paidAmount));
    const status: InvoiceDocument['status'] =
      form.status === 'draft'
        ? 'draft'
        : isPaidImmediately || pendingAmount <= 0.01
          ? 'paid'
          : paidAmount > 0
            ? 'partial'
            : 'issued';

    const fiscalMode: InvoiceDocument['fiscalMode'] =
      hasCertifiedProvider && selectedProvider !== 'none' ? 'certified_api' : 'demo_test';
    const atcud = buildDemoAtcud(seqInfo.nextSeq);
    const qrPayload = buildPortugueseQrPayload({
      companyTaxId: activeCompany.taxId || '999999990',
      clientTaxId: form.clientTaxId.trim() || undefined,
      docType: form.docType,
      status: 'N',
      issueDate: form.issueDate,
      documentNumber,
      atcud,
      subtotalNet: formTotals.netTotal,
      totalVat: formTotals.vatTotal,
      totalGross: formTotals.grossTotal,
      fiscalMode,
    });

    const draftPayload: Omit<InvoiceDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
      docType: form.docType,
      seriesCode: seriesToUse,
      documentNumber,
      issueDate: form.issueDate,
      competenceDate: form.competenceDate || form.issueDate,
      dueDate: form.dueDate || form.issueDate,
      clientId: form.clientId || undefined,
      clientName: form.clientName.trim(),
      clientTaxId: form.clientTaxId.trim() || undefined,
      clientAddress: form.clientAddress.trim() || undefined,
      clientEmail: form.clientEmail.trim() || undefined,
      vehicleId: veh?.id,
      vehiclePlate: veh?.plate,
      contractId: ctr?.id,
      contractNumber: ctr?.contractNumber,
      costCenterId: cc?.id,
      costCenterName: cc?.name,
      operationType: form.operationType,
      items: computedLines,
      subtotalNet: formTotals.netTotal,
      totalDiscount: formTotals.discountTotal,
      totalVat: formTotals.vatTotal,
      totalGross: formTotals.grossTotal,
      paidAmount,
      pendingAmount,
      status,
      paymentMethod: form.paymentMethod,
      bankAccountId: form.bankAccountId || undefined,
      fiscalMode,
      provider: fiscalMode === 'certified_api' ? selectedProvider : 'none',
      atcud,
      qrPayload,
      atCommunicationStatus: fiscalMode === 'certified_api' ? 'pending' : 'demo_not_sent',
      transportDetails:
        form.docType === 'delivery_guide' || form.docType === 'transport_guide'
          ? {
              loadingAddress: form.loadingAddress.trim() || activeCompany.address || 'Braga',
              unloadingAddress: form.unloadingAddress.trim() || form.clientAddress || 'Destino',
              vehiclePlate: form.transportPlate.trim() || veh?.plate,
              loadingDateTime: `${form.issueDate}T09:00`,
            }
          : undefined,
      notes: form.notes.trim() || undefined,
    };

    setBusy(true);
    try {
      await saveInvoice(draftPayload, editingInv?.id, { syncToFinance });
      setEditorOpen(false);
      setEditingInv(null);
      showNotice(
        'ok',
        `${INVOICE_DOC_META[form.docType].label} ${documentNumber} guardado em ${
          fiscalMode === 'demo_test' ? 'MODO DE TESTES (sem validade fiscal)' : selectedProvider
        }.`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao guardar documento.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertToInvoice = async (source: InvoiceDocument) => {
    setBusy(true);
    try {
      const { series, nextSeq } = getNextSequenceFor('invoice');
      const documentNumber = `${series}/${nextSeq}`;
      const fiscalMode: InvoiceDocument['fiscalMode'] =
        hasCertifiedProvider && selectedProvider !== 'none' ? 'certified_api' : 'demo_test';
      const atcud = buildDemoAtcud(nextSeq);
      const qrPayload = buildPortugueseQrPayload({
        companyTaxId: activeCompany.taxId || '999999990',
        clientTaxId: source.clientTaxId,
        docType: 'invoice',
        status: 'N',
        issueDate: today,
        documentNumber,
        atcud,
        subtotalNet: source.subtotalNet,
        totalVat: source.totalVat,
        totalGross: source.totalGross,
        fiscalMode,
      });
      const nextPayload: Omit<InvoiceDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        docType: 'invoice',
        seriesCode: series,
        documentNumber,
        issueDate: today,
        competenceDate: today,
        dueDate: today,
        clientId: source.clientId,
        clientName: source.clientName,
        clientTaxId: source.clientTaxId,
        clientAddress: source.clientAddress,
        clientEmail: source.clientEmail,
        contractId: source.contractId,
        contractNumber: source.contractNumber,
        vehicleId: source.vehicleId,
        vehiclePlate: source.vehiclePlate,
        costCenterId: source.costCenterId,
        costCenterName: source.costCenterName,
        operationType: source.operationType,
        relatedInvoiceId: source.id,
        relatedInvoiceNumber: source.documentNumber,
        items: source.items,
        subtotalNet: source.subtotalNet,
        totalDiscount: source.totalDiscount,
        totalVat: source.totalVat,
        totalGross: source.totalGross,
        paidAmount: 0,
        pendingAmount: source.totalGross,
        paymentMethod: source.paymentMethod,
        bankAccountId: source.bankAccountId,
        status: 'issued',
        fiscalMode,
        provider: fiscalMode === 'certified_api' ? selectedProvider : 'none',
        atcud,
        qrPayload,
        atCommunicationStatus: fiscalMode === 'certified_api' ? 'pending' : 'demo_not_sent',
        partialPayments: [],
        emailHistory: [],
        notes: source.notes,
      };
      await saveInvoice(nextPayload, undefined, { syncToFinance: true });
      showNotice('ok', `Convertido para Fatura ${documentNumber} e sincronizado com o Financeiro.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao converter documento.');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchProvider = async (inv: InvoiceDocument) => {
    setBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão inválida.');
      const resp = await fetch('/api/invoicing/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider: selectedProvider === 'none' ? 'moloni' : selectedProvider,
          document: { ...inv, saftType: INVOICE_DOC_META[inv.docType].saftType },
        }),
      });
      const data = await resp.json();
      if (data.fiscalMode === 'certified_api' && data.atcud) {
        await saveInvoice(
          {
            ...inv,
            fiscalMode: 'certified_api',
            provider: data.provider || selectedProvider,
            atcud: data.atcud,
            atCommunicationStatus: 'communicated',
            atCommunicationDate: new Date().toISOString().slice(0, 10),
            externalDocId: data.externalDocId || data.externalDocumentId,
            hashControl: data.hashControl,
          },
          inv.id
        );
        showNotice('ok', `Comunicado com sucesso via ${data.provider || selectedProvider} (ATCUD: ${data.atcud}).`);
      } else {
        showNotice('err', data.message || 'Fornecedor em modo de testes (sem credenciais certificadas no servidor).');
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro na comunicação com fornecedor.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInv || !emailTo.trim()) return;
    setBusy(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão inválida.');
      const subject = `${INVOICE_DOC_META[emailInv.docType].label} ${emailInv.documentNumber} — ${activeCompany.tradeName}`;
      const resp = await fetch('/api/invoicing/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          to: emailTo.trim(),
          subject,
          message: emailMsg.trim(),
          documentNumber: emailInv.documentNumber,
          fiscalMode: emailInv.fiscalMode,
        }),
      });
      const data = await resp.json();
      const newLog = {
        sentAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
        to: emailTo.trim(),
        subject,
        status: data.sent ? ('sent' as const) : ('demo_prepared' as const),
        provider: data.provider || 'smtp_demo',
      };
      await saveInvoice(
        { ...emailInv, emailHistory: [...(emailInv.emailHistory || []), newLog] },
        emailInv.id
      );
      setEmailInv(null);
      showNotice('ok', data.message || 'Envio de e-mail registado.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao enviar e-mail.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSaftXml = () => {
    const xml = generateSaftPtXml({
      company: activeCompany,
      fiscalYear: Number(saftStart.slice(0, 4)) || Number(year),
      startDate: saftStart,
      endDate: saftEnd,
      clients,
      invoices,
    });
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SAFT_PT_1.04_01_${activeCompany.taxId || 'DEMO'}_${saftStart}_${saftEnd}.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice('ok', 'Ficheiro SAF-T PT (1.04_01) exportado com sucesso.');
  };

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((i) => {
      if (docTypeFilter !== 'all' && i.docType !== docTypeFilter) return false;
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!q) return true;
      return `${i.documentNumber} ${i.clientName} ${i.clientTaxId || ''} ${i.vehiclePlate || ''} ${i.atcud || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [invoices, docTypeFilter, statusFilter, search]);

  // Totals KPIs (only fiscal invoices FT/FR/ND minus NC)
  const kpis = useMemo(() => {
    let billedNet = 0;
    let vatTotal = 0;
    let totalReceived = 0;
    let totalPending = 0;
    for (const inv of invoices) {
      if (inv.status === 'draft' || inv.status === 'cancelled') continue;
      if (['invoice', 'invoice_receipt', 'debit_note'].includes(inv.docType)) {
        billedNet = r2(billedNet + inv.subtotalNet);
        vatTotal = r2(vatTotal + inv.totalVat);
        totalReceived = r2(totalReceived + (inv.paidAmount || 0));
        totalPending = r2(totalPending + (inv.pendingAmount || 0));
      } else if (inv.docType === 'credit_note') {
        billedNet = r2(billedNet - inv.subtotalNet);
        vatTotal = r2(vatTotal - inv.totalVat);
      }
    }
    return { billedNet, vatTotal, totalReceived, totalPending };
  }, [invoices]);

  return (
    <div className="space-y-6">
      {/* Mandatory Fiscal Mode Banner */}
      <div
        className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          hasCertifiedProvider
            ? 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
            : 'border-red-500/40 bg-red-50/80 dark:bg-red-950/25 text-red-900 dark:text-red-200'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {hasCertifiedProvider ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          )}
          <div className="text-xs">
            {hasCertifiedProvider ? (
              <p>
                <strong>Ligação Certificada AT Ativa ({selectedProvider.toUpperCase()}):</strong> Documentos prontos para emissão certificada com ATCUD e QR Code AT.
              </p>
            ) : (
              <p>
                <strong>MODO DE TESTES ATIVO — DOCUMENTO DE DEMONSTRAÇÃO SEM VALIDADE FISCAL:</strong> Nenhum fornecedor de faturação certificado AT (Moloni, InvoiceXpress, Vendus ou Jasmin) está ligado com credenciais de produção no servidor. Todos os documentos e PDFs são marcados como <em>Demonstração sem validade fiscal</em>.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTab('saft')}
          className="shrink-0 px-3 py-1.5 rounded-lg border border-current text-xs font-semibold cursor-pointer"
        >
          Configurar API / SAF-T PT
        </button>
      </div>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white tracking-tight">
            Faturação & Comunicação Fiscal (PT)
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Orçamentos, Proformas, Faturas, Faturas-Recibo, Recibos, Notas de Crédito/Débito, Guias, ATCUD, QR Code AT e SAF-T PT 1.04_01.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                exportToCSV('faturacao_documentos', filteredInvoices, [
                  { key: 'doc', label: 'Documento', getValue: (r) => r.documentNumber },
                  { key: 'type', label: 'Tipo', getValue: (r) => INVOICE_DOC_META[r.docType].label },
                  { key: 'date', label: 'Emissão', getValue: (r) => r.issueDate },
                  { key: 'cli', label: 'Cliente', getValue: (r) => r.clientName },
                  { key: 'nif', label: 'NIF', getValue: (r) => r.clientTaxId || '' },
                  { key: 'net', label: 'Base Líquida', getValue: (r) => r.subtotalNet },
                  { key: 'vat', label: 'IVA', getValue: (r) => r.totalVat },
                  { key: 'tot', label: 'Total', getValue: (r) => r.totalGross },
                  { key: 'paid', label: 'Pago', getValue: (r) => r.paidAmount },
                  { key: 'mode', label: 'Modo Fiscal', getValue: (r) => r.fiscalMode },
                ])
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => openNewDocument('invoice')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] text-xs font-semibold hover:bg-[#D4AF37] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Emitir Documento
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Faturação Líquida (s/ IVA)</p>
          <p className="text-xl font-mono font-bold tabular-nums text-zinc-950 dark:text-white mt-1">
            {fmt(kpis.billedNet)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">{invoices.length} documento(s) emitidos</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">IVA Liquidado</p>
          <p className="text-xl font-mono font-bold tabular-nums text-[#9A7732] dark:text-[#D4AF37] mt-1">
            {fmt(kpis.vatTotal)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Taxa padrão {activeCompany.taxRate ?? 23}%</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Total Recebido</p>
          <p className="text-xl font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
            {fmt(kpis.totalReceived)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Sincronizado com Financeiro</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Por Receber (Em Aberto)</p>
          <p className="text-xl font-mono font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {fmt(kpis.totalPending)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">Pagamentos parciais suportados</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-200 dark:border-zinc-800 pb-px">
        {[
          { id: 'documents', label: 'Documentos Fiscais & Comerciais', icon: ReceiptText },
          { id: 'series', label: 'Séries & IVA', icon: Settings2 },
          { id: 'saft', label: 'SAF-T PT, APIs Certificadas & AT', icon: FileCode2 },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as InvoicingTab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#C6A15B] text-zinc-950 dark:text-[#D4AF37]'
                  : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DOCUMENTS */}
      {tab === 'documents' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar nº documento, cliente, NIF, ATCUD ou matrícula..."
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 w-72"
              />
              <select
                value={docTypeFilter}
                onChange={(e) => setDocTypeFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="all">Todos os Tipos</option>
                {DOC_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {INVOICE_DOC_META[dt].code} — {INVOICE_DOC_META[dt].label}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              >
                <option value="all">Todos os Estados</option>
                <option value="issued">Emitida</option>
                <option value="partial">Pagamento Parcial</option>
                <option value="paid">Paga</option>
                <option value="draft">Rascunho</option>
                <option value="cancelled">Anulada</option>
              </select>
            </div>

            {canCreate && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {(['invoice', 'invoice_receipt', 'quote', 'credit_note', 'transport_guide'] as InvoiceDocType[]).map(
                  (dt) => (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => openNewDocument(dt)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B] text-zinc-700 dark:text-zinc-300 cursor-pointer"
                    >
                      + {INVOICE_DOC_META[dt].code}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                <tr>
                  <th className="text-left px-4 py-3 font-medium">Documento / ATCUD</th>
                  <th className="text-left px-4 py-3 font-medium">Cliente / NIF</th>
                  <th className="text-left px-4 py-3 font-medium">Emissão / Venc.</th>
                  <th className="text-right px-4 py-3 font-medium">Líquido + IVA</th>
                  <th className="text-right px-4 py-3 font-medium">Total / Dívida</th>
                  <th className="text-left px-4 py-3 font-medium">Estado / Fiscal</th>
                  <th className="text-right px-4 py-3 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-zinc-500">
                      Nenhum documento emitido. Clique em <strong>Emitir Documento</strong> para criar faturas, orçamentos, recibos ou guias.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className={`hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 ${
                        highlightId === inv.id ? 'bg-[#C6A15B]/10' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-zinc-950 dark:text-white">
                          {inv.documentNumber}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {INVOICE_DOC_META[inv.docType].label} · {inv.atcud || 'DEMO'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100">{inv.clientName}</p>
                        <p className="text-[11px] text-zinc-500">
                          {inv.clientTaxId || 'Consumidor Final'}
                          {inv.vehiclePlate ? ` · ${inv.vehiclePlate}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-zinc-600 dark:text-zinc-400">
                        <div>{inv.issueDate}</div>
                        <div className="text-[10px]">Venc: {inv.dueDate || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                        <div>{fmt(inv.subtotalNet)}</div>
                        <div className="text-[10px]">IVA: {fmt(inv.totalVat)}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-bold text-zinc-950 dark:text-white">{fmt(inv.totalGross)}</div>
                        {inv.pendingAmount > 0.01 && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400">
                            Dívida: {fmt(inv.pendingAmount)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div
                          className={`text-[11px] font-semibold ${
                            inv.status === 'paid'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : inv.status === 'partial'
                                ? 'text-amber-600 dark:text-amber-400'
                                : inv.status === 'cancelled'
                                  ? 'text-red-600'
                                  : 'text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          {inv.status.toUpperCase()}
                        </div>
                        <div
                          className={`text-[10px] ${
                            inv.fiscalMode === 'certified_api'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400 font-medium'
                          }`}
                        >
                          {inv.fiscalMode === 'certified_api'
                            ? `AT: ${inv.provider}`
                            : 'MODO TESTES (Sem validade fiscal)'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewInv(inv)}
                          className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                          title="Pré-visualizar + QR Code AT"
                        >
                          <Eye className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={() => exportInvoicePDF(inv, activeCompany, cur)}
                          className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-[#C6A15B] cursor-pointer"
                          title="Descarregar PDF"
                        >
                          <Download className="w-3.5 h-3.5 inline" />
                        </button>
                        {canEdit &&
                          inv.pendingAmount > 0.01 &&
                          ['invoice', 'debit_note'].includes(inv.docType) && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayInv(inv);
                                setPayForm({
                                  date: today,
                                  amount: String(inv.pendingAmount),
                                  method: inv.paymentMethod || 'bank_transfer',
                                  bankAccountId: inv.bankAccountId || bankAccounts[0]?.id || '',
                                  reference: '',
                                  issueReceiptDoc: true,
                                });
                              }}
                              className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-emerald-600 cursor-pointer"
                              title="Registar Pagamento Parcial / Total"
                            >
                              <CreditCard className="w-3.5 h-3.5 inline" />
                            </button>
                          )}
                        {canCreate && ['quote', 'proforma'].includes(inv.docType) && (
                          <button
                            type="button"
                            onClick={() => handleConvertToInvoice(inv)}
                            className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[#9A7732] dark:text-[#D4AF37] cursor-pointer"
                            title="Converter em Fatura"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEmailInv(inv);
                            setEmailTo(inv.clientEmail || '');
                            setEmailMsg(
                              `Segue em referência o documento ${inv.documentNumber} no valor de ${fmt(inv.totalGross)}.`
                            );
                          }}
                          className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                          title="Enviar por E-mail"
                        >
                          <Mail className="w-3.5 h-3.5 inline" />
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleDispatchProvider(inv)}
                            className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-blue-500 cursor-pointer"
                            title="Comunicar a API Certificada (Moloni/InvoiceXpress/Vendus/Jasmin)"
                          >
                            <CloudUpload className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => deleteInvoice(inv.id)}
                            className="p-1.5 rounded hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-red-500 cursor-pointer"
                            title="Mover para Reciclagem"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SÉRIES & IVA */}
      {tab === 'series' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Séries Documentais Ativas ({year})
            </h2>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
              {DOC_TYPES.map((dt) => {
                const info = getNextSequenceFor(dt);
                return (
                  <div key={dt} className="py-2.5 flex items-center justify-between">
                    <div>
                      <span className="font-mono font-bold text-zinc-950 dark:text-white mr-2">
                        {INVOICE_DOC_META[dt].code}
                      </span>
                      <span className="text-zinc-600 dark:text-zinc-300">
                        {INVOICE_DOC_META[dt].label}
                      </span>
                    </div>
                    <span className="font-mono text-zinc-500">
                      Próximo: <strong>{info.series}/{info.nextSeq}</strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Regime de IVA Configurável ({activeCompany.country})
            </h2>
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-1">
                <p><strong>Empresa:</strong> {activeCompany.companyName} (NIF: {activeCompany.taxId || '—'})</p>
                <p><strong>Regime IVA:</strong> {activeCompany.vatRegime}</p>
                <p><strong>Taxa Padrão Atual:</strong> {activeCompany.taxRate ?? 23}%</p>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  {[23, 13, 6, 0].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={async () => {
                        await saveCompany({ ...activeCompany, taxRate: rate }, activeCompany.id);
                        showNotice('ok', `Taxa de IVA padrão atualizada para ${rate}%.`);
                      }}
                      className={`px-3 py-2 rounded-lg border text-xs font-mono font-semibold cursor-pointer ${
                        (activeCompany.taxRate ?? 23) === rate
                          ? 'border-[#C6A15B] bg-[#C6A15B]/15 text-zinc-950 dark:text-[#D4AF37]'
                          : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      IVA {rate}% {rate === 23 ? '(Normal PT)' : rate === 13 ? '(Intermédia)' : rate === 6 ? '(Reduzida)' : '(Isento)'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SAF-T PT & CERTIFIED APIS */}
      {tab === 'saft' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* SAF-T PT Export */}
          <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
              Exportação SAF-T PT (Versão 1.04_01)
            </h2>
            <p className="text-xs text-zinc-500">
              Gera o ficheiro XML estruturado segundo a Portaria SAF-T PT com cabeçalho fiscal, tabela de clientes e faturas do período. Quando emitido em Modo de Testes, inclui a identificação explícita de demonstração sem validade fiscal.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1">Data Início</label>
                <input
                  type="date"
                  value={saftStart}
                  onChange={(e) => setSaftStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Data Fim</label>
                <input
                  type="date"
                  value={saftEnd}
                  onChange={(e) => setSaftEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleDownloadSaftXml}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#C6A15B] text-[#0A0A0B] text-xs font-semibold hover:bg-[#D4AF37] cursor-pointer"
            >
              <FileCode2 className="w-4 h-4" />
              Exportar SAF-T PT (.xml)
            </button>
          </div>

          {/* Certified PT Providers Status */}
          <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-white">
                Conectores API Certificados AT (Servidor)
              </h2>
              <span className="text-[11px] font-mono text-zinc-500">
                E-mail SMTP/API: {emailConfigured ? 'Ativo' : 'Modo Simulação'}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Para conformidade legal em Portugal, as chaves de API nunca são guardadas no navegador — configure as variáveis de ambiente (Secrets) no servidor para ativar emissão certificada com ATCUD oficial e comunicação à AT.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(providers.length > 0
                ? providers
                : ([
                    { id: 'moloni', name: 'Moloni (Certificado AT PT)', configured: false, certifiedProductionReady: false, requiredEnvVars: ['MOLONI_ACCESS_TOKEN', 'MOLONI_COMPANY_ID'] },
                    { id: 'invoicexpress', name: 'InvoiceXpress (Certificado AT PT)', configured: false, certifiedProductionReady: false, requiredEnvVars: ['INVOICEXPRESS_ACCOUNT_NAME', 'INVOICEXPRESS_API_KEY'] },
                    { id: 'vendus', name: 'Vendus (Certificado AT PT)', configured: false, certifiedProductionReady: false, requiredEnvVars: ['VENDUS_API_KEY'] },
                    { id: 'jasmin', name: 'Primavera Jasmin (Certificado AT PT)', configured: false, certifiedProductionReady: false, requiredEnvVars: ['JASMIN_ACCESS_TOKEN', 'JASMIN_TENANT', 'JASMIN_ORGANIZATION'] },
                  ] as ProviderStatusInfo[])
              ).map((p) => (
                <div
                  key={p.id}
                  onClick={() => setSelectedProvider(p.id)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    selectedProvider === p.id
                      ? 'border-[#C6A15B] bg-[#C6A15B]/5'
                      : 'border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-zinc-950 dark:text-white">{p.name}</p>
                    <span
                      className={`text-[10px] font-semibold ${
                        p.certifiedProductionReady
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {p.certifiedProductionReady ? 'CERTIFICADO ATIVO' : 'MODO TESTES'}
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-zinc-500 mt-1.5">
                    Secrets: {p.requiredEnvVars.join(', ')}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EMITIR / EDITAR DOCUMENTO */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingInv ? `Editar ${editingInv.documentNumber}` : 'Emitir Documento de Faturação'}
        subtitle={
          hasCertifiedProvider
            ? `Fornecedor certificado: ${selectedProvider}`
            : 'MODO DE TESTES — Documento será marcado como Demonstração sem validade fiscal.'
        }
        size="xl"
      >
        <form onSubmit={handleSaveDocument} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Tipo de Documento *</label>
              <select
                value={form.docType}
                onChange={(e) => {
                  const nextType = e.target.value as InvoiceDocType;
                  const { series } = getNextSequenceFor(nextType);
                  setForm((p) => ({ ...p, docType: nextType, series }));
                }}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                {DOC_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {INVOICE_DOC_META[dt].code} — {INVOICE_DOC_META[dt].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Série</label>
              <input
                type="text"
                value={form.series}
                onChange={(e) => setForm((p) => ({ ...p, series: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Data Emissão *</label>
              <input
                type="date"
                required
                value={form.issueDate}
                onChange={(e) =>
                  setForm((p) => ({ ...p, issueDate: e.target.value, competenceDate: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Vencimento</label>
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm((p) => ({ ...p, dueDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
          </div>

          {/* Client Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-zinc-500 mb-1">Selecionar Cliente</label>
              <select
                value={form.clientId}
                onChange={(e) => {
                  const cli = clients.find((c) => c.id === e.target.value);
                  setForm((p) => ({
                    ...p,
                    clientId: e.target.value,
                    clientName: cli?.name || p.clientName,
                    clientTaxId: cli?.nif || p.clientTaxId,
                    clientAddress: cli?.address || p.clientAddress,
                    clientEmail: cli?.email || p.clientEmail,
                  }));
                }}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="">Preencher manualmente...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.nif ? `(${c.nif})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">Nome do Cliente *</label>
              <input
                type="text"
                required
                value={form.clientName}
                onChange={(e) => setForm((p) => ({ ...p, clientName: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">NIF / Contribuinte</label>
              <input
                type="text"
                value={form.clientTaxId}
                onChange={(e) => setForm((p) => ({ ...p, clientTaxId: e.target.value }))}
                placeholder="999999990"
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
              />
            </div>
            <div>
              <label className="block text-zinc-500 mb-1">E-mail Cliente</label>
              <input
                type="email"
                value={form.clientEmail}
                onChange={(e) => setForm((p) => ({ ...p, clientEmail: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              />
            </div>
          </div>

          {/* Operational Links (Viatura, Contrato, Centro de Custo, Tipo Operação) */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={form.vehicleId}
              onChange={(e) => setForm((p) => ({ ...p, vehicleId: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="">Viatura (Opcional)</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate} — {v.brand} {v.model}
                </option>
              ))}
            </select>
            <select
              value={form.contractId}
              onChange={(e) => {
                const ctr = contracts.find((c) => c.id === e.target.value);
                setForm((p) => ({
                  ...p,
                  contractId: e.target.value,
                  vehicleId: ctr?.vehicleId || p.vehicleId,
                }));
              }}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="">Contrato (Opcional)</option>
              {contracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.contractNumber} ({c.vehiclePlate})
                </option>
              ))}
            </select>
            <select
              value={form.costCenterId}
              onChange={(e) => setForm((p) => ({ ...p, costCenterId: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="">Centro de Custo (DRE)</option>
              {costCenters.map((cc) => (
                <option key={cc.id} value={cc.id}>
                  {cc.code} — {cc.name}
                </option>
              ))}
            </select>
            <select
              value={form.operationType}
              onChange={(e) => setForm((p) => ({ ...p, operationType: e.target.value as OperationType }))}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="rental">Operação: Aluguer</option>
              <option value="tvde">Operação: TVDE</option>
              <option value="uber_eats">Operação: Uber Eats</option>
              <option value="slot">Operação: SLOT</option>
              <option value="vehicle_sale">Operação: Venda Viatura</option>
              <option value="workshop">Operação: Oficina</option>
            </select>
          </div>

          {/* Transport fields for GR/GT */}
          {(form.docType === 'delivery_guide' || form.docType === 'transport_guide') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 border border-amber-500/30">
              <input
                type="text"
                placeholder="Morada de Carga *"
                value={form.loadingAddress}
                onChange={(e) => setForm((p) => ({ ...p, loadingAddress: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Morada de Descarga *"
                value={form.unloadingAddress}
                onChange={(e) => setForm((p) => ({ ...p, unloadingAddress: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
              />
              <input
                type="text"
                placeholder="Matrícula Transporte"
                value={form.transportPlate}
                onChange={(e) => setForm((p) => ({ ...p, transportPlate: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
              />
            </div>
          )}

          {/* Lines */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">Linhas do Documento</span>
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    lines: [
                      ...p.lines,
                      {
                        id: `line_${Date.now()}`,
                        description: '',
                        quantity: 1,
                        unitPrice: 0,
                        discountPct: 0,
                        vatRate: activeCompany.taxRate ?? 23,
                        vatExemptionReason: '',
                      },
                    ],
                  }))
                }
                className="text-[#9A7732] dark:text-[#D4AF37] font-semibold cursor-pointer"
              >
                + Adicionar Linha
              </button>
            </div>
            {form.lines.map((l, idx) => (
              <div
                key={l.id}
                className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/40"
              >
                <input
                  type="text"
                  required
                  placeholder="Descrição do serviço / artigo"
                  value={l.description}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)),
                    }))
                  }
                  className="col-span-12 sm:col-span-5 px-2.5 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={l.quantity}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, quantity: parseFloat(e.target.value) || 0 } : x
                      ),
                    }))
                  }
                  placeholder="Qtd"
                  className="col-span-3 sm:col-span-1 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-right"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={l.unitPrice}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, unitPrice: parseFloat(e.target.value) || 0 } : x
                      ),
                    }))
                  }
                  placeholder="Preço s/ IVA"
                  className="col-span-4 sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-right"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  value={l.discountPct}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, discountPct: parseFloat(e.target.value) || 0 } : x
                      ),
                    }))
                  }
                  placeholder="Desc%"
                  className="col-span-2 sm:col-span-1 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono text-right"
                />
                <select
                  value={l.vatRate}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      lines: p.lines.map((x, i) =>
                        i === idx ? { ...x, vatRate: parseFloat(e.target.value) } : x
                      ),
                    }))
                  }
                  className="col-span-2 sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
                >
                  <option value={23}>IVA 23%</option>
                  <option value={13}>IVA 13%</option>
                  <option value={6}>IVA 6%</option>
                  <option value={0}>IVA 0% (Isento)</option>
                </select>
                <button
                  type="button"
                  disabled={form.lines.length <= 1}
                  onClick={() =>
                    setForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }))
                  }
                  className="col-span-1 text-zinc-400 hover:text-red-500 disabled:opacity-30 cursor-pointer flex justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Payment Method & Totals */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={form.paymentMethod}
              onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value as PaymentMethod }))}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm.id} value={pm.id}>
                  {pm.label}
                </option>
              ))}
            </select>
            <select
              value={form.bankAccountId}
              onChange={(e) => setForm((p) => ({ ...p, bankAccountId: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            >
              <option value="">Conta Bancária / Caixa...</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.bankName})
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToFinance}
                onChange={(e) => setSyncToFinance(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              Ligar ao Financeiro automaticamente
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-6 font-mono">
              <span>Líquido: <strong>{fmt(formTotals.netTotal)}</strong></span>
              <span>IVA: <strong>{fmt(formTotals.vatTotal)}</strong></span>
              <span className="text-sm text-[#9A7732] dark:text-[#D4AF37]">
                TOTAL: <strong>{fmt(formTotals.grossTotal)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
              >
                Emitir Documento
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL: PAGAMENTO PARCIAL / TOTAL */}
      <Modal
        open={Boolean(payInv)}
        onClose={() => setPayInv(null)}
        title={payInv ? `Registar Pagamento — ${payInv.documentNumber}` : 'Pagamento'}
        subtitle={
          payInv
            ? `Total: ${fmt(payInv.totalGross)} · Pago: ${fmt(payInv.paidAmount)} · Em Dívida: ${fmt(payInv.pendingAmount)}`
            : undefined
        }
        size="md"
      >
        {payInv && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await recordInvoicePayment(
                  payInv,
                  {
                    date: payForm.date,
                    amount: parseFloat(payForm.amount) || 0,
                    method: payForm.method,
                    bankAccountId: payForm.bankAccountId || undefined,
                    notes: payForm.reference.trim() || undefined,
                    recordedBy: userProfile?.displayName || 'Utilizador',
                  },
                  { issueReceiptDoc: payForm.issueReceiptDoc }
                );
                setPayInv(null);
                showNotice('ok', 'Pagamento registado e sincronizado com Financeiro/Tesouraria.');
              } catch (err) {
                showNotice('err', err instanceof Error ? err.message : 'Erro ao registar pagamento.');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-500 mb-1">Data *</label>
                <input
                  type="date"
                  required
                  value={payForm.date}
                  onChange={(e) => setPayForm((p) => ({ ...p, date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Valor a Receber *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payInv.pendingAmount}
                  required
                  value={payForm.amount}
                  onChange={(e) => setPayForm((p) => ({ ...p, amount: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={payForm.method}
                onChange={(e) => setPayForm((p) => ({ ...p, method: e.target.value as PaymentMethod }))}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.label}
                  </option>
                ))}
              </select>
              <select
                value={payForm.bankAccountId}
                onChange={(e) => setPayForm((p) => ({ ...p, bankAccountId: e.target.value }))}
                className="px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
              >
                <option value="">Conta Bancária...</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={payForm.issueReceiptDoc}
                onChange={(e) => setPayForm((p) => ({ ...p, issueReceiptDoc: e.target.checked }))}
                className="accent-[#C6A15B]"
              />
              Emitir automaticamente Recibo (RG) associado
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setPayInv(null)}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
              >
                Confirmar Recebimento
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: PREVIEW COM QR CODE AT & MARCA DE DEMONSTRAÇÃO */}
      <Modal
        open={Boolean(previewInv)}
        onClose={() => setPreviewInv(null)}
        title={previewInv ? `${INVOICE_DOC_META[previewInv.docType].label} ${previewInv.documentNumber}` : ''}
        size="lg"
      >
        {previewInv && (
          <div className="space-y-4 text-xs">
            {previewInv.fiscalMode !== 'certified_api' && (
              <div className="p-3 rounded-lg bg-red-600 text-white font-semibold text-center tracking-wide">
                MODO DE TESTES — DOCUMENTO DE DEMONSTRAÇÃO SEM VALIDADE FISCAL (AT)
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="text-[11px] uppercase text-zinc-500">Emitente</p>
                <p className="font-bold text-zinc-950 dark:text-white mt-0.5">{activeCompany.companyName}</p>
                <p className="text-zinc-500">NIF: {activeCompany.taxId || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase text-zinc-500">Cliente</p>
                <p className="font-bold text-zinc-950 dark:text-white mt-0.5">{previewInv.clientName}</p>
                <p className="text-zinc-500">NIF: {previewInv.clientTaxId || 'Consumidor Final'}</p>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-zinc-100 dark:bg-zinc-900 text-zinc-500">
                  <tr>
                    <th className="text-left px-3 py-2">Descrição</th>
                    <th className="text-right px-3 py-2">Qtd</th>
                    <th className="text-right px-3 py-2">IVA%</th>
                    <th className="text-right px-3 py-2">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {previewInv.items.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2">{l.description}</td>
                      <td className="px-3 py-2 text-right font-mono">{l.quantity}</td>
                      <td className="px-3 py-2 text-right font-mono">{l.vatRate}%</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{fmt(l.grossTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <div className="flex items-center gap-3">
                {previewQrUrl && (
                  <img
                    src={previewQrUrl}
                    alt="QR Code AT"
                    className="w-24 h-24 rounded-lg border border-zinc-200 bg-white p-1"
                  />
                )}
                <div className="space-y-1">
                  <p className="font-mono font-bold text-zinc-950 dark:text-white">
                    ATCUD: {previewInv.atcud || 'DEMO-0'}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    QR Code Portaria 195/2020 ({previewInv.fiscalMode === 'certified_api' ? 'Certificado' : 'Demonstração'})
                  </p>
                </div>
              </div>
              <div className="text-right space-y-1 font-mono">
                <p>Base: {fmt(previewInv.subtotalNet)}</p>
                <p>IVA: {fmt(previewInv.totalVat)}</p>
                <p className="text-base font-bold text-[#9A7732] dark:text-[#D4AF37]">
                  Total: {fmt(previewInv.totalGross)}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => exportInvoicePDF(previewInv, activeCompany, cur)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Descarregar PDF
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: ENVIO POR E-MAIL */}
      <Modal
        open={Boolean(emailInv)}
        onClose={() => setEmailInv(null)}
        title={emailInv ? `Enviar ${emailInv.documentNumber} por E-mail` : 'Enviar E-mail'}
        size="md"
      >
        <form onSubmit={handleSendEmail} className="space-y-4 text-xs">
          <div>
            <label className="block text-zinc-500 mb-1">Destinatário *</label>
            <input
              type="email"
              required
              value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            />
          </div>
          <div>
            <label className="block text-zinc-500 mb-1">Mensagem</label>
            <textarea
              rows={3}
              value={emailMsg}
              onChange={(e) => setEmailMsg(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setEmailInv(null)}
              className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-[#C6A15B] text-[#0A0A0B] font-semibold cursor-pointer"
            >
              Enviar E-mail
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
