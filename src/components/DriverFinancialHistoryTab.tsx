import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Car,
  ExternalLink,
  FileText,
  Filter,
  Receipt,
  Search,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { filterMultiDriverMovementsForDriver } from '../lib/fleetConnectorsEngine';
import { formatCurrency } from '../i18n/translations';
import type { DriverSettlement, IntegrationRecord } from '../types/erp';

interface DriverFinancialHistoryTabProps {
  driverId: string;
  driverName?: string;
}

type UnifiedRowCategory =
  | 'uber'
  | 'bolt'
  | 'prio'
  | 'prio_electric'
  | 'via_verde'
  | 'rent_commission'
  | 'advance_adjustment';

interface UnifiedDriverMovementRow {
  id: string;
  date: string;
  occurredAt?: string;
  category: UnifiedRowCategory;
  platformLabel: string;
  description: string;
  vehiclePlate?: string;
  contractNumber?: string;
  direction: 'credit' | 'debit';
  amount: number;
  statusLabel: string;
  originFile?: string;
  originUrl?: string;
  attributionReason?: string;
  cardOrIdentifier?: string;
  quantityText?: string;
  sourceRecord?: IntegrationRecord;
  sourceSettlement?: DriverSettlement;
}

const PLATFORM_LABELS: Record<UnifiedRowCategory, string> = {
  uber: 'Uber',
  bolt: 'Bolt',
  prio: 'PRIO Frota',
  prio_electric: 'PRIO Electric',
  via_verde: 'Via Verde',
  rent_commission: 'Aluguer / Comissão SAF',
  advance_adjustment: 'Adiantamento / Ajuste',
};

