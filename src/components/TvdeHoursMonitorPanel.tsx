import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileCheck2,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import type { Client, DriverWorkActivity, DriverWorkLog } from '../types/erp';
import {
  ACTIVITY_META,
  TVDE_MAX_DRIVING_24H_MIN,
  buildDriverWorkLogsCsv,
  buildOfficialLicHtml,
  computeRolling24hMetrics,
  computeWeeklySummary,
  formatLiveHhMmSs,
  formatMinutesHhMm,
  toLocalDateKey,
} from '../lib/driverTimeClockEngine';

interface ManualLogFormState {
  id?: string;
  driverId: string;
  vehicleId: string;
  activity: DriverWorkActivity;
  startLocal: string;
  endLocal: string;
  startKm: string;
  endKm: string;
  notes: string;
  editedReason: string;
}

function toDatetimeLocalValue(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date();
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export const TvdeHoursMonitorPanel: React.FC = () => {
  const {
    activeCompany,
    clients,
    vehicles,
    driverWorkLogs,
    saveManualDriverWorkLog,
    stopDriverWorkActivity,
    deleteDriverWorkLog,
  } = useErp();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [driverFilter, setDriverFilter] = useState<string>('all');
  const [activityFilter, setActivityFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>(() => {
    const d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    return toLocalDateKey(d);
  });
  const [dateTo, setDateTo] = useState<string>(() => toLocalDateKey(new Date()));

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [licPreviewHtml, setLicPreviewHtml] = useState<string | null>(null);
  const [licPreviewDriverName, setLicPreviewDriverName] = useState<string>('');
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  const [form, setForm] = useState<ManualLogFormState>({
    driverId: '',
    vehicleId: '',
    activity: 'driving',
    startLocal: toDatetimeLocalValue(),
    endLocal: '',
    startKm: '',
    endKm: '',
    notes: '',
    editedReason: '',
  });

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const drivers = useMemo(
    () =>
      clients
        .filter((c) => c.type === 'driver' || c.type === 'both' || Boolean(c.tvdeProfile))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [clients]
  );

  // Per-driver live metrics
  const driverSnapshots = useMemo(() => {
    return drivers.map((driver) => {
      const logs = driverWorkLogs.filter((l) => l.driverId === driver.id && !l.deletedAt);
      const rolling24h = computeRolling24hMetrics(logs, nowMs);
      const weekly = computeWeeklySummary(logs, nowMs);
      return { driver, logs, rolling24h, weekly };
    });
  }, [drivers, driverWorkLogs, nowMs]);

  const fleetKpis = useMemo(() => {
    let drivingNow = 0;
    let onDutyOther = 0;
    let warningCount = 0;
    let limitCount = 0;
    let weeklyTotalDrivingMin = 0;

    for (const snap of driverSnapshots) {
      if (snap.rolling24h.activeLog?.activity === 'driving') drivingNow++;
      else if (
        snap.rolling24h.activeLog &&
        (snap.rolling24h.activeLog.activity === 'other_work' ||
          snap.rolling24h.activeLog.activity === 'availability')
      ) {
        onDutyOther++;
      }
      if (snap.rolling24h.compliance === 'limit_reached') limitCount++;
      else if (snap.rolling24h.compliance === 'warning') warningCount++;
      weeklyTotalDrivingMin += snap.weekly.drivingMin;
    }

    return { drivingNow, onDutyOther, warningCount, limitCount, weeklyTotalDrivingMin };
  }, [driverSnapshots]);

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return driverWorkLogs
      .filter((log) => {
        if (log.deletedAt) return false;
        if (driverFilter !== 'all' && log.driverId !== driverFilter) return false;
        if (activityFilter !== 'all' && log.activity !== activityFilter) return false;
        const d = log.startAt.slice(0, 10);
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
        if (q) {
          const hay = `${log.driverName} ${log.vehiclePlate || ''} ${log.notes || ''} ${log.editedReason || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.startAt || '').localeCompare(a.startAt || ''));
  }, [driverWorkLogs, driverFilter, activityFilter, dateFrom, dateTo, searchText]);

  const openCreateModal = (preselectedDriverId?: string) => {
    const drvId = preselectedDriverId || drivers[0]?.id || '';
    const drv = drivers.find((d) => d.id === drvId);
    setForm({
      driverId: drvId,
      vehicleId: drv?.tvdeProfile?.currentVehicleId || '',
      activity: 'driving',
      startLocal: toDatetimeLocalValue(new Date(Date.now() - 60 * 60 * 1000).toISOString()),
      endLocal: toDatetimeLocalValue(),
      startKm: '',
      endKm: '',
      notes: '',
      editedReason: 'Registo manual pela gestão de frota',
    });
    setFeedback(null);
    setModalOpen(true);
  };

  const openEditModal = (log: DriverWorkLog) => {
    setForm({
      id: log.id,
      driverId: log.driverId,
      vehicleId: log.vehicleId || '',
      activity: log.activity,
      startLocal: toDatetimeLocalValue(log.startAt),
      endLocal: log.endAt ? toDatetimeLocalValue(log.endAt) : '',
      startKm: log.startKm != null ? String(log.startKm) : '',
      endKm: log.endKm != null ? String(log.endKm) : '',
      notes: log.notes || '',
      editedReason: log.editedReason || '',
    });
    setFeedback(null);
    setModalOpen(true);
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const driver = drivers.find((d) => d.id === form.driverId);
    if (!driver) {
      setFeedback({ type: 'err', text: 'Selecione um motorista TVDE válido.' });
      return;
    }
    if (form.id && !form.editedReason.trim()) {
      setFeedback({
        type: 'err',
        text: 'Indique o motivo da retificação para preservar o trilho de auditoria legal (ACT/IMT).',
      });
      return;
    }

    const startDate = new Date(form.startLocal);
    if (Number.isNaN(startDate.getTime())) {
      setFeedback({ type: 'err', text: 'Hora de início inválida.' });
      return;
    }
    let endIso: string | undefined;
    if (form.endLocal.trim()) {
      const endDate = new Date(form.endLocal);
      if (Number.isNaN(endDate.getTime()) || endDate.getTime() < startDate.getTime()) {
        setFeedback({ type: 'err', text: 'A hora de fim deve ser posterior à hora de início.' });
        return;
      }
      endIso = endDate.toISOString();
    }

    const veh = vehicles.find((v) => v.id === form.vehicleId);
    setSaving(true);
    setFeedback(null);
    try {
      await saveManualDriverWorkLog(
        {
          companyId: activeCompany.id,
          driverId: driver.id,
          driverName: driver.name,
          driverNif: driver.nif,
          cmtvdeNumber: driver.tvdeProfile?.tvdeCertificateNumber,
          vehicleId: veh?.id,
          vehiclePlate: veh?.plate,
          activity: form.activity,
          startAt: startDate.toISOString(),
          endAt: endIso,
          startKm: form.startKm.trim() ? Number(form.startKm.trim()) : undefined,
          endKm: form.endKm.trim() ? Number(form.endKm.trim()) : undefined,
          notes: form.notes.trim() || undefined,
          source: form.id ? 'admin_rectification' : 'admin_manual',
          editedReason: form.editedReason.trim() || 'Registo manual pela gestão de frota',
        },
        form.id
      );
      setModalOpen(false);
      setFeedback({
        type: 'ok',
        text: form.id
          ? 'Registo do Livrete retificado com auditoria registada.'
          : 'Registo manual adicionado ao Livrete Digital TVDE.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao guardar registo do Livrete.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDriverLic = (driver: Client) => {
    const snap = driverSnapshots.find((s) => s.driver.id === driver.id);
    if (!snap) return;
    const periodLogs = snap.logs.filter((l) => {
      const d = l.startAt.slice(0, 10);
      return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
    });
    const html = buildOfficialLicHtml({
      companyName: activeCompany.tradeName || activeCompany.companyName,
      companyTaxId: activeCompany.taxId || '',
      companyAddress: activeCompany.address,
      driverName: driver.name,
      driverNif: driver.nif,
      cmtvdeNumber: driver.tvdeProfile?.tvdeCertificateNumber,
      periodStart: dateFrom || toLocalDateKey(new Date()),
      periodEnd: dateTo || toLocalDateKey(new Date()),
      logs: periodLogs,
      rolling24h: snap.rolling24h,
      weekly: snap.weekly,
    });
    setLicPreviewDriverName(driver.name);
    setLicPreviewHtml(html);
  };

  const handleExportCsv = () => {
    const csv = buildDriverWorkLogsCsv(filteredLogs, nowMs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Livrete_Horas_TVDE_${dateFrom}_${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Header & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-white">
            <Clock className="h-5 w-5 text-[#C6A15B]" />
            Livrete Digital TVDE — Monitor de Horas &amp; Fiscalização (ACT / IMT)
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Controlo em tempo real do limite legal de 10h de condução por 24h (Lei n.º 45/2018 · Portaria n.º 7/2022)
            sincronizado com a App do Motorista.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#C6A15B]" />
            Exportar CSV
          </button>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Lançar Registo Manual
          </button>
        </div>
      </div>

      {/* Fleet KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>A Conduzir Agora</span>
            <Car className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {fleetKpis.drivingNow}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Outros / Disponíveis</span>
            <Users className="h-4 w-4 text-sky-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-900 dark:text-white">
            {fleetKpis.onDutyOther}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Alerta Preventivo (≥8h30)</span>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
            {fleetKpis.warningCount}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Limite 10h/24h Atingido</span>
            <ShieldAlert className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400">
            {fleetKpis.limitCount}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Condução Semana Frota</span>
            <Clock className="h-4 w-4 text-[#C6A15B]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-zinc-900 dark:text-white">
            {formatMinutesHhMm(fleetKpis.weeklyTotalDrivingMin)}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Live Drivers Grid */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-500">
          Estado em Tempo Real por Motorista ({driverSnapshots.length})
        </h3>
        {driverSnapshots.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">
            Nenhum motorista TVDE cadastrado nesta empresa.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {driverSnapshots.map(({ driver, rolling24h, weekly }) => {
              const active = rolling24h.activeLog;
              const barColor =
                rolling24h.compliance === 'limit_reached'
                  ? 'bg-rose-500'
                  : rolling24h.compliance === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              return (
                <div
                  key={driver.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-950/70"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-zinc-900 dark:text-white">{driver.name}</div>
                      <div className="text-[11px] text-zinc-500">
                        NIF {driver.nif || '—'} · CMTVDE {driver.tvdeProfile?.tvdeCertificateNumber || '—'}
                      </div>
                    </div>
                    {active ? (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          ACTIVITY_META[active.activity].badgeClass
                        }`}
                      >
                        {ACTIVITY_META[active.activity].shortLabel} · {formatLiveHhMmSs(active.startAt, nowMs)}
                      </span>
                    ) : (
                      <span className="rounded-md bg-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                        Fora de Serviço
                      </span>
                    )}
                  </div>

                  {/* 24h progress */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Condução 24h</span>
                      <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                        {formatMinutesHhMm(rolling24h.drivingMin)} / {formatMinutesHhMm(TVDE_MAX_DRIVING_24H_MIN)}
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${rolling24h.drivingPercentOfLimit}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                    <span>
                      Semana: <strong className="font-mono text-zinc-800 dark:text-zinc-200">{formatMinutesHhMm(weekly.drivingMin)}</strong>
                    </span>
                    {active?.vehiclePlate && (
                      <span className="font-mono font-semibold text-[#C6A15B]">{active.vehiclePlate}</span>
                    )}
                    {rolling24h.needsBreakAlert && (
                      <span className="font-semibold text-amber-600 dark:text-amber-400">
                        Pausa (4h30 cont.)
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => handleOpenDriverLic(driver)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 cursor-pointer"
                    >
                      <FileCheck2 className="h-3 w-3 text-[#C6A15B]" />
                      Folha LIC
                    </button>
                    <button
                      type="button"
                      onClick={() => openCreateModal(driver.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 cursor-pointer"
                    >
                      <Plus className="h-3 w-3 text-[#C6A15B]" />
                      Lançar
                    </button>
                    {active && (
                      <button
                        type="button"
                        onClick={() => stopDriverWorkActivity({ logId: active.id })}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-500/25 dark:text-rose-400 cursor-pointer"
                      >
                        Encerrar Turno
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filterable Full Audit Log Table */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
            Histórico Cronológico de Registos ({filteredLogs.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Pesquisar matrícula / nota..."
                className="rounded-lg border border-zinc-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
            <select
              value={driverFilter}
              onChange={(e) => setDriverFilter(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            >
              <option value="all">Todos os motoristas</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            >
              <option value="all">Todas atividades</option>
              <option value="driving">Condução</option>
              <option value="other_work">Outros Trabalhos</option>
              <option value="availability">Disponibilidade</option>
              <option value="rest">Pausa / Repouso</option>
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500 dark:border-zinc-800">
                <th className="px-3 py-2">Motorista</th>
                <th className="px-3 py-2">Atividade</th>
                <th className="px-3 py-2">Início → Fim</th>
                <th className="px-3 py-2">Duração</th>
                <th className="px-3 py-2">Viatura / Km</th>
                <th className="px-3 py-2">Origem / Auditoria</th>
                <th className="px-3 py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-zinc-500">
                    Nenhum registo de horas encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 120).map((log) => {
                  const meta = ACTIVITY_META[log.activity];
                  const isOngoing = !log.endAt;
                  const durMin = isOngoing
                    ? Math.max(1, Math.round((nowMs - Date.parse(log.startAt)) / 60000))
                    : log.durationMinutes || Math.max(1, Math.round((Date.parse(log.endAt!) - Date.parse(log.startAt)) / 60000));
                  return (
                    <tr key={log.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                      <td className="px-3 py-2.5 font-semibold text-zinc-900 dark:text-zinc-100">
                        {log.driverName}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}>
                          {meta.licSymbol} · {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        {log.startAt.replace('T', ' ').slice(0, 16)} →{' '}
                        {isOngoing ? (
                          <span className="font-bold text-emerald-500">Em curso</span>
                        ) : (
                          log.endAt!.replace('T', ' ').slice(11, 16)
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold">
                        {isOngoing ? formatLiveHhMmSs(log.startAt, nowMs) : formatMinutesHhMm(durMin)}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        {log.vehiclePlate || '—'}
                        {log.startKm != null && (
                          <div className="text-[10px] text-zinc-500">
                            {log.startKm}
                            {log.endKm != null ? ` → ${log.endKm}` : ''} km
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-zinc-500">
                        <div>
                          {log.source === 'driver_app'
                            ? 'App Motorista'
                            : log.source === 'admin_rectification'
                              ? 'Retificado (Admin)'
                              : 'Manual (Admin)'}
                        </div>
                        {log.editedReason && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400">
                            {log.editedReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(log)}
                            title="Retificar registo"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === log.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteDriverWorkLog(log.id);
                                setConfirmDeleteId(null);
                              }}
                              className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                            >
                              Confirmar
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(log.id)}
                              title="Mover para reciclagem"
                              className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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
      </div>

      {/* Manual / Rectification Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-bold">
                {form.id ? 'Retificar Registo do Livrete Digital' : 'Novo Registo Manual — Livrete TVDE'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveManual} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">Motorista TVDE *</label>
                  <select
                    required
                    value={form.driverId}
                    onChange={(e) => setForm((p) => ({ ...p, driverId: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  >
                    <option value="">Selecionar...</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Atividade LIC *</label>
                  <select
                    value={form.activity}
                    onChange={(e) => setForm((p) => ({ ...p, activity: e.target.value as DriverWorkActivity }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  >
                    <option value="driving">CON — Condução</option>
                    <option value="other_work">OUT — Outros Trabalhos</option>
                    <option value="availability">DSP — Disponibilidade</option>
                    <option value="rest">REP — Pausa / Repouso</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">Início *</label>
                  <input
                    required
                    type="datetime-local"
                    value={form.startLocal}
                    onChange={(e) => setForm((p) => ({ ...p, startLocal: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Fim (vazio = em curso)</label>
                  <input
                    type="datetime-local"
                    value={form.endLocal}
                    onChange={(e) => setForm((p) => ({ ...p, endLocal: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">Viatura</label>
                  <select
                    value={form.vehicleId}
                    onChange={(e) => setForm((p) => ({ ...p, vehicleId: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  >
                    <option value="">Sem viatura</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Km Início</label>
                  <input
                    type="number"
                    min={0}
                    value={form.startKm}
                    onChange={(e) => setForm((p) => ({ ...p, startKm: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Km Fim</label>
                  <input
                    type="number"
                    min={0}
                    value={form.endKm}
                    onChange={(e) => setForm((p) => ({ ...p, endKm: e.target.value }))}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">
                  Motivo de Lançamento / Retificação {form.id ? '*' : ''}
                </label>
                <input
                  required={Boolean(form.id)}
                  value={form.editedReason}
                  onChange={(e) => setForm((p) => ({ ...p, editedReason: e.target.value }))}
                  placeholder="Ex.: Motorista esqueceu-se de fechar turno às 20h00"
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Notas</label>
                <input
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Observações adicionais..."
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-zinc-700 px-4 py-2 font-semibold text-zinc-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6A15B] px-4 py-2 font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {saving ? 'A guardar...' : 'Guardar no Livrete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official LIC Preview Modal */}
      {licPreviewHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <FileCheck2 className="h-4 w-4 text-[#C6A15B]" />
                Folha Oficial LIC — {licPreviewDriverName}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const frame = printFrameRef.current;
                    if (frame?.contentWindow) {
                      frame.contentWindow.focus();
                      frame.contentWindow.print();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Imprimir / Guardar PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([licPreviewHtml], { type: 'text/html;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `LIC_TVDE_${licPreviewDriverName.replace(/\s+/g, '_')}_${dateTo}.html`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descarregar HTML
                </button>
                <button
                  type="button"
                  onClick={() => setLicPreviewHtml(null)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <iframe
              ref={printFrameRef}
              title="Folha Oficial LIC TVDE"
              srcDoc={licPreviewHtml}
              className="h-full w-full flex-1 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
