import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileUp,
  Package,
  Search,
  Send,
  ShoppingCart,
  Wrench,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../lib/format';
import {
  Drive360CatalogItem,
  buildDrive360DraftPurchaseOrder,
  enrichDrive360ResultsWithSafStock,
  parseDrive360PortalRows,
} from '../lib/drive360Engine';
import type { PurchaseOrder } from '../types/erp';
import { Modal } from './Modal';

interface Drive360PartsModalProps {
  open: boolean;
  onClose: () => void;
  vehicleId?: string;
  vehiclePlate?: string;
  vehicleVin?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  onOrderCreated?: (orderNumber: string) => void;
}

export const Drive360PartsModal: React.FC<Drive360PartsModalProps> = ({
  open,
  onClose,
  vehicleId,
  vehiclePlate,
  vehicleVin,
  workOrderId,
  workOrderNumber,
  onOrderCreated,
}) => {
  const {
    stockParts,
    suppliers,
    purchaseOrders,
    savePurchaseOrder,
    getIdToken,
    activeCompany,
    canWrite,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const [plate, setPlate] = useState(vehiclePlate || '');
  const [vin, setVin] = useState(vehicleVin || '');
  const [oeRef, setOeRef] = useState('');
  const [manufacturerRef, setManufacturerRef] = useState('');
  const [description, setDescription] = useState('');
  const [searching, setSearching] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ kind: 'info' | 'warn' | 'ok' | 'err'; text: string } | null>(null);
  const [apiOrderingEnabled, setApiOrderingEnabled] = useState(false);
  const [consultedAt, setConsultedAt] = useState<string | null>(null);
  const [rawResults, setRawResults] = useState<Array<Omit<Drive360CatalogItem, 'safWarehouseQty' | 'safWarehousePartId' | 'safWarehouseSku' | 'safWarehouseAvgCost'>>>([]);

  // Portal manual entry (when Drive360 API access is pending)
  const [manualPart, setManualPart] = useState({
    reference: '',
    oeReference: '',
    brand: '',
    description: '',
    agreedPrice: '',
    supplierAvailableQty: '1',
    leadTimeLabel: '24h',
  });

  // Cart / Approval selection before creating draft PO
  const [selectedQtyByRef, setSelectedQtyByRef] = useState<Record<string, number>>({});
  const [externalPortalRef, setExternalPortalRef] = useState('');
  const [creatingPo, setCreatingPo] = useState(false);

  const enrichedResults: Drive360CatalogItem[] = useMemo(
    () => enrichDrive360ResultsWithSafStock(rawResults, stockParts),
    [rawResults, stockParts]
  );

  const selectedItems = useMemo(
    () =>
      enrichedResults
        .filter((item) => (selectedQtyByRef[item.manufacturerRef] || 0) > 0)
        .map((item) => ({
          part: item,
          quantity: selectedQtyByRef[item.manufacturerRef],
          lineNet: Math.round(selectedQtyByRef[item.manufacturerRef] * (item.agreedPrice || 0) * 100) / 100,
        })),
    [enrichedResults, selectedQtyByRef]
  );

  const approvalSummary = useMemo(() => {
    const subtotalNet = Math.round(selectedItems.reduce((a, x) => a + x.lineNet, 0) * 100) / 100;
    const vatRate = activeCompany.taxRate ?? 23;
    const totalVat = Math.round(subtotalNet * (vatRate / 100) * 100) / 100;
    const totalGross = Math.round((subtotalNet + totalVat) * 100) / 100;
    return { subtotalNet, vatRate, totalVat, totalGross };
  }, [selectedItems, activeCompany.taxRate]);

  const handleApiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setStatusNotice(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/drive360/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          companyId: activeCompany.id,
          plate: plate.trim(),
          vin: vin.trim(),
          oeReference: oeRef.trim(),
          manufacturerRef: manufacturerRef.trim(),
          description: description.trim(),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        status?: string;
        statusLabel?: string;
        orderingEnabled?: boolean;
        consultedAt?: string;
        results?: Array<Omit<Drive360CatalogItem, 'safWarehouseQty' | 'safWarehousePartId' | 'safWarehouseSku' | 'safWarehouseAvgCost'>>;
        message?: string;
        error?: string;
      };
      setConsultedAt(json.consultedAt || new Date().toISOString());
      setApiOrderingEnabled(Boolean(json.orderingEnabled));
      if (!json.ok || json.status === 'pending_config') {
        setStatusNotice({
          kind: 'warn',
          text: `${json.statusLabel || 'A aguardar acesso técnico'}: ${
            json.message ||
            'Enquanto aguarda as credenciais Drive360/Brightmotive no servidor, pode importar CSV/Excel ou registar a peça do portal abaixo.'
          }`,
        });
        return;
      }
      setRawResults(json.results || []);
      setStatusNotice({
        kind: 'ok',
        text: `Consulta Drive360 concluída (${(json.results || []).length} peça(s) encontrada(s)).`,
      });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Erro na consulta Drive360.' });
    } finally {
      setSearching(false);
    }
  };

  const handleImportPortalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      const parsed = parseDrive360PortalRows(rows, stockParts);
      if (parsed.length === 0) {
        setStatusNotice({ kind: 'warn', text: 'Nenhuma peça válida detetada no ficheiro importado.' });
        return;
      }
      setRawResults(parsed);
      setConsultedAt(new Date().toISOString());
      setStatusNotice({
        kind: 'ok',
        text: `${parsed.length} peça(s) importada(s) do ficheiro Drive360 (${file.name}). Quantidades Drive360 e Stock físico SAF apresentados em separado.`,
      });
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Erro ao ler CSV/Excel Drive360.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleAddManualPortalPart = () => {
    if (!manualPart.reference.trim() || !manualPart.description.trim()) return;
    const refUpper = manualPart.reference.trim().toUpperCase();
    const item: Omit<Drive360CatalogItem, 'safWarehouseQty' | 'safWarehousePartId' | 'safWarehouseSku' | 'safWarehouseAvgCost'> = {
      id: `d360_manual_${Date.now()}`,
      manufacturerRef: refUpper,
      oeReference: manualPart.oeReference.trim().toUpperCase() || undefined,
      brand: manualPart.brand.trim() || 'Drive360',
      description: manualPart.description.trim(),
      compatibility: plate ? `Compatível com ${plate.toUpperCase()}` : undefined,
      agreedPrice: Number(manualPart.agreedPrice) || 0,
      supplierAvailableQty: Number(manualPart.supplierAvailableQty) || 0,
      leadTimeLabel: manualPart.leadTimeLabel.trim() || '24h',
      consultedAt: new Date().toISOString(),
      source: 'drive360_portal',
    };
    setRawResults((prev) => [item, ...prev.filter((p) => p.manufacturerRef !== item.manufacturerRef)]);
    setSelectedQtyByRef((prev) => ({ ...prev, [item.manufacturerRef]: 1 }));
    setConsultedAt(item.consultedAt);
    setManualPart({
      reference: '',
      oeReference: '',
      brand: '',
      description: '',
      agreedPrice: '',
      supplierAvailableQty: '1',
      leadTimeLabel: '24h',
    });
  };

  const handleCreateDraftPo = async (sendViaApi: boolean) => {
    if (selectedItems.length === 0 || !canWrite) return;
    setCreatingPo(true);
    setStatusNotice(null);
    try {
      const driveSupplier =
        suppliers.find((s) => s.name.toLowerCase().includes('drive360') || s.name.toLowerCase().includes('brightmotive')) ||
        suppliers[0];
      const nextNum = `OC-D360-${String(purchaseOrders.length + 1).padStart(4, '0')}`;
      const draft = buildDrive360DraftPurchaseOrder({
        orderNumber: nextNum,
        supplierId: driveSupplier?.id || 'drive360_default',
        supplierName: driveSupplier?.name || 'Drive360 / Brightmotive',
        vehicleId,
        vehiclePlate: plate.trim().toUpperCase() || vehiclePlate,
        workOrderId,
        workOrderNumber,
        sourceMode: externalPortalRef.trim() ? 'portal_manual' : 'drive360',
        externalOrderRef: externalPortalRef.trim() || undefined,
        items: selectedItems.map((s) => ({
          partId: s.part.safWarehousePartId,
          sku: s.part.manufacturerRef,
          reference: s.part.oeReference || s.part.manufacturerRef,
          description: s.part.description,
          quantity: s.quantity,
          unitPrice: s.part.agreedPrice || 0,
          vatRate: approvalSummary.vatRate,
        })),
        notes: externalPortalRef.trim()
          ? `Referência portal Drive360: ${externalPortalRef.trim()}`
          : 'Encomenda rascunho criada a partir da pesquisa Drive360 na Ordem de Serviço.',
        ownerId: '',
      });

      let externalOrderRef = externalPortalRef.trim() || undefined;
      let externalOrderStatus: PurchaseOrder['externalOrderStatus'] = externalPortalRef.trim() ? 'confirmed' : 'draft';
      let status: PurchaseOrder['status'] = 'draft';

      if (sendViaApi) {
        const token = await getIdToken();
        const resp = await fetch('/api/drive360/order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            companyId: activeCompany.id,
            idempotencyKey: draft.idempotencyKey,
            orderNumber: draft.orderNumber,
            vehiclePlate: draft.vehiclePlate,
            workOrderId: draft.workOrderId,
            items: draft.items,
          }),
        });
        const apiJson = (await resp.json()) as {
          ok?: boolean;
          externalOrderRef?: string;
          externalOrderStatus?: PurchaseOrder['externalOrderStatus'];
          message?: string;
          error?: string;
        };
        if (!resp.ok || !apiJson.ok) {
          setStatusNotice({
            kind: 'warn',
            text: apiJson.message || apiJson.error || 'Envio API Drive360 não habilitado — ordem guardada em rascunho.',
          });
        } else {
          externalOrderRef = apiJson.externalOrderRef;
          externalOrderStatus = apiJson.externalOrderStatus || 'sent';
          status = 'approved';
        }
      }

      await savePurchaseOrder({
        ...draft,
        status,
        externalOrderRef,
        externalOrderStatus,
      });

      onOrderCreated?.(draft.orderNumber);
      setStatusNotice({
        kind: 'ok',
        text: `Ordem de Compra ${draft.orderNumber} criada (${externalOrderStatus === 'sent' ? 'enviada via API Drive360' : 'em rascunho'} — ligada à matrícula ${draft.vehiclePlate || 'N/A'} e à OS ${workOrderNumber || ''}).`,
      });
      setSelectedQtyByRef({});
    } catch (err) {
      setStatusNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Erro ao criar Ordem de Compra.' });
    } finally {
      setCreatingPo(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pesquisar Peças Drive360 / Brightmotive"
      subtitle={`Consulta ligada à Ordem de Serviço ${workOrderNumber || ''} · Matrícula ${vehiclePlate || '—'} · VIN ${vehicleVin || '—'}`}
      size="xl"
    >
      <div className="space-y-4 text-xs">
        {/* Search Form */}
        <form onSubmit={handleApiSearch} className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <div>
              <label className="block text-[10px] text-zinc-500 mb-1">Matrícula</label>
              <input
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                placeholder="AA-00-AA"
                className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[10px] text-zinc-500 mb-1">VIN / Chassis</label>
              <input
                value={vin}
                onChange={(e) => setVin(e.target.value.toUpperCase())}
                placeholder="17 caracteres"
                className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-[10px] text-zinc-500 mb-1">Ref. Original (OE)</label>
              <input
                value={oeRef}
                onChange={(e) => setOeRef(e.target.value)}
                placeholder="Ex.: 04152-YZZA6"
                className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-[10px] text-zinc-500 mb-1">Ref. Fabricante</label>
              <input
                value={manufacturerRef}
                onChange={(e) => setManufacturerRef(e.target.value)}
                placeholder="Ex.: MANN HU7008z"
                className="w-full px-2.5 py-1.5 font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descrição da peça (ex.: Filtro de óleo, pastilhas travão frente)..."
              className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
            />
            <button
              type="submit"
              disabled={searching}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{searching ? 'A consultar...' : 'Consultar API Drive360'}</span>
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer">
              <FileUp className="w-3.5 h-3.5" />
              <span>Importar CSV / Excel Drive360</span>
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleImportPortalFile} />
            </label>
            <a
              href="https://www.brightmotive.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-[#C6A15B]"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Portal Drive360</span>
            </a>
          </div>
        </form>

        {statusNotice && (
          <div
            className={`p-3 rounded-lg border flex items-start gap-2 ${
              statusNotice.kind === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : statusNotice.kind === 'warn'
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
            }`}
          >
            {statusNotice.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{statusNotice.text}</span>
          </div>
        )}

        {/* Portal Manual Line Entry (while API access is pending) */}
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-[#C6A15B]" />
              Registar peça consultada no portal Drive360 (acesso técnico pendente)
            </span>
            {consultedAt && (
              <span className="font-mono text-[10px] text-zinc-500">
                Data da consulta: {consultedAt.replace('T', ' ').slice(0, 16)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
            <input
              value={manualPart.reference}
              onChange={(e) => setManualPart({ ...manualPart, reference: e.target.value })}
              placeholder="Ref. Peça *"
              className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
            <input
              value={manualPart.brand}
              onChange={(e) => setManualPart({ ...manualPart, brand: e.target.value })}
              placeholder="Marca"
              className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
            <input
              value={manualPart.description}
              onChange={(e) => setManualPart({ ...manualPart, description: e.target.value })}
              placeholder="Descrição *"
              className="sm:col-span-2 px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            />
            <input
              type="number"
              step="0.01"
              value={manualPart.agreedPrice}
              onChange={(e) => setManualPart({ ...manualPart, agreedPrice: e.target.value })}
              placeholder="Preço (€)"
              className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
            <input
              type="number"
              min={0}
              value={manualPart.supplierAvailableQty}
              onChange={(e) => setManualPart({ ...manualPart, supplierAvailableQty: e.target.value })}
              placeholder="Disp. D360"
              className="px-2 py-1.5 rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-mono"
            />
            <button
              type="button"
              onClick={handleAddManualPortalPart}
              className="px-2.5 py-1.5 rounded bg-zinc-900 dark:bg-zinc-800 text-white font-semibold hover:opacity-90 cursor-pointer"
            >
              + Adicionar
            </button>
          </div>
        </div>

        {/* Results Table with Separate Drive360 Availability vs SAF Warehouse Physical Stock */}
        {enrichedResults.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-50 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 text-[10px] uppercase text-zinc-500">
                <tr>
                  <th className="px-3 py-2">Ref. / Marca</th>
                  <th className="px-3 py-2">Descrição &amp; Compatibilidade</th>
                  <th className="px-3 py-2 text-right">Preço Acordado</th>
                  <th className="px-3 py-2 text-right">Disp. Drive360</th>
                  <th className="px-3 py-2 text-right">Stock Físico SAF</th>
                  <th className="px-3 py-2">Prazo / Consulta</th>
                  <th className="px-3 py-2 text-right">Qtd Encomendar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {enrichedResults.map((item) => (
                  <tr key={item.manufacturerRef}>
                    <td className="px-3 py-2">
                      <p className="font-mono font-semibold text-zinc-950 dark:text-white">{item.manufacturerRef}</p>
                      <p className="text-[10px] text-zinc-500">
                        {item.brand} {item.oeReference ? `· OE ${item.oeReference}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="font-medium text-zinc-900 dark:text-zinc-100">{item.description}</p>
                      {item.compatibility && <p className="text-[10px] text-zinc-500">{item.compatibility}</p>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {item.agreedPrice !== undefined ? formatCurrency(item.agreedPrice, cur) : 'Sob consulta'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      <span className="text-sky-700 dark:text-sky-400 font-semibold">
                        {item.supplierAvailableQty !== null && item.supplierAvailableQty !== undefined
                          ? `${item.supplierAvailableQty} un.`
                          : item.supplierAvailabilityLabel || 'Sob consulta'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          item.safWarehouseQty > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-zinc-500'
                        }`}
                      >
                        <Package className="w-3 h-3" />
                        {item.safWarehouseQty} un.
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[10px] text-zinc-500">
                      <p>{item.leadTimeLabel || '—'}</p>
                      <p className="font-mono">{item.consultedAt.replace('T', ' ').slice(0, 16)}</p>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={selectedQtyByRef[item.manufacturerRef] || 0}
                        onChange={(e) =>
                          setSelectedQtyByRef((prev) => ({
                            ...prev,
                            [item.manufacturerRef]: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-16 px-2 py-1 text-right font-mono rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Approval Summary Before Creating Draft PO */}
        {selectedItems.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-[#C6A15B]/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-zinc-950 dark:text-white inline-flex items-center gap-1.5">
                <ShoppingCart className="w-4 h-4 text-[#C6A15B]" />
                Resumo de Aprovação da Encomenda ({selectedItems.length} linha(s))
              </div>
              <div className="font-mono text-xs text-zinc-800 dark:text-zinc-200">
                Líquido: <strong>{formatCurrency(approvalSummary.subtotalNet, cur)}</strong> · IVA ({approvalSummary.vatRate}%):{' '}
                <strong>{formatCurrency(approvalSummary.totalVat, cur)}</strong> · Total:{' '}
                <strong className="text-sm text-[#9A7732] dark:text-[#D4AF37]">
                  {formatCurrency(approvalSummary.totalGross, cur)}
                </strong>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                value={externalPortalRef}
                onChange={(e) => setExternalPortalRef(e.target.value)}
                placeholder="Nº Encomenda Portal Drive360 (opcional se já encomendada no portal)"
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={creatingPo}
                  onClick={() => handleCreateDraftPo(false)}
                  className="px-4 py-2 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 font-semibold cursor-pointer"
                >
                  {creatingPo ? 'A criar...' : 'Criar Ordem de Compra (Rascunho)'}
                </button>
                {apiOrderingEnabled && (
                  <button
                    type="button"
                    disabled={creatingPo}
                    onClick={() => handleCreateDraftPo(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Aprovar &amp; Enviar via API Drive360</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