function getIsoWeekKey(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return '';
  const d = new Date(`${dateStr.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export const DriverFinancialHistoryTab: React.FC<DriverFinancialHistoryTabProps> = ({
  driverId,
  driverName,
}) => {
  const { integrationRecords, driverSettlements, contracts, activeCompany, language } = useErp();
  const cur = activeCompany?.currency || 'EUR';

  const [periodMode, setPeriodMode] = useState<'all' | 'week' | 'month'>('all');
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [platformFilter, setPlatformFilter] = useState<'all' | UnifiedRowCategory>('all');
  const [plateFilter, setPlateFilter] = useState<string>('all');
  const [contractFilter, setContractFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [selectedRow, setSelectedRow] = useState<UnifiedDriverMovementRow | null>(null);

  const driverContracts = useMemo(
    () =>
      contracts.filter(
        (c) => !c.deletedAt && (c.clientId === driverId || c.primaryDriverPartyId === driverId)
      ),
    [contracts, driverId]
  );

  const allRows = useMemo<UnifiedDriverMovementRow[]>(() => {
    const isolated = filterMultiDriverMovementsForDriver(integrationRecords, driverId);
    const rows: UnifiedDriverMovementRow[] = [];

    for (const r of isolated) {
      const cat: UnifiedRowCategory =
        r.platform === 'uber' || r.platform === 'uber_eats'
          ? 'uber'
          : r.platform === 'bolt'
          ? 'bolt'
          : r.platform === 'prio' || r.platform === 'galp'
          ? 'prio'
          : r.platform === 'prio_electric'
          ? 'prio_electric'
          : r.platform === 'via_verde'
          ? 'via_verde'
          : 'advance_adjustment';

      const isEarning =
        r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats';

      const qtyBits: string[] = [];
      if (r.fuelLiters) qtyBits.push(`${r.fuelLiters} L`);
      if (r.electricKwh) qtyBits.push(`${r.electricKwh} kWh`);
      if (r.fuelTypeLabel) qtyBits.push(r.fuelTypeLabel);
      if (r.stationOrLocation) qtyBits.push(r.stationOrLocation);

      const desc =
        r.notes ||
        r.stationOrLocation ||
        `${PLATFORM_LABELS[cat]}${r.cardOrIdentifier ? ` · ID ${r.cardOrIdentifier}` : ''}`;

      rows.push({
        id: `rec_${r.id}`,
        date: r.recordDate,
        occurredAt: r.occurredAt,
        category: cat,
        platformLabel: r.platform === 'uber_eats' ? 'Uber Eats' : PLATFORM_LABELS[cat],
        description: desc,
        vehiclePlate: r.vehiclePlate,
        contractNumber: r.matchedContractNumber,
        direction: isEarning ? 'credit' : 'debit',
        amount: Math.abs(Number(r.netAmount ?? r.grossAmount) || 0),
        statusLabel:
          r.attributionStatus === 'unattributed'
            ? 'Por atribuir'
            : r.matchStatus === 'approved'
            ? 'Validado'
            : r.matchStatus === 'matched'
            ? 'Atribuído'
            : 'Importado',
        originFile: r.sourceDocumentName || r.supplierInvoiceNumber,
        originUrl: r.sourceDocumentUrl,
        attributionReason: r.attributionReason,
        cardOrIdentifier: r.cardOrIdentifier,
        quantityText: qtyBits.join(' · ') || undefined,
        sourceRecord: r,
      });
    }

    const settlements = driverSettlements.filter((s) => !s.deletedAt && s.driverId === driverId);
    for (const s of settlements) {
      const settlementStatus = s.weekClosed
        ? 'Fechado'
        : s.status === 'settled'
        ? 'Liquidado'
        : s.approvalStatus === 'approved'
        ? 'Aprovado'
        : 'Em revisão';

      if ((Number(s.weeklyRent) || 0) > 0) {
        rows.push({
          id: `st_rent_${s.id}`,
          date: s.periodEnd || s.periodStart,
          category: 'rent_commission',
          platformLabel: 'Aluguer Semanal SAF',
          description: `Aluguer semanal (${s.periodStart} a ${s.periodEnd})`,
          vehiclePlate: s.vehiclePlate,
          direction: 'debit',
          amount: Number(s.weeklyRent) || 0,
          statusLabel: settlementStatus,
          originFile: `Acerto ${s.periodStart} a ${s.periodEnd}`,
          originUrl: s.liquidationReceiptUrl,
          sourceSettlement: s,
        });
      }
      if ((Number(s.companyShare) || 0) > 0) {
        rows.push({
          id: `st_comm_${s.id}`,
          date: s.periodEnd || s.periodStart,
          category: 'rent_commission',
          platformLabel: 'Comissão SAF',
          description: `Comissão SAF · ${s.periodStart} a ${s.periodEnd}`,
          vehiclePlate: s.vehiclePlate,
          direction: 'debit',
          amount: Number(s.companyShare) || 0,
          statusLabel: settlementStatus,
          originFile: `Acerto ${s.periodStart} a ${s.periodEnd}`,
          originUrl: s.liquidationReceiptUrl,
          sourceSettlement: s,
        });
      }
      if ((Number(s.advances) || 0) > 0) {
        rows.push({
          id: `st_adv_${s.id}`,
          date: s.periodEnd || s.periodStart,
          category: 'advance_adjustment',
          platformLabel: 'Adiantamento',
          description: `Adiantamento descontado no acerto (${s.periodStart} a ${s.periodEnd})`,
          vehiclePlate: s.vehiclePlate,
          direction: 'debit',
          amount: Number(s.advances) || 0,
          statusLabel: settlementStatus,
          originFile: `Acerto ${s.periodStart} a ${s.periodEnd}`,
          originUrl: s.liquidationReceiptUrl,
          sourceSettlement: s,
        });
      }
      const adj = Number(s.otherAdjustments) || 0;
      if (adj !== 0) {
        rows.push({
          id: `st_adj_${s.id}`,
          date: s.periodEnd || s.periodStart,
          category: 'advance_adjustment',
          platformLabel: 'Ajuste Aprovado',
          description: s.notes || `Ajuste de acerto (${s.periodStart} a ${s.periodEnd})`,
          vehiclePlate: s.vehiclePlate,
          direction: adj > 0 ? 'credit' : 'debit',
          amount: Math.abs(adj),
          statusLabel: settlementStatus,
          originFile: `Acerto ${s.periodStart} a ${s.periodEnd}`,
          originUrl: s.liquidationReceiptUrl,
          sourceSettlement: s,
        });
      }
    }

    return rows.sort((a, b) => (b.occurredAt || b.date).localeCompare(a.occurredAt || a.date));
  }, [integrationRecords, driverSettlements, driverId]);

  const availablePlates = useMemo(
    () => Array.from(new Set(allRows.map((r) => r.vehiclePlate).filter(Boolean) as string[])).sort(),
    [allRows]
  );

  const availableContracts = useMemo(() => {
    const fromRows = allRows.map((r) => r.contractNumber).filter(Boolean) as string[];
    const fromContracts = driverContracts.map((c) => c.contractNumber).filter(Boolean);
    return Array.from(new Set([...fromRows, ...fromContracts])).sort();
  }, [allRows, driverContracts]);

  const availablePeriods = useMemo(() => {
    if (periodMode === 'all') return [];
    const set = new Set<string>();
    for (const r of allRows) {
      if (periodMode === 'month' && r.date.length >= 7) {
        set.add(r.date.slice(0, 7));
      } else if (periodMode === 'week') {
        const wk = getIsoWeekKey(r.date);
        if (wk) set.add(wk);
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allRows, periodMode]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      if (platformFilter !== 'all' && r.category !== platformFilter) return false;
      if (plateFilter !== 'all' && r.vehiclePlate !== plateFilter) return false;
      if (contractFilter !== 'all' && r.contractNumber !== contractFilter) return false;
      if (periodMode === 'month' && selectedPeriod && !r.date.startsWith(selectedPeriod)) return false;
      if (periodMode === 'week' && selectedPeriod && getIsoWeekKey(r.date) !== selectedPeriod) return false;
      if (q) {
        const hay = `${r.platformLabel} ${r.description} ${r.vehiclePlate || ''} ${r.contractNumber || ''} ${r.originFile || ''} ${r.cardOrIdentifier || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, platformFilter, plateFilter, contractFilter, periodMode, selectedPeriod, search]);

  const totals = useMemo(() => {
    let credits = 0;
    let debits = 0;
    let uberBolt = 0;
    let prioTotal = 0;
    let viaVerde = 0;
    for (const r of filteredRows) {
      if (r.direction === 'credit') credits += r.amount;
      else debits += r.amount;
      if (r.category === 'uber' || r.category === 'bolt') uberBolt += r.amount;
      if (r.category === 'prio' || r.category === 'prio_electric') prioTotal += r.amount;
      if (r.category === 'via_verde') viaVerde += r.amount;
    }
    return {
      credits: Math.round(credits * 100) / 100,
      debits: Math.round(debits * 100) / 100,
      net: Math.round((credits - debits) * 100) / 100,
      uberBolt: Math.round(uberBolt * 100) / 100,
      prioTotal: Math.round(prioTotal * 100) / 100,
      viaVerde: Math.round(viaVerde * 100) / 100,
    };
  }, [filteredRows]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="text-[11px] text-zinc-500">Ganhos Uber + Bolt</div>
          <div className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
            {formatCurrency(totals.uberBolt, language, cur)}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="text-[11px] text-zinc-500">PRIO Frota + Electric</div>
          <div className="text-sm font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
            {formatCurrency(totals.prioTotal, language, cur)}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="text-[11px] text-zinc-500">Via Verde</div>
          <div className="text-sm font-bold font-mono text-sky-600 dark:text-sky-400 mt-0.5">
            {formatCurrency(totals.viaVerde, language, cur)}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="text-[11px] text-zinc-500">Total Despesas / Descontos</div>
          <div className="text-sm font-bold font-mono text-red-600 dark:text-red-400 mt-0.5">
            -{formatCurrency(totals.debits, language, cur)}
          </div>
        </div>
        <div className="p-3 rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/10">
          <div className="text-[11px] text-[#9A7732] dark:text-[#D4AF37] font-semibold">Saldo do Período</div>
          <div className="text-sm font-bold font-mono text-zinc-950 dark:text-white mt-0.5">
            {formatCurrency(totals.net, language, cur)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar descrição, cartão, ficheiro..."
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white"
          />
        </div>

        <select
          value={periodMode}
          onChange={(e) => {
            setPeriodMode(e.target.value as 'all' | 'week' | 'month');
            setSelectedPeriod('');
          }}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white"
        >
          <option value="all">Período: Todos</option>
          <option value="week">Filtrar por Semana</option>
          <option value="month">Filtrar por Mês</option>
        </select>

        {periodMode !== 'all' ? (
          <select
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white font-mono"
          >
            <option value="">{periodMode === 'week' ? 'Todas as semanas' : 'Todos os meses'}</option>
            {availablePeriods.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | UnifiedRowCategory)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white"
          >
            <option value="all">Plataforma: Todas</option>
            <option value="uber">Uber</option>
            <option value="bolt">Bolt</option>
            <option value="prio">PRIO Frota</option>
            <option value="prio_electric">PRIO Electric</option>
            <option value="via_verde">Via Verde</option>
            <option value="rent_commission">Aluguer e Comissão SAF</option>
            <option value="advance_adjustment">Adiantamentos e Ajustes</option>
          </select>
        )}

        <select
          value={plateFilter}
          onChange={(e) => setPlateFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white font-mono"
        >
          <option value="all">Matrícula: Todas</option>
          {availablePlates.map((pl) => (
            <option key={pl} value={pl}>
              {pl}
            </option>
          ))}
        </select>

        <select
          value={contractFilter}
          onChange={(e) => setContractFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white font-mono"
        >
          <option value="all">Contrato: Todos</option>
          {availableContracts.map((ct) => (
            <option key={ct} value={ct}>
              {ct}
            </option>
          ))}
        </select>
      </div>

      {periodMode !== 'all' && (
        <div className="flex items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-zinc-400" />
          <span className="text-zinc-500">Plataforma:</span>
          <select
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as 'all' | UnifiedRowCategory)}
            className="px-2.5 py-1 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-white"
          >
            <option value="all">Todas</option>
            <option value="uber">Uber</option>
            <option value="bolt">Bolt</option>
            <option value="prio">PRIO Frota</option>
            <option value="prio_electric">PRIO Electric</option>
            <option value="via_verde">Via Verde</option>
            <option value="rent_commission">Aluguer e Comissão SAF</option>
            <option value="advance_adjustment">Adiantamentos e Ajustes</option>
          </select>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
        {filteredRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Sem receitas ou despesas registadas para {driverName || 'este motorista'} nos filtros selecionados.
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 text-left">
                <th className="py-2.5 px-3">Data / Hora</th>
                <th className="py-2.5 px-3">Plataforma / Tipo</th>
                <th className="py-2.5 px-3">Matrícula</th>
                <th className="py-2.5 px-3">Descrição</th>
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {filteredRows.map((row) => {
                const isSelected = selectedRow?.id === row.id;
                return (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedRow(isSelected ? null : row)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#C6A15B]/15'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {row.occurredAt ? row.occurredAt.replace('T', ' ') : row.date}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium text-zinc-900 dark:text-zinc-100">
                      {row.platformLabel}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap text-zinc-600 dark:text-zinc-300">
                      {row.vehiclePlate || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-700 dark:text-zinc-300 max-w-xs truncate">
                      {row.description}
                      {row.quantityText && (
                        <span className="ml-1.5 text-[11px] text-zinc-400">({row.quantityText})</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] text-zinc-700 dark:text-zinc-300">
                        {row.statusLabel}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                        row.direction === 'credit'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      <span className="inline-flex items-center gap-0.5">
                        {row.direction === 'credit' ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownLeft className="w-3 h-3" />
                        )}
                        {row.direction === 'credit' ? '+' : '-'}
                        {formatCurrency(row.amount, language, cur)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selectedRow && (
        <div className="p-4 rounded-xl border border-[#C6A15B]/40 bg-zinc-50 dark:bg-zinc-900/80 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-zinc-950 dark:text-white flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-[#C6A15B]" />
                Detalhe do Movimento de Origem — {selectedRow.platformLabel}
              </div>
              <p className="text-[11px] text-zinc-500 mt-0.5">{selectedRow.description}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRow(null)}
              className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div>
              <div className="text-[10px] uppercase text-zinc-500 flex items-center gap-1">
                <Calendar className="w-3 h-3" /> Data / Hora
              </div>
              <div className="font-mono font-medium text-zinc-900 dark:text-white mt-0.5">
                {selectedRow.occurredAt ? selectedRow.occurredAt.replace('T', ' ') : selectedRow.date}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-500 flex items-center gap-1">
                <Car className="w-3 h-3" /> Matrícula / Contrato
              </div>
              <div className="font-mono font-medium text-zinc-900 dark:text-white mt-0.5">
                {selectedRow.vehiclePlate || '—'}
                {selectedRow.contractNumber ? ` · ${selectedRow.contractNumber}` : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-500">Cartão / Identificador</div>
              <div className="font-mono font-medium text-zinc-900 dark:text-white mt-0.5">
                {selectedRow.cardOrIdentifier || '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-500">Documento de Origem</div>
              <div className="font-medium text-zinc-900 dark:text-white mt-0.5 truncate">
                {selectedRow.originFile || 'Registo interno ERP'}
              </div>
            </div>
          </div>

          {selectedRow.attributionReason && (
            <div className="text-[11px] text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-950 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800">
              <strong>Regra de atribuição:</strong> {selectedRow.attributionReason}
            </div>
          )}

          {selectedRow.originUrl && (
            <div className="flex items-center justify-end">
              <a
                href={selectedRow.originUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90"
              >
                <FileText className="w-3.5 h-3.5" />
                Abrir comprovativo autorizado
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
