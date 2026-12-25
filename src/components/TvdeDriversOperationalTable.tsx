import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { Client, ClientStatus, LanguageCode, Vehicle } from '../types/erp';
import { formatCurrency } from '../i18n/translations';
import { isSafeImageSrc } from '../lib/validators';

interface TvdeDriversOperationalTableProps {
  drivers: Client[];
  vehicles: Vehicle[];
  canWrite: boolean;
  language: LanguageCode;
  currency: string;
  onAddDriver: () => void;
  onEditDriver: (driver: Client) => void;
  onAssignVehicle: (driverId: string) => void;
  onGenerateSettlement: (driverId: string) => void;
  onDownloadPdf: (driver: Client) => void;
  onDeleteDriver: (driverId: string) => Promise<void> | void;
  onBulkUpdateStatus: (driverIds: string[], status: ClientStatus) => Promise<void>;
}

const formatShortDate = (value: unknown): string => {
  if (!value) return '—';
  if (typeof value === 'string') return value.slice(0, 10);
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
    } catch {
      return '—';
    }
  }
  return '—';
};

const getDocumentCompleteness = (driver: Client): { completed: number; total: number; missing: string[] } => {
  const missing: string[] = [];
  if (!driver.nif?.trim()) missing.push('NIF');
  if (!(driver.licenseNumber?.trim() || driver.drivingLicense?.number?.trim())) missing.push('Carta');
  if (!driver.tvdeProfile?.tvdeCertificateNumber?.trim()) missing.push('Cert. TVDE');
  if (!(driver.tvdeProfile?.criminalRecordRef?.trim() || driver.tvdeProfile?.criminalRecordExpiry?.trim())) {
    missing.push('Reg. Criminal');
  }
  return { completed: 4 - missing.length, total: 4, missing };
};

const getDriverRegime = (driver: Client): 'slot' | 'locatario' => {
  if (driver.tvdeProfile?.tvdeCategory === 'slot') return 'slot';
  if (driver.tvdeProfile?.tvdeCategory === 'locatario') return 'locatario';
  if ((driver.tvdeProfile?.slotWeeklyFee ?? 0) > 0 && (driver.tvdeProfile?.weeklyRent ?? 0) === 0) {
    return 'slot';
  }
  return 'locatario';
};

export const TvdeDriversOperationalTable: React.FC<TvdeDriversOperationalTableProps> = ({
  drivers,
  vehicles,
  canWrite,
  language,
  currency,
  onAddDriver,
  onEditDriver,
  onAssignVehicle,
  onGenerateSettlement,
  onDownloadPdf,
  onDeleteDriver,
  onBulkUpdateStatus,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | ClientStatus>('active');
  const [regimeFilter, setRegimeFilter] = useState<'all' | 'slot' | 'locatario'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDeleteDriver, setConfirmDeleteDriver] = useState<Client | null>(null);
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);

  const vehicleById = useMemo(() => {
    const map = new Map<string, Vehicle>();
    for (const v of vehicles) map.set(v.id, v);
    return map;
  }, [vehicles]);

  const vehicleByPlate = useMemo(() => {
    const map = new Map<string, Vehicle>();
    for (const v of vehicles) map.set(v.plate.toUpperCase(), v);
    return map;
  }, [vehicles]);

  const counts = useMemo(() => {
    let active = 0;
    let overdue = 0;
    let blocked = 0;
    for (const d of drivers) {
      if (d.status === 'active') active++;
      else if (d.status === 'blocked') blocked++;
      else overdue++;
    }
    return { active, overdue, blocked, all: drivers.length };
  }, [drivers]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (regimeFilter !== 'all' && getDriverRegime(d) !== regimeFilter) return false;
      if (!q) return true;
      const hay = [
        d.name,
        d.email,
        d.phone,
        d.whatsapp,
        d.nif,
        d.clientCode,
        d.licenseNumber,
        d.tvdeProfile?.tvdeCertificateNumber,
        d.tvdeProfile?.currentVehiclePlate,
        d.tvdeProfile?.uberCode,
        d.tvdeProfile?.boltCode,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [drivers, statusFilter, regimeFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredDrivers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedDrivers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredDrivers.slice(start, start + pageSize);
  }, [filteredDrivers, safePage, pageSize]);

  const selectedVisibleCount = useMemo(
    () => filteredDrivers.filter((d) => selectedIds.has(d.id)).length,
    [filteredDrivers, selectedIds]
  );

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredDrivers.map((d) => d.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const handleBulkStatus = async (targetStatus: ClientStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkUpdateStatus(ids, targetStatus);
      setSelectedIds(new Set());
      setBulkMenuOpen(false);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleExportCsv = () => {
    const rowsToExport =
      selectedIds.size > 0
        ? drivers.filter((d) => selectedIds.has(d.id))
        : filteredDrivers;

    const headers = [
      'Nome',
      'Email',
      'Telefone',
      'Estado',
      'Regime',
      'NIF',
      'Certificado TVDE',
      'Matricula',
      'Saldo',
      'Docs Completos',
    ];
    const escapeCell = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csvLines = [
      headers.join(';'),
      ...rowsToExport.map((d) => {
        const docs = getDocumentCompleteness(d);
        return [
          d.name,
          d.email || '',
          d.phone || d.whatsapp || '',
          d.status,
          getDriverRegime(d) === 'slot' ? 'Afiliado/Slot' : 'Locatario',
          d.nif || '',
          d.tvdeProfile?.tvdeCertificateNumber || '',
          d.tvdeProfile?.currentVehiclePlate || '',
          (d.tvdeProfile?.accumulatedBalance ?? 0).toFixed(2),
          `${docs.completed}/${docs.total}`,
        ]
          .map(escapeCell)
          .join(';');
      }),
    ];

    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `motoristas_tvde_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setBulkMenuOpen(false);
  };

  const statusTabs: Array<{ id: 'all' | ClientStatus; label: string; count: number; accent: string }> = [
    { id: 'active', label: 'Ativo', count: counts.active, accent: 'text-emerald-600 dark:text-emerald-400' },
    { id: 'overdue', label: 'Pendente / Atraso', count: counts.overdue, accent: 'text-amber-600 dark:text-amber-400' },
    { id: 'blocked', label: 'Inativo / Bloqueado', count: counts.blocked, accent: 'text-red-600 dark:text-red-400' },
    { id: 'all', label: 'Todos', count: counts.all, accent: 'text-zinc-700 dark:text-zinc-300' },
  ];

  return (
    <div className="space-y-4">
      {/* Top Action & Search Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-zinc-950 dark:text-white tracking-tight">
            Motoristas &amp; Afiliados TVDE
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Controlo operacional de documentação (NIF, Carta, Cert. TVDE, Registo Criminal), viatura atribuída, saldo e ações em massa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <button
              type="button"
              onClick={onAddDriver}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setBulkMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>
                Ações em Massa{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
              </span>
            </button>

            {bulkMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-60 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-lg z-30 p-1.5 space-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    selectAllFiltered();
                    setBulkMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center justify-between cursor-pointer"
                >
                  <span>Selecionar Tudo ({filteredDrivers.length})</span>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#C6A15B]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSelection();
                    setBulkMenuOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center justify-between cursor-pointer"
                >
                  <span>Desmarcar Tudo</span>
                  <X className="w-3.5 h-3.5 text-zinc-400" />
                </button>
                {canWrite && (
                  <>
                    <div className="border-t border-zinc-100 dark:border-zinc-900 my-1" />
                    <button
                      type="button"
                      disabled={bulkBusy || selectedIds.size === 0}
                      onClick={() => handleBulkStatus('active')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Ativar Selecionados ({selectedIds.size})</span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy || selectedIds.size === 0}
                      onClick={() => handleBulkStatus('overdue')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-950/30 text-amber-700 dark:text-amber-400 flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Marcar Pendente ({selectedIds.size})</span>
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy || selectedIds.size === 0}
                      onClick={() => handleBulkStatus('blocked')}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-400 flex items-center gap-2 disabled:opacity-40 cursor-pointer"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Bloquear / Inativar ({selectedIds.size})</span>
                    </button>
                  </>
                )}
                <div className="border-t border-zinc-100 dark:border-zinc-900 my-1" />
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-zinc-500" />
                  <span>
                    Exportar CSV ({selectedIds.size > 0 ? `${selectedIds.size} selec.` : `${filteredDrivers.length}`})
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Search + Regime + Status Filter Strip */}
      <div className="p-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Pesquisar motorista por nome, e-mail, NIF, matrícula, licença TVDE..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#C6A15B]"
            />
          </div>

          <select
            value={regimeFilter}
            onChange={(e) => {
              setRegimeFilter(e.target.value as 'all' | 'slot' | 'locatario');
              setPage(1);
            }}
            className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200"
          >
            <option value="all">Regime: Todos</option>
            <option value="locatario">Locatário (Viatura Frota)</option>
            <option value="slot">Afiliado / Slot</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((st) => {
              const active = statusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                      : 'bg-zinc-50 dark:bg-zinc-900/60 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
                  }`}
                >
                  <span>{st.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'opacity-90' : st.accent
                    }`}
                  >
                    {st.count}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <span className="font-mono font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                {selectedIds.size} selecionado(s)
              </span>
              <button
                type="button"
                onClick={clearSelection}
                className="text-[11px] underline text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
              >
                Limpar seleção
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline Delete Confirmation Bar */}
      {confirmDeleteDriver && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-red-800 dark:text-red-300 font-medium">
            Confirmar remoção do motorista <strong>{confirmDeleteDriver.name}</strong>? O histórico de acertos será preservado.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteDriver(null)}
              className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={async () => {
                const id = confirmDeleteDriver.id;
                setConfirmDeleteDriver(null);
                await onDeleteDriver(id);
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700 cursor-pointer"
            >
              Confirmar Remoção
            </button>
          </div>
        </div>
      )}

      {/* Operational Drivers Table */}
      <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-zinc-50 dark:bg-zinc-900/90 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-3 py-2.5 w-9">
                  <input
                    type="checkbox"
                    aria-label="Selecionar ou desmarcar todos os motoristas filtrados"
                    checked={filteredDrivers.length > 0 && selectedVisibleCount === filteredDrivers.length}
                    onChange={(e) => {
                      if (e.target.checked) selectAllFiltered();
                      else clearSelection();
                    }}
                    className="accent-[#C6A15B] cursor-pointer"
                  />
                </th>
                <th className="px-3 py-2.5 font-semibold">Nome</th>
                <th className="px-3 py-2.5 font-semibold">Datas</th>
                <th className="px-3 py-2.5 font-semibold">Telefone</th>
                <th className="px-3 py-2.5 font-semibold text-right">Caixa / Saldo</th>
                <th className="px-3 py-2.5 font-semibold">Documentos</th>
                <th className="px-3 py-2.5 font-semibold">Veículo</th>
                <th className="px-3 py-2.5 font-semibold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {paginatedDrivers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-zinc-500">
                    Nenhum motorista encontrado para os filtros atuais.
                  </td>
                </tr>
              ) : (
                paginatedDrivers.map((d) => {
                  const isChecked = selectedIds.has(d.id);
                  const regime = getDriverRegime(d);
                  const docs = getDocumentCompleteness(d);
                  const balance = d.tvdeProfile?.accumulatedBalance ?? 0;
                  const assignedVehicle =
                    (d.tvdeProfile?.currentVehicleId ? vehicleById.get(d.tvdeProfile.currentVehicleId) : undefined) ||
                    (d.tvdeProfile?.currentVehiclePlate
                      ? vehicleByPlate.get(d.tvdeProfile.currentVehiclePlate.toUpperCase())
                      : undefined);
                  const initials = d.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('');
                  const safePhoto = d.photoUrl && isSafeImageSrc(d.photoUrl) ? d.photoUrl : null;
                  const createdStr = formatShortDate(d.createdAt);

                  return (
                    <tr
                      key={d.id}
                      className={`transition-colors ${
                        isChecked
                          ? 'bg-[#C6A15B]/5 hover:bg-[#C6A15B]/10'
                          : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      <td className="px-3 py-3 align-top">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleOne(d.id)}
                          className="accent-[#C6A15B] cursor-pointer mt-1"
                        />
                      </td>

                      {/* NOME + REGIME + DOC COMPLETENESS */}
                      <td className="px-3 py-3 align-top">
                        <div className="flex items-start gap-2.5">
                          {safePhoto ? (
                            <img
                              src={safePhoto}
                              alt={d.name}
                              className="w-8 h-8 rounded-full object-cover border border-zinc-200 dark:border-zinc-800 shrink-0"
                            />
                          ) : (
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                regime === 'locatario'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {initials || 'M'}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-zinc-950 dark:text-white leading-tight truncate">
                              {d.name}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {d.email || d.clientCode || 'Sem e-mail'}
                            </p>
                            <p className="text-[10px] font-semibold mt-1 flex items-center gap-1.5 flex-wrap">
                              <span
                                className={
                                  regime === 'locatario'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-sky-700 dark:text-sky-400'
                                }
                              >
                                {regime === 'locatario' ? 'LOCATÁRIO' : 'AFILIADO · SLOT'}
                              </span>
                              <span className="text-zinc-300 dark:text-zinc-700">·</span>
                              <span
                                title={
                                  docs.missing.length > 0
                                    ? `Em falta: ${docs.missing.join(', ')}`
                                    : 'Documentação completa (4/4)'
                                }
                                className={`font-mono ${
                                  docs.completed === 4
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : docs.completed >= 2
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                Docs {docs.completed}/{docs.total}
                              </span>
                            </p>
                          </div>
                        </div>
                      </td>

                      {/* DATAS */}
                      <td className="px-3 py-3 align-top text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        <p>
                          <span className="text-zinc-400">Criado:</span>{' '}
                          <span className="font-mono">{createdStr}</span>
                        </p>
                        {d.tvdeProfile?.tvdeCertificateExpiry && (
                          <p className="mt-0.5">
                            <span className="text-zinc-400">TVDE:</span>{' '}
                            <span className="font-mono">{d.tvdeProfile.tvdeCertificateExpiry}</span>
                          </p>
                        )}
                      </td>

                      {/* TELEFONE */}
                      <td className="px-3 py-3 align-top font-mono text-[11px] text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                        {d.phone || d.whatsapp || '—'}
                      </td>

                      {/* CAIXA / SALDO */}
                      <td className="px-3 py-3 align-top text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        <span
                          className={
                            balance > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : balance < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-zinc-700 dark:text-zinc-300'
                          }
                        >
                          {formatCurrency(balance, language, currency)}
                        </span>
                      </td>

                      {/* DOCUMENTOS */}
                      <td className="px-3 py-3 align-top text-[11px] text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                        <p>
                          <span className="text-zinc-400">NIF:</span>{' '}
                          <span className="font-mono text-zinc-900 dark:text-zinc-200">{d.nif || '—'}</span>
                        </p>
                        <p className="mt-0.5">
                          <span className="text-zinc-400">Licença:</span>{' '}
                          <span className="font-mono">
                            {d.tvdeProfile?.tvdeCertificateNumber || d.licenseNumber || '—'}
                          </span>
                        </p>
                      </td>

                      {/* VEÍCULO */}
                      <td className="px-3 py-3 align-top">
                        {d.tvdeProfile?.currentVehiclePlate || assignedVehicle ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-zinc-950 dark:text-white">
                                {assignedVehicle?.plate || d.tvdeProfile?.currentVehiclePlate}
                              </span>
                              {canWrite && (
                                <button
                                  type="button"
                                  onClick={() => onAssignVehicle(d.id)}
                                  className="text-zinc-400 hover:text-[#C6A15B] cursor-pointer"
                                  title="Trocar ou associar viatura"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                            {assignedVehicle && (
                              <p className="text-[11px] text-zinc-500 truncate max-w-[190px]">
                                {assignedVehicle.brand} {assignedVehicle.model}
                                {assignedVehicle.year ? ` · ${assignedVehicle.year}` : ''}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-zinc-400">
                            <span>Sem viatura</span>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => onAssignVehicle(d.id)}
                                className="text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer"
                              >
                                + Associar
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      {/* AÇÕES */}
                      <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onDownloadPdf(d)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                            title="Descarregar Extrato PDF"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => onAssignVehicle(d.id)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-[#C6A15B] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                title="Associar / Trocar Viatura"
                              >
                                <Car className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onGenerateSettlement(d.id)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-emerald-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                title="Gerar Acerto Semanal"
                              >
                                <Calculator className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditDriver(d)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                title="Editar Motorista"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDriver(d)}
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                                title="Remover Motorista"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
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

        {/* Pagination Footer */}
        <div className="px-4 py-2.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <div className="flex items-center gap-2">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={1000}>Todos</option>
            </select>
            <span>
              {filteredDrivers.length === 0
                ? '0 itens'
                : `${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredDrivers.length)} de ${filteredDrivers.length} motoristas`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono px-2">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
